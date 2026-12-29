import react from '@vitejs/plugin-react';
import { defineConfig } from 'vitest/config';

export default defineConfig({ test: { projects: [
  { test: { name: 'worker', environment: 'node', include: ['test/{shared,worker}/**/*.test.ts'], testTimeout: 20000, hookTimeout: 60000 } },
  { plugins: [react()], test: { name: 'app', environment: 'jsdom', include: ['test/app/**/*.test.tsx'], setupFiles: ['test/app/setup.ts'] } },
] } });
