import { defineConfig } from 'vite';
import react from '@vitejs/plugin-react';
/** Service local visé par le serveur de développement (EYAMBA_DEV_API pour un autre port, p. ex. si l'application installée occupe 8750). */
const API = process.env.EYAMBA_DEV_API ?? 'http://127.0.0.1:8750';
export default defineConfig({
  plugins: [react()],
  base: './',
  build: { outDir: 'dist', emptyOutDir: true },
  server: { host: '127.0.0.1', proxy: { '/api': API, '/media': API, '/recordings-files': API, '/ws': { target: API.replace('http', 'ws'), ws: true } } },
  test: { environment: 'jsdom', include: ['src/**/*.test.tsx', 'src/**/*.test.ts'] },
});
