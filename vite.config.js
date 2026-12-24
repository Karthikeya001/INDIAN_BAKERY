import { resolve } from 'node:path';
import { defineConfig } from 'vite';
import react from '@vitejs/plugin-react';
import tailwindcss from '@tailwindcss/vite';

export default defineConfig({
  plugins: [
    react(),
    tailwindcss(),
    {
      name: 'pwa-entry-rewrites',
      configureServer(server) {
        server.middlewares.use((req, _res, next) => {
          const url = (req.url || '').split('?')[0];
          if (url === '/owner' || url === '/owner/') {
            req.url = '/owner.html';
          } else if (url === '/counter' || url === '/counter/') {
            req.url = '/counter.html';
          }
          next();
        });
      },
    },
  ],
  build: {
    rollupOptions: {
      input: {
        main: resolve(__dirname, 'index.html'),
        owner: resolve(__dirname, 'owner.html'),
        counter: resolve(__dirname, 'counter.html'),
      },
    },
  },
  server: {
    watch: {
      ignored: ['**/images/**', '**/public/assets/**', '**/dist/**', '**/.git/**'],
    },
  },
});
