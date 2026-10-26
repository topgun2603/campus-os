import 'package:flutter/foundation.dart';
import 'package:flutter/material.dart';
import 'package:flutter_riverpod/flutter_riverpod.dart';

import '../l10n/app_localizations.dart';
import '../theme/ais_tokens.dart';
import '../ui/kit.dart';

/// Whether the parts of learning the API does not serve yet - homework and
/// practice sets - run on sample data on this phone.
///
/// On in a debug build, so the screens can be seen, tried and pinned in
/// goldens; off in a release build, where those screens say calmly that the
/// feature is coming and never show a number that did not come from the
/// school. The missing endpoints are listed in apps/mobile/docs/learn.md.
final learnPreviewProvider = Provider<bool>((ref) => kDebugMode);

/// Thrown by a gateway whose endpoints the API does not have yet, in a build
/// that does not run on sample data.
class FeatureUnavailable implements Exception {
  const FeatureUnavailable(this.feature);

  /// Which feature: `homework`, `practice`.
  final String feature;

  @override
  String toString() => 'FeatureUnavailable($feature)';
}

/// The strip over a screen that runs on sample data: what it is, and that
/// nothing on it reaches the school. Debug builds only - a release build
/// shows [LearnComing] instead of the screen.
class PreviewBanner extends StatelessWidget {
  const PreviewBanner({super.key, required this.message});

  final String message;

  @override
  Widget build(BuildContext context) {
    final t = context.tokens;
    final l = AppLocalizations.of(context);
    return Container(
      key: const Key('learn-preview'),
      margin: const EdgeInsets.only(bottom: AisSpace.base),
      padding: const EdgeInsets.symmetric(
        horizontal: AisSpace.base,
        vertical: AisSpace.tight,
      ),
      decoration: BoxDecoration(
        color: AisTone.info.bg(t),
        borderRadius: BorderRadius.circular(AisRadius.inner),
      ),
      child: Row(
        crossAxisAlignment: CrossAxisAlignment.start,
        children: [
          Padding(
            padding: const EdgeInsets.only(top: 2),
            child: Icon(
              Icons.science_rounded,
              size: 18,
              color: AisTone.info.ink(t),
            ),
          ),
          const SizedBox(width: AisSpace.tight),
          Expanded(
            child: Text.rich(
              TextSpan(
                children: [
                  TextSpan(
                    text: '${l.learnPreviewLabel} ',
                    style: const TextStyle(fontWeight: AisWeight.bold),
                  ),
                  TextSpan(text: message),
                ],
              ),
              style: context.style(AisMobileType.caption, AisTone.info.ink(t)),
            ),
          ),
        ],
      ),
    );
  }
}

/// A feature the school's server does not offer yet, said kindly and with no
/// backlog id (a release build must not show one): what will be here, and
/// that nothing is missing from the child's record.
class LearnComing extends StatelessWidget {
  const LearnComing({
    super.key,
    required this.title,
    required this.body,
    this.compact = false,
  });

  final String title;
  final String body;
  final bool compact;

  @override
  Widget build(BuildContext context) => StatePanel(
    key: const Key('learn-coming'),
    state: ScreenState.empty,
    title: title,
    message: body,
    compact: compact,
  );
}
