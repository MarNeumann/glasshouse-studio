import { defineConfig } from 'vite';

// `base: './'` keeps asset URLs relative so the same build works in Tauri and on GitHub Pages.
export default defineConfig({
  base: './',
  clearScreen: false,
  server: { port: 5173, strictPort: true, host: '127.0.0.1' },
  build: { target: 'es2022', outDir: 'dist', chunkSizeWarningLimit: 2000 },
});
