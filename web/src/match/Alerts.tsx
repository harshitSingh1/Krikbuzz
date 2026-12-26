import { useEffect, useState } from 'react';
import { Bell, BellOff } from 'lucide-react';
import type { Session } from './Account';

export function Alerts({
  session,
  signIn,
}: {
  session?: Session;
  signIn: () => void;
}) {
  const [attempt, retry] = useState(0);
  const [checking, setChecking] = useState(true);
  const [key, setKey] = useState('');
  const [until, setUntil] = useState(0);
  const [busy, setBusy] = useState(false);
  const supported =
    window.isSecureContext &&
    'serviceWorker' in navigator &&
    'PushManager' in window &&
    'Notification' in window;
  const [note, setNote] = useState(
    supported
      ? ''
      : 'Wicket alerts need a browser with push support on HTTPS or localhost.',
  );
  useEffect(() => {
    if (!supported) return;
    let stopped = false;
    const timeout = window.setTimeout(
      () =>
        setNote(
          'Alerts are still loading. Close old match tabs and reopen this page.',
        ),
      8000,
    );
    async function check() {
      const r = await fetch('/api/push/key', {
        signal: AbortSignal.timeout(6000),
      });
      if (!r.ok) throw Error();
      const { publicKey } = await r.json();
      if (!publicKey) {
        if (!stopped)
          setNote('Wicket alerts are not configured on this server.');
        return;
      }
      const registration = await navigator.serviceWorker.ready;
      if (stopped) return;
      const sub = await registration.pushManager.getSubscription();
      if (stopped) return;
      setNote('');
      if (sub) {
        const response = await fetch('/api/push/status', {
          method: 'POST',
          headers: { 'Content-Type': 'application/json' },
          body: JSON.stringify(sub),
          signal: AbortSignal.timeout(6000),
        });
        if (!response.ok) throw Error();
        const { expiresAt } = await response.json();
        if (stopped) return;
        if (expiresAt && Date.parse(expiresAt) > Date.now())
          setUntil(Date.parse(expiresAt));
        else setNote('No active alerts. Tap to renew for 10 minutes.');
      }
      if (!stopped) setKey(publicKey);
    }
    void check()
      .catch(() => {
        if (!stopped)
          setNote('Could not check wicket alerts. Reload to retry.');
      })
      .finally(() => {
        clearTimeout(timeout);
        if (!stopped) setChecking(false);
      });
    return () => {
      stopped = true;
      clearTimeout(timeout);
    };
  }, [supported, attempt]);
  useEffect(() => {
    if (!until) return;
    const timer = setTimeout(
      () => {
        setUntil(0);

        setNote('Alerts expired. Tap again for another 10 minutes.');
      },
      Math.max(0, until - Date.now()),
    );
    return () => clearTimeout(timer);
  }, [until]);
  const [wicket, setWicket] = useState('');
  useEffect(() => {
    if (!supported || !until) return;
    let timer = 0;
    function receive(event: MessageEvent) {
      const message = event.data;
      if (event.origin !== location.origin || message?.type !== 'krik-push')
        return;
      if (Number.isSafeInteger(message.seq)) {
        if (message.displayed === false)
          setNote('Browser notification failed. Check site permissions.');
        setWicket(message.title + ' · ' + message.body);
        clearTimeout(timer);
        timer = window.setTimeout(() => setWicket(''), 10000);
      }
    }
    navigator.serviceWorker.addEventListener('message', receive);
    return () => {
      clearTimeout(timer);
      navigator.serviceWorker.removeEventListener('message', receive);
    };
  }, [supported, until]);
  if (!key)
    return (
      <div className="alerts">
        <button
          type="button"
          disabled={!supported || (checking && !note)}
          onClick={() => {
            setChecking(true);
            setNote('');
            retry((n) => n + 1);
          }}
        >
          <Bell size={16} />
          {!supported
            ? 'Wicket alerts unavailable'
            : note
              ? 'Retry wicket alerts'
              : 'Checking wicket alerts…'}
        </button>
        <small role="status">{note}</small>
      </div>
    );
  async function change() {
    setWicket('');
    if (!until && !session) {
      setNote('After signing in, tap Wicket alerts to enable notifications.');
      signIn();
      return;
    }
    setBusy(true);
    setNote('');
    let failure =
      'Could not reach the browser push service. Check notification permissions and try again.';
    try {
      if (!until && Notification.permission !== 'granted') {
        setNote('Choose Allow in your browser’s notification prompt.');
        const permission = await Notification.requestPermission();
        if (permission !== 'granted') {
          setNote(
            permission === 'denied'
              ? 'Allow notifications in site settings to get alerts.'
              : 'No decision yet. Check the notification icon beside the address bar, then tap again.',
          );
          return;
        }
        setNote('');
      }
      const registration = await navigator.serviceWorker.ready;
      const manager = registration.pushManager;
      const existing = await manager.getSubscription();
      if (until) {
        if (existing) {
          const body = JSON.stringify(existing);
          failure =
            'Could not disable this subscription. Check your browser settings.';
          await existing.unsubscribe();
          const removed = await fetch('/api/push/unsubscribe', {
            method: 'POST',
            headers: { 'Content-Type': 'application/json' },
            body,
            signal: AbortSignal.timeout(5000),
          }).catch(() => null);
          if (!removed?.ok)
            setNote(
              'Server removal unconfirmed. Registration expires automatically.',
            );
        }
        setUntil(0);

        return;
      }
      const sub =
        existing ??
        (await manager.subscribe({
          userVisibleOnly: true,
          applicationServerKey: key,
        }));
      try {
        failure =
          'Could not register this device with the match server. Try again.';
        const r = await fetch('/api/push/subscribe', {
          method: 'POST',
          headers: {
            'Content-Type': 'application/json',
            Authorization: 'Bearer ' + session!.token,
          },
          body: JSON.stringify(sub),
          signal: AbortSignal.timeout(7000),
        });
        if (!r.ok) {
          failure =
            r.status === 401
              ? 'Session expired. Sign in again.'
              : r.status === 400
                ? 'Unsupported device subscription. Try Chrome or Firefox.'
                : r.status === 429
                  ? 'Too many attempts. Retry in a minute.'
                  : 'Alert registration failed (HTTP ' + r.status + ').';
          throw Error();
        }
        const expires = Date.parse((await r.json()).expiresAt);
        if (!Number.isFinite(expires)) throw Error();
        setUntil(expires);
      } catch (e) {
        if (!existing) await sub.unsubscribe();
        throw e;
      }
    } catch {
      setNote(failure);
    } finally {
      setBusy(false);
    }
  }
  return (
    <div className="alerts">
      <button
        type="button"
        onClick={change}
        disabled={busy}
        aria-pressed={!!until}
      >
        {until ? <BellOff size={16} /> : <Bell size={16} />}
        {until
          ? 'Stop wicket alerts'
          : session
            ? 'Wicket alerts · 10 min'
            : 'Sign in for wicket alerts'}
      </button>
      <small role="status">
        {note ||
          (until
            ? 'Registered until ' + new Date(until).toLocaleTimeString()
            : '')}
      </small>
      {!!until && wicket && (
        <strong role="status" className="wicketAlert">
          {wicket}
        </strong>
      )}
    </div>
  );
}
