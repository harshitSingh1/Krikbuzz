import type {Line} from './commentary.js';
import type {ChatMessage} from './chat.js';
import {leaderboard} from './predictions.js';
import {Socket} from 'node:net';
import type {Pool} from 'pg';
import type {FastifyInstance} from 'fastify';
import {WebSocket,WebSocketServer} from 'ws';
import {cursor,head,page} from './history.js';

type Peer = {socket:WebSocket; id:string; last:number; alive:boolean; stalled:number};
export function attachHub(app:FastifyInstance,pool:Pool) {
  const wss=new WebSocketServer({noServer:true,perMessageDeflate:false,maxPayload:4096});
  const peers=new Set<Peer>();
  function broadcastChat(message:ChatMessage){
    const frame=JSON.stringify({type:'chat',matchId:message.matchId,message});
    for(const peer of peers){
      if(peer.id!==message.matchId||peer.socket.readyState!==WebSocket.OPEN)continue;
      if(peer.socket.bufferedAmount>512*1024){peer.socket.close(1013,'Reconnect to refresh chat');continue;}
      peer.socket.send(frame);
    }
  }
  function broadcastLine(line:Line){
    const frame=JSON.stringify({type:'commentary',...line});
    for(const peer of peers){
      if(peer.id===line.matchId && peer.socket.readyState===WebSocket.OPEN && peer.socket.bufferedAmount<512*1024)
        peer.socket.send(frame);
    }
  }
  app.server.on('krik:line',broadcastLine);
  app.server.on('krik:chat',broadcastChat);
  let active=false, pending=false, closing=false;

  // Group equally caught-up sockets. A single ordered database page serves each group.
  // Only this pump writes ball frames. A commit during replay appears on a later read.
  async function pump() {
    if (closing) return;
    if (active) {pending=true;return;}
    active=true;
    const groups=new Map<string,Peer[]>();
    for (const p of peers) {
      if (p.socket.bufferedAmount>512*1024) {
        p.stalled ||= Date.now();
        if (Date.now()-p.stalled>10000) p.socket.terminate();
        continue;
      }
      p.stalled=0;
      const key=JSON.stringify([p.id,p.last]);
      if (!groups.has(key)) groups.set(key,[]);
      groups.get(key)!.push(p);
    }
    try {
      await Promise.allSettled([...groups.values()].map(async group=>{
        const first=group[0];
        try {
          const batch=await page(pool,first.id,first.last);
          const paused=new Set<Peer>();
          for (const b of batch) {
            const frame=JSON.stringify(b);
            for (const p of group) {
              if (paused.has(p) || p.socket.readyState!==WebSocket.OPEN) continue;
              if (p.socket.bufferedAmount>512*1024) { paused.add(p); continue; }
              if (p.last+1!==b.seq) {p.socket.close(1011,'History gap'); continue;}
              p.socket.send(frame);
              p.last=b.seq;
            }
          }
          if (batch.length===256) pending=true;
          // Auxiliary frames never advance the ball cursor or stall the pump.
          if (batch.some(b=>b.score.deliveryInOver===0)) {
            const through=batch.at(-1)!.seq;
            void leaderboard(pool,first.id).then(rows=>{
              const frame=JSON.stringify({type:'leaderboard',matchId:first.id,through,leaderboard:rows});
              for(const p of group) {
                if(p.last>=through && p.socket.readyState===WebSocket.OPEN && p.socket.bufferedAmount<512*1024)
                  p.socket.send(frame);
              }
            }).catch(()=>app.log.error('Standings refresh failed'));
          }
        } catch { app.log.error('History read failed, retrying'); }
      }));
    } finally {
      active=false;
      if (pending) {pending=false;setImmediate(wake);}
    }
  }
  function wake() {void pump();}
  app.server.on('upgrade',async (req,socket,buffer)=>{
    socket.on('error',()=>socket.destroy());
    if (socket instanceof Socket) socket.setNoDelay(true);
    function fail(status:string) {
      socket.end('HTTP/1.1 '+status+'\r\nConnection: close\r\n\r\n');
    }
    try {
      const url=new URL(req.url??'','http://localhost');
      if (url.searchParams.getAll('matchId').length>1) return fail('400 Bad Request');
      if (url.pathname!=='/ws') return fail('404 Not Found');
      const origin=req.headers.origin;
      const sameOrigin=origin==='https://'+req.headers.host || origin==='http://'+req.headers.host;
      if (origin && !sameOrigin && origin!==process.env.APP_ORIGIN) return fail('403 Forbidden');
      const id=url.searchParams.get('matchId');
      const last=cursor(url.searchParams.get('since'));
      if (!id || last===null || url.searchParams.getAll('since').length>1) return fail('400 Bad Request');
      const latest=await head(pool,id);
      if (latest===null) return fail('404 Not Found');
      if (last>latest) return fail('400 Bad Request');
      if (closing || socket.destroyed) return socket.destroy();
      wss.handleUpgrade(req,socket,buffer,ws=>{
        const peer={socket:ws,id,last,alive:true,stalled:0};
        peers.add(peer);
        ws.on('pong',()=>{peer.alive=true;});
        ws.on('close',()=>peers.delete(peer));
        ws.on('error',()=>ws.terminate());
        wake();
      });
    } catch {fail('503 Service Unavailable');}
  });
  const repair=setInterval(wake,200);
  const heartbeat=setInterval(()=>{
    for (const p of peers) {
      if (!p.alive) p.socket.terminate();
      else {p.alive=false;p.socket.ping();}
    }
  },20000);
  app.addHook('preClose',async ()=>{
    closing=true;
    app.server.off('krik:line',broadcastLine);
    app.server.off('krik:chat',broadcastChat);
    clearInterval(repair);
    clearInterval(heartbeat);
    for (const p of peers) p.socket.terminate();
    wss.close();
  });
  return wake;
}
