import { defineConfig } from 'vite';

export default defineConfig({
  base: './',
  optimizeDeps: {
    include: ['@babel/parser', 'dexie', 'diff', 'fflate', 'pixelmatch', 'zod'],
  },
  server: {
    watch: { ignored: ['**/evidence/**'] },
  },
  build: { target: 'es2022', sourcemap: true },
  worker: { format: 'es' },
});
