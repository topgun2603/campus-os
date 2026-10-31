#!/usr/bin/env node
/**
 * Regenerates one mobile app's Linux goldens, in Docker, into
 * apps/<app>/test/golden/goldens/linux: the school apps (mobile, the default)
 * or the Learn app (learn_app), which are separate projects on
 * packages/mobile_core since S4-MOB-07.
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
 * Run: pnpm mobile:goldens            (the school apps)
 *      pnpm mobile:goldens learn_app  (the Learn app)
 */

import { spawnSync } from 'node:child_process';
import { existsSync, mkdirSync } from 'node:fs';
import { fileURLToPath } from 'node:url';
import { dirname, join } from 'node:path';

const ROOT = join(dirname(fileURLToPath(import.meta.url)), '..');
const APP = process.argv[2] ?? 'mobile';
if (!['mobile', 'learn_app'].includes(APP)) {
  console.error(`\n  mobile-goldens: no app called ${APP}. Use mobile or learn_app.\n`);
  process.exit(1);
}
const OUT = join(ROOT, 'apps', APP, 'test', 'golden', 'goldens', 'linux');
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
  'mkdir -p /w/apps /w/contracts /w/packages',
  `cd /src/apps && tar --exclude=build --exclude=.dart_tool --exclude=.gradle -cf - ${APP} | tar -xf - -C /w/apps`,
  'cd /src/packages && tar --exclude=.dart_tool -cf - mobile_core | tar -xf - -C /w/packages',
  'cd /src/contracts && tar --exclude=.dart_tool -cf - dart | tar -xf - -C /w/contracts',
  'cd /w/contracts/dart && dart pub get > /dev/null',
  `cd /w/apps/${APP} && flutter pub get > /dev/null`,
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
console.log(`\n  apps/${APP}/test/golden/goldens/linux is up to date.\n`);
