#!/usr/bin/env node
/**
 * White-label Learn app (S4-MOB-15, ADR-0026): one script turns a customer's
 * brand record into a build of the Learn app under their name, colours and
 * application id - the same code, never a fork.
 *
 *   node scripts/white-label-app.mjs add <key> --app-id <com.customer.learn> \
 *        --brand <brand.json> | --brand-id <uuid>  [--api <https://api.host>] [--glyph leaf|mortarboard]
 *   node scripts/white-label-app.mjs build <key> [--debug]
 *   node scripts/white-label-app.mjs list
 *
 * `add` writes apps/learn_app/brands/<key>.json from the brand record the LMS
 * operator keeps (GET /v1/platform/brands, S4-PUB-24): a file saved from it
 * (--brand), or fetched with API_URL and PLATFORM_TOKEN (--brand-id). Gradle
 * makes an Android flavor of every file there (android/app/build.gradle.kts),
 * and the same file is the build's --dart-define-from-file, which is how the
 * app wears the brand (lib/src/white_label.dart).
 *
 * `build` makes the release app bundle and writes the store listing's
 * checklist beside it, in apps/learn_app/build/white-label/<key>/. It is
 * signed with the customer's upload key when brands/<key>.keystore.properties
 * is on this machine (never committed), and says so loudly when it is not.
 *
 * Each customer is its own store listing - ours or their developer account -
 * so this ends at a signed bundle and the checklist; publishing is a person's.
 */
import { spawnSync } from 'node:child_process';
import { existsSync, mkdirSync, readdirSync, readFileSync, writeFileSync } from 'node:fs';
import { dirname, join } from 'node:path';
import { fileURLToPath } from 'node:url';

const ROOT = join(dirname(fileURLToPath(import.meta.url)), '..');
const APP = join(ROOT, 'apps', 'learn_app');
const BRANDS = join(APP, 'brands');

/** A flavor name Gradle and Flutter both take, and not the Learn app's own. */
export const KEY_RE = /^[a-z][a-z0-9]{1,30}$/;
/** An Android application id: reverse DNS, two parts at least. */
export const APP_ID_RE = /^[a-z][a-z0-9_]*(\.[a-z][a-z0-9_]*)+$/;
const HEX_RE = /^#[0-9A-F]{6}$/i;
const RESERVED = new Set(['learn', 'debug', 'release', 'profile', 'main', 'test']);

/** The launcher glyphs a customer may choose, drawn once in the repository. */
export const GLYPHS = {
  leaf: join(APP, 'android', 'app', 'src', 'learn', 'res', 'values', 'brand.xml'),
  mortarboard: join(ROOT, 'apps', 'mobile', 'android', 'app', 'src', 'student', 'res', 'values', 'brand.xml'),
};

export function glyphPath(name) {
  const file = GLYPHS[name];
  if (!file) throw new Error(`No glyph called ${name}. Choose one of: ${Object.keys(GLYPHS).join(', ')}.`);
  const m = readFileSync(file, 'utf8').match(/name="cos_brand_glyph"[^>]*>([^<]+)</);
  if (!m) throw new Error(`${file} has no cos_brand_glyph.`);
  return m[1].trim();
}

/**
 * The brands/<key>.json for a brand record. Flat on purpose: Flutter passes
 * every top-level key of a --dart-define-from-file to Dart, and the COS_*
 * ones are the app's (white_label.dart), API_BASE_URL the API's (config.dart).
 */
export function brandFile({ key, appId, brand, api, glyph = 'leaf' }) {
  if (!KEY_RE.test(key) || RESERVED.has(key)) {
    throw new Error(`"${key}" cannot be a flavor: 2-31 lowercase letters and digits, starting with a letter, not ${[...RESERVED].join('/')}.`);
  }
  if (!APP_ID_RE.test(appId ?? '')) throw new Error(`"${appId}" is not an application id like com.customer.learn.`);
  if (appId === 'com.lurasoftwaresolutions.learn' || appId.startsWith('com.lurasoftwaresolutions.')) {
    throw new Error('A customer app needs an application id of its own, not one of ours.');
  }
  if (!brand || typeof brand.name !== 'string' || !brand.name.trim()) throw new Error('The brand record has no name.');
  const c = brand.colours ?? {};
  for (const k of ['primary', 'deep', 'cta', 'ink']) {
    if (!HEX_RE.test(c[k] ?? '')) throw new Error(`The brand's ${k} colour is not #RRGGBB.`);
  }
  if (api !== undefined && api !== null && !/^https:\/\/[^/\s]+$/.test(api)) {
    throw new Error(`The API must be an https origin with no path, like https://api.customer.example: "${api}".`);
  }
  return {
    key,
    applicationId: appId,
    brandId: brand.id ?? null,
    domain: brand.domain ?? null,
    glyph: glyphPath(glyph),
    glyphName: glyph,
    COS_APP_NAME: brand.name.trim(),
    COS_BRAND_PRIMARY: c.primary.toUpperCase(),
    COS_BRAND_DEEP: c.deep.toUpperCase(),
    COS_BRAND_CTA: c.cta.toUpperCase(),
    COS_BRAND_INK: c.ink.toUpperCase(),
    // The catalogue is the customer's (S4-MOB-18): the app sends its proven
    // domain with every catalogue read, and hides Shorts unless the brand
    // lists the whole marketplace - as the LMS site does for it.
    ...(brand.domain ? { COS_BRAND_HOST: brand.domain } : {}),
    COS_BRAND_SHOWS_MARKETPLACE: brand.showMarketplace === true ? 'true' : 'false',
    ...(api ? { API_BASE_URL: api } : {}),
  };
}

/** What a person does to put the bundle on a store, with what this build knows filled in. */
export function checklist(file, { bundle, signed, version }) {
  const lines = [
    `# ${file.COS_APP_NAME}: store listing checklist`,
    '',
    `Built from apps/learn_app/brands/${file.key}.json (S4-MOB-15). Version ${version}.`,
    '',
    '## The build',
    '',
    `- Bundle: \`${bundle}\``,
    `- Application id: \`${file.applicationId}\``,
    `- Launcher name: ${file.COS_APP_NAME}`,
    `- Colours: primary ${file.COS_BRAND_PRIMARY}, deep ${file.COS_BRAND_DEEP}, call to action ${file.COS_BRAND_CTA}, text ${file.COS_BRAND_INK}`,
    `- API: ${file.API_BASE_URL ?? 'the default for this build (API_BASE_URL not set)'}`,
    file.COS_BRAND_HOST
      ? `- Catalogue: ${file.COS_BRAND_SHOWS_MARKETPLACE === 'true' ? 'the whole marketplace' : 'their own courses only, no Shorts'}, as ${file.COS_BRAND_HOST} (proven) lists it`
      : '- [ ] **No domain on the brand yet**: the app lists the whole marketplace until the brand has a proven domain and is added again.',
    signed
      ? `- [x] Signed with the customer's upload key (brands/${file.key}.keystore.properties).`
      : `- [ ] **Not signed for a store.** Signed with the debug key, which Play refuses. Put the upload key in brands/${file.key}.keystore.properties and build again.`,
    '',
    '## The listing (Play Console)',
    '',
    `- [ ] The developer account it goes under: ours, or the customer's own.`,
    `- [ ] App name "${file.COS_APP_NAME}" (30 characters at most on Play), short and full description.`,
    '- [ ] Icon 512x512 and feature graphic 1024x500 in the customer\'s colours; phone screenshots of the home, a course and a lesson.',
    `- [ ] Privacy policy URL${file.domain ? ` on https://${file.domain}` : ''}, and the data safety form (phone number, purchases, learning progress).`,
    '- [ ] Content rating questionnaire; target audience is adults - children are added by a parent, never sign up (owner rule).',
    '- [ ] Play App Signing enrolled, so the upload key can be replaced if it is lost.',
    '- [ ] An internal testing track first; install it and sign in before promoting it.',
    '',
    '## iOS',
    '',
    `- [ ] Bundle id \`${file.applicationId}\` and display name "${file.COS_APP_NAME}" in Xcode. iOS flavors are S3-MOB-11; until they land, an iOS build is set up by hand from this file.`,
    '',
  ];
  return lines.join('\n');
}

// ----------------------------------------------------------------------- CLI

function args(argv) {
  const out = { _: [] };
  for (let i = 0; i < argv.length; i++) {
    const a = argv[i];
    if (a.startsWith('--')) {
      const name = a.slice(2);
      const next = argv[i + 1];
      if (next === undefined || next.startsWith('--')) out[name] = true;
      else out[name] = argv[++i];
    } else out._.push(a);
  }
  return out;
}

async function brandRecord(opts) {
  if (opts.brand) return JSON.parse(readFileSync(opts.brand, 'utf8'));
  if (!opts['brand-id']) throw new Error('Give --brand <file> (a brand from GET /v1/platform/brands) or --brand-id <uuid>.');
  const api = process.env.API_URL;
  const token = process.env.PLATFORM_TOKEN;
  if (!api || !token) throw new Error('--brand-id needs API_URL and PLATFORM_TOKEN (an LMS operator\'s access token).');
  const res = await fetch(`${api}/v1/platform/brands`, { headers: { authorization: `Bearer ${token}` } });
  if (!res.ok) throw new Error(`GET /v1/platform/brands answered ${res.status}.`);
  const found = (await res.json()).items.find((b) => b.id === opts['brand-id']);
  if (!found) throw new Error(`No brand ${opts['brand-id']}.`);
  return found;
}

function version() {
  const m = readFileSync(join(APP, 'pubspec.yaml'), 'utf8').match(/^version:\s*(\S+)/m);
  return m ? m[1] : 'unknown';
}

async function main() {
  const opts = args(process.argv.slice(2));
  const [command, key] = opts._;
  if (command === 'list') {
    const files = existsSync(BRANDS) ? readdirSync(BRANDS).filter((f) => f.endsWith('.json')) : [];
    for (const f of files) {
      const b = JSON.parse(readFileSync(join(BRANDS, f), 'utf8'));
      console.log(`  ${b.key.padEnd(20)} ${b.applicationId.padEnd(34)} ${b.COS_APP_NAME}`);
    }
    if (!files.length) console.log('  No white-label apps yet.');
    return;
  }
  if (command === 'add') {
    const file = brandFile({ key, appId: opts['app-id'], brand: await brandRecord(opts), api: opts.api, glyph: opts.glyph });
    mkdirSync(BRANDS, { recursive: true });
    const out = join(BRANDS, `${key}.json`);
    writeFileSync(out, `${JSON.stringify(file, null, 2)}\n`);
    console.log(`\n  Wrote ${out}.\n  Build it: node scripts/white-label-app.mjs build ${key}\n`);
    return;
  }
  if (command === 'build') {
    if (!KEY_RE.test(key ?? '') || RESERVED.has(key)) throw new Error(`"${key}" is not a white-label key.`);
    const path = join(BRANDS, `${key}.json`);
    if (!existsSync(path)) throw new Error(`No ${path}. Add it first.`);
    const file = JSON.parse(readFileSync(path, 'utf8'));
    const signed = existsSync(join(BRANDS, `${key}.keystore.properties`));
    const debug = Boolean(opts.debug);
    const what = debug ? ['apk', '--debug'] : ['appbundle', '--release'];
    // One command string: Windows runs flutter through its .bat, which needs a
    // shell, and every part of it is checked above (KEY_RE), so nothing a
    // brand record holds reaches the shell.
    const run = spawnSync(
      ['flutter', 'build', ...what, '--flavor', key, `--dart-define-from-file=brands/${key}.json`].join(' '),
      { cwd: APP, stdio: 'inherit', shell: true },
    );
    if (run.status !== 0) throw new Error(`flutter build failed (${run.status}).`);
    const bundle = debug
      ? `apps/learn_app/build/app/outputs/flutter-apk/app-${key}-debug.apk`
      : `apps/learn_app/build/app/outputs/bundle/${key}Release/app-${key}-release.aab`;
    const dir = join(APP, 'build', 'white-label', key);
    mkdirSync(dir, { recursive: true });
    writeFileSync(join(dir, 'LISTING.md'), checklist(file, { bundle, signed: signed && !debug, version: version() }));
    console.log(`\n  Built ${bundle}.`);
    console.log(`  Checklist: apps/learn_app/build/white-label/${key}/LISTING.md`);
    if (!signed || debug) console.log('  NOT signed for a store: the debug key. Play will refuse it.\n');
    return;
  }
  console.error('\n  Usage: white-label-app.mjs add <key> --app-id <id> --brand <file>|--brand-id <uuid> | build <key> [--debug] | list\n');
  process.exit(1);
}

if (process.argv[1] && fileURLToPath(import.meta.url) === process.argv[1]) {
  main().catch((error) => {
    console.error(`\n  white-label-app: ${error.message}\n`);
    process.exit(1);
  });
}
