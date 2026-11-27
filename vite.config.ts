import { defineConfig, loadEnv } from 'vite';
import react from '@vitejs/plugin-react';

export default defineConfig(({ mode }) => {
  const env = loadEnv(mode, process.cwd(), '');
  const apiPort = env.API_PORT || env.PORT || '3001';

  return {
    plugins: [react()],
    server: {
      port: 5100,
      strictPort: true,
      proxy: {
        '/api': { target: `http://127.0.0.1:${apiPort}` },
        '/uploads': { target: `http://127.0.0.1:${apiPort}` },
      },
    },
  };
});
