import { defineConfig } from 'vite';
export default defineConfig({
  base: './',
  resolve: { preserveSymlinks: true },
  // Two pages: the game, and the stats page for the owner.
  build: { target: 'es2022', chunkSizeWarningLimit: 1500, rollupOptions: { input: { index: 'index.html', admin: 'admin.html' } } },
  server: { port: 5199, strictPort: true, host: '127.0.0.1' },
});
