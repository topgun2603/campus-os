import 'package:flutter/material.dart';
import 'package:flutter_riverpod/flutter_riverpod.dart';

import 'package:campus_os_mobile_core/l10n/app_localizations.dart';
import 'package:campus_os_mobile_core/learn/learn_widgets.dart';
import 'package:campus_os_mobile_core/theme/ais_tokens.dart';
import 'package:campus_os_mobile_core/ui/kit.dart';
import 'package:campus_os_mobile_core/learn_app/learn_kit.dart';
import 'package:campus_os_mobile_core/learn_app/open_models.dart';
import 'open_providers.dart';

/// The consent a form asks for, shown in full before the box is ticked
/// (GET /v1/open/consent-texts/{purpose}). The version shown is the version
/// the form sends; if the server has a newer one by then, it refuses (409)
/// and the form shows this again, re-read, with the box cleared.
class ConsentBlock extends ConsumerWidget {
  const ConsentBlock({
    super.key,
    required this.purpose,
    required this.agreed,
    required this.onAgreed,
  });

  final ConsentPurpose purpose;
  final bool agreed;
  final ValueChanged<bool> onAgreed;

  @override
  Widget build(BuildContext context, WidgetRef ref) {
    final l = AppLocalizations.of(context);
    final t = context.tokens;
    final text = ref.watch(consentTextProvider(purpose));
    return switch (text) {
      AsyncData(:final value) => AisCard(
        key: const Key('consent-text'),
        child: Column(
          crossAxisAlignment: CrossAxisAlignment.stretch,
          children: [
            Row(
              children: [
                const LearnIconDisc(icon: Icons.shield_rounded, size: 40),
                const SizedBox(width: AisSpace.base),
                Expanded(
                  child: Text(
                    l.learnConsentTitle,
                    style: context
                        .scripted(AisMobileType.subtitle)
                        .copyWith(
                          color: t.colorTextPrimary,
                          fontWeight: FontWeight.w800,
                        ),
                  ),
                ),
              ],
            ),
            const SizedBox(height: AisSpace.base),
            // In full, as the API asks: nothing folded away.
            Text(
              value.body,
              style: AisMobileType.body.copyWith(color: t.colorTextSecondary),
            ),
            const SizedBox(height: AisSpace.tight),
            Text(
              l.learnConsentVersion(value.version),
              style: AisMobileType.caption.copyWith(color: t.colorTextMuted),
            ),
            const SizedBox(height: AisSpace.tight),
            CheckboxListTile(
              key: const Key('consent-agree'),
              value: agreed,
              onChanged: (v) => onAgreed(v ?? false),
              contentPadding: EdgeInsets.zero,
              controlAffinity: ListTileControlAffinity.leading,
              activeColor: t.colorAccentIndigo,
              title: Text(
                l.learnConsentAgree,
                style: AisMobileType.body.copyWith(
                  color: t.colorTextPrimary,
                  fontWeight: FontWeight.w600,
                ),
              ),
            ),
          ],
        ),
      ),
      AsyncError(:final error) => LearnFailurePanel(
        error: error,
        errorTitle: l.learnConsentErrorTitle,
        offlineBody: l.learnOfflineBody,
        onRetry: () => ref.invalidate(consentTextProvider(purpose)),
        compact: true,
      ),
      _ => const Shimmer(
        key: Key('consent-loading'),
        child: AisStack(
          children: [
            SkeletonText(style: AisMobileType.subtitle, widthFactor: 0.5),
            SkeletonText(style: AisMobileType.body),
            SkeletonText(style: AisMobileType.body),
            SkeletonText(style: AisMobileType.body, widthFactor: 0.7),
          ],
        ),
      ),
    };
  }
}
