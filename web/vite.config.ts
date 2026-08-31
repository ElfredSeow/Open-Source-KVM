import { defineConfig } from 'vitest/config';

// The app must remain fully self-contained: no CDN, no runtime fetch of
// third-party code. Everything is inlined or emitted into dist/.
export default defineConfig({
  base: process.env.BASE_PATH ?? '/',
  build: {
    target: 'es2022',
    sourcemap: true,
    assetsInlineLimit: 16384,
    rollupOptions: {
      output: {
        manualChunks: undefined,
      },
    },
  },
  define: {
    __APP_VERSION__: JSON.stringify(process.env.VITE_APP_VERSION ?? 'dev'),
  },
  test: {
    environment: 'node',
    include: ['test/**/*.test.ts'],
  },
});
