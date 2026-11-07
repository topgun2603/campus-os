import { fileURLToPath } from 'node:url';

/**
 * The marketplace storefront (S4-PUB-30, ADR-0022, META-91): its own Next.js
 * app on its own domain, MARKET_ORIGIN.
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
  transpilePackages: ['@campus-os/tokens'],
  ...(process.env.NEXT_OUTPUT === 'standalone'
    ? { output: 'standalone', outputFileTracingRoot: fileURLToPath(new URL('../../', import.meta.url)) }
    : {}),
  poweredByHeader: false,
  // next dev would otherwise write AGENTS.md and CLAUDE.md into the app; the repository has its own.
  agentRules: false,
  devIndicators: false,
  images: {
    // Product photographs are this site's own files (public/demo until the
    // catalogue API serves seller uploads). No remote host is trusted, so
    // next/image can never be turned into an open image proxy.
    remotePatterns: [],
    localPatterns: [{ pathname: '/demo/**' }, { pathname: '/p/**' }],
    // WebP only: AVIF saves little on photographs this size and encodes slowly on first view.
    formats: ['image/webp'],
    deviceSizes: [360, 480, 640, 768, 1024, 1280, 1600],
    imageSizes: [64, 96, 128, 200, 256, 320],
    qualities: [70, 75, 80],
  },
  // A seller's photograph, from the API, under this site's own name: next/image
  // reads it as a local file, so no remote host has to be trusted.
  async rewrites() {
    const api = process.env.API_URL ?? 'http://127.0.0.1:3000';
    return [{ source: '/p/:sku/:image', destination: `${api}/v1/shop/products/:sku/images/:image` }];
  },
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
