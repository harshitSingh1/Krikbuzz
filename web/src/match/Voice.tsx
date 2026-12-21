import { useEffect, useRef, useState } from 'react';
import { Mic, Square } from 'lucide-react';
type Recognition = {
  lang: string;
  onresult: (e: {
    results: ArrayLike<ArrayLike<{ transcript: string }>>;
  }) => void;
  onend: () => void;
  onerror: (e: { error: string }) => void;
  start: () => void;
  abort: () => void;
};
type Engine = new () => Recognition;
const browser = window as Window & {
  SpeechRecognition?: Engine;
  webkitSpeechRecognition?: Engine;
};
const Engine = browser.SpeechRecognition ?? browser.webkitSpeechRecognition;

export function Voice({
  onText,
  disabled,
}: {
  onText: (text: string) => void;
  disabled: boolean;
}) {
  const current = useRef<Recognition | null>(null);
  const [listening, setListening] = useState(false);
  const [hint, setHint] = useState('');
  useEffect(
    () => () => {
      const old = current.current;
      current.current = null;
      old?.abort();
    },
    [],
  );
  if (!Engine)
    return (
      <small>Voice input unavailable here. Type your question below.</small>
    );
  function toggle() {
    if (current.current) {
      const old = current.current;
      current.current = null;
      old.abort();
      setListening(false);
      setHint('');
      return;
    }
    if (!Engine) return;
    try {
      const mic = new Engine();
      mic.lang = 'en-IN';
      current.current = mic;
      mic.onresult = (e) => {
        if (current.current !== mic) return;
        const text = e.results[0]?.[0]?.transcript.trim();
        if (text) {
          onText(text.slice(0, 240));
          setHint('Review the question, then press Ask.');
        }
      };
      mic.onerror = (e) => {
        if (current.current !== mic) return;
        setHint(
          e.error === 'not-allowed'
            ? 'Microphone permission denied. Type below.'
            : 'No speech captured. Try again or type below.',
        );
        setListening(false);
        current.current = null;
      };
      mic.onend = () => {
        if (current.current === mic) {
          setListening(false);
          current.current = null;
        }
      };
      setHint('');
      setListening(true);
      mic.start();
    } catch {
      current.current = null;
      setListening(false);
      setHint('Voice input unavailable. Type below.');
    }
  }
  return (
    <div className="voice">
      <button
        type="button"
        disabled={disabled}
        onClick={toggle}
        aria-pressed={listening}
      >
        {listening ? <Square size={15} /> : <Mic size={16} />}
        {listening ? 'Listening… Cancel' : 'Use microphone'}
      </button>
      <small role="status">
        {hint || 'Your browser may process speech online.'}
      </small>
    </div>
  );
}
