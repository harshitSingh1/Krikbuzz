import { generateLine } from '../dist/commentary.js';
const result = await generateLine({
  batter_id: 'Delhi Comets #1',
  bowler_id: 'Mumbai Tides #7',
  kind: 'legal',
  bat_runs: 4,
  extras: 0,
  wicket: false,
});
console.log('PASS', result.model, result.line);
