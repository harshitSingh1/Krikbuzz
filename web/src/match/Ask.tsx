import { Voice } from './Voice';
import { useEffect, useRef, useState } from 'react';
import { Sparkles, X } from 'lucide-react';
import './ask.css';

type Result = { answer: string; cycle: number; asOfSeq: number };
const suggestions = [
  'Who is the top scorer?',
  'How many sixes?',
  'What is the run rate?',
  'Who hit the last six?',
  'How many balls are left?',
];

export function Ask() {
  const [open, setOpen] = useState(false);
  const stopVoice = () => window.speechSynthesis?.cancel();
  useEffect(() => () => window.speechSynthesis?.cancel(), []);
  const dialog = useRef<HTMLDialogElement>(null);
  const [question, setQuestion] = useState('');
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState('');
  const [result, setResult] = useState<Result>();
  const [asked, setAsked] = useState('');
  async function ask(text: string) {
    if (!text.trim() || busy) return;
    stopVoice();
    setBusy(true);
    setError('');
    setResult(undefined);
    setAsked(text);
    setQuestion(text);
    try {
      const res = await fetch('/api/matches/demo/ask', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ question: text.trim() }),
        signal: AbortSignal.timeout(9500),
      });
      if (res.status === 429) {
        setError('Too many questions. Please try again in a minute.');
        return;
      }
      if (!res.ok) throw Error();
      setResult(await res.json());
    } catch {
      setError('Could not reach the match. Please try again.');
    } finally {
      setBusy(false);
    }
  }
  return (
    <>
      <button
        className="askOpen"
        onClick={() => {
          setOpen(true);
          dialog.current?.showModal();
        }}
      >
        <Sparkles size={16} />
        Ask the match
      </button>
      <dialog
        onClose={() => {
          setOpen(false);
          stopVoice();
        }}
        className="askBox"
        ref={dialog}
        aria-labelledby="ask-title"
      >
        <button
          className="icon close"
          aria-label="Close questions"
          onClick={() => dialog.current?.close()}
        >
          <X />
        </button>
        <h2 id="ask-title">Ask the match</h2>
        <p>Ask about recorded play in this match.</p>
        <div className="suggestions">
          {suggestions.map((q) => (
            <button key={q} disabled={busy} onClick={() => ask(q)}>
              {q}
            </button>
          ))}
        </div>
        {open && !busy && <Voice onText={setQuestion} disabled={busy} />}
        <form
          onSubmit={(e) => {
            e.preventDefault();
            void ask(question);
          }}
        >
          <label>
            Question
            <input
              value={question}
              onChange={(e) => setQuestion(e.target.value)}
              readOnly={busy}
              maxLength={240}
              required
              placeholder="What happened last ball?"
            />
          </label>
          <small>
            Questions may be sent to Gemini. Leave out personal information.
          </small>
          <button className="primary" disabled={!question.trim() || busy}>
            {busy ? 'Checking deliveries…' : 'Ask'}
          </button>
        </form>
        <div aria-live="polite">
          {error && <p>{error}</p>}
          {result && (
            <article>
              <small>{asked}</small>
              <p>{result.answer}</p>
              <small>
                Match {result.cycle} · Through delivery #{result.asOfSeq}
              </small>
              {'speechSynthesis' in window && (
                <button
                  type="button"
                  onClick={() => {
                    stopVoice();
                    const speech = new SpeechSynthesisUtterance(result.answer);
                    speech.lang = 'en-IN';
                    window.speechSynthesis.speak(speech);
                  }}
                >
                  Read answer aloud
                </button>
              )}
            </article>
          )}
        </div>
      </dialog>
    </>
  );
}
