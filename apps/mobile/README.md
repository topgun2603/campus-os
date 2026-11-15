# apps/mobile

The parent, student and teacher apps: one Flutter codebase, three flavors
(`docs/stack-blueprint.html`, section 04). The Learn app is its own project,
`apps/learn_app`, and what the two share - sign-in, the API client, sync, the
tokens and kit, the strings, the course store and lesson player - is
`packages/mobile_core` (S4-MOB-07, ADR-0025).

| Flavor | Android application id | Launcher name |
| --- | --- | --- |
| `parent` | `com.lurasoftwaresolutions.parent` | Campus OS Parent |
| `student` | `com.lurasoftwaresolutions.student` | Campus OS Student |
| `teacher` | `com.lurasoftwaresolutions.teacher` | Campus OS Teacher |

Each has its own launcher icon and splash, drawn as vectors from one shared
mark - the design system's lime tile with the app's glyph (heart, mortarboard,
tick) on its accent ink - in `android/app/src/main/res` (`ic_launcher_*`,
`launch_background`, `values-v31/styles.xml` for the Android 12+ splash). The
colours and the glyph are per flavor in `android/app/src/<flavor>/res/values/
brand.xml`; `AppMark` draws the same mark in Flutter (`Flavor.glyph`).

iOS flavors are `S3-MOB-11`; until then `--flavor` works on Android only.

## Run it

```bash
corepack pnpm mobile:client      # once, and whenever contracts/openapi.json changes
cd apps/mobile
flutter pub get
flutter run --flavor teacher --dart-define-from-file=env/dev.json
```

`mobile:client` generates the Dart API client into `contracts/dart` (Docker
for openapi-generator, then `build_runner`). It is not committed, and
`flutter pub get` fails on a missing path until it exists.

## Where things come from

- **The look** is the kit in `lib/src/ui/` (S3-MOB-15): every screen is built
  from it, and [docs/design.md](docs/design.md) says what each piece is for.
  A debug build has a gallery of every component in every state - run with
  `--dart-define=COS_GALLERY=true`, or account menu → Design kit.
- **The theme** is `lib/src/theme/cos_tokens.dart`, generated from
  `packages/tokens/src/tokens.json` by `pnpm --filter @campus-os/tokens
  build:dart` and committed, so running the app needs no Node. CI regenerates
  it and fails on a diff. Read it with `context.tokens` (or
  `CosTokens.of(context)`), plus `CosMobileType`, `CosMobileLayout`,
  `CosSpace`, `CosMobileRadius` and `CosMotion` for what does not change with
  the theme. Each flavour lays its accent over it (`Flavor.accent`: parent
  plum, student indigo, teacher teal). A colour or size written into a widget
  is a bug.
- **The fonts** are bundled in `assets/fonts` (Plus Jakarta Sans, Noto Sans
  Devanagari for Hindi, JetBrains Mono; SIL OFL, licences beside them).
- **The API base URL** is the compile-time define `API_BASE_URL`, one file per
  environment under `env/`. A debug build without it talks to the emulator's
  host (`10.0.2.2:3000`); a release build without it, or with plain http,
  refuses to start.
- **The flavor** reaches Dart as `appFlavor` from `--flavor`; `lib/main.dart`
  is the one entry point.
- **Sign-in** is school code, phone, one-time code - or school code, email and
  password for a login that has one (S4-MOB-33) - in
  `packages/mobile_core/lib/auth/`, the same in all three apps. Tokens live in
  `flutter_secure_storage` and nowhere else. `AuthInterceptor` puts the token
  on every request the contract marks as
  signed in, refreshes it shortly before it expires or once after a 401, and
  never runs two refreshes at once (refresh tokens are single use). A refresh
  the server refuses signs the person out; one that cannot reach the server
  keeps the session, because the phone being offline is not the token being
  bad. The API answers a wrong, expired or burned code with the same 401 on
  purpose, so `SignInController` tells them apart from what the phone knows:
  when the code was sent, how long it lasts, and the five tries.
- **The parent's children** come from `GET /v1/me/children`. The chosen one is
  `selectedChildProvider`, kept in secure storage, and removed on sign-out
  with the tokens.
- **The course store** (`lib/src/learn/`, parent and student apps only) is
  `/learn`: browse and search by class and subject, a course with the
  server's price and GST, buying, and the lesson player. In the parent app it
  acts for the selected child. Buying opens the order on the API and hands it
  to Razorpay's own sheet (`razorpay_flutter`); the sheet's verdict is only a
  hint, and the seat is shown once `GET /v1/learning/purchases/{id}` says
  paid. Lessons play the playback grant's short-lived link through
  `video_player`, fetching a fresh grant once if it expires mid-lesson.
  Watch progress is a per-child, per-lesson tally in the local database
  (`progress_queue.dart`), sent through the outbox with a stable idempotency
  key and removed on sign-out. Every screen is reached through `LearnGateway`, so tests fake it.
- **Local data** is a Drift (SQLite) database per signed-in person, filled
  from the API's change feed and resumed from a cursor; sign-out deletes it.
  `localDatabaseProvider` and the `LocalReads` streams are what screens read;
  `syncControllerProvider` says whether the phone is offline. How it works,
  the feed contract it assumes, and how to add a table: `docs/sync.md`. The
  generated code is committed: `dart run build_runner build` after changing a
  table. `/debug/sync` shows each table's cursor, rows and last error.
- **Writes** go through the outbox (`outboxProvider`): an idempotency key and
  a client timestamp per change, sent in order per thing changed, retried
  safely, and shown as "will send when online" until the server has them
  (`outboxEntityProvider`). Never call a write endpoint from a screen.
  `docs/sync.md`, "The outbox".
- **Strings** are English and Hindi in `lib/src/l10n/*.arb`. `flutter pub get`
  regenerates `app_localizations*.dart` (`l10n.yaml`); commit the result. A
  string written into a widget is a bug, like a colour.

## Updates and the forced-upgrade gate

Updates go through the Play Store (DEC-04, no Shorebird). Every request sends
`X-App-Build` (the versionCode from `--build-number`) and `X-App-Flavor`. When
the build is below the floor a platform operator or the school has set, the
API answers **426** with the store link, and the app swaps whatever is on
screen for the update screen (`lib/src/upgrade/`). Raise the floor with
`PUT /v1/platform/app-builds/<flavor>` after a release that breaks the
contract; a school can only make its own floor stricter, with
`PUT /v1/app-builds/<flavor>`.

## Checks

```bash
flutter analyze
flutter test                         # goldens included (test/golden)
flutter test --update-goldens test/golden   # after an intended visual change
corepack pnpm mobile:goldens         # and Linux's set, which CI checks (Docker)
```

Goldens are kept per platform (`test/golden/goldens/{windows,linux}`):
Windows and Linux draw text differently enough that one set cannot serve
both.

## Not here yet

Feeds for timetable, results, chat and the
LMS `S3-MOB-13`; the real home screens
`S3-MOB-06`/`07`/`08`. The rest of the course store - open learners, pupils,
the course discussion, lessons that are not video - is `S3-MOB-14`, waiting
on `S3-API-18` to `17`: today the API refuses a parent's progress packets
(they wait on the phone) and refuses the student app's store outright. A list of schools to pick from at sign-in needs a public
endpoint the API does not have; until then the school code is typed.
