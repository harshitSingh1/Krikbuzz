import { useEffect, useState } from 'react';
import { Bell, BellOff } from 'lucide-react';
import type { Session } from './Account';
const storage = 'krikbuzz:push:expires';
export function Alerts({
  session,
  signIn,
}: {
  session?: Session;
  signIn: () => void;
}) {
  const [key, setKey] = useState('');
  const [until, setUntil] = useState(0);
  const [busy, setBusy] = useState(false);
  const [note, setNote] = useState('');
  useEffect(() => {
    if (
      !window.isSecureContext ||
      !('serviceWorker' in navigator) ||
      !('PushManager' in window) ||
      !('Notification' in window)
    )
      return;
    void fetch('/api/push/key')
      .then((r) => r.json())
      .then(async (data) => {
        if (!data.publicKey) return;
        const registration = await navigator.serviceWorker.ready;
        setKey(data.publicKey);
        const sub = await registration.pushManager.getSubscription();
        const end = Number(localStorage.getItem(storage));
        if (sub && end > Date.now()) setUntil(end);
      })
      .catch(() => {});
  }, []);
  useEffect(() => {
    if (!until) return;
    const timer = setTimeout(
      () => setUntil(0),
      Math.max(0, until - Date.now()),
    );
    return () => clearTimeout(timer);
  }, [until]);
  if (!key) return null;
  async function change() {
    if (!until && !session) {
      signIn();
      return;
    }
    setBusy(true);
    setNote('');
    try {
      if (!until && (await Notification.requestPermission()) !== 'granted') {
        setNote('Allow notifications in site settings to get alerts.');
        return;
      }
      const registration = await navigator.serviceWorker.ready;
      const manager = registration.pushManager;
      const existing = await manager.getSubscription();
      if (until) {
        if (existing) {
          const body = JSON.stringify(existing);
          await existing.unsubscribe();
          await fetch('/api/push/unsubscribe', {
            method: 'POST',
            headers: { 'Content-Type': 'application/json' },
            body,
            signal: AbortSignal.timeout(5000),
          }).catch(() => {});
        }
        setUntil(0);
        localStorage.removeItem(storage);
        return;
      }
      const sub =
        existing ??
        (await manager.subscribe({
          userVisibleOnly: true,
          applicationServerKey: key,
        }));
      try {
        const r = await fetch('/api/push/subscribe', {
          method: 'POST',
          headers: {
            'Content-Type': 'application/json',
            Authorization: 'Bearer ' + session!.token,
          },
          body: JSON.stringify(sub),
          signal: AbortSignal.timeout(7000),
        });
        if (!r.ok) throw Error();
        const expires = Date.parse((await r.json()).expiresAt);
        localStorage.setItem(storage, String(expires));
        setUntil(expires);
      } catch (e) {
        if (!existing) await sub.unsubscribe();
        throw e;
      }
    } catch {
      setNote(
        'Could not change alerts. Check browser permissions and sign-in.',
      );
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
            ? 'On this device until ' + new Date(until).toLocaleTimeString()
            : '')}
      </small>
    </div>
  );
}
