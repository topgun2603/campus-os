import 'package:flutter/material.dart';

import 'package:campus_os_mobile_core/l10n/app_localizations.dart';
import 'package:campus_os_mobile_core/theme/cos_tokens.dart';
import 'package:campus_os_mobile_core/ui/kit.dart';
import 'package:campus_os_mobile_core/push/push_service.dart';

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
      padding: const EdgeInsets.symmetric(horizontal: CosMobileLayout.gutter),
      child: Column(
        mainAxisSize: MainAxisSize.min,
        crossAxisAlignment: CrossAxisAlignment.stretch,
        children: [
          Text(l.pushExplainerBody, style: context.style(CosMobileType.body)),
          const SizedBox(height: CosSpace.base),
          Text(
            l.pushExplainerPrivacy,
            style: context.style(CosMobileType.caption, t.colorTextMuted),
          ),
          const SizedBox(height: CosSpace.loose),
          CosButton(
            key: const Key('push-allow'),
            label: l.pushAllow,
            icon: Icons.notifications_active_rounded,
            expand: true,
            onPressed: onAllow,
          ),
          const SizedBox(height: CosSpace.tight),
          CosButton(
            key: const Key('push-later'),
            label: l.pushNotNow,
            variant: CosButtonVariant.text,
            expand: true,
            onPressed: onLater,
          ),
        ],
      ),
    );
  }
}
