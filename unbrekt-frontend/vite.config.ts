import react from '@vitejs/plugin-react';
import tailwindcss from '@tailwindcss/vite';
import { defineConfig, loadEnv, type Plugin } from 'vite';

const escapeHtml = (value: string) =>
  value
    .replace(/&/g, '&amp;')
    .replace(/</g, '&lt;')
    .replace(/>/g, '&gt;')
    .replace(/"/g, '&quot;')
    .replace(/'/g, '&#39;');

function htmlEnvFallbackPlugin(env: Record<string, string>): Plugin {
  const htmlVars: Record<string, string> = {
    VITE_APP_NAME: env.VITE_APP_NAME || 'Unbrekt',
    VITE_APP_TAGLINE: env.VITE_APP_TAGLINE || 'Nothing breaks in production.',
    VITE_APP_DESCRIPTION:
      env.VITE_APP_DESCRIPTION ||
      'Automated schema drift sentinel and contract intelligence for MCP servers and AI tool stacks. Detect breaking API changes before production breaks.',
    VITE_APP_URL: (env.VITE_APP_URL || 'https://unbrekt.com').replace(/\/+$/, '')
  };

  return {
    name: 'html-env-fallback',
    transformIndexHtml: {
      order: 'pre',
      handler: (html) =>
        html.replace(/%(VITE_[A-Z0-9_]+)%/g, (token, key: string) =>
          key in htmlVars ? escapeHtml(htmlVars[key]) : token
        )
    }
  };
}

// https://vite.dev/config/
export default defineConfig(({ mode }) => {
  const env = loadEnv(mode, process.cwd(), '');
  const port = Number(env.PORT || 7509);
  const apiTarget = env.VITE_API_URL || 'http://localhost:4730';
  const configuredHosts = [env.VITE_APP_URL, env.VITE_API_URL]
    .map((u) => {
      try {
        return u ? new URL(u).hostname : '';
      } catch {
        return '';
      }
    })
    .filter(Boolean);
  const allowedHosts = Array.from(
    new Set(['unbrekt.com', 'www.unbrekt.com', 'api.unbrekt.com', 'localhost', ...configuredHosts])
  );

  return {
    plugins: [react(), tailwindcss(), htmlEnvFallbackPlugin(env)],
    build: {
      sourcemap: false,
      minify: true
    },
    server: {
      port,
      host: true,
      allowedHosts,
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
      allowedHosts
    }
  };
});
