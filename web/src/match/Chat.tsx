import { useEffect, useRef, useState, type FormEvent } from 'react';
import { Send } from 'lucide-react';
import type { Session } from './Account';
import type { ChatMessage } from './live';
import './chat.css';

type Props = {
  session?: Session;
  messages: ChatMessage[];
  live: boolean;
  status: string;
  signIn: () => void;
  expire: () => void;
  addMessage: (m: ChatMessage) => void;
};
export function Chat({
  session,
  messages,
  live,
  status,
  signIn,
  expire,
  addMessage,
}: Props) {
  const [draft, setDraft] = useState('');
  const [error, setError] = useState('');
  const [busy, setBusy] = useState(false);
  const [wait, setWait] = useState(0);
  const list = useRef<HTMLDivElement>(null);
  const follow = useRef(true);
  const active = useRef(true);
  useEffect(() => {
    active.current = true;
    return () => {
      active.current = false;
    };
  }, []);
  useEffect(() => {
    if (list.current && follow.current)
      list.current.scrollTop = list.current.scrollHeight;
  }, [messages]);
  useEffect(() => {
    if (wait <= 0) return;
    const t = setTimeout(() => setWait(wait - 1), 1000);
    return () => clearTimeout(t);
  }, [wait]);
  async function send(event: FormEvent) {
    event.preventDefault();
    if (!session || busy || !live || wait || !draft.trim()) return;
    setBusy(true);
    setError('');
    try {
      const res = await fetch('/api/matches/demo/chat', {
        method: 'POST',
        headers: {
          Authorization: 'Bearer ' + session.token,
          'Content-Type': 'application/json',
        },
        body: JSON.stringify({ text: draft.trim() }),
        signal: AbortSignal.timeout(10000),
      });
      if (!active.current) return;
      if (res.status === 401) {
        expire();
        return;
      }
      if (res.status === 429) {
        setWait(Number(res.headers.get('Retry-After')) || 10);
        return;
      }
      if (res.status === 422) {
        setError('Message blocked. Please keep it respectful.');
        return;
      }
      if (res.status === 503) {
        setError('Moderation unavailable. Your message was not posted.');
        return;
      }
      if (!res.ok) throw Error();
      const { message } = await res.json();
      follow.current = true;
      addMessage(message);
      setDraft('');
    } catch {
      setError('Could not confirm delivery. Check chat before retrying.');
    } finally {
      setBusy(false);
    }
  }
  return (
    <section className="fanChat" aria-label="Fan chat">
      <div
        ref={list}
        tabIndex={0}
        role="log"
        aria-label="Recent fan messages"
        className="chatList"
        onScroll={(e) => {
          const box = e.currentTarget;
          follow.current =
            box.scrollHeight - box.scrollTop - box.clientHeight < 40;
        }}
      >
        {status && <p>{status}</p>}
        {!status && !messages.length && (
          <p>Start the conversation about this match.</p>
        )}
        {messages.map((m) => (
          <article key={m.id}>
            <strong>
              <bdi>{m.name}</bdi>
              {m.userId === session?.user.id ? ' (you)' : ''}
            </strong>
            <time dateTime={m.createdAt}>
              {new Date(m.createdAt).toLocaleTimeString([], {
                hour: '2-digit',
                minute: '2-digit',
              })}
            </time>
            <p dir="auto">{m.text}</p>
          </article>
        ))}
      </div>
      {session ? (
        <form onSubmit={send}>
          <div>
            <input
              aria-label="Chat message"
              type="text"
              placeholder="Share your take…"
              value={draft}
              readOnly={busy}
              onChange={(e) => {
                setDraft(e.target.value);
                setError('');
              }}
              maxLength={280}
            />
            <button
              className="primary"
              aria-label="Send message"
              disabled={busy || !live || wait > 0 || !draft.trim()}
            >
              <Send size={18} />
            </button>
          </div>
          <small role="status">
            {!live
              ? 'Waiting for connection…'
              : busy
                ? 'Checking message…'
                : wait
                  ? 'Try again in ' + wait + 's'
                  : error ||
                    'AI moderated · 5 messages per 10s · ' +
                      draft.length +
                      '/280'}
          </small>
        </form>
      ) : (
        <button className="primary" disabled={!live} onClick={signIn}>
          Sign in to chat
        </button>
      )}
    </section>
  );
}
