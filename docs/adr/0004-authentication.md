# 4. Two ways in, asymmetric tokens, and one hole in row level security

Date: 2026-09-06 · Status: accepted · Item: S1-API-02

## Context

Ten roles sign in to this system, and they are not alike. Parents open the app a
few times a term, on a handset that may be shared with the person they are
signing in as, and will not remember a password. Office staff sign in every
morning and several times a day; an SMS round trip each time is unusable.

Sign-in also happens before there is a tenant context, which is awkward in a
system where `S1-DAT-03` made "no tenant" mean "no rows".

## Decisions

**Phone and a one-time code for parents, email and password for staff.** Both
produce the same session, so nothing downstream cares which was used - except
`auth_session.method`, recorded so that a future policy like "staff passwords
expire, parent sessions do not" has something to act on.

**scrypt from `node:crypto`, not argon2id or bcrypt.** argon2id is the usual
first recommendation and would be defensible. It is also a native module needing
prebuilt binaries for every platform this is developed and deployed on, and a
password hash is a bad place to find a build problem. scrypt is memory-hard,
accepted by OWASP, and already present. Parameters live in the hash string
(`scrypt$32768$8$1$…`), so they can be raised without invalidating anyone: an
old hash verifies with its own settings and is rewritten on the next successful
sign-in.

**EdDSA access tokens, not HS256.** With a shared secret, every service that can
verify a token can also forge one. The FastAPI AI gateway will eventually need
to verify these, and asymmetric signing means it gets only a public key. A few
lines now; a breaking change to every issued token later.

**Refresh tokens are opaque random bytes, not JWTs.** There is nothing to read
in one - it is looked up in `auth_session`, which is what actually decides
whether the session is alive. A JWT would add a signature to check and claims
that could disagree with that row. They are stored as SHA-256 rather than
scrypt: 256 bits of randomness has nothing to guess, so a slow hash would only
make every refresh cost 100ms.

**Refresh rotates, and reuse revokes everything.** Each refresh issues a new
token and revokes the presented one. If an already-used token comes back, that
is a replay or a stolen token racing the real client, and there is no way to
tell which holder is legitimate - so every session for that user ends and both
must sign in again. Annoying once, much better than leaving a thief signed in.

**One `SECURITY DEFINER` function, `app_resolve_tenant(slug)`.** Sign-in cannot
have a tenant context, and the policies correctly return nothing from `tenant`
without one. This is the exception, written as a keyhole: it takes a slug,
returns an id or NULL, reads no other column, touches no other table, and runs
with a fixed `search_path` so nothing can be shadowed into it. Calling it
repeatedly reveals which subdomains exist, which DNS already answers.

**Deny by default.** The guard is registered with `APP_GUARD` and routes opt out
with `@Public()`. The alternative - a guard applied route by route - leaves each
new endpoint open until someone remembers, and nothing fails when they do not.

**Context is established in middleware, not an interceptor.** An interceptor
returns an Observable that Nest subscribes to outside the `AsyncLocalStorage`
store, so the context would be gone by the time a handler ran. Calling `next()`
inside the store keeps guards, pipes and the handler within it.

## Consequences

- **Failures are deliberately uninformative.** An unknown number, an unknown
  school and a wrong password all produce the same response as a wrong code.
  Anything else turns sign-in into a way to ask which children attend a school.
  Throttling is the one exception: someone who is not attacking needs to know to
  wait. Two tests assert that the responses are byte-identical.
- **A code request always succeeds.** Even for a number belonging to nobody. The
  challenge is created, and a correct code for a non-user still fails at the
  end.
- **Six digits is safe only because of the limits around it.** Five attempts,
  five minutes, three codes per number per quarter hour, and the challenge is
  burned on the last failed attempt rather than left alive until it expires.
  These are columns on `otp_challenge`, not application logic, so no code path
  can skip them.
- **Branch scope is a claim, resolved at sign-in.** `'*'` for a tenant-wide
  grant, otherwise the list of campuses. It goes stale between sign-ins, which
  is the trade for not querying `role_grant` on every request; access tokens
  last fifteen minutes, which bounds it.
- **Sending SMS is somebody else's item.** `OtpSender` is an abstract class with
  a logging implementation that refuses to run in production. Indian SMS needs
  DLT-registered templates through a provider (`S2-OPS-03`), and registration
  takes weeks. Everything else was built and tested against the interface.
- **Signing keys must be configured in production.** Unset, the API generates an
  ephemeral pair - fine in development, catastrophic across replicas, so
  `main.ts` refuses to start without them when `NODE_ENV=production`.

## Rejected

**A session cookie instead of tokens.** Three Flutter apps and a React console
across per-tenant subdomains; cookies would mean per-subdomain cookie scope,
CSRF protection on every mutation, and a mobile story that fights the platform.

**Storing OTP codes in Redis.** Redis is already in the stack, and expiry would
be free. But the attempt counter, the throttle window and the challenge would
then live somewhere with no transaction shared with the audit write - and a
sign-in attempt that is not recorded is exactly what an attacker wants.

**Argon2 via `@node-rs/argon2`.** Prebuilt binaries make it viable. Revisit if
password sign-in ever becomes the dominant path; scrypt's parameters can be
raised in the meantime without a migration.
