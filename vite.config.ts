import { defineConfig, loadEnv } from 'vite';
import react from '@vitejs/plugin-react';
import { adminPathFingerprint, normalizeAdminPath, ADMIN_PATH_SALT, ADMIN_PATH_ROUNDS } from './server/adminPath.ts';

export default defineConfig(({ mode }) => {
  const env = loadEnv(mode, process.cwd(), '');
  const apiPort = env.API_PORT || env.PORT || '3001';

  // The admin address is baked in only as a one-way fingerprint, never as text.
  const adminFingerprint = adminPathFingerprint(normalizeAdminPath(env.ADMIN_PATH));

  return {
    plugins: [react()],
    define: {
      __ADMIN_PATH_HASH__: JSON.stringify(adminFingerprint.hash),
      __ADMIN_PATH_SEGMENTS__: JSON.stringify(adminFingerprint.segments),
      __ADMIN_PATH_SALT__: JSON.stringify(ADMIN_PATH_SALT),
      __ADMIN_PATH_ROUNDS__: JSON.stringify(ADMIN_PATH_ROUNDS),
    },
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
