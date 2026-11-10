import react from '@vitejs/plugin-react';
import tailwindcss from '@tailwindcss/vite';
import { defineConfig, loadEnv } from 'vite';

// https://vite.dev/config/
export default defineConfig(({ mode }) => {
  const env = loadEnv(mode, process.cwd(), '');
  const port = Number(env.PORT || 7509);
  const apiTarget = env.VITE_API_URL || 'http://localhost:4730';

  return {
    plugins: [react(), tailwindcss()],
    build: {
      sourcemap: false,
      minify: true
    },
    server: {
      port,
      host: true,
      allowedHosts: ['unbrekt.com', 'www.unbrekt.com', 'api.unbrekt.com', 'localhost'],
      proxy: {
        '/api': {
          target: apiTarget,
          changeOrigin: true
        }
      }
    },
    preview: {
      port,
      host: true,
      allowedHosts: ['unbrekt.com', 'www.unbrekt.com', 'api.unbrekt.com', 'localhost']
    }
  };
});
