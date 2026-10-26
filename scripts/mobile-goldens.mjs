#!/usr/bin/env node
/**
 * Regenerates the mobile apps' Linux goldens, in Docker, into
 * apps/mobile/test/golden/goldens/linux.
 *
 * Windows and Linux rasterise text differently enough (1-11% of a golden's
 * pixels) that one set cannot serve both, so the apps keep one per platform
 * (test/golden/flutter_test_config.dart): Windows', which a developer here
 * regenerates with `flutter test --update-goldens test/golden`, and Linux',
 * which is what CI checks and which this produces on a Windows or macOS
 * machine. On Linux, `flutter test --update-goldens test/golden` does the
 * same job directly.
 *
 * The image's Flutter is the version CI pins (.github/workflows/ci.yml). The
 * work happens on a copy inside the container, so the checkout's own
 * .dart_tool and build output are never touched; only the PNGs come back.
 *
 * Needs contracts/dart generated first (`pnpm mobile:client`).
 *
 * Run: pnpm mobile:goldens
 */

import { spawnSync } from 'node:child_process';
import { existsSync, mkdirSync } from 'node:fs';
import { fileURLToPath } from 'node:url';
import { dirname, join } from 'node:path';

const ROOT = join(dirname(fileURLToPath(import.meta.url)), '..');
const OUT = join(ROOT, 'apps', 'mobile', 'test', 'golden', 'goldens', 'linux');
const IMAGE = 'ghcr.io/cirruslabs/flutter:3.41.7';

if (!existsSync(join(ROOT, 'contracts', 'dart', 'pubspec.yaml'))) {
  console.error('\n  mobile-goldens: contracts/dart is missing. Run `pnpm mobile:client` first.\n');
  process.exit(1);
}
mkdirSync(OUT, { recursive: true });

// Copies with tar so build output, Gradle's locks and .dart_tool stay behind:
// they are the host's, and Gradle's lock files cannot even be read through
// the mount while a daemon holds them.
const inside = [
  'set -e',
  'mkdir -p /w/apps /w/contracts',
  'cd /src/apps && tar --exclude=build --exclude=.dart_tool --exclude=.gradle -cf - mobile | tar -xf - -C /w/apps',
  'cd /src/contracts && tar --exclude=.dart_tool -cf - dart | tar -xf - -C /w/contracts',
  'cd /w/contracts/dart && dart pub get > /dev/null',
  'cd /w/apps/mobile && flutter pub get > /dev/null',
  'rm -rf test/golden/goldens/linux',
  'flutter test --update-goldens test/golden',
  'rm -rf /out/* && cp -r test/golden/goldens/linux/. /out/',
].join(' && ');

const user = process.getuid ? ['--user', `${process.getuid()}:${process.getgid()}`] : [];
const args = [
  'run', '--rm',
  ...user,
  '-v', `${ROOT}:/src:ro`,
  '-v', `${OUT}:/out`,
  IMAGE,
  'bash', '-c', inside,
];
console.log(`\n  $ docker ${args.slice(0, 8).join(' ')} ...`);
// MSYS_NO_PATHCONV stops Git Bash on Windows rewriting /src and /out into
// Windows paths before Docker sees them.
const result = spawnSync('docker', args, {
  stdio: 'inherit',
  env: { ...process.env, MSYS_NO_PATHCONV: '1' },
});
if (result.status !== 0) {
  console.error(`\n  mobile-goldens: docker failed with ${result.status ?? result.error}.\n`);
  process.exit(1);
}
console.log('\n  apps/mobile/test/golden/goldens/linux is up to date.\n');
