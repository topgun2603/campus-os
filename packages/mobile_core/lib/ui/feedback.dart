import 'package:flutter/material.dart';

import '../theme/ais_tokens.dart';
import 'foundation.dart';

/// A short word from the app at the bottom of the screen: "Copied", "Saved
/// on this phone - will send when online".
///
/// Not for the result of a button: the design system turns a confirmed
/// action into its own done state in place (AisButton.done). A toast is for
/// what happened elsewhere, or what can be undone.
void showAisToast(
  BuildContext context,
  String message, {
  IconData? icon,
  String? actionLabel,
  VoidCallback? onAction,
  Duration duration = const Duration(seconds: 4),
}) {
  final t = context.tokens;
  final messenger = ScaffoldMessenger.of(context);
  messenger.hideCurrentSnackBar();
  messenger.showSnackBar(
    SnackBar(
      duration: duration,
      margin: const EdgeInsets.fromLTRB(
        AisMobileLayout.gutter,
        0,
        AisMobileLayout.gutter,
        AisSpace.base,
      ),
      content: Row(
        children: [
          if (icon != null) ...[
            Icon(icon, size: 20, color: t.colorTextOnInkSoft),
            const SizedBox(width: AisSpace.base),
          ],
          Expanded(
            child: Text(
              message,
              style: AisMobileType.body.copyWith(color: t.colorTextOnInk),
            ),
          ),
        ],
      ),
      action: actionLabel == null
          ? null
          : SnackBarAction(
              label: actionLabel,
              textColor: t.colorAccentLime,
              onPressed: onAction ?? () {},
            ),
    ),
  );
}

/// A bottom sheet in the kit's shape: handle, a title, the content, and the
/// system's bottom inset respected.
Future<T?> showAisSheet<T>(
  BuildContext context, {
  required String title,
  required WidgetBuilder builder,
  String? subtitle,
  bool scrollable = false,
}) {
  return showModalBottomSheet<T>(
    context: context,
    isScrollControlled: scrollable,
    useSafeArea: true,
    builder: (context) =>
        AisSheet(title: title, subtitle: subtitle, child: builder(context)),
  );
}

/// The body of a bottom sheet: a title and what goes under it. Exposed so a
/// sheet built another way still looks like one of ours.
class AisSheet extends StatelessWidget {
  const AisSheet({
    super.key,
    required this.title,
    required this.child,
    this.subtitle,
  });

  final String title;
  final String? subtitle;
  final Widget child;

  @override
  Widget build(BuildContext context) {
    final t = context.tokens;
    return SafeArea(
      top: false,
      child: Padding(
        padding: const EdgeInsets.only(bottom: AisSpace.base),
        child: Column(
          mainAxisSize: MainAxisSize.min,
          crossAxisAlignment: CrossAxisAlignment.stretch,
          children: [
            Padding(
              padding: const EdgeInsets.fromLTRB(
                AisMobileLayout.gutter,
                0,
                AisMobileLayout.gutter,
                AisSpace.tight,
              ),
              child: Column(
                crossAxisAlignment: CrossAxisAlignment.start,
                children: [
                  Semantics(
                    header: true,
                    child: Text(
                      title,
                      style: context.style(AisMobileType.title),
                    ),
                  ),
                  if (subtitle != null) ...[
                    const SizedBox(height: 2),
                    Text(
                      subtitle!,
                      style: context.style(
                        AisMobileType.caption,
                        t.colorTextMuted,
                      ),
                    ),
                  ],
                ],
              ),
            ),
            Flexible(child: child),
          ],
        ),
      ),
    );
  }
}
