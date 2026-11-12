import { defineConfig } from 'vite';
import react from '@vitejs/plugin-react';
import tailwindcss from '@tailwindcss/vite';

// https://vitejs.dev/config/
export default defineConfig({
  plugins: [
    react(),
    tailwindcss(),
  ],
  build: {
    // โค้ดถูกแบ่งตาม React.lazy ใน App.tsx แล้ว (โมดัล/แดชบอร์ด/กราฟโหลดเมื่อใช้)
    chunkSizeWarningLimit: 900,
  },
  server: {
    port: 3000,
    host: '0.0.0.0',
    hmr: false,
    // ปิด WebSocket ของ Vite (ไม่ใช้ HMR) — ไม่งั้นจะเปิดพอร์ต 24678 แยก ทำให้พรีวิวชี้ผิดพอร์ต
    ws: false,
    allowedHosts: true,
  }
});
