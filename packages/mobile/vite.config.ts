import { defineConfig } from 'vite';
export default defineConfig({ base: '/cam/', build: { outDir: 'dist', emptyOutDir: true }, server: { proxy: { '/api': 'http://127.0.0.1:8750', '/ws': { target: 'ws://127.0.0.1:8750', ws: true } } } });
