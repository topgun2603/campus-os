import test from 'node:test';
import assert from 'node:assert/strict';

/**
 * Shrinking a photograph before it is uploaded.
 *
 * Written after a real failure: a generated PNG was refused with 413 and the
 * form said "The record saved, but the photograph did not upload", which is
 * true and gives the reader nothing to do. The canvas work needs a browser, so
 * what is checked here is the arithmetic that decides what to draw and the
 * three sentences that say why a refusal happened.
 */
const { fit, needsShrinking, readableSize, MAX_EDGE } = await import(
  '../dist-test/students/photo.js'
);
const { photoRefusal } = await import('../dist-test/students/StudentsScreen.js');
const { StudentWriteError } = await import('../dist-test/students/students.source.js');
const { stringsFor } = await import('../dist-test/i18n/strings.js');
const en = stringsFor('en');

test('a large image is scaled to the long edge, keeping its shape', () => {
  // 4032x3024 is what a phone takes. A face at 1200px wide is four times what
  // the largest view draws and a fraction of the bytes.
  const landscape = fit(4032, 3024);
  assert.equal(landscape.width, MAX_EDGE);
  assert.equal(landscape.height, 900, '4:3 stays 4:3');

  const portrait = fit(3024, 4032);
  assert.equal(portrait.height, MAX_EDGE);
  assert.equal(portrait.width, 900);
});

test('a small image is never enlarged', () => {
  // Upscaling a scanned passport photograph makes a bigger blurry file, which
  // is worse on every axis than the one the school gave us.
  assert.deepEqual(fit(300, 400), { width: 300, height: 400 });
});

test('a file already small enough is left alone', () => {
  /*
   * Passed through untouched rather than re-encoded. Every re-encode of a
   * JPEG loses a little, and doing it for no reason is a quiet downgrade of
   * the school's own image.
   */
  assert.equal(needsShrinking({ size: 120 * 1024, type: 'image/jpeg' }, 800, 1000), false);
});

test('a file is shrunk for either reason: too many bytes, or too many pixels', () => {
  // Big file, modest dimensions - a PNG of a plain background.
  assert.equal(needsShrinking({ size: 4 * 1024 * 1024, type: 'image/png' }, 900, 900), true);
  // Small file, enormous dimensions - the roster would scale it down on every
  // paint instead of once here.
  assert.equal(needsShrinking({ size: 40 * 1024, type: 'image/jpeg' }, 4000, 3000), true);
});

test('sizes are said the way a person says them', () => {
  assert.equal(readableSize(4_404_019), '4.2 MB');
  assert.equal(readableSize(184_320), '180 KB');
  // Never "0 KB": a file that exists is at least one.
  assert.equal(readableSize(12), '1 KB');
});

// ------------------------------------------------------- what a refusal says

test('a refused photograph says why, and says the record is safe', () => {
  /*
   * Every one of these says the record saved. Without that the obvious next
   * move is to type the whole student in again, and meet a duplicate
   * admission number for the trouble.
   *
   * The real error class, not a stand-in with the same shape: photoRefusal
   * narrows with instanceof, so a look-alike would take the fallback branch
   * and the test would pass against a function that never worked. Written as
   * a duck first, which is exactly what happened.
   */
  const refusal = (status) => new StudentWriteError(status, '');

  // The real failure this was written for.
  assert.match(photoRefusal(refusal(413), en), /too large/);
  assert.match(photoRefusal(refusal(413), en), /record saved/);

  assert.match(photoRefusal(refusal(415), en), /JPEG, PNG or WebP/);
  assert.match(photoRefusal(refusal(403), en), /may not change/);

  // Anything else falls back rather than inventing a reason.
  assert.equal(photoRefusal(refusal(500), en), en.students.photoFailed);
  assert.equal(photoRefusal(new Error('network'), en), en.students.photoFailed);
});
