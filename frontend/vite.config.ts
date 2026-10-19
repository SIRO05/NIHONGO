import { defineConfig } from 'vite';
import react from '@vitejs/plugin-react';
import { fileURLToPath, URL } from 'node:url';

export default defineConfig({
  plugins: [react()],
  // relative base so the built site works from any sub-path (e.g. GitHub Pages)
  base: './',
  // On the server the book content (public/content, ~0.7 GB) is served directly by Caddy,
  // so `NIHONGO_SKIP_CONTENT=1 npm run build` does not copy it into dist/.
  build: { copyPublicDir: process.env.NIHONGO_SKIP_CONTENT !== '1' },
  resolve: { alias: { '@': fileURLToPath(new URL('./src', import.meta.url)) } },
  // xfwd: the backend sees the real address of a phone/PC in the LAN (imported books are served only to the local network)
  server: { proxy: { '/api': { target: 'http://127.0.0.1:8000', xfwd: true } } },
  preview: { proxy: { '/api': { target: 'http://127.0.0.1:8000', xfwd: true } } },
});
