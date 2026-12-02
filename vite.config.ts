/// <reference types="vitest/config" />
import type { IncomingMessage, ServerResponse } from 'node:http';
import { defineConfig, loadEnv, type Plugin } from 'vite';
import react from '@vitejs/plugin-react';
import { createTikTokSession } from './server/tiktok-session';

const MAX_BODY = 4096;

function readJson(req: IncomingMessage): Promise<unknown> {
  return new Promise((resolve) => {
    let raw = '';
    req.on('data', (chunk) => {
      raw += chunk;
      if (raw.length > MAX_BODY) req.destroy();
    });
    req.on('end', () => {
      try {
        resolve(JSON.parse(raw));
      } catch {
        resolve(null);
      }
    });
  });
}

function tiktokSession(env: Record<string, string>): Plugin {
  const handle = async (req: IncomingMessage, res: ServerResponse, next: () => void) => {
    if (req.url !== '/api/tiktok/session') return next();
    if (req.method !== 'POST') {
      res.statusCode = 405;
      return res.end();
    }
    const out = await createTikTokSession(await readJson(req), {
      clientKey: env.VITE_TIKTOK_CLIENT_KEY,
      clientSecret: env.TIKTOK_CLIENT_SECRET,
      allowedRedirects: env.VITE_TIKTOK_REDIRECT_URI ? [env.VITE_TIKTOK_REDIRECT_URI] : [],
    }).catch(() => ({ status: 502, body: { error: 'TikTok sign-in failed.' } }));
    res.statusCode = out.status;
    res.setHeader('content-type', 'application/json');
    res.setHeader('cache-control', 'no-store');
    res.end(JSON.stringify(out.body));
  };
  return {
    name: 'scrollback-tiktok-session',
    configureServer: (server) => void server.middlewares.use(handle),
    configurePreviewServer: (server) => void server.middlewares.use(handle),
  };
}

export default defineConfig(({ mode }) => ({
  plugins: [react(), tiktokSession(loadEnv(mode, process.cwd(), ''))],
  worker: { format: 'es' },
  build: { rollupOptions: { input: { main: 'index.html', privacy: 'privacy.html' } } },
  test: {
    environment: 'node',
    include: ['tests/**/*.test.ts'],
  },
}));
