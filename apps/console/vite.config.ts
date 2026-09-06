import { defineConfig } from 'vite';
import react from '@vitejs/plugin-react';

export default defineConfig({
  plugins: [react()],
  server: {
    port: 5173,
    proxy: {
      // The console and the API are separate origins in development. Proxying
      // keeps the browser on one, so there is no CORS configuration that exists
      // only to make development work and then has to be removed.
      '/v1': { target: 'http://127.0.0.1:3000', changeOrigin: true },
    },
  },
});
