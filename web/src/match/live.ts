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
export type Ball = {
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
export function useLive() {
  const [data, setData] = useState<Snapshot>();
  const [status, setStatus] = useState<Status>('Connecting');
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
    function reset() {
      generation++;
      clearTimeout(scheduled);
      clearTimeout(watch);
      socket?.close();
    }
    function schedule() {
      if (disposed) return;
      reset();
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
        setStatus('Offline');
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
        ws.onopen = () => {
          if (version === generation && current)
            setStatus(current.lastSeq < target ? 'Catching up' : 'Live');
        };
        ws.onmessage = (event) => {
          if (disposed || version !== generation || !current) return;
          try {
            const b: Ball = JSON.parse(event.data);
            if (
              b.type !== 'ball' ||
              b.matchId !== 'demo' ||
              b.seq <= current.lastSeq
            )
              return;
            if (b.seq !== current.lastSeq + 1) throw Error();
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
  return { data, status, retry: () => retry((n) => n + 1) };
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
