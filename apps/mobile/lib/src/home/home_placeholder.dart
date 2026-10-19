import 'package:flutter/material.dart';
import 'package:flutter_riverpod/flutter_riverpod.dart';

import '../auth/auth_controller.dart';
import '../l10n/app_localizations.dart';
import '../theme/ais_tokens.dart';

/// The shape every flavor's home shares until its real screen arrives.
///
/// Structure only. The screens themselves are S3-MOB-06 (parent), S3-MOB-07
/// (student) and S3-MOB-08 (teacher); this says which one is coming so a
/// build handed to somebody does not look finished when it is not.
class HomePlaceholder extends StatelessWidget {
  const HomePlaceholder({
    super.key,
    required this.title,
    required this.section,
    required this.arrivesIn,
    this.header,
  });

  final String title;

  /// The section label above the title, e.g. "PARENT".
  final String section;

  /// The backlog item that builds the real screen.
  final String arrivesIn;

  /// Drawn above the placeholder card: the parent app's selected child.
  final Widget? header;

  @override
  Widget build(BuildContext context) {
    final t = AisTokens.of(context);
    final text = Theme.of(context).textTheme;
    final l = AppLocalizations.of(context);

    return Scaffold(
      appBar: AppBar(title: Text(title), actions: const [SignOutMenu()]),
      body: SafeArea(
        child: ListView(
          padding: const EdgeInsets.all(AisSpace.loose),
          children: [
            if (header != null) ...[
              header!,
              const SizedBox(height: AisSpace.loose),
            ],
            Card(
              child: Padding(
                padding: const EdgeInsets.all(AisSpace.loose),
                child: Column(
                  mainAxisSize: MainAxisSize.min,
                  crossAxisAlignment: CrossAxisAlignment.start,
                  children: [
                    Text(
                      section.toUpperCase(),
                      style: text.labelSmall?.copyWith(color: t.colorTextFaint),
                    ),
                    const SizedBox(height: AisSpace.tight),
                    Text(title, style: text.titleMedium),
                    const SizedBox(height: AisSpace.tight),
                    Text(
                      l.homeArrivesIn(arrivesIn),
                      style: text.bodyMedium?.copyWith(color: t.colorTextMuted),
                    ),
                  ],
                ),
              ),
            ),
          ],
        ),
      ),
    );
  }
}

/// Sign-out, one tap behind a menu so it is not hit by accident: signing back
/// in costs an SMS.
class SignOutMenu extends ConsumerWidget {
  const SignOutMenu({super.key});

  @override
  Widget build(BuildContext context, WidgetRef ref) {
    final l = AppLocalizations.of(context);
    return PopupMenuButton<void>(
      key: const Key('account-menu'),
      itemBuilder: (context) => [
        PopupMenuItem<void>(
          key: const Key('sign-out'),
          onTap: () => ref.read(authControllerProvider.notifier).signOut(),
          child: Text(l.signOut),
        ),
      ],
    );
  }
}
