import {it,expect} from 'vitest';
import {advance,opening,type Outcome,type State} from '../server/cricket.js';
const start=():State=>({cycle:1,innings:1,score:opening()});
function play(...events:Outcome[]) {
  return events.reduce<State>((s,e)=>advance(s,e),start());
}
it('counts eight deliveries as six legal balls and nine runs',()=>{
  expect(play('Wd',1,0,4,'Nb',0,'W',2).score).toMatchObject({
    runs:9,extras:2,wickets:1,overs:'1.0',runRate:9,legalBalls:6
  });
});
it('uses legal deliveries for the denominator',()=>{
  expect(play(6,4,3,0,0,0,0,0).score).toMatchObject({overs:'1.2',runRate:9.75});
});
it('carries free hits through wides and suppresses bowled',()=>{
  expect(play('Nb','Wd','W','W').score.wickets).toBe(1);
});
it('rotates twice on a final single and never ends an over on the next wide',()=>{
  const b=advance(play(0,0,0,0,0,1),'Wd');
  expect(b).toMatchObject({over:2,deliveryInOver:1,overEnded:false,score:{striker:1,overRuns:1}});
});
it('ends the chase on an extra and immediately loops',()=>{
  const first=play(...Array(30).fill(0));
  const last=advance(first,'Wd');
  expect(last.score).toMatchObject({target:1,finished:true,legalBalls:0});
  expect(advance(last,4)).toMatchObject({cycle:2,innings:1,score:{runs:4,target:null}});
});
it('ends at ten wickets and can tie',()=>{
  const allOut=play(...Array(20).fill('W'));
  expect(allOut.score).toMatchObject({wickets:10,result:'Tie'});
});
