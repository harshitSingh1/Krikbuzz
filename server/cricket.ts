export const teams = ['Delhi Comets', 'Mumbai Tides'];
export type Outcome = 0 | 1 | 2 | 3 | 4 | 6 | 'W' | 'Wd' | 'Nb';
const bag: Outcome[] = [0,0,0,0,1,1,1,1,1,2,2,3,4,4,6,'W','Wd','Nb'];
export function randomDelivery(): Outcome {
  return bag[Math.floor(Math.random() * bag.length)];
}

export function opening(target: number | null = null) {
  return {
    runs: 0, wickets: 0, legalBalls: 0, extras: 0, overs: '0.0', runRate: 0,
    striker: 1, nonStriker: 2, freeHit: false, deliveryInOver: 0,
    overRuns: 0, target, finished: false, result: null as string | null
  };
}
type Score = ReturnType<typeof opening>;
export type State = {cycle:number; innings:number; score:Score};

export function advance(previous:State, outcome:Outcome) {
  let {cycle, innings} = previous;
  let s = {...previous.score};
  // The closing frame remains visible until the next tick.
  if (s.finished) {
    if (innings === 1) {
      innings = 2;
      s = opening(s.runs + 1);
    } else {
      cycle++;
      innings = 1;
      s = opening();
    }
  }
  const over = Math.floor(s.legalBalls/6) + 1;
  const battingTeam = teams[innings-1];
  const fieldingTeam = teams[2-innings];
  const batter = battingTeam + ' #' + s.striker;
  const bowler = fieldingTeam + ' #' + (over + 6);
  const kind = outcome === 'Wd' ? 'wide' : outcome === 'Nb' ? 'no_ball' : 'legal';
  const legal = kind === 'legal';
  const wicket = outcome === 'W' && !s.freeHit;
  const batRuns = typeof outcome === 'number' ? outcome : 0;
  const extras = legal ? 0 : 1;
  const runs = batRuns + extras;
  if (!s.deliveryInOver) s.overRuns = 0;
  const deliveryInOver = ++s.deliveryInOver;
  s.runs += runs;
  s.overRuns += runs;
  s.extras += extras;
  if (legal) s.legalBalls++;
  s.freeHit = !legal && (s.freeHit || kind === 'no_ball');
  if (wicket) s.wickets++;
  s.finished = s.wickets === 10 || s.legalBalls === 30 ||
    (s.target !== null && s.runs >= s.target);
  const overEnded = s.finished || (legal && s.legalBalls % 6 === 0);
  if (overEnded) s.deliveryInOver = 0;
  if (!s.finished) {
    if (wicket) s.striker = s.wickets + 2;
    if (batRuns % 2) [s.striker,s.nonStriker] = [s.nonStriker,s.striker];
    if (overEnded) [s.striker,s.nonStriker] = [s.nonStriker,s.striker];
  } else if (s.target !== null) {
    s.result = s.runs >= s.target ? battingTeam + ' won' :
      s.runs === s.target-1 ? 'Tie' : fieldingTeam + ' won';
  }
  s.overs = Math.floor(s.legalBalls/6) + '.' + (s.legalBalls%6);
  s.runRate = s.legalBalls ? Number((6*s.runs/s.legalBalls).toFixed(2)) : 0;
  return {cycle,innings,over,deliveryInOver,batter,bowler,kind,legal,batRuns,
    extras,runs,wicket,overEnded,score:s};
}
