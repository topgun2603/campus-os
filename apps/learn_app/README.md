# apps/learn_app

The Learn app, on its own: its own Flutter project, version and release
(S4-MOB-07, ADR-0025). What it shares with the school apps (`apps/mobile`) -
sign-in and the session, the generated API client, sync, the design tokens and
kit, the strings in every language, and the course store and lesson player -
is `packages/mobile_core`. Its own screens are `lib/src/learn_app/`, its route
table `lib/src/router.dart`.

| Flavor | Android application id | iOS bundle id | Launcher name |
| --- | --- | --- | --- |
| `learn` | `com.lurasoftwaresolutions.learn` | `com.lurasoftwaresolutions.learn` | Learn (a placeholder until it is named) |

A white-label customer gets a flavor of its own beside `learn` (S4-MOB-15):
same code, its own application id, name, colours and launcher mark.

```bash
# From the brand the LMS operator keeps (GET /v1/platform/brands, S4-PUB-24):
node scripts/white-label-app.mjs add bright --app-id com.bright.learn --brand brand.json --api https://api.bright.example
node scripts/white-label-app.mjs build bright      # release bundle + build/white-label/bright/LISTING.md
node scripts/white-label-app.mjs list
```

`add` writes `brands/<key>.json`: Gradle makes a flavor of each file
(`android/app/build.gradle.kts`), and the same file is the build's
`--dart-define-from-file`, which `lib/src/white_label.dart` turns into the
app's name and look. The brand's proven domain (`COS_BRAND_HOST`) goes with
every catalogue read (`packages/mobile_core/lib/brand_scope.dart`), so the app
lists the customer's courses alone, as their LMS site does; a brand that does
not list the whole marketplace has no Shorts tab (S4-MOB-18). Add the brand
again after its domain is proven, or the build has no host to send. The upload key is `brands/<key>.keystore.properties`
(`storeFile`, `storePassword`, `keyAlias`, `keyPassword`), on the build
machine only; without it the bundle is debug-signed and the checklist says
so. Publishing is a person's job, from the checklist.

The Learn app is the Udemy-style app for school students and teachers, sold on its
own Play listing (S3-MOB-20). It is not a school's: sign-up is a phone code in
the open learning tenant, behind an age question (an adult signs up; under 18
a parent signs up first and adds the child with consent), in English, Tamil and
Hindi. It wears a brand of its own (`tokens.json`, `brand.learn`: leaf green
on a mint canvas, a sunflower-yellow call to action carrying dark ink) rather
than an accent, and its route table lists no school screen - a deep link to a
register, a fee or a bus cannot open in it. Since S3-MOB-21 it reads the open
catalogue (`/v1/open/...`) through the same store screens (`OpenLearnGateway`,
chosen by flavor), buys for the parent or a child chosen in the header, and
has its own pages behind You: purchases and refunds, the family with consent,
linked schools, privacy (`lib/src/learn_app/`).

Its screens are its own (`lib/src/learn_app/`), and where it shares one with
the school apps - a course, a lesson - the shared screen keeps its data and
lays itself out with the learning app's pieces when that theme is in force
(`packages/mobile_core/lib/learn_app/learn_course_parts.dart`). Its motion is `learn_motion.dart` on top of the
kit's: a welcome that floats for a few breaths and comes to rest, staggered
arrivals, bars that fill and figures that count, a bar whose pill slides, its
own page transition (`packages/mobile_core/lib/theme/learn_transitions.dart`) and confetti on signing in,
on paying and on finishing a course. Every piece honours "remove animations"
by drawing its final state at once, and nothing loops.

## Run it

```bash
corepack pnpm mobile:client      # once, and whenever contracts/openapi.json changes
cd apps/learn_app
flutter pub get
flutter run --flavor learn --dart-define-from-file=env/dev.json
```

## Release it

Versioned on its own in `pubspec.yaml`. Tag `learn-app-v<version>` (the
pubspec's version) and `.github/workflows/learn-app-release.yml` analyzes,
tests and builds the Android bundle; nothing from the school apps rides along.

## Goldens

`flutter test --update-goldens test/golden` regenerates this machine's set;
`pnpm mobile:goldens learn_app` regenerates Linux's, which CI checks.
