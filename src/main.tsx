// ต้องมาก่อนทุก import: APK WebView เดิมและ MotorBoy Shine (Capacitor) ใช้ชั้นนี้ติดตั้ง
// ตัวรู้จำเสียง/บันทึกไฟล์/แชร์ทดแทน API ที่ WebView ไม่มี — ถ้ามาทีหลัง speechService จะสร้าง instance โดยไม่พบ SpeechRecognition
import './lib/androidShell';
import { isCapacitorAndroidApp } from './lib/androidShell';
// ฟอนต์ทุกตัวโฮสต์เองในโปรเจกต์ (ไม่ดึงจาก fonts.googleapis.com อีกแล้ว)
// เหตุผล: แอป Android (WebView) และตอนเน็ตร้านหลุด/ช้า ฟอนต์ CDN โหลดไม่ทัน/ไม่สำเร็จ
// ทำให้ภาษาไทยตกไปที่ฟอนต์ระบบที่ไม่มี glyph ไทย → ขึ้นเป็นกล่องสี่เหลี่ยมและคอลัมน์เพี้ยน
import '@fontsource-variable/noto-sans-thai/wght.css';
import '@fontsource-variable/inter/wght.css';
import '@fontsource-variable/jetbrains-mono/wght.css';
import '@fontsource-variable/orbitron/wght.css';
import '@fontsource/kanit/600.css';
import '@fontsource/kanit/700.css';
import '@fontsource/kanit/800.css';
import '@fontsource/rajdhani/600.css';
import '@fontsource/rajdhani/700.css';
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
if (import.meta.env.PROD && typeof navigator !== 'undefined') {
  window.addEventListener('load', () => {
    if (!isCapacitorAndroidApp() && 'serviceWorker' in navigator) {
      navigator.serviceWorker.register('/sw.js')
        .catch((err) => {
          console.warn('[PWA] ลงทะเบียน service worker ไม่สำเร็จ:', err);
        });
    }
    // แคชท่ามาสคอตของชั้นออฟไลน์ไว้ล่วงหน้า — ไม่งั้นตอนไม่มีเน็ตจริง (จังหวะที่ต้องใช้ท่านี้พอดี) รูปจะโหลดไม่ขึ้น
    // จงใจทำเสมอแม้ไม่มี service worker: WebView ของ Android ไม่มี SW แต่ HTTP cache ยังใช้ได้
    void warmOfflinePoseCache();
  });
}

// QA-only preview routes: they contain candidate art/demo state, so keep them out of production builds.
// Production always opens the real app, even if someone adds these query flags to a URL.
const isMascotWardrobe = import.meta.env.DEV && typeof window !== 'undefined'
  && new URLSearchParams(window.location.search).has('mascot-wardrobe');
const MascotWardrobeManager = React.lazy(() => import('./components/mascot/MascotWardrobeManager'));
const isMascotDemo = import.meta.env.DEV && typeof window !== 'undefined'
  && new URLSearchParams(window.location.search).has('mascot-demo');
const MascotDemo = React.lazy(() => import('./components/mascot/mascot.demo'));

const rootElement = document.getElementById('root');
if (rootElement) {
  ReactDOM.createRoot(rootElement).render(
    <React.StrictMode>
      {isMascotWardrobe ? (
        <React.Suspense fallback={null}>
          <MascotWardrobeManager />
        </React.Suspense>
      ) : isMascotDemo ? (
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
