import { useRef, useState, type FormEvent } from 'react';
import { UserRound, X, LogOut } from 'lucide-react';

export type Session = {
  token: string;
  user: { id: string; name: string; email: string; role: string };
};
export function Account({
  session,
  setSession,
  trigger,
}: {
  session?: Session;
  setSession: (s?: Session) => void;
  trigger: React.RefObject<HTMLButtonElement | null>;
}) {
  const dialog = useRef<HTMLDialogElement>(null);

  const [join, setJoin] = useState(false);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState('');
  async function submit(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    if (busy) return;
    setBusy(true);
    setError('');
    const form = event.currentTarget;
    const body = Object.fromEntries(new FormData(form));
    const action = session ? 'logout' : join ? 'signup' : 'login';
    try {
      const res = await fetch('/api/auth/' + action, {
        method: 'POST',
        signal: AbortSignal.timeout(10000),
        headers: {
          'Content-Type': 'application/json',
          ...(session ? { Authorization: 'Bearer ' + session.token } : {}),
        },
        body: JSON.stringify(body),
      });
      if (!res.ok) {
        setError(
          res.status === 409
            ? 'That email is registered. Sign in instead.'
            : res.status === 429
              ? 'Too many attempts. Try again in a minute.'
              : res.status === 401
                ? 'Check your email and password.'
                : res.status === 400
                  ? 'Check your details and try again.'
                  : 'Account service unavailable. Try again.',
        );
        return;
      }
      setSession(session ? undefined : await res.json());
      form.reset();
      dialog.current?.close();
    } catch {
      setError('Connection failed. Please try again.');
    } finally {
      setBusy(false);
    }
  }
  return (
    <>
      <button
        className="primary account"
        ref={trigger}
        onClick={() => {
          setJoin(false);
          setError('');
          dialog.current?.showModal();
        }}
      >
        <UserRound size={17} />
        <span>{session?.user.name || 'Sign in'}</span>
      </button>
      <dialog
        ref={dialog}
        aria-labelledby="account-title"
        onCancel={(e) => {
          if (busy) e.preventDefault();
        }}
        onClose={() => dialog.current?.querySelector('form')?.reset()}
      >
        <button
          aria-label="Close account"
          className="icon close"
          disabled={busy}
          onClick={() => dialog.current?.close()}
        >
          <X />
        </button>
        <h2 id="account-title">
          {session ? 'Your account' : join ? 'Create account' : 'Sign in'}
        </h2>
        <form onSubmit={submit}>
          {session ? (
            <p>
              {session.user.name}
              <br />
              {session.user.email}
              <br />
              {session.user.role}
            </p>
          ) : (
            <>
              {join && (
                <label>
                  Name
                  <input
                    name="name"
                    autoComplete="name"
                    required
                    maxLength={64}
                  />
                </label>
              )}
              <label>
                Email
                <input
                  name="email"
                  type="email"
                  autoComplete="email"
                  required
                  maxLength={254}
                />
              </label>
              <label>
                Password
                <input
                  name="password"
                  type="password"
                  autoComplete={join ? 'new-password' : 'current-password'}
                  minLength={8}
                  maxLength={128}
                  required
                />
              </label>
              <small>
                {join ? 'Use 8 to 128 characters. ' : ''}Refreshing this tab
                signs you out.
              </small>
            </>
          )}
          {error && <p role="alert">{error}</p>}
          <button className="primary" disabled={busy}>
            {session && <LogOut size={16} />}
            {busy
              ? 'Please wait…'
              : session
                ? 'Sign out'
                : join
                  ? 'Create account'
                  : 'Sign in'}
          </button>
        </form>
        {!session && (
          <button
            className="switch"
            disabled={busy}
            onClick={() => {
              setError('');
              setJoin(!join);
            }}
          >
            {join ? 'Already registered? Sign in' : 'New here? Create account'}
          </button>
        )}
      </dialog>
    </>
  );
}
