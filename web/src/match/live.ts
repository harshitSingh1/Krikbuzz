import { useEffect, useState } from 'react';
export type Score = {
  deliveryInOver: number;
  runs: number;
  wickets: number;
  extras: number;
  legalBalls: number;
  overs: string;
  runRate: number;
  freeHit: boolean;
  finished: boolean;
  target: number | null;
  result: string | null;
  overRuns: number;
  striker: number;
  nonStriker: number;
};
export type TargetOver = { cycle: number; innings: number; over: number };
export type Rank = {
  userId: string;
  name: string;
  points: number;
  correct: number;
  rank: number;
  played: number;
};
export type Ball = {
  nextPrediction: TargetOver;
  commentary?: string;
  type: 'ball';
  seq: number;
  matchId: string;
  cycle: number;
  innings: number;
  over: number;
  deliveryInOver: number;
  runs: number;
  batRuns: number;
  wicket: boolean;
  kind: string;
  legal: boolean;
  batter: string;
  bowler: string;
  score: Score;
  createdAtMs: number;
};
type Snapshot = { teams: string[]; balls: Ball[]; lastSeq: number };
type Status =
  | 'Connecting'
  | 'Live'
  | 'Reconnecting'
  | 'Catching up'
  | 'Offline'
  | 'Unavailable';
export type ChatMessage={id:string;matchId:string;userId:string;name:string;text:string;createdAt:string};
function mergeMessages(current:ChatMessage[],incoming:ChatMessage[]){
  const byId=new Map([...current,...incoming].map(m=>[m.id,m]));
  return [...byId.values()].sort((a,b)=>a.id.length-b.id.length || a.id.localeCompare(b.id)).slice(-50);
}
// One small public demo cycle. Never persist chat, user, picks or credentials.
const savedKey = 'krikbuzz:demo:score:v1';
function savedScore(): Snapshot | undefined {
  try {
    const value: Snapshot = JSON.parse(localStorage.getItem(savedKey) ?? 'null');
    if (value?.teams?.length === 2 && Array.isArray(value.balls) &&
      value.balls.length && Number.isSafeInteger(value.lastSeq) &&
      value.balls.every((b,i) => b.matchId === 'demo' && b.score &&
        b.seq === value.lastSeq - value.balls.length + i + 1)) return value;
  } catch { /* Storage may be unavailable. */ }
}
export function useLive() {
  const [messages,setMessages]=useState<ChatMessage[]>([]);
  const [chatStatus,setChatStatus]=useState('Loading chat…');
  const addMessage=(message:ChatMessage)=>setMessages(old=>mergeMessages(old,[message]));
  const [data, setData] = useState<Snapshot>();
  const [status, setStatus] = useState<Status>('Connecting');
  const [board, setBoard] = useState<Rank[]>();
  useEffect(() => {
    if (!data?.balls.length || status !== 'Live') return;
    try {
      const {teams, balls, lastSeq} = data;
      if ((savedScore()?.balls.at(-1)?.createdAtMs ?? 0) > balls.at(-1)!.createdAtMs) return;
      localStorage.setItem(savedKey, JSON.stringify({teams, balls, lastSeq}));
    } catch { /* Storage exhaustion must never interrupt socket updates. */ }
  }, [data, status]);
  const [attempt, retry] = useState(0);
  useEffect(() => {
    let disposed = false,
      current: Snapshot | undefined,
      socket: WebSocket | undefined;
    let scheduled = 0,
      watch = 0,
      failures = 0,
      generation = 0;
    const abort = new AbortController();
    const lines = new Map<number,string>();
    function applyLines(items:{ballSeq:number;line:string}[]) {
      if(!current)return;
      for(const item of items)lines.set(item.ballSeq,item.line);
      for(const seq of lines.keys())if(seq<current.lastSeq-160)lines.delete(seq);
      const balls=current.balls.map(b=>lines.has(b.seq)?{...b,commentary:lines.get(b.seq)}:b);
      current={...current,balls};
      setData(current);
    }
    function reset() {
      generation++;
      clearTimeout(scheduled);
      clearTimeout(watch);
      socket?.close();
    }
    function schedule() {
      if (disposed) return;
      reset();
      if (!current) {
        current = savedScore();
        if (current) setData(current);
      }
      if (!navigator.onLine) {
        setStatus('Offline');
        return;
      }
      setStatus(current ? 'Reconnecting' : 'Unavailable');
      const delay =
        Math.min(6000, 400 * 2 ** Math.min(failures++, 4)) +
        Math.random() * 250;
      scheduled = window.setTimeout(connect, delay);
    }
    async function connect() {
      if (disposed) return;
      reset();
      const version = generation;
      if (!navigator.onLine) {
        schedule();
        return;
      }
      try {
        let target = 0;
        const signal = AbortSignal.any([
          abort.signal,
          AbortSignal.timeout(8000),
        ]);
        if (!current) {
          const response = await fetch('/api/matches/demo/snapshot', {
            signal,
          });
          if (!response.ok) throw Error();
          const initial: Snapshot = await response.json();
          if (disposed || version !== generation) return;
          if (
            !Array.isArray(initial.balls) ||
            (initial.balls.at(-1)?.seq ?? 0) !== initial.lastSeq
          )
            throw Error();
          current = initial;
          setData(current);
          target = current.lastSeq;
        } else {
          const response = await fetch('/api/matches', { signal });
          if (!response.ok) throw Error();
          const { matches } = await response.json();
          if (disposed || version !== generation) return;
          target = matches.find((m: { id: string }) => m.id === 'demo').lastSeq;
          if (target < current.lastSeq) {
            try { localStorage.removeItem(savedKey); } catch { /* no storage */ }
            current = undefined;
            throw Error();
          }
        }
        const url = new URL('/ws', location.href);
        url.protocol = location.protocol === 'https:' ? 'wss:' : 'ws:';
        url.searchParams.set('matchId', 'demo');
        url.searchParams.set('since', String(current.lastSeq));
        const ws = (socket = new WebSocket(url));
        const heartbeat = () => {
          clearTimeout(watch);
          watch = window.setTimeout(schedule, 8500);
        };
        heartbeat();
        let through = -1;
        ws.onopen = () => {
          if(version!==generation)return;
          void fetch('/api/matches/demo/commentary',{signal:AbortSignal.any([abort.signal,AbortSignal.timeout(8000)])})
            .then(async res=>{
              if(!res.ok)return;
              const result=await res.json();
              if(version===generation)applyLines(result.lines);
            }).catch(()=>{/* Ball descriptions remain available. */});
          setChatStatus('Loading chat…');
          void fetch('/api/matches/demo/chat',{signal:AbortSignal.any([abort.signal,AbortSignal.timeout(8000)])})
            .then(async response=>{
              if(!response.ok)throw Error()
              const result=await response.json()
              if(version===generation){
                setMessages(old=>mergeMessages(old,result.messages));
                setChatStatus('');
              }
            }).catch(()=>{if(version===generation)setChatStatus('Chat history unavailable. Live messages may still arrive.')});
          void fetch('/api/matches/demo/leaderboard', {
            signal: AbortSignal.any([abort.signal, AbortSignal.timeout(8000)]),
          })
            .then(async (response) => {
              if (!response.ok) throw Error();
              const result = await response.json();
              if (version === generation && through < 0)
                setBoard(result.leaderboard);
            })
            .catch(() => {
              if (version === generation && through < 0) setBoard(undefined);
            });
          if (version === generation && current)
            setStatus(current.lastSeq < target ? 'Catching up' : 'Live');
        };
        ws.onmessage = (event) => {
          if (disposed || version !== generation || !current) return;
          try {
            const message = JSON.parse(event.data);
            if(message.type==='commentary'&&message.matchId==='demo'){
              applyLines([message]);
              return;
            }
            if(message.type==='chat'&&message.matchId==='demo'){
              setMessages(old=>mergeMessages(old,[message.message]));
              return;
            }
            if (message.type === 'leaderboard') {
              if (message.matchId === 'demo' && message.through >= through) {
                through = message.through;
                setBoard(message.leaderboard);
              }
              return;
            }
            const b: Ball = message;
            if (
              b.type !== 'ball' ||
              b.matchId !== 'demo' ||
              b.seq <= current.lastSeq
            )
              return;
            if (b.seq !== current.lastSeq + 1) throw Error();
            if(lines.has(b.seq))b.commentary=lines.get(b.seq);
            const previous = current.balls.at(-1);
            const balls =
              previous?.cycle === b.cycle ? [...current.balls, b] : [b];
            current = { teams: current.teams, lastSeq: b.seq, balls };
            setData(current);
            failures = 0;
            heartbeat();
            setStatus(b.seq < target ? 'Catching up' : 'Live');
          } catch {
            schedule();
          }
        };
        ws.onclose = () => {
          if (version === generation) schedule();
        };
        ws.onerror = () => ws.close();
      } catch {
        if (version === generation) schedule();
      }
    }
    window.addEventListener('online', connect);
    window.addEventListener('offline', schedule);
    void connect();
    return () => {
      disposed = true;
      reset();
      abort.abort();
      window.removeEventListener('online', connect);
      window.removeEventListener('offline', schedule);
    };
  }, [attempt]);
  return { data, status, board, messages,chatStatus,addMessage,retry: () => retry((n) => n + 1) };
}
export function mark(b: Ball) {
  return b.wicket
    ? 'W'
    : b.kind === 'wide'
      ? 'Wd'
      : b.kind === 'no_ball'
        ? 'Nb'
        : String(b.runs);
}
export function summarize(b: Ball) {
  if (b.wicket) return 'Bowled!';
  if (!b.legal)
    return b.kind === 'wide' ? 'Wide, one extra' : 'No-ball, free hit next';
  return ['Dot ball', 'Single', 'Two runs', 'Three runs', 'Four!', '', 'Six!'][
    b.runs
  ];
}
export const numberOf = (name: string) => name.split('#').at(-1);
