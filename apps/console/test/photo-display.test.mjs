import test from 'node:test';
import assert from 'node:assert/strict';
import { readdirSync, readFileSync, statSync } from 'node:fs';
import { fileURLToPath } from 'node:url';
import { dirname, join } from 'node:path';

/**
 * A photograph has to be fetched, not linked.
 *
 * Written after the worst bug of this build. The upload worked, the bytes came
 * back byte-identical, the record carried photoUpdatedAt, the API tests were
 * green - and no photograph ever appeared on screen, through three rounds of
 * being told it still did not work.
 *
 * The cause: `<img src="/v1/students/x/photo">` issues a plain GET with no
 * Authorization header, and that endpoint answers 401. It could never have
 * worked. Nothing tested it, because every test either called the API with a
 * token or rendered markup without loading it.
 *
 * So this is a source rule rather than a behaviour test: the endpoint URL must
 * never reach an `src`. It is crude, and it is the kind of check that would
 * have saved an afternoon.
 */
const HERE = dirname(fileURLToPath(import.meta.url));
const SRC = join(HERE, '..', 'src');

function walk(dir) {
  const out = [];
  for (const entry of readdirSync(dir)) {
    const path = join(dir, entry);
    if (statSync(path).isDirectory()) out.push(...walk(path));
    else if (/\.tsx?$/.test(entry)) out.push(path);
  }
  return out;
}

test('no photo endpoint is handed straight to an img or an Avatar', () => {
  const offenders = [];
  for (const file of walk(SRC)) {
    // photo-src.ts is the one place allowed to name it: it fetches the URL
    // with the token and hands on a blob instead.
    if (file.endsWith('photo-src.ts')) continue;
    const text = readFileSync(file, 'utf8');

    for (const pattern of [
      // src={...photoUrl...} or src: source.photoUrl(...)
      /src=\{[^}]*photoUrl/,
      /\bsrc:\s*[^,\n]*photoUrl/,
    ]) {
      if (pattern.test(text)) {
        offenders.push(file.slice(SRC.length + 1).replaceAll('\\', '/'));
        break;
      }
    }
  }

  assert.deepEqual(
    offenders,
    [],
    'a photo endpoint needs an Authorization header, so an <img> pointed at it gets 401 and shows nothing — fetch it through usePhotoSrc',
  );
});

test('anything that both holds a photo url and draws an image must fetch it', () => {
  /*
   * The pattern above catches `src={photoUrl}` and misses the form, where the
   * url reached `src` through a local: `const shown = preview ?? photoUrl`.
   * Checked when this test was written, against the three lines that actually
   * shipped the bug - two were caught, the third was not, which is exactly the
   * gap a guard written from one example leaves behind.
   *
   * So the second rule is about the file rather than the expression: if it
   * knows a photo endpoint and it renders an image, it has to be fetching.
   */
  const offenders = [];
  for (const file of walk(SRC)) {
    if (file.endsWith('photo-src.ts')) continue;
    // The data source names the endpoint; it never draws anything.
    if (file.endsWith('students.source.ts')) continue;

    const text = readFileSync(file, 'utf8');
    const holdsUrl = /\bphotoUrl\b/.test(text);
    const drawsImage = /<img\b|<Avatar\b/.test(text);
    if (holdsUrl && drawsImage && !/usePhotoSrc|StudentPhoto/.test(text)) {
      offenders.push(file.slice(SRC.length + 1).replaceAll('\\', '/'));
    }
  }

  assert.deepEqual(offenders, [], 'these draw a photograph from a url they never fetched');
});

test('the component that draws a face takes a url, not a src', () => {
  /*
   * The prop is named `url` deliberately, so that passing an endpoint where an
   * image source is expected does not typecheck into silence. `src` means "a
   * thing the browser can load"; this is not one until it has been fetched.
   */
  const text = readFileSync(join(SRC, 'students', 'StudentPhoto.tsx'), 'utf8');
  assert.match(text, /url\?:\s*string/);
  assert.match(text, /usePhotoSrc/);
});
