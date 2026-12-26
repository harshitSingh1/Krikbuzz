import { createRoot } from 'react-dom/client';
import { App } from './App';
createRoot(document.getElementById('root')!).render(<App />);

if (import.meta.env.PROD && window.isSecureContext && 'serviceWorker' in navigator) {
  // Keep the tab indicator independent of the scoreboard's connection state.
  const normalTitle = document.title;
  navigator.serviceWorker.addEventListener('message', (event) => {
    if (event.origin !== location.origin || event.data?.type !== 'krik-push') return;
    if (document.hidden || !document.hasFocus()) {
      document.title = event.data.testId ? '🔔 Test alert | Krikbuzz' : '🔴 Wicket! | Krikbuzz';
    }
  });
  function restoreTitle() {
    if (!document.hidden && document.hasFocus()) document.title = normalTitle;
  }
  window.addEventListener('focus', restoreTitle);
  document.addEventListener('visibilitychange', restoreTitle);
  void navigator.serviceWorker.register('/sw.js', { updateViaCache: 'none' })
    .catch(() => console.warn('Offline launch unavailable.'));
}
