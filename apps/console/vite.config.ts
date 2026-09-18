import { defineConfig } from 'vite';
import react from '@vitejs/plugin-react';
import tailwindcss from '@tailwindcss/vite';

/*
 * Port 3000 is not ours alone on a developer's machine - a Next.js app from
 * another project will happily bind it too, and then answer our requests with
 * its own 404s. API_PORT moves the API and this follows it, so a clash is a
 * one-line change rather than an afternoon.
 */
const apiPort = process.env['API_PORT'] ?? '3000';

export default defineConfig({
  plugins: [react(), tailwindcss()],
  server: {
    port: 5173,
    proxy: {
      // The console and the API are separate origins in development. Proxying
      // keeps the browser on one, so there is no CORS configuration that exists
      // only to make development work and then has to be removed.
      //
      // For that to be true the console has to send relative URLs - see
      // baseUrl() in auth/session.ts, which returned an absolute one at first
      // and went straight past this.
      '/v1': { target: `http://127.0.0.1:${apiPort}`, changeOrigin: true },
    },
  },
});

