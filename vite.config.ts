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
    allowedHosts: true,
  }
});
