import { cloudflare } from '@cloudflare/vite-plugin';
import react from '@vitejs/plugin-react';
import { defineConfig } from 'vite';
import { site } from './scripts/site';

// index.html is the public front page; app.html is the app behind the sign-in; 404.html is for unknown addresses.
export default defineConfig({
  plugins: [site(), react(), cloudflare()],
  server: { port: 5170, strictPort: true },
  environments: { client: { build: { rollupOptions: { input: { index: 'index.html', app: 'app.html', missing: '404.html' } } } } },
});
