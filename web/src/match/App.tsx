import { FloatingScore } from './FloatingScore';
import {Alerts} from './Alerts';
import {Recap} from './Recap';
import {Ask} from './Ask';
import {Chat} from './Chat';
import { useState, useRef } from 'react';
import {
  Moon,
  Sun,
  Activity,
  ChartColumn,
  VolumeX,
  Volume2,
  Radio,
  RefreshCw,
  Target,
} from 'lucide-react';
import '@fontsource-variable/dm-sans';
import '@fontsource-variable/outfit';
import './style.css';
import { Predictions } from './Predictions';
import { Account, type Session } from './Account';
import { Flight } from './Flight';
import { useLive, mark, summarize, numberOf, type Ball } from './live';

function Chip({ ball }: { ball: Ball }) {
  return (
    <span className={'chip c' + mark(ball)} aria-label={summarize(ball)}>
      {mark(ball)}
    </span>
  );
}
function Over({ balls }: { balls: Ball[] }) {
  const legal = balls.filter((b) => b.legal).length;
  return (
    <div className="chips">
      {balls.map((b) => (
        <Chip key={b.seq} ball={b} />
      ))}
      {!balls.at(-1)?.score.finished &&
        Array.from({ length: 6 - legal }, (_, i) => (
          <span className="chip empty" key={'e' + i} />
        ))}
    </div>
  );
}
function batters(balls: Ball[]) {
  const s = balls.at(-1)!.score;
  const ids = new Set(balls.map((b) => Number(numberOf(b.batter))));
  ids.add(s.striker);
  ids.add(s.nonStriker);
  return [...ids]
    .sort((a, b) => a - b)
    .map((id) => {
      const faced = balls.filter((b) => Number(numberOf(b.batter)) === id);
      return {
        id,
        runs: faced.reduce((n, b) => n + b.batRuns, 0),
        count: faced.filter((b) => b.legal).length,
        out: faced.some((b) => b.wicket),
        fours: faced.filter((b) => b.batRuns === 4).length,
        sixes: faced.filter((b) => b.batRuns === 6).length,
      };
    });
}
function Scorecard({ balls, team }: { balls: Ball[]; team: string }) {
  const s = balls.at(-1)!.score;
  return (
    <section className="sheet">
      <h3>
        {team}{' '}
        <span>
          {s.runs}/{s.wickets} · {s.overs} ov
        </span>
      </h3>
      <table>
        <thead>
          <tr>
            {['Batter', 'R', 'Legal', '4s', '6s'].map((t) => (
              <th key={t}>{t}</th>
            ))}
          </tr>
        </thead>
        <tbody>
          {batters(balls).map((p) => (
            <tr key={p.id}>
              <th>
                #{p.id}{' '}
                <small>
                  {p.out
                    ? 'bowled'
                    : s.finished
                      ? 'not out'
                      : p.id === s.striker
                        ? 'striker'
                        : 'not out'}
                </small>
              </th>
              <td>{p.runs}</td>
              <td>{p.count}</td>
              <td>{p.fours}</td>
              <td>{p.sixes}</td>
            </tr>
          ))}
        </tbody>
      </table>
      <p>
        Extras {s.extras} · {s.legalBalls} legal deliveries
      </p>
      <table>
        <thead>
          <tr>
            {['Bowler', 'Ov', 'R', 'W'].map((t) => (
              <th key={t}>{t}</th>
            ))}
          </tr>
        </thead>
        <tbody>
          {[...new Set(balls.map((b) => b.bowler))].map((name) => {
            const deliveries = balls.filter((b) => b.bowler === name);
            const legal = deliveries.filter((b) => b.legal).length;
            return (
              <tr key={name}>
                <th>{name}</th>
                <td>
                  {Math.floor(legal / 6)}.{legal % 6}
                </td>
                <td>{deliveries.reduce((n, b) => n + b.runs, 0)}</td>
                <td>{deliveries.filter((b) => b.wicket).length}</td>
              </tr>
            );
          })}
        </tbody>
      </table>
    </section>
  );
}
function Feed({ balls }: { balls: Ball[] }) {
  const [filter, setFilter] = useState('All');
  const visible = balls
    .filter(
      (b) =>
        filter === 'All' || (filter === 'Wickets' ? b.wicket : b.batRuns >= 4),
    )
    .reverse();
  return (
    <>
      <div className="filters">
        {['All', 'Boundaries', 'Wickets'].map((label) => (
          <button
            key={label}
            aria-pressed={filter === label}
            onClick={() => setFilter(label)}
          >
            {label}
          </button>
        ))}
      </div>
      <div
        className="rows"
        key={filter}
        tabIndex={0}
        aria-label="Deliveries"
        role="region"
      >
        {visible.map((b) => (
          <article className="ball" key={b.seq}>
            <div className="time">
              {b.score.overs}
              <small>INN {b.innings}</small>
            </div>
            <Chip ball={b} />
            <div className="note">
              <strong>{summarize(b)}</strong>
              {b.commentary && <p className="aiLine"><b>AI</b> {b.commentary}</p>}
              <small>
                {b.bowler} to {b.batter}
              </small>
            </div>
            <b>
              {b.score.runs}/{b.score.wickets}
            </b>
          </article>
        ))}
        {!visible.length && (
          <p className="message">
            No {filter.toLowerCase()} in this match yet.
          </p>
        )}
      </div>
    </>
  );
}
function Centre({ balls, teams,chat }: { balls: Ball[]; teams: string[];chat:React.ReactNode }) {
  const [tab, setTab] = useState('Ball by ball');
  const b = balls.at(-1)!;
  const inning = balls.filter((x) => x.innings === b.innings);
  const overs = Array.from({ length: 5 }, (_, i) =>
    inning.filter((x) => x.over === i + 1),
  );
  const s = b.score;
  const players = batters(inning);
  const peak = Math.max(6, ...overs.map((o) => o.at(-1)?.score.overRuns ?? 0));
  return (
    <div className="columns">
      <section className="panel timeline">
        <nav aria-label="Match view">
          {['Ball by ball', 'Scorecard', 'Overs','Chat'].map((t) => (
            <button aria-pressed={t === tab} key={t} onClick={() => setTab(t)}>
              {t}
            </button>
          ))}
        </nav>
        {tab==='Chat'?chat:tab === 'Ball by ball' ? (
          <Feed balls={balls} />
        ) : tab === 'Scorecard' ? (
          teams.map(
            (team, i) =>
              i < b.innings && (
                <Scorecard
                  team={team}
                  key={team}
                  balls={balls.filter((d) => d.innings === i + 1)}
                />
              ),
          )
        ) : (
          teams.map(
            (team, i) =>
              i < b.innings && (
                <section key={team} className="sheet">
                  <h3>{team}</h3>
                  {[5, 4, 3, 2, 1].map((o) => {
                    const group = balls.filter(
                      (x) => x.innings === i + 1 && x.over === o,
                    );
                    return (
                      group.length > 0 && (
                        <div key={o} className="overline">
                          <b>Ov {o}</b>
                          <Over balls={group} />
                          <small>{group.at(-1)!.score.overRuns} runs</small>
                        </div>
                      )
                    );
                  })}
                </section>
              ),
          )
        )}
      </section>
      <aside>
        <section className="panel detail">
          <h2>
            <Target />
            {s.finished ? 'Innings complete' : 'At the crease'}
          </h2>
          <div className="pair">
            {players
              .filter((p) => p.id === s.striker || p.id === s.nonStriker)
              .map((p) => (
                <div key={p.id}>
                  <small>
                    Batter #{p.id}
                    {!s.finished && p.id === s.striker ? ' ✦' : ''}
                  </small>
                  <strong>
                    {p.runs} <small>({p.count})</small>
                  </strong>
                </div>
              ))}
          </div>
          <p>
            {s.finished
              ? 'Last bowler'
              : s.deliveryInOver
                ? 'Bowling'
                : 'Last over'}{' '}
            <b>{b.bowler}</b>
          </p>
          <small>Batting figures show runs (legal balls).</small>
        </section>
        <section className="panel detail">
          <h2>
            <ChartColumn />
            Runs per over
          </h2>
          <div className="bars">
            {overs.map((o, i) => {
              const runs = o.at(-1)?.score.overRuns;
              return (
                <div key={i}>
                  <b>{runs ?? '·'}</b>
                  <i
                    style={{
                      height:
                        runs === undefined
                          ? 2
                          : Math.max(4, (runs * 78) / peak),
                    }}
                    className={
                      runs === undefined
                        ? 'future'
                        : i + 1 === b.over
                          ? 'now'
                          : ''
                    }
                  />
                  <small>{i + 1}</small>
                </div>
              );
            })}
          </div>
          <p>
            Innings {b.innings}
            <b>{teams[b.innings - 1]}</b>
          </p>
        </section>
      </aside>
    </div>
  );
}
export function App() {
  const { data, status, board, retry,messages,chatStatus,addMessage } = useLive();
  const [session, setSession] = useState<Session>();
  const trigger = useRef<HTMLButtonElement>(null);
  const [dark, setDark] = useState(
    () => localStorage.getItem('kb-theme') === 'dark',
  );
  const [announce, setAnnounce] = useState(true);
  const b = data?.balls.at(-1);
  const s = b?.score;
  const teams = data?.teams ?? [];
  const over =
    data?.balls.filter((x) => x.innings === b?.innings && x.over === b?.over) ??
    [];
  return (
    <div className={'app' + (dark ? ' dark' : '')}>
      <header>
        <div className="container top">
          <a href="#root" aria-label="Krikbuzz home">
            <img width="36" height="36" src="/krik.svg" alt="" />
            Krikbuzz<span>Live</span>
          </a>
          <button
            className="icon"
            aria-label={
              announce
                ? 'Mute screen reader score updates'
                : 'Enable screen reader score updates'
            }
            title="Screen reader updates"
            onClick={() => setAnnounce(!announce)}
          >
            {announce ? <Volume2 /> : <VolumeX />}
          </button>
          <button
            className="icon"
            aria-label={dark ? 'Light theme' : 'Dark theme'}
            onClick={() => {
              localStorage.setItem('kb-theme', dark ? 'light' : 'dark');
              setDark(!dark);
            }}
          >
            {dark ? <Sun /> : <Moon />}
          </button>
          {status !== 'Offline' && <Account
            session={session}
            setSession={setSession}
            trigger={trigger}
          />}
        </div>
      </header>
      <main className="container">
        <div className="heading">
          <h1>Match centre</h1>
          {status !== 'Offline' && <Ask/>}
          <span role="status" className={status === 'Live' ? 'online' : ''}>
            <Radio size={16} />
            {status}
          </span>
        </div>
        {!['Connecting', 'Live', 'Catching up'].includes(status) && (
          <div className="notice">
            {b
              ? 'Last ball · ' + new Date(b.createdAtMs).toLocaleString()
              : 'Waiting for a connection.'}
            <button onClick={retry}>
              <RefreshCw size={15} /> Retry
            </button>
          </div>
        )}
        <div
          aria-live={announce ? 'polite' : 'off'}
          className="sr"
          aria-atomic="true"
        >
          {s &&
            b &&
            teams[b.innings - 1] +
              ' ' +
              s.runs +
              ' for ' +
              s.wickets +
              ' after ' +
              s.overs +
              ' overs. ' +
              summarize(b)}
        </div>
        {b && s && data ? (
          <>
            <section className="hero" aria-label={status === 'Live' ? 'Live score' : 'Last received score'} data-seq={b.seq}>
              <div className="sky">
                <Flight />
                <div className="score">
                  <div className="eyebrow">
                    T5 · MATCH {b.cycle} <span /> INNINGS {b.innings}
                  </div>
                  <div className="teams">
                    <strong>{teams[b.innings - 1]}</strong>{' '}
                    <small>vs {teams[2 - b.innings]}</small>
                  </div>
                  <div className="digits">
                    <b key={s.runs + '-' + s.wickets}>
                      {s.runs}
                      <span>/{s.wickets}</span>
                    </b>
                    <div>
                      {s.overs} <small>/ 5 ov</small>
                      <small>
                        RR {s.legalBalls ? s.runRate.toFixed(2) : '–'}
                      </small>
                    </div>
                  </div>
                  <div className="equation">
                    <Activity size={18} />
                    {s.result ??
                      (s.finished
                        ? 'Innings break · Target ' + (s.runs + 1)
                        : s.target
                          ? 'Need ' +
                            (s.target - s.runs) +
                            ' off ' +
                            (30 - s.legalBalls) +
                            (30 - s.legalBalls === 1 ? ' ball' : ' balls') +
                            ' · Target ' +
                            s.target
                          : 30 -
                            s.legalBalls +
                            (30 - s.legalBalls === 1
                              ? ' ball left'
                              : ' balls left') +
                            ' · ' +
                            s.extras +
                            (s.extras === 1 ? ' extra' : ' extras'))}
                  </div>
                </div>
              </div>
              <div className="strip">
                <strong>Over {b.over}</strong>
                <Over balls={over} />
                <b>
                  {s.overRuns} {s.overRuns === 1 ? 'run' : 'runs'}
                  {s.freeHit && !s.finished ? ' · Free hit' : ''}
                </b>
              </div>
              <FloatingScore balls={data.balls} status={status} team={teams[b.innings - 1]} />
              {status==='Live'&&<Alerts session={session} signIn={()=>trigger.current?.click()}/>}
            </section>
            <Recap ball={b} live={status === "Live"} />
            <Predictions
              key={session?.user.id ?? 'guest'}
              session={session}
              ball={b}
              board={board}
              live={status === 'Live'}
              signIn={() => trigger.current?.click()}
              expire={() => setSession(undefined)}
            />
            <Centre teams={teams} balls={data.balls} chat={<Chat key={session?.user.id??'guest'} messages={messages} status={chatStatus} addMessage={addMessage} live={status==='Live'} session={session} signIn={()=>trigger.current?.click()} expire={()=>setSession(undefined)}/>} />
          </>
        ) : (
          <div className="panel waiting">
            {status === 'Live'
              ? 'Waiting for the first delivery…'
              : status === 'Connecting'
                ? 'Loading match…'
                : 'Waiting for match data…'}
          </div>
        )}
      </main>
    </div>
  );
}
