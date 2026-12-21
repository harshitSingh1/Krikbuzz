import { useState, useEffect, useRef } from 'react';
import { Trophy, X, Check } from 'lucide-react';
import type { Ball, Rank, TargetOver } from './live';
import type { Session } from './Account';
import './predictions.css';

type PickRow = TargetOver & {
  bucket: string;
  points: number | null;
  total: number | null;
  status: string;
};
const path = '/api/matches/demo/';
const keyOf = (p: TargetOver) => [p.cycle, p.innings, p.over].join('.');
const options = ['0-5', '6-10', '11+'];
type Props = {
  session?: Session;
  ball: Ball;
  board?: Rank[];
  live: boolean;
  signIn: () => void;
  expire: () => void;
};

export function Predictions({
  session,
  ball,
  board,
  live,
  signIn,
  expire,
}: Props) {
  const modal = useRef<HTMLDialogElement>(null);
  const [picks, setPicks] = useState<PickRow[]>([]);
  const [busy, setBusy] = useState(false);
  const [refresh, setRefresh] = useState(0);
  const [error, setError] = useState('');
  const [readFailed, setReadFailed] = useState(false);
  const [loaded, setLoaded] = useState(false);
  const target = ball.nextPrediction;
  const targetId = keyOf(target);
  const saved = picks.find((p) => keyOf(p) === targetId);
  const last = picks.find(
    (p) => p.status === 'closed' || p.status === 'cancelled',
  );
  const active = picks.find((p) => p.status === 'started');
  const myRank = board?.find((r) => r.userId === session?.user.id);
  const ended = ball.score.deliveryInOver === 0;
  const token = session?.token;
  const latestExpire = useRef(expire);
  useEffect(() => {
    latestExpire.current = expire;
  }, [expire]);
  useEffect(() => {
    if (!token || !live) return;
    const controller = new AbortController();
    async function read() {
      try {
        const res = await fetch(path + 'predictions/me', {
          headers: { Authorization: 'Bearer ' + token },
          signal: AbortSignal.any([
            controller.signal,
            AbortSignal.timeout(7000),
          ]),
        });
        if (controller.signal.aborted) return;
        if (res.status === 401) {
          latestExpire.current();
          return;
        }
        if (!res.ok) throw Error();
        const data = await res.json();
        if (!controller.signal.aborted) {
          setPicks(data.predictions);
          setLoaded(true);
          setReadFailed(false);
        }
      } catch {
        if (!controller.signal.aborted) setReadFailed(true);
      }
    }
    void read();
    return () => controller.abort();
  }, [targetId, ended, refresh, token, live]);
  async function choose(bucket: string) {
    if (!token) {
      signIn();
      return;
    }
    if (!live || busy || saved) return;
    setBusy(true);
    setError('');
    try {
      const res = await fetch(path + 'predictions', {
        method: 'POST',
        headers: {
          Authorization: 'Bearer ' + token,
          'Content-Type': 'application/json',
        },
        body: JSON.stringify({ ...target, bucket }),
        signal: AbortSignal.timeout(8000),
      });
      if (res.status === 401) {
        expire();
        return;
      }
      if (res.status === 409) {
        setError('That pick closed or was already saved. Check your picks.');
        return;
      }
      if (!res.ok) throw Error();
      const { prediction } = await res.json();
      setPicks((old) => [
        { ...prediction, status: 'open' },
        ...old.filter((p) => keyOf(p) !== targetId),
      ]);
    } catch {
      setError(
        'Could not confirm your pick. Check your picks before retrying.',
      );
    } finally {
      setBusy(false);
      setRefresh((n) => n + 1);
    }
  }
  return (
    <section className="panel picks" aria-label="Predictions">
      <div className="pickTop">
        <div>
          <small>
            Match {target.cycle} · Innings {target.innings}
          </small>
          <h2>Runs in over {target.over}?</h2>
        </div>
        <button className="ranks" onClick={() => modal.current?.showModal()}>
          <Trophy size={17} />
          Leaderboard
        </button>
      </div>
      <div className="choices">
        {options.map((bucket) => (
          <button
            key={bucket}
            aria-pressed={saved?.bucket === bucket}
            disabled={!live || busy || !!saved || (!!session && !loaded)}
            onClick={() => choose(bucket)}
          >
            {saved?.bucket === bucket && <Check size={16} />}
            {bucket}
          </button>
        ))}
      </div>
      <small role="status" className="pickHint">
        {!live
          ? 'Picks paused while reconnecting.'
          : !session
            ? 'Sign in to predict.'
            : saved
              ? 'Saved · ' + saved.bucket + ' runs'
              : busy
                ? 'Saving…'
                : !loaded
                  ? 'Checking picks…'
                  : 'One tap locks your pick.'}{' '}
        10 pts for exact · 3 for adjacent
      </small>
      {session && (active || last) && (
        <div className="results">
          {active && (
            <span>
              In play · Over {active.over} · {active.bucket} runs
            </span>
          )}
          {last && (
            <span>
              Last pick · Over {last.over} ·{' '}
              {last.status === 'cancelled'
                ? 'Voided'
                : last.total + ' runs · +' + last.points + ' pts'}
            </span>
          )}
        </div>
      )}
      {(error || readFailed) && (
        <div role="alert">
          {error || 'Could not load picks.'}{' '}
          <button
            onClick={() => {
              setError('');
              setRefresh((n) => n + 1);
            }}
          >
            Refresh picks
          </button>
        </div>
      )}
      <dialog ref={modal} aria-labelledby="leader-title" className="board">
        <button
          className="close icon"
          onClick={() => modal.current?.close()}
          aria-label="Close leaderboard"
        >
          <X />
        </button>
        <h2 id="leader-title">Leaderboard</h2>
        <p>
          All demo matches · {live ? 'Updates after each over' : 'Reconnecting'}
        </p>
        {myRank && (
          <strong>
            Your rank #{myRank.rank} · {myRank.points} pts
          </strong>
        )}
        {!board ? (
          <p>Waiting for standings…</p>
        ) : !board.length ? (
          <p>No picks scored yet.</p>
        ) : (
          <table>
            <thead>
              <tr>
                <th>Rank</th>
                <th>Fan</th>
                <th>Exact</th>
                <th>Pts</th>
              </tr>
            </thead>
            <tbody>
              {board.map((row) => (
                <tr key={row.userId} className={myRank === row ? 'me' : ''}>
                  <td>{row.rank}</td>
                  <th>{row.name}</th>
                  <td>
                    {row.correct}/{row.played}
                  </td>
                  <td>{row.points}</td>
                </tr>
              ))}
            </tbody>
          </table>
        )}
        {session && (
          <>
            <h3>Your last 10 picks</h3>
            {picks.length === 0 ? (
              <p>No picks yet.</p>
            ) : (
              picks.map((p) => (
                <div className="myPick" key={keyOf(p)}>
                  <small>
                    M{p.cycle} · Inn {p.innings} · Ov {p.over}
                  </small>
                  <b>{p.bucket}</b>
                  <span>
                    {p.status === 'closed'
                      ? p.total + ' runs · +' + p.points
                      : p.status === 'cancelled'
                        ? 'Voided'
                        : p.status === 'open'
                          ? 'Saved'
                          : 'In play'}
                  </span>
                </div>
              ))
            )}
          </>
        )}
      </dialog>
    </section>
  );
}
