import 'package:flutter/widgets.dart';
import 'package:flutter_riverpod/flutter_riverpod.dart';

import 'l10n/app_localizations.dart';
import 'store.dart';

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

  /// Picks [locale] outright: the learning app offers three languages, so a
  /// switch between two will not do.
  Future<void> set(Locale locale) async {
    state = AsyncData(locale);
    await _store.write(StoreKeys.locale, locale.languageCode);
  }

  /// English to Hindi and back, from whichever is showing now.
  Future<void> toggle(Locale showing) async {
    final next = showing.languageCode == 'hi' ? 'en' : 'hi';
    state = AsyncData(Locale(next));
    await _store.write(StoreKeys.locale, next);
  }
}
