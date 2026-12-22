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
  store.set('campus-os.refresh', 'stale');
  globalThis.fetch = () => Promise.resolve({ ok: false, status: 401 });

  assert.equal(await session.ensureSession(), null);
  assert.equal(session.couldResume(), false);
});

test('concurrent callers share one refresh', async () => {
  // Refresh tokens rotate and each use revokes the last. Four screens firing
  // on mount would spend four, and three would come back as reuse - which the
  // API is right to treat as theft.
  reset();
  store.set('campus-os.refresh', 'good');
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

const refreshes = (pair) => {
  let calls = 0;
  globalThis.fetch = (url) => {
    if (String(url).endsWith('/v1/auth/refresh')) calls += 1;
    return Promise.resolve({ ok: true, status: 200, json: () => Promise.resolve(pair) });
  };
  return () => calls;
};

test('a token about to lapse is renewed before it is used, not after it is refused', async () => {
  // S4-WEB-31. The session refreshed only when it held no token, never when
  // the one it held had expired - so fifteen minutes in, every screen said it
  // "could not be loaded" while a good refresh token sat in storage.
  reset();
  session.setSession({ accessToken: 'old', expiresIn: 30, tenantSlug: 'g' }, 'r1');
  const calls = refreshes({ accessToken: 'new', refreshToken: 'r2', expiresIn: 1800 });

  const renewed = await session.ensureSession();
  assert.equal(calls(), 1, 'thirty seconds left is inside the renewal minute');
  assert.equal(renewed.accessToken, 'new');

  // And a fresh one is used as it is, without spending a refresh token.
  assert.equal((await session.ensureSession()).accessToken, 'new');
  assert.equal(calls(), 1);
});

test('a session that ends under somebody is announced; a cold reload is not', async () => {
  let heard = 0;
  const stop = session.onSessionEnded(() => (heard += 1));

  // Signed in, the token lapses, and the refresh is refused.
  reset();
  session.setSession({ accessToken: 'a', expiresIn: 1, tenantSlug: 'g' }, 'spent');
  globalThis.fetch = () => Promise.resolve({ ok: false, status: 401 });
  assert.equal(await session.ensureSession(), null);
  assert.equal(heard, 1);
  assert.equal(session.couldResume(), false);

  // A reload with a stale token: nothing ended in front of anybody, so the
  // plain sign-in is the honest answer, with no notice on it.
  reset();
  store.set('campus-os.refresh', 'stale');
  assert.equal(await session.ensureSession(), null);
  assert.equal(heard, 1);
  stop();
});

test('a request refused with a token attached ends the session, once', async () => {
  let heard = 0;
  const stop = session.onSessionEnded(() => (heard += 1));
  reset();
  session.setSession({ accessToken: 'a', expiresIn: 1800, tenantSlug: 'g' }, 'r');
  globalThis.fetch = () => Promise.resolve({ ok: false, status: 401 });

  await Promise.all([session.authedFetch('/v1/students/photo'), session.authedFetch('/v1/files/x')]);
  assert.equal(heard, 1, 'two refusals, one sign-in');
  assert.equal(session.currentSession(), null);
  stop();
});

test('the sign-in says the session ended, in amber rather than as an error', async () => {
  const html = render({ sessionEnded: true });
  assert.match(html, /data-state="session-ended"/);
  assert.match(html, /Your session has ended/);
  assert.match(html, /come straight back to where you were/);
  assert.ok(!/data-state="session-ended"[^>]*role="alert"/.test(html), 'not an alarm');
  assert.ok(!render().includes('session-ended'), 'and only when it did');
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
  // in failed with "we cannot reach Campus OS" while the API was healthy.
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
  // S1-WEB-31 moved it from a text link under the form to one of two choices
  // made before anything is typed. Half the staff of an Indian school have no
  // school email address, and their way in was the small print beneath the
  // way in that is not theirs.
  const html = render();
  assert.match(html, /With a code on my phone/);
  assert.match(html, /With a password/);
  assert.match(html, /aria-pressed="true"[^>]*>.*?With a password/);
  assert.match(html, /aria-pressed="false"[^>]*>.*?With a code on my phone/);
});

test('the last school signed into here is filled in, and nothing else is', async () => {
  // The field a teacher is least likely to know by heart, and not a secret:
  // it is in the address bar. The password is never prefilled and the slug is
  // a convenience rather than a source of truth - it is still sent with every
  // request and still the thing the server resolves.
  reset();
  session.setSession({ accessToken: 'a', expiresIn: 900, tenantSlug: 'greenwood-public' }, 'r');
  assert.match(render(), /value="greenwood-public"/);
  reset();
  assert.ok(!render().includes('value="greenwood-public"'));
});

test('the screen says what this is before the form asks for anything', async () => {
  // The whole reason for the item: it is the only screen anybody meets before
  // somebody has explained anything to them, and it used to say nothing about
  // what it was or whose it was.
  // The Campus OS login (owner, 2026-11-01): the name, what it is, what it does.
  const html = render();
  assert.match(html, /Realtime Schools/);
  assert.match(html, /Learn\. Grow\. Lead\./);
  assert.match(html, /complete campus management system/);
  assert.match(html, /Student Management/);
  assert.match(html, /Nothing happens unseen/);
});

test('the welcome names the platform, in the language chosen', async () => {
  // Campus OS (owner, 2026-11-01) replaced the three-language greeting.
  assert.match(render(), /Welcome to/);
  assert.match(render({ locale: 'hi' }), /आपका स्वागत है/);
});

test('where to go when the password is gone, which is not to us', async () => {
  // Multi-tenant: we cannot reset a password for a school's staff and should
  // not imply we can. Sending them to the office is the action that works.
  // Behind "Forgot your password?", which opens the same sentence.
  assert.match(render(), /Forgot your password\?/);
  assert.match(stringsFor('en').signIn.help, /Your school office can reset it/);
});

test('nothing claims the device is offline when nothing says it is', async () => {
  // `navigator.onLine === false`, not `!navigator.onLine`. A renderer with no
  // browser behind it has a navigator with no onLine at all, and the negation
  // would put a standing offline notice on a perfectly connected screen.
  assert.ok(!render().includes('This device has no connection'));
});

test('Google is the only single sign-on offered, and it is live', async () => {
  // Google works through Firebase (ADR-0030). Microsoft was removed by the
  // owner rather than left as a disabled button promising something unbuilt.
  const html = render();
  assert.match(html, /data-action="google"/);
  assert.doesNotMatch(html, /Microsoft/);
  assert.equal((html.match(/disabled=""/g) ?? []).length, 0);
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
  assert.equal(LOCALE_NAMES.ta, 'தமிழ்');
  assert.equal(LOCALE_NAMES.en, 'English');
  assert.match(render(), /English/);
  assert.match(render({ locale: 'hi' }), /हिन्दी/);
  assert.match(render({ locale: 'ta' }), /தமிழ்/);
  // English, Tamil, Hindi: the order the owner set for every language menu.
  assert.deepEqual([...LOCALES], ['en', 'ta', 'hi']);
});

test('the sign-in screen reads in Tamil', async () => {
  const tamil = render({ locale: 'ta' });
  assert.match(tamil, /உள்நுழைக/);
  assert.match(tamil, /கடவுச்சொல்/);
  assert.ok(!tamil.includes('Password'));
  assert.doesNotMatch(tamil, /पासवर्ड/);
});

test('the whole screen changes language, not just its title', async () => {
  const hindi = render({ locale: 'hi' });
  assert.match(hindi, /साइन इन करें/);
  assert.match(hindi, /पासवर्ड/);
  assert.ok(!hindi.includes('Password'));
});

// ----------------------------------------------------- what each answer means

/*
 * The failure path, one status at a time.
 *
 * This is the half of sign-in that is impossible to see in a screenshot and
 * easy to get wrong: five different facts arrive as numbers, and before
 * S1-WEB-31 three of them came out as "that school, email and password do not
 * go together" - including the two that were nobody's mistake.
 */
const { outcomeFor } = await import('../dist-test/auth/outcome.js');
const en = stringsFor('en');

test('a wrong password, an unreachable API and our own fault are three sentences', async () => {
  const wrong = outcomeFor('password', 401, en);
  const ours = outcomeFor('password', 500, en);
  assert.equal(wrong.text, en.signIn.wrongDetails);
  assert.equal(ours.text, en.signIn.ourFault);
  assert.notEqual(wrong.text, ours.text);
  // The third is the fetch that never returned a status at all, and it is the
  // screen's own message rather than one of these.
  assert.notEqual(en.signIn.unreachable, wrong.text);
  assert.notEqual(en.signIn.unreachable, ours.text);
});

test('a 500 never tells somebody their password is wrong', async () => {
  // Ten of those is a fifteen-minute lock for a fault that was never theirs.
  for (const step of ['password', 'verify']) {
    for (const status of [500, 502, 503]) {
      assert.equal(outcomeFor(step, status, en).text, en.signIn.ourFault);
    }
  }
});

test('an unknown school answers exactly as a known one does on the code path', async () => {
  // The rule the whole endpoint is shaped around. An unknown school is a 401
  // here, and reporting it would turn the login box into a way to ask which
  // schools are on the platform - so it has to be indistinguishable from the
  // 202 a real school gets.
  assert.deepEqual(outcomeFor('request', 401, en), outcomeFor('request', 202, en));
  assert.equal(outcomeFor('request', 401, en).kind, 'sent');
  // And the person who mistyped it is left something to do, shown to everybody
  // so that it cannot itself become the difference.
  assert.match(en.signIn.codeLate, /Check the school name/);
});

test('a throttled number is told to wait rather than told nothing', async () => {
  // The one refusal worth telling the truth about: codes are counted per
  // number whether or not the number belongs to anybody, so it gives nothing
  // away - and the screen used to say "sent, valid for five minutes" to
  // somebody no code was ever going to reach.
  const out = outcomeFor('request', 429, en);
  assert.equal(out.kind, 'problem');
  assert.equal(out.text, en.signIn.tooManyCodes);
  assert.notEqual(out.kind, 'sent');
});

test('a login that works and opens nothing is a refusal, not a wrong password', async () => {
  // The no-permission state, which on this screen can only take this shape.
  for (const step of ['password', 'request', 'verify']) {
    const out = outcomeFor(step, 403, en);
    assert.equal(out.tone, 'noPermission');
    assert.equal(out.text, en.signIn.noAccess);
  }
  assert.match(en.signIn.noAccess, /Ask your school office/);
});

test('a failed sign-in is said beside the button, tinted as the fact it is', async () => {
  /*
   * What the screen draws from an outcome. A wrong password is the error
   * state; a login that works and opens nothing is the no-permission state,
   * tinted as a door rather than a mistake. Both are an alert, because the
   * person has just pressed a button and is waiting for an answer.
   */
  const { SignInProblem } = await import('../dist-test/auth/SignInScreen.js');
  const draw = (status) => {
    const outcome = outcomeFor('password', status, en);
    assert.equal(outcome.kind, 'problem');
    return renderToStaticMarkup(h(SignInProblem, { problem: outcome }));
  };

  const wrong = draw(401);
  assert.match(wrong, /role="alert"/);
  assert.match(wrong, /data-state="error"/);
  assert.match(wrong, /--cos-state-error-bg/);
  assert.ok(wrong.includes(en.signIn.wrongDetails.replace(/'/g, '&#x27;')));

  const refused = draw(403);
  assert.match(refused, /data-state="no-permission"/);
  assert.match(refused, /--cos-state-no-permission-bg/);
  assert.ok(!refused.includes('--cos-state-error-bg'));

  // And the screen does not draw one before anything has been tried.
  assert.ok(!render().includes('role="alert"'));
});

test('a wrong code is about the code, not about everything already accepted', async () => {
  assert.equal(outcomeFor('verify', 401, en).text, en.signIn.wrongCode);
  assert.notEqual(outcomeFor('verify', 401, en).text, en.signIn.wrongDetails);
  assert.equal(outcomeFor('password', 200, en).kind, 'in');
  assert.equal(outcomeFor('verify', 200, en).kind, 'in');
});

test('every message on the failure path survives translation', async () => {
  // A status that renders an English sentence to a Hindi reader is the same
  // bug as a missing key, and it hides in the half of the screen nobody looks
  // at twice.
  const hi = stringsFor('hi');
  for (const step of ['password', 'request', 'verify']) {
    for (const status of [200, 202, 401, 403, 429, 500]) {
      const a = outcomeFor(step, status, en);
      const b = outcomeFor(step, status, hi);
      assert.equal(a.kind, b.kind, `${step} ${status} changed shape between languages`);
      if (a.kind === 'problem') {
        assert.equal(a.tone, b.tone);
        assert.notEqual(a.text, b.text, `${step} ${status} is English in Hindi`);
      }
    }
  }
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

  store.set('campus-os.locale', 'en');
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

/*
 * The number as the API takes it (S4-WEB-132). The owner typed 7538891944,
 * the API refused it as not E.164, and the screen said "code sent".
 */
const { phoneForSignIn } = await import('../dist-test/auth/phone.js');

test('a mobile typed the Indian way becomes +91 and ten digits', () => {
  for (const typed of ['7538891944', ' 75388 91944 ', '075388-91944', '917538891944', '+91 75388 91944', '+91-7538891944', '(+91) 75388.91944', '0091 7538891944']) {
    assert.equal(phoneForSignIn(typed), '+917538891944', typed);
  }
  assert.equal(phoneForSignIn('+44 20 7946 0958'), '+442079460958', 'a number with its own country code is kept');
});

test('what is not a mobile is refused on the screen, not sent', () => {
  for (const typed of ['', '12345', '5538891944', '75388919444', '+0123456789', 'seven five three', '+91 75388 9194x']) {
    assert.equal(phoneForSignIn(typed), null, typed);
  }
});

test('a code request the API cannot read is not "sent"', () => {
  const out = outcomeFor('request', 400, en);
  assert.equal(out.kind, 'problem');
  assert.equal(out.text, en.signIn.checkSchoolAndPhone);
});
