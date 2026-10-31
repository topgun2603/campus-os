import 'package:flutter/material.dart';

import 'package:ai_school_mobile_core/l10n/app_localizations.dart';
import 'package:ai_school_mobile_core/theme/ais_tokens.dart';
import 'package:ai_school_mobile_core/ui/kit.dart';
import 'package:ai_school_mobile_core/push/push_service.dart';

/// Our own sheet, shown before the system's prompt: what will be sent, and -
/// as plainly - what will not. "Allow" is the only thing that shows the
/// system prompt; "Not now" is remembered and the sheet does not come back
/// (the settings screen offers it again).
Future<void> showPushExplainer(BuildContext context, PushService service) {
  final l = AppLocalizations.of(context);
  return showAisSheet<void>(
    context,
    title: l.pushExplainerTitle,
    scrollable: true,
    builder: (context) => PushExplainerBody(
      onAllow: () {
        Navigator.of(context).pop();
        service.answerExplainer(allow: true).ignore();
      },
      onLater: () {
        Navigator.of(context).pop();
        service.answerExplainer(allow: false).ignore();
      },
    ),
  );
}

class PushExplainerBody extends StatelessWidget {
  const PushExplainerBody({
    super.key,
    required this.onAllow,
    required this.onLater,
  });

  final VoidCallback onAllow;
  final VoidCallback onLater;

  @override
  Widget build(BuildContext context) {
    final l = AppLocalizations.of(context);
    final t = context.tokens;
    return SingleChildScrollView(
      key: const Key('push-explainer'),
      padding: const EdgeInsets.symmetric(horizontal: AisMobileLayout.gutter),
      child: Column(
        mainAxisSize: MainAxisSize.min,
        crossAxisAlignment: CrossAxisAlignment.stretch,
        children: [
          Text(l.pushExplainerBody, style: context.style(AisMobileType.body)),
          const SizedBox(height: AisSpace.base),
          Text(
            l.pushExplainerPrivacy,
            style: context.style(AisMobileType.caption, t.colorTextMuted),
          ),
          const SizedBox(height: AisSpace.loose),
          AisButton(
            key: const Key('push-allow'),
            label: l.pushAllow,
            icon: Icons.notifications_active_rounded,
            expand: true,
            onPressed: onAllow,
          ),
          const SizedBox(height: AisSpace.tight),
          AisButton(
            key: const Key('push-later'),
            label: l.pushNotNow,
            variant: AisButtonVariant.text,
            expand: true,
            onPressed: onLater,
          ),
        ],
      ),
    );
  }
}
