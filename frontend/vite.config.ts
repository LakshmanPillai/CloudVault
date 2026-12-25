import { defineConfig, loadEnv } from 'vite';
import react from '@vitejs/plugin-react';
import tailwind from '@tailwindcss/vite';
export default defineConfig(({ mode }) => {
  const env = { ...loadEnv(mode, '..', ''), ...loadEnv(mode, '.', '') };
  return {
    plugins: [react(), tailwind()],
    server: {
      host: 'localhost',
      port: Number(env.FRONTEND_PORT || 5176),
      strictPort: true,
      proxy: { '/api': { target: env.BACKEND_URL || 'http://localhost:8086', changeOrigin: true } },
    },
  };
});
