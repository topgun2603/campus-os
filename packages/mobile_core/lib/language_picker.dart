import 'package:flutter/material.dart';
import 'package:flutter_riverpod/flutter_riverpod.dart';

import 'l10n/app_localizations.dart';
import 'locale.dart';
import 'theme/cos_tokens.dart';
import 'ui/kit.dart';

/// The school apps' language choice (S4-MOB-38): a sheet listing English,
/// Tamil and Hindi in that order, each in its own script, the one on screen
/// ticked. Opened from the sign-in screen, the account menu and the drawer,
/// so whoever picked the wrong one can always get back.
Future<void> pickLanguage(BuildContext context, WidgetRef ref) {
  final l = AppLocalizations.of(context);
  final current = Localizations.localeOf(context).languageCode;
  return showAisSheet<void>(
    context,
    title: l.youLanguage,
    builder: (sheet) => Column(
      mainAxisSize: MainAxisSize.min,
      children: [
        for (final (code, name) in appLanguages)
          ListTile(
            key: Key('language-option-$code'),
            minTileHeight: CosMobileLayout.touchTarget,
            contentPadding: const EdgeInsets.symmetric(
              horizontal: CosMobileLayout.gutter,
            ),
            title: Text(name, style: CosMobileType.body),
            selected: code == current,
            trailing: code == current
                ? Icon(
                    Icons.check_rounded,
                    color: Theme.of(sheet).colorScheme.primary,
                  )
                : null,
            onTap: () {
              ref.read(localeProvider.notifier).set(Locale(code));
              Navigator.of(sheet).pop();
            },
          ),
      ],
    ),
  );
}
