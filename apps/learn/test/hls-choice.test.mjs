import test from 'node:test';
import assert from 'node:assert/strict';

/**
 * Which way a Mux lesson reaches the <video> (S4-WEB-22): hls.js wherever
 * Media Source Extensions exist, even when the browser claims native HLS,
 * because current Chrome claims it and then fails signed Mux streams.
 */
const { preferHlsJs, hasMediaSource } = await import('../dist-test/learning/hls.js');

const withGlobals = (win, doc, run) => {
  const before = { window: globalThis.window, document: globalThis.document };
  globalThis.window = win;
  globalThis.document = doc;
  try {
    run();
  } finally {
    globalThis.window = before.window;
    globalThis.document = before.document;
  }
};
const docSaying = (answer) => ({ createElement: () => ({ canPlayType: () => answer }) });

test('a browser with MediaSource uses hls.js, whatever canPlayType says', () => {
  withGlobals({ MediaSource: function MediaSource() {} }, docSaying('maybe'), () => {
    assert.equal(hasMediaSource(), true);
    assert.equal(preferHlsJs(), true);
  });
  withGlobals({ ManagedMediaSource: function ManagedMediaSource() {} }, docSaying('maybe'), () => {
    assert.equal(preferHlsJs(), true);
  });
});

test('a browser without MediaSource plays natively when it can, and tries hls.js when it cannot', () => {
  withGlobals({}, docSaying('maybe'), () => assert.equal(preferHlsJs(), false));
  withGlobals({}, docSaying(''), () => assert.equal(preferHlsJs(), true));
});
