import { fileURLToPath } from 'node:url';

/**
 * The careers portal (S4-PUB-29, ADR-0026 as amended by META-90): its own
 * Next.js app on its own domain, CAREERS_ORIGIN.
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
  // next dev would otherwise write AGENTS.md and CLAUDE.md into the app; the repository has its own.
  agentRules: false,
  // The dev overlay's badge sits where the demo badge does; errors still show.
  devIndicators: false,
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
    ];
  },
};

export default nextConfig;
