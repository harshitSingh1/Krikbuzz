import { useEffect, useState } from 'react';
import { Sparkles } from 'lucide-react';
import type { Ball } from './live';

type Summary = {
  cycle: number;
  innings: number;
  highlights: string[];
  cacheHit: boolean;
};
export function Recap({ ball, live }: { ball: Ball; live: boolean }) {
  const [items, setItems] = useState<Summary[]>([]);
  const {
    cycle,
    innings,
    score: { finished },
  } = ball;
  useEffect(() => {
    if (!live) return;
    const controller = new AbortController();
    let timer = 0;
    const expected = 2 * (cycle - 1) + innings - (finished ? 0 : 1);
    async function read() {
      try {
        const response = await fetch('/api/matches/demo/summaries', {
          signal: AbortSignal.any([
            controller.signal,
            AbortSignal.timeout(6000),
          ]),
        });
        if (!response.ok) throw Error();
        const { summaries } = (await response.json()) as {
          summaries: Summary[];
        };
        if (controller.signal.aborted) return;
        setItems(summaries);
        const latest = summaries[0];
        if (
          !expected ||
          (latest && 2 * (latest.cycle - 1) + latest.innings >= expected)
        )
          return;
      } catch {
        /* Live scores remain usable while the recap is delayed. */
      }
      if (!controller.signal.aborted) timer = window.setTimeout(read, 8000);
    }
    void read();
    return () => {
      controller.abort();
      clearTimeout(timer);
    };
  }, [cycle, innings, finished, live]);
  if (!items.length) return null;
  return (
    <section className="panel recap" aria-label="Innings highlights">
      {items.map((item) => (
        <details key={item.cycle + '-' + item.innings}>
          <summary>
            <Sparkles size={16} aria-hidden="true" /> AI recap · Match{' '}
            {item.cycle} · Innings {item.innings}
          </summary>
          <ol>
            {item.highlights.map((text, i) => (
              <li key={i}>{text}</li>
            ))}
          </ol>
          <small>
            {item.cacheHit ? 'Reused AI selection' : 'AI selection'} · Figures
            from the scorecard
          </small>
        </details>
      ))}
    </section>
  );
}
