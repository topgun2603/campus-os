# packages/mobile_core

What the school apps (`apps/mobile`) and the Learn app (`apps/learn_app`) share
(S4-MOB-07, ADR-0025): sign-in and the session (`auth/`), the generated API
client's setup (`api.dart`), the offline outbox and the encrypted local
database (`sync/`), the design tokens, theme and UI kit (`theme/`, `ui/`), the
strings in English, Hindi and Tamil (`l10n/`), push, the forced-upgrade gate,
and the course store and lesson player both apps show (`learn/`, `learn_app/`).
The bundled faces are `lib/fonts`; each app declares them in its own pubspec.

It holds nothing that only one app uses, and nothing in it imports either app:
an app depends on the core, never the reverse.

Generated and committed, so a build needs no generator:

- `l10n/app_localizations*.dart` from `l10n/*.arb` (`flutter pub get`, `l10n.yaml`)
- `sync/*.g.dart`, Drift's code for the local database (`dart run build_runner build`)
- `theme/ais_tokens.dart` from `packages/tokens/tokens.json`
  (`pnpm --filter @ai-school/tokens build:dart`)
