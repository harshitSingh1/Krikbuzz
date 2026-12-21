// Run against your own server. DB and runner clocks must agree for one-way latency.
import assert from 'node:assert/strict';
import {setTimeout as sleep} from 'node:timers/promises';
const base=new URL(process.argv[2]??'http://127.0.0.1:3100').origin;
const second=process.argv[4]?new URL(process.argv[4]).origin:undefined;
async function relayStatus(){
  const pair=await Promise.all([base,second].map(async origin=>{
    const response=await fetch(origin+'/api/realtime',{signal:AbortSignal.timeout(5000)});
    assert.equal(response.status,200);
    return response.json();
  }));
  assert.notEqual(pair[0].instance,pair[1].instance,'Expected two separate servers');
  assert(pair.every(r=>r.mode==='redis'),'Redis must be ready on both servers');
  return pair;
}
const total=Number(process.argv[3]??6);
assert(Number.isInteger(total)&&total>=5&&total<=300);
const get=async path=>{
  const r=await fetch(base+'/api/'+path,{signal:AbortSignal.timeout(10000)});
  assert.equal(r.status,200);
  return r.json();
};
const head=async()=> (await get('matches')).matches.find(m=>m.id==='demo').lastSeq;
const peers=[];
let failure;
function connect(last,origin=base) {
  const ws=new WebSocket(origin.replace(/^http/,'ws')+'/ws?matchId=demo&since='+last);
  const p={ws,last,closed:false,records:new Map()};
  peers.push(p);
  ws.onerror=()=>{failure=Error('Socket error');};
  ws.onclose=()=>{if(!p.closed) failure=Error('Unexpected disconnect');};
  ws.onmessage=e=>{
    const when=Date.now();
    try {
      const b=JSON.parse(e.data);
      if(b.type!=='ball')return;
      assert.equal(b.seq,p.last+1);
      p.last=b.seq;
      p.records.set(b.seq,{when,b});
    }catch(err){failure=err;}
  };
  return p;
}
function stop(p){p.closed=true;p.ws.close();}
async function wait(fn,limit=12000){
  const until=Date.now()+limit;
  while(!fn()){
    if(failure) throw failure;
    assert(Date.now()<until,'Timed out waiting for feed');
    await sleep(20);
  }
  if(failure)throw failure;
}
try {
  assert.deepEqual(await get('health'),{status:'ok'});
  const before=second?await relayStatus():undefined;
  const seed=await head();
  const fans=Array.from({length:50},(_,i)=>connect(seed,i%2?second:base));
  await wait(()=>fans.every(p=>p.ws.readyState===1));
  const start=await head();
  const extra=connect(start);
  await wait(()=>extra.last>start);
  const saved=extra.last;
  stop(extra);
  await wait(()=>fans[0].last>=saved+3);
  const replayed=(await head())-saved;
  const returned=connect(saved,second);
  const end=start+total;
  await wait(()=>fans.every(p=>p.last>=end)&&returned.last>=Math.max(end,saved+replayed+1),total*3200+8000);
  const {balls}=await get('matches/demo/balls?since='+start);
  assert(balls.length>=total);
  const samples=[];
  let worst=-Infinity,min=Infinity,gap=0,worstSeq=0;

  for(let i=0;i<total;i++){
    const b=balls[i];
    assert.equal(b.seq,start+i+1);
    if(i)gap=Math.max(gap,b.createdAtMs-balls[i-1].createdAtMs);
    if(b.seq>saved) assert.deepEqual(returned.records.get(b.seq)?.b,b);
    for(const fan of fans){
      const {when,b:frame}=fan.records.get(b.seq);
      assert.deepEqual(frame,b);
      const latency=when-b.createdAtMs;
      samples.push(latency);
      if (latency>worst) { worst=latency; worstSeq=b.seq; }
      min=Math.min(min,when-b.createdAtMs);
    }
  }
  if(before){
    const after=await relayStatus();
    const received=after.map((r,i)=>r.receivedBalls-before[i].receivedBalls);
    assert(received[0]+received[1]>0,'No cross-instance Redis ball notices received');
    console.log('PASS: 25 clients per server, replay switched servers, Redis notices received',received);
  }
  samples.sort((a,b)=>a-b);
  const p99Ms=samples[Math.ceil(samples.length*.99)-1];
  console.log({utc:new Date().toISOString(),clients:50,receipts:samples.length,start,end,
    worstMs:worst,worstSeq,p99Ms,minMs:min,maxGapMs:gap,replayed});
  if(failure) throw failure;
  assert(min>=0&&worst<1000&&gap<=3000,'Check clock sync, cadence and latency');
} finally { for(const p of peers) if(!p.closed)stop(p); }
