import { fileURLToPath } from 'node:url';

/**
 * The vendor portal (META-90, ADR-0026): its own Next.js app on its own
 * domain, VENDOR_ORIGIN. Built like apps/learn.
 *
 * The Dockerfile sets NEXT_OUTPUT=standalone so the image ships the server and
 * the files it traces, not the whole workspace's node_modules. Off for a local
 * build: standalone copies symlinks, which Windows refuses without developer
 * mode.
 *
 * @type {import('next').NextConfig}
 */
const nextConfig = {
  // A build that type-errors must fail; stated so nobody flips it on a bad day.
  typescript: { ignoreBuildErrors: false },
  // Tokens are consumed from source (CSS plus a tiny ESM module), one build.
  transpilePackages: ['@ai-school/tokens'],
  ...(process.env.NEXT_OUTPUT === 'standalone'
    ? { output: 'standalone', outputFileTracingRoot: fileURLToPath(new URL('../../', import.meta.url)) }
    : {}),
  poweredByHeader: false,
  // No AGENTS.md or CLAUDE.md written into the app by next dev: the repository's own CLAUDE.md is the one that counts.
  agentRules: false,
  // Screenshots of the dev server are how the owner judges a screen; the dev badge is not part of it.
  devIndicators: false,
  async headers() {
    return [
      {
        source: '/:path*',
        headers: [
          { key: 'X-Content-Type-Options', value: 'nosniff' },
          { key: 'Referrer-Policy', value: 'strict-origin-when-cross-origin' },
          { key: 'X-Frame-Options', value: 'DENY' },
          { key: 'Permissions-Policy', value: 'camera=(), microphone=(), geolocation=(self)' },
        ],
      },
    ];
  },
};

export default nextConfig;
