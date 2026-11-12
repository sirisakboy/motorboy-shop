import React from 'react';
import ReactDOM from 'react-dom/client';
import App from './App';
import './index.css';
import './turbo.css';
import { applyEffectiveTheme, getThemeMode } from './lib/themeMode';
import { ToastProvider } from './contexts/ToastContext';

// Catch and suppress benign Vite/HMR WebSocket rejection errors behind sandbox proxy
if (typeof window !== 'undefined') {
  window.addEventListener('unhandledrejection', (event) => {
    const reason = event?.reason;
    const msg = typeof reason === 'string' ? reason : reason?.message || '';
    if (
      msg.includes('WebSocket') ||
      msg.includes('websocket') ||
      msg.includes('WebSocket closed without opened')
    ) {
      event.preventDefault();
      event.stopPropagation();
      console.warn('[Vite HMR/Network Warning Suppressed]:', msg);
    }
  });
}

// หน้ารวมทุกสถานะของมาสคอต (UI ล้วน ไม่ต่อ backend): เปิดด้วย /?mascot-demo
const isMascotDemo = typeof window !== 'undefined' && new URLSearchParams(window.location.search).has('mascot-demo');
const MascotDemo = React.lazy(() => import('./components/mascot/mascot.demo'));

applyEffectiveTheme(getThemeMode());

const rootElement = document.getElementById('root');
if (rootElement) {
  ReactDOM.createRoot(rootElement).render(
    <React.StrictMode>
      {isMascotDemo ? (
        <React.Suspense fallback={null}>
          <MascotDemo />
        </React.Suspense>
      ) : (
        <ToastProvider>
          <App />
        </ToastProvider>
      )}
    </React.StrictMode>
  );
}
