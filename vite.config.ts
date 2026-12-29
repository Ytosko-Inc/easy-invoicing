import { cloudflare } from '@cloudflare/vite-plugin';
import react from '@vitejs/plugin-react';
import { defineConfig } from 'vite';

// index.html is the public front page; app.html is the app behind the sign-in.
export default defineConfig({
  plugins: [react(), cloudflare()],
  server: { port: 5170, strictPort: true },
  environments: { client: { build: { rollupOptions: { input: { index: 'index.html', app: 'app.html' } } } } },
});
