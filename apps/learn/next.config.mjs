import { fileURLToPath } from 'node:url';

/**
 * The learning marketplace (ADR-0020): its own Next.js app on its own domain.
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
  async headers() {
    return [
      {
        source: '/:path*',
        headers: [
          { key: 'X-Content-Type-Options', value: 'nosniff' },
          { key: 'Referrer-Policy', value: 'strict-origin-when-cross-origin' },
          { key: 'X-Frame-Options', value: 'DENY' },
          { key: 'Permissions-Policy', value: 'camera=(), microphone=(), geolocation=()' },
        ],
      },
      {
        // A file lesson's PDF reads inside the course player, on this site only
        // (S4-PUB-13). The last matching header wins.
        source: '/api/learning/media/:path*',
        headers: [{ key: 'X-Frame-Options', value: 'SAMEORIGIN' }],
      },
    ];
  },
};

export default nextConfig;
