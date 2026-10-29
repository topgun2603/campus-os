import test from 'node:test';
import assert from 'node:assert/strict';

/**
 * A text lesson's body, made safe (S4-API-31): the rule on its own, against
 * the input that would hurt - HTML, remote pictures, script links - and the
 * input that must survive - maths, inequalities, ordinary links.
 */
const { sanitiseLessonBody, imageRefs, countWords } = await import('../dist/learning/text-lesson.js');

const OWN = '01a18540-4e89-7512-a919-5c42a2407780';
const OTHER = '01a18540-4e89-7512-a919-5c42a2407781';
const own = new Set([OWN]);

test('HTML is removed, tags and comments alike; words around it stay', () => {
  const r = sanitiseLessonBody('Hello <script>alert(1)</script>world <img src=x onerror=alert(1)> <!-- hidden --> done', own);
  assert.equal(r.body, 'Hello alert(1)world   done');
  assert.equal(r.removed.html, 4);
});

test('maths and inequalities are not tags', () => {
  const md = 'If $a < b$ and x<y then $\\frac{1}{2} > 0$. Also 3 <= 4.';
  const r = sanitiseLessonBody(md, own);
  assert.equal(r.body, md);
  assert.equal(r.removed.html, 0);
});

test('a picture stays only when it is this lesson\'s own upload', () => {
  const md = `![Graph](image:${OWN})\n![Theirs](image:${OTHER})\n![Tracker](https://evil.example/p.png)`;
  const r = sanitiseLessonBody(md, own);
  assert.equal(r.body, `![Graph](image:${OWN})\nTheirs\nTracker`);
  assert.equal(r.removed.images, 2);
  assert.deepEqual(imageRefs(r.body), [OWN]);
});

test('links go to the web or to mail; anything else becomes its text', () => {
  const md = '[NCERT](https://ncert.nic.in) [mail](mailto:t@x.in) [bad](javascript:alert(1)) [data](data:text/html,x)';
  const r = sanitiseLessonBody(md, own);
  assert.match(r.body, /\[NCERT\]\(https:\/\/ncert\.nic\.in\)/);
  assert.match(r.body, /\[mail\]\(mailto:t@x\.in\)/);
  assert.doesNotMatch(r.body, /javascript:|data:/);
  assert.equal(r.removed.links, 2);
});

test('line endings are normalised and long gaps closed; words are counted without markup', () => {
  const r = sanitiseLessonBody('# Title\r\n\r\n\r\n\r\n\r\nSome **bold** words, and $x^2$.', own);
  assert.equal(r.body, '# Title\n\n\nSome **bold** words, and $x^2$.');
  assert.equal(countWords('# Quadratic equations\n\nA **quadratic** has degree two.'), 7);
});

test('code is kept as written, tags and all', () => {
  const md = 'Use `<div>` in HTML.\n\n```html\n<script>x</script>\n```\n\nBut <div>not here</div>.';
  const r = sanitiseLessonBody(md, own);
  assert.equal(r.body, 'Use `<div>` in HTML.\n\n```html\n<script>x</script>\n```\n\nBut not here.');
  assert.equal(r.removed.html, 2);
});
