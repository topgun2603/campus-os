# apps/mobile

The parent, student and teacher apps: one Flutter codebase, three flavors
(`docs/stack-blueprint.html`, section 04).

| Flavor | Android application id | Launcher name |
| --- | --- | --- |
| `parent` | `in.aischool.parent` | AI School Parent |
| `student` | `in.aischool.student` | AI School Student |
| `teacher` | `in.aischool.teacher` | AI School Teacher |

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

- **The theme** is `lib/src/theme/ais_tokens.dart`, generated from
  `packages/tokens/src/tokens.json` by `pnpm --filter @ai-school/tokens
  build:dart` and committed, so running the app needs no Node. CI regenerates
  it and fails on a diff. Read it with `AisTokens.of(context)`, plus
  `AisType`, `AisSpace`, `AisRadius` and `AisMotion` for what does not change
  with the theme. A colour or size written into a widget is a bug.
- **The API base URL** is the compile-time define `API_BASE_URL`, one file per
  environment under `env/`. A debug build without it talks to the emulator's
  host (`10.0.2.2:3000`); a release build without it, or with plain http,
  refuses to start.
- **The flavor** reaches Dart as `appFlavor` from `--flavor`; `lib/main.dart`
  is the one entry point.

## Checks

```bash
flutter analyze
flutter test
```

## Not here yet

Sign-in `S3-MOB-05`; local database and sync `S3-MOB-02`/`03`/`04`; the real
home screens `S3-MOB-06`/`07`/`08`.
