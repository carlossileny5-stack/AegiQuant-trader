import { createRoot } from 'react-dom/client';
import App from './App.tsx';
import { ErrorBoundary, trySingleAutoReload } from './components/ErrorBoundary';
import './index.css';

// Recover automatically once if a deployed update replaced a cached JS chunk
window.addEventListener('vite:preloadError', (event) => {
  event.preventDefault();
  trySingleAutoReload();
});

if ('serviceWorker' in navigator) {
  if (import.meta.env.DEV) {
    navigator.serviceWorker
      .getRegistrations()
      .then((regs) => {
        regs.forEach((reg) => {
          void reg.unregister();
        });
      })
      .catch(() => {});
  } else {
    let refreshing = false;
    navigator.serviceWorker.addEventListener('controllerchange', () => {
      if (refreshing) return;
      refreshing = true;
      window.location.reload();
    });

    const checkForUpdates = () => {
      navigator.serviceWorker
        .getRegistrations()
        .then((regs) => {
          regs.forEach((reg) => {
            void reg.update().catch(() => {});
          });
        })
        .catch(() => {});
    };

    window.addEventListener('online', checkForUpdates);
    document.addEventListener('visibilitychange', () => {
      if (document.visibilityState === 'visible') {
        checkForUpdates();
      }
    });
    window.setInterval(checkForUpdates, 15 * 60 * 1000);
  }
}

createRoot(document.getElementById('root')!).render(
  <ErrorBoundary>
    <App />
  </ErrorBoundary>
);
