import { fileURLToPath } from 'node:url';

/**
 * The public school sites.
 *
 * One deployment, a school per subdomain, resolved by the middleware. The
 * configuration is small on purpose - the interesting decisions are in
 * `middleware.ts` and in each page's `revalidate`, not here.
 *
 * @type {import('next').NextConfig}
 */
const nextConfig = {
  // A build that type-errors must fail. Next's defaults already do this;
  // stated because the opposite is a one-line temptation on a bad day and
  // this repository has no second reviewer to catch it.
  typescript: { ignoreBuildErrors: false },
  // Linting is `eslint .` against the root flat config, run as its own
  // turbo task. Next 16 dropped its `eslint` option entirely, which suits
  // this repository: two sets of rules would mean one of them winning
  // silently.
  //
  // Transpiled from source rather than consumed as a built package: the
  // tokens package ships CSS and a tiny ESM module, and this keeps one
  // build rather than requiring the package to be built first.
  transpilePackages: ['@campus-os/tokens'],
  // The Dockerfile sets NEXT_OUTPUT=standalone so the image ships the server
  // and the files it traces. Off for a local build: standalone copies
  // symlinks, which Windows refuses without developer mode.
  ...(process.env.NEXT_OUTPUT === 'standalone'
    ? { output: 'standalone', outputFileTracingRoot: fileURLToPath(new URL('../../', import.meta.url)) }
    : {}),
};

export default nextConfig;
