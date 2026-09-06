import test from 'node:test';
import assert from 'node:assert/strict';
import { renderToStaticMarkup } from 'react-dom/server';
import { createElement as h } from 'react';

/**
 * Sign in, and the session it establishes.
 *
 * Two things are worth holding here. One is where the tokens go: an access
 * token in memory and a refresh token in storage is a deliberate trade, and
 * the trade is only sound if the access token never reaches storage. The other
 * is what the screen says when something goes wrong, because the person
 * reading it has not been told anything by anybody yet.
 */

// A localStorage the module can use, since there is no browser here. Written
// before the module under test is imported, because it reads on load.
const store = new Map();
const localStorage = {
  getItem: (k) => (store.has(k) ? store.get(k) : null),
  setItem: (k, v) => store.set(k, String(v)),
  removeItem: (k) => store.delete(k),
};
// The listeners are Framer Motion's, not ours: a defined `window` puts it on
// its browser path, and it attaches to the window as it loads.
globalThis.window = {
  localStorage,
  addEventListener: () => {},
  removeEventListener: () => {},
  matchMedia: () => ({ matches: false, addEventListener: () => {}, removeEventListener: () => {} }),
};
/*
 * Defining `window` makes Framer Motion take its browser path, which touches
 * SVGElement and HTMLElement as it loads. These two shims are the whole cost
 * of testing a screen that both stores a token and animates: without them the
 * import fails before any assertion runs.
 */
globalThis.SVGElement = class SVGElement {};
globalThis.HTMLElement = class HTMLElement {};

// Node defines `navigator` as a getter-only global, so it is replaced rather
// than assigned to.
const setNavigator = (value) =>
  Object.defineProperty(globalThis, 'navigator', { value, configurable: true, writable: true });
setNavigator({ languages: ['en-GB', 'en'], language: 'en-GB' });

const session = await import('../dist-test/auth/session.js');
const { SignInScreen } = await import('../dist-test/auth/SignInScreen.js');
const { stringsFor, storedLocale, LOCALES, LOCALE_NAMES } = await import(
  '../dist-test/i18n/strings.js'
);

const reset = () => {
  store.clear();
  session.clearSession();
};

// ------------------------------------------------------------- the session

test('the access token never reaches storage', async () => {
  // The whole reason the trade is defensible. A bearer token in localStorage
  // is a working credential left on a shared staffroom machine long after
  // somebody has walked away.
  reset();
  session.setSession(
    { accessToken: 'access-secret', expiresIn: 900, tenantSlug: 'greenwood' },
    'refresh-secret',
  );

  const stored = [...store.values()].join(' ');
  assert.ok(!stored.includes('access-secret'), 'the access token was written to storage');
  assert.ok(stored.includes('refresh-secret'));
  assert.equal(session.currentSession().accessToken, 'access-secret');
});

test('the school is remembered so nobody types their subdomain twice', async () => {
  // Not a secret: it is in the address bar. It is the field a teacher is least
  // likely to know by heart.
  reset();
  session.setSession({ accessToken: 'a', expiresIn: 900, tenantSlug: 'greenwood' }, 'r');
  assert.equal(session.storedSlug(), 'greenwood');
});

test('signing out clears the session even when the API cannot be reached', async () => {
  // A person pressing sign out on a shared machine has to end up signed out on
  // that machine, whatever the network says.
  reset();
  session.setSession({ accessToken: 'a', expiresIn: 900, tenantSlug: 'g' }, 'r');
  globalThis.fetch = () => Promise.reject(new Error('offline'));

  await session.signOut();
  assert.equal(session.currentSession(), null);
  assert.equal(session.couldResume(), false);
});

test('a reload with no stored token does not try to resume', async () => {
  reset();
  assert.equal(session.couldResume(), false);
  assert.equal(await session.ensureSession(), null);
});

test('a rejected refresh token is dropped rather than retried forever', async () => {
  // Spent, revoked, or stolen and already used. Keeping it means every request
  // begins with a failed refresh.
  reset();
  store.set('ai-school.refresh', 'stale');
  globalThis.fetch = () => Promise.resolve({ ok: false, status: 401 });

  assert.equal(await session.ensureSession(), null);
  assert.equal(session.couldResume(), false);
});

test('concurrent callers share one refresh', async () => {
  // Refresh tokens rotate and each use revokes the last. Four screens firing
  // on mount would spend four, and three would come back as reuse - which the
  // API is right to treat as theft.
  reset();
  store.set('ai-school.refresh', 'good');
  let calls = 0;
  globalThis.fetch = () => {
    calls += 1;
    return Promise.resolve({
      ok: true,
      status: 200,
      json: () => Promise.resolve({ accessToken: 'a', refreshToken: 'b', expiresIn: 900 }),
    });
  };

  const [one, two, three] = await Promise.all([
    session.ensureSession(),
    session.ensureSession(),
    session.ensureSession(),
  ]);
  assert.equal(calls, 1);
  assert.equal(one.accessToken, 'a');
  assert.equal(two, one);
  assert.equal(three, one);
});

test('storage that throws does not take the console with it', async () => {
  // localStorage throws rather than returning null in a private window on some
  // browsers, and behind a blocked-cookies setting on others. Signing in again
  // after every reload is survivable; a white screen is not.
  const good = globalThis.window.localStorage;
  globalThis.window.localStorage = {
    getItem: () => {
      throw new Error('denied');
    },
    setItem: () => {
      throw new Error('denied');
    },
    removeItem: () => {
      throw new Error('denied');
    },
  };
  assert.doesNotThrow(() =>
    session.setSession({ accessToken: 'a', expiresIn: 900, tenantSlug: 'g' }, 'r'),
  );
  assert.equal(session.couldResume(), false);
  globalThis.window.localStorage = good;
});

test('requests are relative, so the dev proxy is what forwards them', async () => {
  // The proxy exists so the browser stays on one origin and no CORS
  // configuration has to exist only for development. An absolute URL goes
  // straight past it - which is what this returned at first, and why signing
  // in failed with "we cannot reach AI School" while the API was healthy.
  assert.equal(session.baseUrl(), '');
});

// -------------------------------------------------------------- the screen

const render = (over = {}) =>
  renderToStaticMarkup(
    h(SignInScreen, { onSignedIn: () => {}, locale: 'en', onLocale: () => {}, ...over }),
  );

test('the school, the email and the password are all asked for', async () => {
  // The slug is asked for rather than read from the hostname: the console is
  // one address in development and a subdomain per school in production, and a
  // field that works in only one of those breaks silently in the other.
  const html = render();
  assert.match(html, /School/);
  assert.match(html, /Email/);
  assert.match(html, /Password/);
  assert.match(html, /greenwood-public/);
});

test('a code to a mobile is offered, because many staff have no email', async () => {
  assert.match(render(), /Sign in with a code instead/);
});

test('the SSO buttons are present and disabled rather than hidden', async () => {
  // A school that was promised Google sign-in should see that we know it is
  // missing, not wonder whether they were sold something else.
  const html = render();
  assert.match(html, /Google/);
  assert.match(html, /Microsoft/);
  assert.match(html, /are not connected yet \(S2-API-06\)/);
  assert.equal((html.match(/disabled=""/g) ?? []).length, 2);
});

test('the language switch no longer apologises for the console behind it', async () => {
  // It said "sign-in only for now" because that was true. S1-WEB-11 made the
  // rest of the console follow, so the caveat is gone rather than left to rot.
  const html = render();
  assert.ok(!html.includes('Sign-in only'));
  assert.ok(!html.includes('S1-WEB-11'));
  assert.match(html, /Language|भाषा/);
});

test('every language is named in its own script', async () => {
  // A menu listing "Hindi" in English is a menu for people who already read
  // English. The menu is a portal and is not in the document until it opens -
  // the Select tests cover the list - so this holds the names themselves and
  // that the current one is on the trigger.
  assert.equal(LOCALE_NAMES.hi, 'हिन्दी');
  assert.equal(LOCALE_NAMES.en, 'English');
  assert.match(render(), /English/);
  assert.match(render({ locale: 'hi' }), /हिन्दी/);
  assert.equal(LOCALES.length, 2);
});

test('the whole screen changes language, not just its title', async () => {
  const hindi = render({ locale: 'hi' });
  assert.match(hindi, /साइन इन करें/);
  assert.match(hindi, /पासवर्ड/);
  assert.ok(!hindi.includes('Password'));
});

// ------------------------------------------------------------- the strings

test('every string exists in every language, at every depth', async () => {
  // The table is typed, so a missing key is a compile error rather than an
  // identifier rendered in front of a parent. This is the runtime half, and it
  // walks the namespaces rather than only their top level - the whole point of
  // splitting them was that one flat object was unreadable, and an unreadable
  // object is where a gap hides.
  const walk = (a, b, path = '') => {
    for (const [key, value] of Object.entries(a)) {
      const here = path ? `${path}.${key}` : key;
      assert.ok(b[key] !== undefined, `missing ${here}`);
      if (value && typeof value === 'object' && !Array.isArray(value)) walk(value, b[key], here);
      else assert.equal(typeof b[key], typeof value, `${here} changed shape`);
    }
  };
  for (const code of LOCALES) walk(stringsFor('en'), stringsFor(code));
});

test('a parameterised string is a function in every language', async () => {
  // Not a template with a placeholder: "1 person holds this" and "4 people
  // hold this" are not one sentence with a variable in it, and Hindi does not
  // divide them where English does.
  for (const code of LOCALES) {
    const t = stringsFor(code);
    assert.equal(typeof t.roles.heldBy, 'function');
    assert.notEqual(t.roles.heldBy(1), t.roles.heldBy(4));
    assert.match(t.roles.heldBy(4), /4/);
  }
});

test('no error message blames the reader or their connection', async () => {
  // Same rule as the error screen state. It is usually our fault, and telling
  // people their internet is bad teaches them the software is unreliable.
  for (const code of LOCALES) {
    const s = stringsFor(code).signIn;
    assert.ok(!/your (internet|connection|network)|check your/i.test(s.unreachable));
  }
  // And the English one says the thing that actually matters to somebody
  // standing at a login box.
  assert.match(stringsFor('en').signIn.unreachable, /have not been sent/);
});

test('a wrong password and a wrong school give the same message', async () => {
  // Saying which half was wrong tells somebody guessing which half to keep.
  const s = stringsFor('en').signIn;
  assert.match(s.wrongDetails, /do not go together/);
});

test('the browser’s language is the default, and a choice beats it', async () => {
  store.clear();
  setNavigator({ languages: ['hi-IN', 'en'], language: 'hi-IN' });
  assert.equal(storedLocale(), 'hi');

  store.set('ai-school.locale', 'en');
  assert.equal(storedLocale(), 'en');

  // A language we do not have falls back rather than rendering keys.
  store.clear();
  setNavigator({ languages: ['fr-FR'], language: 'fr-FR' });
  assert.equal(storedLocale(), 'en');
});

// ------------------------------------------------------- the whole console

test('the console follows the language, not only sign-in', async () => {
  // S1-WEB-04 shipped a switch that changed one screen. This is the item that
  // made the rest follow, so the thing worth asserting is that a screen deep
  // inside the shell renders in the chosen language at all.
  const { LanguageProvider } = await import('../dist-test/i18n/context.js');
  const { TenantProvider } = await import('../dist-test/shell/tenant-context.js');
  const { StudentsScreen } = await import('../dist-test/students/StudentsScreen.js');
  const { tenant } = await import('./fixture.mjs');

  const screen = (locale) =>
    renderToStaticMarkup(
      h(
        LanguageProvider,
        { locale, setLocale: () => {} },
        h(
          TenantProvider,
          { value: tenant() },
          h(StudentsScreen, {
            source: { list: () => new Promise(() => {}), classes: () => Promise.resolve([]) },
          }),
        ),
      ),
    );

  assert.match(screen('en'), /Student records/);
  assert.match(screen('hi'), /विद्यार्थी रिकॉर्ड/);
  assert.ok(!screen('hi').includes('Student records'));
});

test('a screen with no provider is in English rather than broken', async () => {
  // The opposite decision from useTenant, and for the opposite reason: a
  // button in English is a button somebody can still read, and a missing
  // provider must never be the thing that stops a teacher marking a register.
  const { useStrings } = await import('../dist-test/i18n/context.js');
  function Probe() {
    return h('span', null, useStrings().register.submit);
  }
  assert.match(renderToStaticMarkup(h(Probe, null)), /Submit the register/);
});
