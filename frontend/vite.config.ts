import { defineConfig } from 'vite';
import react from '@vitejs/plugin-react';

// 後端 FastAPI 預設跑在 :8000，dev 時透過 proxy 轉發 /api
export default defineConfig({
  plugins: [react()],
  server: {
    port: 5173,
    // 允許 import ../shared/fixtures
    fs: { allow: ['..'] },
    proxy: {
      '/api': { target: process.env.VITE_API_TARGET ?? 'http://localhost:8000', changeOrigin: true },
    },
  },
});
