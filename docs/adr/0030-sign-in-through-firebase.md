# 30. Sign-in through Firebase: Google, phone codes and email links

Date: 2026-11-01 · Status: accepted · Item: S4-API-47

## Context

The console's Google and Microsoft buttons had been drawn and disabled since
S1-WEB-04, waiting on S2-API-06. Phone codes go out through AWS (ADR-0008),
and AWS cannot deliver one to an Indian number until the DLT registration -
paperwork, not code - is done. The owner asked on 2026-11-01 for OTP, email
and Google sign-in through Firebase, and created the project `campus-os-64417`.

## Decision

**Firebase proves who somebody is; the API decides whether they belong.**

1. A client signs in with Firebase - Google today, then a phone code or an
   email link - and sends the Firebase ID token to `POST /v1/auth/firebase`
   with the school's slug.
2. The API verifies the token itself: Google's public keys, issuer
   `https://securetoken.google.com/<project>`, audience the project, not
   expired. No Firebase server SDK and no service account - nothing secret on
   the API's side.
3. It finds the person among that school's users by the verified phone or the
   verified email. An unverified email proves nothing and is ignored.
4. A match starts the API's own session (`auth_session.method = 'firebase'`),
   exactly as an OTP or a password does, so roles, grants and RLS are
   untouched. No match is refused in the same words as a wrong code, so the
   endpoint cannot be used to ask who attends a school.
5. Firebase's own session is signed out at once on the client; only the
   API's session is kept.

`FIREBASE_PROJECT_ID` turns it on. Unset, the endpoint answers 503.

## Rejected

- **Firebase as the session.** Its tokens would have to carry tenants,
  branches and grants, which live in Postgres (ADR-0006). Two session systems
  is how a revoked teacher keeps access.
- **Creating users from a Firebase sign-in.** A school decides who its people
  are; a Google account that is not on the roll gets "ask your school office".
  The Learn app's parent sign-up keeps its own path.
- **Firebase Admin SDK.** It needs a service account key on the server to do
  what three JWT checks already do.

## Consequences

- Google sign-in works on the console once Google is enabled in the Firebase
  console and the console's domain is an authorised domain there.
- Phone codes through Firebase can replace AWS for sign-in while DLT is
  pending; that is the next step, on the apps, and needs the Android apps'
  SHA fingerprints registered in Firebase.
- Firebase has no emailed six-digit code; email sign-in is a link.
- Microsoft stays disabled until it is set up the same way.

## Addendum, 2026-11-02 (S4-PUB-26): the marketplace signs up as well

The "Rejected: creating users from a Firebase sign-in" above is about
schools, and still holds there. The learning marketplace is different: its
accounts are made by the people themselves (ADR-0020), so on the marketplace
a proved email may also *sign up*.

- `POST /v1/creator/signin/firebase` signs a proved email in to the open
  learning account or the creator tenant that holds it. A proved email with
  no account is told so (`reason: no_account`): only its owner can hold the
  proof, so the answer reveals nothing.
- `POST /v1/open/signup/firebase` makes an adult's open learning account
  with the email and no phone. The 18+ confirmation is required as on the
  phone sign-up; children still never sign up.
- A teacher still opens a creator tenant with a phone code - payouts go to a
  person reachable by phone. `firebaseIdToken` beside the code (sign-up or
  sign-in) adds the email; migration 0238 keeps it on the tenant as
  `creator_email` and records each proof in `firebase_proof`. The database
  answers "which teacher has this email" only to a transaction that has just
  recorded a proof of it, as 0188 does for a spent code.
- Refusals carry a machine `reason`: `firebase_off`, `firebase_token`,
  `no_account`, `disabled`.
- The email link needs "Email link (passwordless sign-in)" switched on under
  Email/Password in the Firebase console; until then Firebase answers
  `OPERATION_NOT_ALLOWED` and the pages say email sign-in is not on yet.
