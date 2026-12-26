import { useEffect, useState } from 'react';
import { createPortal } from 'react-dom';
import { PictureInPicture2 } from 'lucide-react';
import { summarize, type Ball } from './live';

type Pip = { requestWindow: (size: {width:number; height:number}) => Promise<Window> };

export function FloatingScore({ balls, status, team }: {
  balls: Ball[]; status: string; team: string;
}) {
  const api = (window as Window & { documentPictureInPicture?: Pip }).documentPictureInPicture;
  const [panel, setPanel] = useState<Window>();
  const [error, setError] = useState('');
  useEffect(() => () => panel?.close(), [panel]);
  const ball = balls.at(-1);
  if (!api || !ball || window.top !== window) return null;
  const score = ball.score;
  const lastOut = balls.slice(-4).reverse().find(b =>
    b.wicket && b.innings === ball.innings && b.cycle === ball.cycle);
  const live = status === 'Live';
  const highlight = live && lastOut;
  async function toggle() {
    if (panel) {
      panel.close();
      setPanel(undefined);
      return;
    }
    try {
      const next = await api!.requestWindow({ width: 330, height: 168 });
      next.document.title = 'Krikbuzz Live';
      next.document.body.style.margin = '0';
      next.addEventListener('pagehide', () => setPanel(undefined), {once:true});
      setError('');
      setPanel(next);
    } catch {
      setError('Chrome could not open the floating score. Allow picture-in-picture and try again.');
    }
  }
  return <div className="alerts">
    <button type="button" onClick={toggle} aria-pressed={!!panel}>
      <PictureInPicture2 size={16} />{panel ? 'Close floating score' : 'Floating score'}
    </button>
    <small role="status">{error || 'Keep this tab open to follow wickets over other tabs.'}</small>
    {panel && createPortal(
      <main style={{background: highlight ? '#851438' : '#221749', color:'white',
        font:'15px/1.35 system-ui', boxSizing:'border-box', minHeight:'100vh', padding:'12px 16px'}}>
        <div style={{color:highlight ? '#fff0bd' : '#88f5d6', fontWeight:700}}>
          {highlight ? 'WICKET · ' + lastOut.score.overs + ' ov' : status} · Match {ball.cycle}
        </div>
        <div style={{marginTop:5}}>{team} · Innings {ball.innings}</div>
        <strong style={{fontSize:29}}>{score.runs}/{score.wickets}</strong> · {score.overs} ov
        <div role="status">{highlight ? lastOut.batter + ' is out' :
          live ? score.result ?? summarize(ball) : 'Last received score'}</div>
      </main>, panel.document.body)}
  </div>;
}
