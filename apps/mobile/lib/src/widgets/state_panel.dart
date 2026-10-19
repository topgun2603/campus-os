import 'package:flutter/material.dart';

import '../theme/ais_tokens.dart';

/// The design system's screen states, other than the content itself.
enum ScreenState { loading, empty, offline, error, noPermission }

/// A card that says which state a screen is in, in the state's own colours.
class StatePanel extends StatelessWidget {
  const StatePanel({
    super.key,
    required this.state,
    required this.title,
    this.message,
    this.action,
    this.onAction,
  });

  final ScreenState state;
  final String title;
  final String? message;
  final String? action;
  final VoidCallback? onAction;

  @override
  Widget build(BuildContext context) {
    final t = AisTokens.of(context);
    final text = Theme.of(context).textTheme;
    final (bg, ink, icon) = switch (state) {
      ScreenState.loading => (
        t.stateLoadingBg,
        t.stateLoadingInk,
        Icons.hourglass_empty,
      ),
      ScreenState.empty => (
        t.stateEmptyBg,
        t.stateEmptyInk,
        Icons.inbox_outlined,
      ),
      ScreenState.offline => (
        t.stateOfflineBg,
        t.stateOfflineInk,
        Icons.wifi_off,
      ),
      ScreenState.error => (
        t.stateErrorBg,
        t.stateErrorInk,
        Icons.error_outline,
      ),
      ScreenState.noPermission => (
        t.stateNoPermissionBg,
        t.stateNoPermissionInk,
        Icons.lock_outline,
      ),
    };

    return Container(
      key: ValueKey('state-${state.name}'),
      width: double.infinity,
      padding: const EdgeInsets.all(AisSpace.loose),
      decoration: BoxDecoration(
        color: bg,
        borderRadius: BorderRadius.circular(AisRadius.card),
      ),
      child: Column(
        crossAxisAlignment: CrossAxisAlignment.start,
        mainAxisSize: MainAxisSize.min,
        children: [
          Row(
            children: [
              Icon(icon, color: ink),
              const SizedBox(width: AisSpace.tight),
              Expanded(
                child: Text(
                  title,
                  style: text.titleSmall?.copyWith(color: ink),
                ),
              ),
            ],
          ),
          if (message != null) ...[
            const SizedBox(height: AisSpace.tight),
            Text(message!, style: text.bodyMedium?.copyWith(color: ink)),
          ],
          if (action != null && onAction != null) ...[
            const SizedBox(height: AisSpace.base),
            OutlinedButton(onPressed: onAction, child: Text(action!)),
          ],
        ],
      ),
    );
  }
}

/// A one-line notice for a form: what went wrong, offline drawn as offline.
class InlineNotice extends StatelessWidget {
  const InlineNotice({super.key, required this.message, this.offline = false});

  final String message;
  final bool offline;

  @override
  Widget build(BuildContext context) {
    final t = AisTokens.of(context);
    final (bg, ink, icon) = offline
        ? (t.stateOfflineBg, t.stateOfflineInk, Icons.wifi_off)
        : (t.stateErrorBg, t.stateErrorInk, Icons.error_outline);
    return Container(
      key: ValueKey(offline ? 'notice-offline' : 'notice-error'),
      padding: const EdgeInsets.all(AisSpace.base),
      decoration: BoxDecoration(
        color: bg,
        borderRadius: BorderRadius.circular(AisRadius.inner),
      ),
      child: Row(
        children: [
          Icon(icon, color: ink, size: 18),
          const SizedBox(width: AisSpace.tight),
          Expanded(
            child: Text(
              message,
              style: Theme.of(
                context,
              ).textTheme.bodyMedium?.copyWith(color: ink),
            ),
          ),
        ],
      ),
    );
  }
}
