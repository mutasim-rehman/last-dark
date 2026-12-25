import { defineConfig } from 'vite';
export default defineConfig({
  base: './',
  resolve: { preserveSymlinks: true },
  build: { target: 'es2022', chunkSizeWarningLimit: 1500 },
  server: { port: 5199, strictPort: true, host: '127.0.0.1' },
});
