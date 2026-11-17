#!/usr/bin/env node
/**
 * Generates the Dart API client the Flutter apps depend on, into
 * contracts/dart, from the committed contracts/openapi.json.
 *
 * Two steps, and both are needed:
 *
 *   1. openapi-generator (dart-dio), in Docker, so nobody installs Java for it.
 *      The image tag matches the CI job "Dart client generates".
 *   2. build_runner inside the generated package. dart-dio with built_value
 *      emits models whose serializers are themselves generated - without this
 *      step the package does not compile, and the error surfaces in the app as
 *      hundreds of missing `_$` symbols.
 *
 * The output is not committed (.gitignore: contracts/dart/). The contract is
 * what is reviewed; the client is a function of it.
 *
 * Run: pnpm mobile:client
 */

import { spawnSync } from 'node:child_process';
import { readFileSync, writeFileSync } from 'node:fs';
import { fileURLToPath } from 'node:url';
import { dirname, join } from 'node:path';

const ROOT = join(dirname(fileURLToPath(import.meta.url)), '..');
const OUT = join(ROOT, 'contracts', 'dart');
const IMAGE = 'openapitools/openapi-generator-cli:v7.11.0';
const windows = process.platform === 'win32';

function run(cmd, args, cwd = ROOT) {
  console.log(`\n  $ ${cmd} ${args.join(' ')}`);
  // dart is a .bat on Windows, which spawn only finds through a shell. Only
  // dart: docker's arguments carry a path, which a shell would split on a space.
  const result =
    windows && cmd === 'dart'
      ? spawnSync([cmd, ...args].join(' '), { cwd, stdio: 'inherit', shell: true })
      : spawnSync(cmd, args, { cwd, stdio: 'inherit' });
  if (result.status !== 0) {
    console.error(`\n  dart-client: "${cmd}" failed with ${result.status ?? result.error}.\n`);
    process.exit(1);
  }
}

// On Linux the container would write contracts/dart as root, and the
// `dart pub get` that follows could not create .dart_tool inside it.
const user = process.getuid ? ['--user', `${process.getuid()}:${process.getgid()}`] : [];

run('docker', [
  'run', '--rm',
  ...user,
  '-v', `${ROOT}:/work`,
  IMAGE, 'generate',
  '-i', '/work/contracts/openapi.json',
  '-g', 'dart-dio',
  '-c', '/work/contracts/dart-client.yaml',
  '-o', '/work/contracts/dart',
]);

/*
 * A list of files (a multipart upload of several, `type: array` of binary)
 * makes build_runner register BuiltList<Uint8List> in serializers.g.dart,
 * while the generator's serializers.dart - its part-of parent - does not
 * import dart:typed_data. The package then fails to compile in the apps and
 * `flutter analyze` does not say so; every test fails to load instead
 * (S4-MOB-40). The import is added here, before build_runner, so a fresh
 * client is a compiling one.
 */
const serializers = join(OUT, 'lib', 'src', 'serializers.dart');
const source = readFileSync(serializers, 'utf8');
if (!source.includes("import 'dart:typed_data';")) {
  writeFileSync(serializers, `import 'dart:typed_data';\n${source}`);
}

run('dart', ['pub', 'get'], OUT);
run('dart', ['run', 'build_runner', 'build', '--delete-conflicting-outputs'], OUT);

console.log('\n  contracts/dart is ready. apps/mobile, apps/learn_app and packages/mobile_core can `flutter pub get`.\n');
