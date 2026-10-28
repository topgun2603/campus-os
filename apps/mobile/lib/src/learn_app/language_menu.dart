import 'package:flutter/material.dart';
import 'package:flutter_riverpod/flutter_riverpod.dart';

import '../l10n/app_localizations.dart';
import '../locale.dart';
import '../theme/ais_tokens.dart';
import '../ui/kit.dart';

/// The languages the learning app speaks, each in its own script. Native
/// names are not translated: somebody who cannot read the current language
/// must still find theirs.
const learnLanguages = <(String code, String name)>[
  ('en', 'English'),
  ('ta', 'தமிழ்'),
  ('hi', 'हिन्दी'),
];

/// A menu of the learning app's languages (S3-MOB-20): the app is offered in
/// three, where the school apps switch between two. [onInk] draws it for the
/// ink header of the sign-in screen.
class LanguageMenu extends ConsumerWidget {
  const LanguageMenu({super.key, this.onInk = false});

  final bool onInk;

  @override
  Widget build(BuildContext context, WidgetRef ref) {
    final t = context.tokens;
    final l = AppLocalizations.of(context);
    final current = Localizations.localeOf(context).languageCode;
    final name = learnLanguages
        .firstWhere((e) => e.$1 == current, orElse: () => learnLanguages.first)
        .$2;
    final colour = onInk ? t.colorTextOnInk : t.colorTextPrimary;
    return PopupMenuButton<String>(
      key: const Key('language-menu'),
      tooltip: l.youLanguage,
      onSelected: (code) => ref.read(localeProvider.notifier).set(Locale(code)),
      itemBuilder: (context) => [
        for (final (code, label) in learnLanguages)
          CheckedPopupMenuItem<String>(
            key: Key('language-$code'),
            value: code,
            checked: code == current,
            child: Text(label),
          ),
      ],
      child: ConstrainedBox(
        constraints: const BoxConstraints(
          minHeight: AisMobileLayout.touchTarget,
        ),
        child: Container(
          padding: const EdgeInsets.symmetric(horizontal: 16),
          decoration: onInk
              ? BoxDecoration(
                  border: Border.all(color: t.colorTextOnInkMuted),
                  borderRadius: BorderRadius.circular(999),
                )
              : null,
          child: Row(
            mainAxisSize: MainAxisSize.min,
            children: [
              Icon(Icons.translate_rounded, size: 18, color: colour),
              const SizedBox(width: 6),
              Text(name, style: AisMobileType.label.copyWith(color: colour)),
              Icon(Icons.arrow_drop_down_rounded, color: colour),
            ],
          ),
        ),
      ),
    );
  }
}
