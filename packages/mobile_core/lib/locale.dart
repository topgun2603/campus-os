import 'package:flutter/widgets.dart';
import 'package:flutter_riverpod/flutter_riverpod.dart';

import 'l10n/app_localizations.dart';
import 'store.dart';

/// The languages the apps speak, in the order every menu lists them: English,
/// Tamil, Hindi (owner, 2026-11-16). Each is named in its own script, because
/// somebody who cannot read the language on screen must still find theirs.
const appLanguages = <(String code, String name)>[
  ('en', 'English'),
  ('ta', 'தமிழ்'),
  ('hi', 'हिन्दी'),
];

/// [code]'s name in its own script; English for a code the apps do not speak.
String languageName(String code) => appLanguages
    .firstWhere((e) => e.$1 == code, orElse: () => appLanguages.first)
    .$2;

/// The language the person picked, or null to follow the phone.
///
/// Picked on the sign-in screen, because that is where somebody who does not
/// read English first meets the app.
final localeProvider = AsyncNotifierProvider<LocaleController, Locale?>(
  LocaleController.new,
);

class LocaleController extends AsyncNotifier<Locale?> {
  KeyValueStore get _store => ref.read(keyValueStoreProvider);

  @override
  Future<Locale?> build() async {
    final code = await _store.read(StoreKeys.locale);
    final supported = AppLocalizations.supportedLocales.map(
      (l) => l.languageCode,
    );
    return code != null && supported.contains(code) ? Locale(code) : null;
  }

  /// Picks [locale] outright. There are three languages, so a switch between
  /// two will not do (the English-Hindi toggle went with Tamil, S4-MOB-38).
  Future<void> set(Locale locale) async {
    state = AsyncData(locale);
    await _store.write(StoreKeys.locale, locale.languageCode);
  }
}
