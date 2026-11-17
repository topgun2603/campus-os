import 'dart:convert';
import 'dart:io';

import 'package:campus_os_mobile_core/l10n/app_localizations.dart';
import 'package:campus_os_mobile_core/locale.dart';
import 'package:flutter/widgets.dart';
import 'package:flutter_test/flutter_test.dart';

/// Tamil beside English and Hindi (S4-MOB-38): the order every language menu
/// lists, that Tamil has a word wherever Hindi has one, and that the apps
/// load it.
Map<String, dynamic> _arb(String language) =>
    jsonDecode(
          File(
            '../../packages/mobile_core/lib/l10n/app_$language.arb',
          ).readAsStringSync(),
        )
        as Map<String, dynamic>;

void main() {
  test('English, Tamil, Hindi, each named in its own script', () {
    expect(appLanguages.map((l) => l.$1), ['en', 'ta', 'hi']);
    expect(appLanguages.map((l) => l.$2), ['English', 'தமிழ்', 'हिन्दी']);
    expect(languageName('ta'), 'தமிழ்');
    expect(
      languageName('fr'),
      'English',
      reason: 'an unknown code reads as English',
    );
  });

  test('the apps speak all three', () {
    expect(
      AppLocalizations.supportedLocales.map((l) => l.languageCode),
      containsAll(<String>['en', 'ta', 'hi']),
    );
  });

  test(
    'Tamil has every message Hindi has, with the same placeholders, and none in Hindi',
    () {
      final hi = _arb('hi');
      final ta = _arb('ta');
      final en = _arb('en');
      final missing = hi.keys.where((k) => !ta.containsKey(k)).toList();
      expect(missing, isEmpty);
      final devanagari = RegExp('[ऀ-ॿ]');
      final placeholder = RegExp(r'\{(\w+)[},]');
      for (final key in ta.keys.where((k) => !k.startsWith('@'))) {
        final value = ta[key] as String;
        expect(devanagari.hasMatch(value), isFalse, reason: '$key is in Hindi');
        final want = placeholder
            .allMatches(en[key] as String)
            .map((m) => m[1])
            .toSet();
        final got = placeholder.allMatches(value).map((m) => m[1]).toSet();
        expect(got, want, reason: '$key placeholders');
      }
    },
  );

  test('a Tamil reader reads Tamil, plurals included', () {
    final ta = lookupAppLocalizations(const Locale('ta'));
    final en = lookupAppLocalizations(const Locale('en'));
    expect(ta.signOut, 'வெளியேறு');
    expect(ta.youLanguage, 'மொழி');
    expect(ta.attemptsLeft(1), '1 முயற்சி மீதம்');
    expect(ta.attemptsLeft(3), '3 முயற்சிகள் மீதம்');
    expect(RegExp('[஀-௿]').hasMatch(ta.accountNotifications), isTrue);
    expect(ta.accountNotifications, isNot(en.accountNotifications));
  });
}
