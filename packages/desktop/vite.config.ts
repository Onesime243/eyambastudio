import { defineConfig } from 'vite';
import react from '@vitejs/plugin-react';
export default defineConfig({
  plugins: [react()],
  base: './',
  build: { outDir: 'dist', emptyOutDir: true },
  server: { host: '127.0.0.1', proxy: { '/api': 'http://127.0.0.1:8750', '/media': 'http://127.0.0.1:8750', '/recordings-files': 'http://127.0.0.1:8750', '/ws': { target: 'ws://127.0.0.1:8750', ws: true } } },
  test: { environment: 'jsdom', include: ['src/**/*.test.tsx', 'src/**/*.test.ts'] },
});
