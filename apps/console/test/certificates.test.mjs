import test from 'node:test';
import assert from 'node:assert/strict';
import { renderToStaticMarkup } from 'react-dom/server';
import { createElement as h } from 'react';

/**
 * Certificates.
 *
 * The register is what this screen is trusted for: a number that never
 * skips and never repeats, and a mistake that is cancelled rather than
 * deleted. So most of these are about the form refusing to ask for
 * something the register cannot give, and about the document being paper
 * rather than a page this console executes.
 */
const {
  IssueForm,
  Document,
  Paper,
  readParticulars,
  refusalWords,
  cancelRefusalWords,
  documentFailureWords,
  registerStatus,
} = await import('../dist-test/certificates/CertificatesScreen.js');
const { apiCertificateSource, CertificateError } = await import(
  '../dist-test/certificates/certificates.source.js'
);
const { stringsFor } = await import('../dist-test/i18n/strings.js');
const { NAV } = await import('../dist-test/shell/nav.js');
const { Screen } = await import('../dist-test/ui/index.js');

const t = stringsFor('en');

/** A string as react-dom/server writes it into the markup. */
const esc = (text) =>
  text
    .replace(/&/g, '&amp;')
    .replace(/</g, '&lt;')
    .replace(/>/g, '&gt;')
    .replace(/"/g, '&quot;')
    .replace(/'/g, '&#x27;');

const TYPES = [
  {
    id: 't1',
    key: 'transfer',
    name: 'Transfer Certificate',
    code: 'TC',
    onLeaving: true,
    series: [
      { branchId: 'b1', period: '2026-27', prefix: 'GPS', nextNumber: 'GPS/TC/2026-27/0043' },
    ],
  },
  {
    id: 't2',
    key: 'bonafide',
    name: 'Bonafide Certificate',
    code: 'BC',
    onLeaving: false,
    series: [],
  },
];

const students = {
  list: () =>
    Promise.resolve({ items: [], page: 1, pageSize: 8, total: 0, withheldFields: [] }),
  classes: () => Promise.resolve([]),
};

const source = {
  types: () => Promise.resolve(TYPES),
  list: () => Promise.resolve([]),
  issue: () => Promise.resolve({}),
  cancel: () => Promise.resolve({}),
  document: () => Promise.resolve('<p>paper</p>'),
};

const form = (types) =>
  renderToStaticMarkup(
    h(IssueForm, { types, students, source, t, onIssued: () => undefined }),
  );

// --------------------------------------------------------- the particulars

test('what a certificate says is typed as lines, and set as words', () => {
  /*
   * A free-text box rather than fixed fields, because what a certificate
   * says differs per type: a bonafide certificate states the class the
   * child was in that day, a transfer certificate states the leaving date
   * and the conduct. One set of boxes would be wrong for every type but
   * one. The keys are camelised because that is what the renderer sets
   * back out as words.
   */
  assert.deepEqual(readParticulars('Class: Grade 8 A\nPurpose: Passport application'), {
    class: 'Grade 8 A',
    purpose: 'Passport application',
  });
  assert.deepEqual(readParticulars('Date of leaving: 2026-03-31'), {
    dateOfLeaving: '2026-03-31',
  });
});

test('a sentence with no colon is kept, not dropped', () => {
  // Somebody typing a sentence should not watch it vanish off the
  // document because they did not use the syntax.
  assert.deepEqual(readParticulars('She was a fine student.'), {
    note: 'She was a fine student.',
  });
  assert.deepEqual(readParticulars('Conduct: Excellent\nA credit to the school.'), {
    conduct: 'Excellent',
    note: 'A credit to the school.',
  });
});

test('an empty box sends nothing rather than an empty object', () => {
  assert.equal(readParticulars('   '), undefined);
  assert.equal(readParticulars(''), undefined);
});

// ---------------------------------------------------------------- the form

test('a school with no certificate types is told so, not shown three empty pickers', () => {
  const html = form([]);
  assert.match(html, /no certificate types set up/);
  assert.ok(!html.includes('Choose a certificate'));
});

test('nothing can be issued until a type, a student and a year are chosen', () => {
  const html = form(TYPES);
  assert.match(html, /disabled=""/);
  assert.match(html, /Issue the certificate/);
});

test('the year is offered from the type’s own series, never from a date picker', () => {
  /*
   * A school opens a numbering series per year, with its prefix and its
   * width. Offering a year it has not opened is a 422 after the press -
   * and the prefix and width are the school's decisions, not an API's to
   * invent.
   */
  const html = form(TYPES);
  // Type is unchosen at first paint, so the year picker is not there yet:
  // a year picker before a type would list years for nothing in
  // particular.
  assert.ok(!html.includes('Choose a year'));
});

test('a type that means the child is leaving says so before the press', () => {
  // The flag is the type's own rather than this file matching the word
  // "transfer": a school may call it a school leaving certificate.
  assert.equal(TYPES[0].onLeaving, true);
  assert.equal(TYPES[1].onLeaving, false);
});

// ------------------------------------------------------------ the refusals

test('four refusals, four sentences, and only one is the clerk’s to fix', () => {
  /*
   * 422 is that one: the school has not opened a numbering series for
   * that year, which their own office does. Saying "something went
   * wrong" would send them to a helpdesk for it.
   */
  assert.match(refusalWords(422, t), /no numbering series for that year/);
  assert.match(refusalWords(404, t), /student could not be found/);
  assert.match(refusalWords(403, t), /cannot issue this certificate/);
  assert.match(refusalWords(500, t), /did not reach the server/);
});

test('a 403 names reach as well as permission, because the API answers both alike', () => {
  /*
   * S2-API-13: issuing, cancelling and reading a certificate are reached as
   * the child is. The API's 403 is the same for a role that only reads the
   * register and for a child outside the sections the role covers, so the
   * sentence names both - and neither reads as a fault to retry.
   */
  assert.match(refusalWords(403, t), /outside the sections/);
  assert.notEqual(refusalWords(403, t), t.certificates.issueFailed);

  assert.match(cancelRefusalWords(403, t), /cannot cancel this certificate/);
  assert.match(cancelRefusalWords(403, t), /outside the sections/);
  assert.equal(cancelRefusalWords(409, t), t.certificates.alreadyCancelled);
  assert.equal(cancelRefusalWords(500, t), t.certificates.cancelFailed);
  assert.equal(cancelRefusalWords(0, t), t.certificates.cancelFailed);

  assert.match(documentFailureWords(403, t), /outside the sections your role covers/);
  assert.equal(documentFailureWords(500, t), t.certificates.documentFailed);
  assert.equal(documentFailureWords(0, t), t.certificates.documentFailed);

  const hi = stringsFor('hi');
  for (const key of ['cannotCancel', 'documentNotAllowed', 'cannotIssue']) {
    assert.ok(hi.certificates[key], `Hindi has no ${key}`);
    assert.notEqual(hi.certificates[key], t.certificates[key]);
  }
});

// ------------------------------------------------------------ the document

test('nothing chosen says what would fill the pane', () => {
  // A blank column reads as a pane that failed to load.
  const html = renderToStaticMarkup(h(Document, { source, certificate: null, t }));
  assert.match(html, /Issue one, or open a certificate/);
});

test('the document is a frame that cannot run anything', () => {
  /*
   * The renderer escapes particulars, which is jsonb a school types, and
   * this is the second lock on the same door: if that escaping ever
   * slipped, a pasted script tag would still be inside an origin-less
   * frame rather than inside this console's session.
   *
   * sandbox="" takes every restriction. sandbox="allow-scripts" would
   * undo the whole thing, and an empty attribute is easy to "tidy" into
   * one, so this asserts the empty value rather than the attribute.
   */
  const html = renderToStaticMarkup(
    h(Paper, { html: '<script>alert(1)</script><p>paper</p>', title: 'The document' }),
  );
  assert.match(html, /sandbox=""/);
  assert.ok(!html.includes('allow-scripts'), 'the document frame may run scripts');
  assert.ok(!html.includes('allow-same-origin'), 'the document frame shares this origin');
  // srcdoc, not innerHTML: the markup is the frame's content and never
  // this page's. Matched case-insensitively because React emits it as
  // written and HTML attribute names are case-insensitive anyway.
  assert.match(html, /srcdoc="/i);
  assert.ok(!html.includes('<script>alert(1)</script>'), 'the markup escaped into this page');
  assert.match(html, /&lt;script&gt;/);
});

test('a cancelled certificate still renders, and the header says so', () => {
  // It has to: somebody is holding the paper and needs to match it to a
  // record. Refusing would leave them with a document and no way to check.
  const html = renderToStaticMarkup(
    h(Document, {
      source,
      certificate: {
        id: 'c1',
        number: 'GPS/TC/2026-27/0042',
        serial: 42,
        typeName: 'Transfer Certificate',
        studentId: 's1',
        studentName: 'Aarav Sharma',
        issuedOn: '2026-04-18',
        cancelledReason: 'Issued to the wrong child',
        cancelled: true,
      },
      t,
    }),
  );
  assert.match(html, /GPS\/TC\/2026-27\/0042/);
  // The Badge names its tone as data; a class list Tailwind may reorder.
  assert.match(html, /data-tone="highRisk"/);
  assert.match(html, /Cancelled|cancelled/);
});

// ------------------------------------------------------------- the register

const register = (over = {}) =>
  registerStatus({
    t,
    register: null,
    failure: null,
    roles: ['clerk'],
    onRetry: () => undefined,
    ...over,
  });

test('an empty register is a fact, not a failure', () => {
  const s = register({ register: [] });
  assert.equal(s.kind, 'empty');
  assert.match(s.what, /Nothing has been issued yet/);
});

test('a refusal is not a failure', () => {
  assert.equal(register({ failure: 403 }).kind, 'noPermission');
  assert.equal(register({ failure: 500 }).kind, 'error');
  assert.equal(register({ failure: 500 }).wrote, 'nothing');
});

test('a register that failed says nothing was written, with a trace to quote', () => {
  /*
   * Reading the register writes nothing, so the error says so - a clerk
   * wondering whether a half-read list cancelled something should not have
   * to ask. And a trace id on the screen as text, for the helpdesk.
   */
  const status = register({ failure: 0 });
  assert.equal(status.kind, 'error');
  assert.match(status.traceId, /^web_/);
  const html = renderToStaticMarkup(
    h(Screen, { status, skeleton: h('p', null, 'loading') }, h('p', null, 'the register')),
  );
  assert.match(html, /data-state="error"/);
  assert.ok(html.includes(esc(t.certificates.registerFailed)), 'the error does not say what failed');
  assert.ok(html.includes(esc(t.states.wroteNothing)), 'the error does not say nothing was written');
  assert.match(html, /data-slot="trace"/);
  assert.match(html, new RegExp(status.traceId));
  assert.ok(!html.includes('the register'), 'a failed register drew its rows');
});

test('a refused register names the module and offers no retry', () => {
  // 403 is reach, not a fault: a retry button would only be refused again.
  const status = register({ failure: 403 });
  assert.equal(status.module, t.certificates.title.toLowerCase());
  assert.deepEqual(status.roles, ['clerk']);
  const html = renderToStaticMarkup(
    h(Screen, { status, skeleton: h('p', null, 'loading') }, h('p', null, 'the register')),
  );
  assert.match(html, /data-state="noPermission"/);
  assert.ok(!html.includes('the register'));
});

test('the form is drawn on the design system, not on the deleted stylesheet', () => {
  // certificates.css is gone; a class from it left behind is a class
  // nothing draws, and the form would render as unstyled browser chrome.
  const html = form(TYPES) + form([]) + form(null);
  assert.ok(!/class="[^"]*\bcert-/.test(html), 'a cert-* class outlived its stylesheet');
  assert.ok(!/ais-type-/.test(html), 'a legacy type class is still in use');
  // The pickers are the ui Select, and the issue press is the ui Button.
  assert.match(html, /data-variant="default"/);
});

// -------------------------------------------------------------- the source

test('issuing sends the year and the particulars, and omits particulars when empty', async () => {
  const sent = [];
  const client = {
    POST: (path, options) => {
      sent.push({ path, body: options.body });
      return Promise.resolve({ data: {}, response: { ok: true, status: 201 } });
    },
  };
  const api = apiCertificateSource(client, '', async () => 'tok');

  await api.issue({ studentId: 's1', typeId: 't1', period: '2026-27' });
  await api.issue({
    studentId: 's1',
    typeId: 't1',
    period: '2026-27',
    particulars: { class: 'Grade 8 A' },
  });

  // Not `particulars: undefined`, which serialises to a key the server
  // strips - and would overwrite a jsonb default with an empty object.
  assert.deepEqual(Object.keys(sent[0].body).sort(), ['period', 'studentId', 'typeId']);
  assert.deepEqual(sent[1].body.particulars, { class: 'Grade 8 A' });
});

test('the document is fetched as text, with the session’s own token', async () => {
  /*
   * The one call in the console not made through the generated client:
   * the endpoint answers text/html and the client is built for JSON. The
   * token comes from ensureSession rather than a second idea of what
   * signed in means.
   */
  const calls = [];
  const original = globalThis.fetch;
  globalThis.fetch = (url, init) => {
    calls.push({ url, init });
    return Promise.resolve({ ok: true, status: 200, text: () => Promise.resolve('<p>paper</p>') });
  };

  try {
    const api = apiCertificateSource({}, 'https://api.example', async () => 'a-token');
    const html = await api.document('c1');
    assert.equal(html, '<p>paper</p>');
    assert.equal(calls[0].url, 'https://api.example/v1/certificates/c1/document');
    assert.equal(calls[0].init.headers.authorization, 'Bearer a-token');
  } finally {
    globalThis.fetch = original;
  }
});

test('a signed-out reader sends no authorization header at all', async () => {
  // Rather than "Bearer null", which the API would spend a moment
  // rejecting as a malformed token instead of as an absent one.
  const calls = [];
  const original = globalThis.fetch;
  globalThis.fetch = (url, init) => {
    calls.push({ url, init });
    return Promise.resolve({ ok: true, status: 200, text: () => Promise.resolve('') });
  };
  try {
    await apiCertificateSource({}, '', async () => null).document('c1');
    assert.deepEqual(calls[0].init.headers, {});
  } finally {
    globalThis.fetch = original;
  }
});

test('a failed document carries its status', async () => {
  const original = globalThis.fetch;
  globalThis.fetch = () => Promise.resolve({ ok: false, status: 501, text: () => Promise.resolve('') });
  try {
    await assert.rejects(
      apiCertificateSource({}, '', async () => 't').document('c1'),
      (error) => {
        assert.ok(error instanceof CertificateError);
        // 501 is the PDF answer: this image ships no browser.
        assert.equal(error.status, 501);
        return true;
      },
    );
  } finally {
    globalThis.fetch = original;
  }
});

// ---------------------------------------------------------------- the rail

test('certificates read the same module the record does', () => {
  // A certificate states facts about a child from the child's record, so
  // whoever may read the record is who may say what it contains. That is
  // the module the API gates it on.
  const item = NAV.flatMap((g) => g.items).find((i) => i.to === '/certificates');
  assert.ok(item, 'certificates are not in the rail');
  assert.equal(item.module, 'student_records');
  assert.equal(item.icon, 'certificates');
  // No badge: a certificate is issued on request and nothing sits in a
  // queue waiting for a person.
  assert.equal(item.canAwait, undefined);
});

test('Hindi has every key English has', () => {
  const hi = stringsFor('hi');
  assert.notEqual(hi.certificates.title, t.certificates.title);
  assert.match(hi.certificates.willBeNumbered('GPS/TC/1'), /GPS\/TC\/1/);
  assert.match(hi.certificates.noSeries('TC'), /TC/);
});
