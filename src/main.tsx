import React from 'react';
import ReactDOM from 'react-dom/client';
import App from './App';
import './index.css';
import './neo.css';
import { ToastProvider } from './contexts/ToastContext';
import { warmOfflinePoseCache } from './lib/aiPoseAssets';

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

// ลงทะเบียน service worker เฉพาะตอน build จริง (dev ไม่แคชกวน HMR)
// ทำให้เว็บติดตั้งเป็นแอปได้ (PWA) และออฟไลน์เปิดเปลือกแอปได้ — โค้ดใหม่ไหลถึงผู้ใช้ทุก deploy
if (import.meta.env.PROD && typeof navigator !== 'undefined' && 'serviceWorker' in navigator) {
  window.addEventListener('load', () => {
    navigator.serviceWorker.register('/sw.js')
      .then(() => {
        // แคชท่ามาสคอตของชั้นออฟไลน์ไว้ล่วงหน้า — ไม่งั้นตอนไม่มีเน็ตจริง (จังหวะที่ต้องใช้ท่านี้พอดี) รูปจะโหลดไม่ขึ้น
        void warmOfflinePoseCache();
      })
      .catch((err) => {
        console.warn('[PWA] ลงทะเบียน service worker ไม่สำเร็จ:', err);
      });
  });
}

// หน้ารวมทุกสถานะของมาสคอต (UI ล้วน ไม่ต่อ backend): เปิดด้วย /?mascot-demo
const isMascotDemo = typeof window !== 'undefined' && new URLSearchParams(window.location.search).has('mascot-demo');
const MascotDemo = React.lazy(() => import('./components/mascot/mascot.demo'));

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
