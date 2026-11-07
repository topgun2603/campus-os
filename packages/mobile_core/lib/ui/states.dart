import 'package:flutter/foundation.dart';
import 'package:flutter/material.dart';
import 'package:flutter/services.dart';

import '../l10n/app_localizations.dart';
import '../theme/cos_tokens.dart';
import '../theme/learn_style.dart';
import 'buttons.dart';
import 'foundation.dart';
import 'illustration.dart';
import 'surfaces.dart';

/// The design system's screen states, other than the content itself.
///
/// Every screen ships all five (CLAUDE.md, definition of done). Loading is
/// drawn with skeletons where the content will be (lib/src/ui/skeleton.dart);
/// a [StatePanel] in the loading state is only for the moment before there
/// is a layout to mirror - the app starting.
enum ScreenState { loading, empty, offline, error, noPermission }

extension on ScreenState {
  CosIllustrationKind get picture => switch (this) {
    ScreenState.loading => CosIllustrationKind.loading,
    ScreenState.empty => CosIllustrationKind.empty,
    ScreenState.offline => CosIllustrationKind.offline,
    ScreenState.error => CosIllustrationKind.error,
    ScreenState.noPermission => CosIllustrationKind.noPermission,
  };

  IconData get icon => switch (this) {
    ScreenState.loading => Icons.hourglass_empty_rounded,
    ScreenState.empty => Icons.inbox_rounded,
    ScreenState.offline => Icons.cloud_off_rounded,
    ScreenState.error => Icons.error_outline_rounded,
    ScreenState.noPermission => Icons.lock_outline_rounded,
  };

  (Color, Color) colours(CosTokens t) => switch (this) {
    ScreenState.loading => (t.stateLoadingBg, t.stateLoadingInk),
    ScreenState.empty => (t.stateEmptyBg, t.stateEmptyInk),
    ScreenState.offline => (t.stateOfflineBg, t.stateOfflineInk),
    ScreenState.error => (t.stateErrorBg, t.stateErrorInk),
    ScreenState.noPermission => (t.stateNoPermissionBg, t.stateNoPermissionInk),
  };
}

/// A state, said kindly: a picture, what happened in a sentence, what to do
/// about it, and one button.
///
/// The design system's rules travel with it:
///
/// * empty - say what belongs here in the school's words, and one action;
/// * offline - what is shown is what was saved; writes wait on the phone;
/// * error - say whether anything was written, show a reference that can be
///   copied, never blame the reader's connection;
/// * no permission - name what is not allowed and who can change it.
///
/// [compact] draws it as a tinted strip, for a state inside a card that has
/// other content (a course list inside the home) rather than a whole screen.
class StatePanel extends StatelessWidget {
  const StatePanel({
    super.key,
    required this.state,
    required this.title,
    this.message,
    this.action,
    this.onAction,
    this.traceId,
    this.compact = false,
    this.illustration,
  });

  final ScreenState state;
  final String title;
  final String? message;
  final String? action;
  final VoidCallback? onAction;

  /// The server's trace id for an error, so the school office can find it.
  final String? traceId;
  final bool compact;

  /// A picture other than the state's own - "no children" draws a family.
  final CosIllustrationKind? illustration;

  @override
  Widget build(BuildContext context) {
    final key = ValueKey('state-${state.name}');
    return Semantics(
      container: true,
      liveRegion: true,
      child: compact ? _compact(context, key) : _full(context, key),
    );
  }

  Widget _full(BuildContext context, Key key) {
    final t = context.tokens;
    return CosCard(
      key: key,
      padding: const EdgeInsets.fromLTRB(
        CosMobileLayout.gutter,
        CosMobileLayout.gutter + 4,
        CosMobileLayout.gutter,
        CosMobileLayout.gutter,
      ),
      child: Column(
        mainAxisSize: MainAxisSize.min,
        children: [
          CosIllustration(illustration ?? state.picture),
          const SizedBox(height: CosSpace.base),
          Text(
            title,
            textAlign: TextAlign.center,
            style: context.style(CosMobileType.title),
          ),
          if (message != null) ...[
            const SizedBox(height: 6),
            Text(
              message!,
              textAlign: TextAlign.center,
              style: context.style(CosMobileType.body, t.colorTextMuted),
            ),
          ],
          if (traceId != null) ...[
            const SizedBox(height: CosSpace.base),
            TraceReference(id: traceId!),
          ],
          if (action != null && onAction != null) ...[
            const SizedBox(height: CosSpace.loose),
            CosButton(
              label: action!,
              onPressed: onAction,
              variant: state == ScreenState.empty
                  ? CosButtonVariant.tonal
                  : CosButtonVariant.primary,
              icon: state == ScreenState.offline || state == ScreenState.error
                  ? Icons.refresh_rounded
                  : null,
            ),
          ],
        ],
      ),
    );
  }

  Widget _compact(BuildContext context, Key key) {
    final t = context.tokens;
    final (bg, ink) = state.colours(t);
    return Container(
      key: key,
      width: double.infinity,
      padding: const EdgeInsets.all(CosMobileLayout.cardPadding),
      decoration: BoxDecoration(
        color: bg,
        // The learning app's corners, where its theme is in force.
        borderRadius: BorderRadius.circular(
          LearnStyle.maybeOf(context)?.shape.card ?? CosRadius.card,
        ),
      ),
      child: Row(
        crossAxisAlignment: CrossAxisAlignment.start,
        children: [
          Icon(state.icon, color: ink, size: 22),
          const SizedBox(width: CosSpace.base),
          Expanded(
            child: Column(
              crossAxisAlignment: CrossAxisAlignment.start,
              mainAxisSize: MainAxisSize.min,
              children: [
                Text(title, style: context.style(CosMobileType.subtitle, ink)),
                if (message != null) ...[
                  const SizedBox(height: 2),
                  Text(
                    message!,
                    style: context.style(CosMobileType.caption, ink),
                  ),
                ],
                if (traceId != null) ...[
                  const SizedBox(height: CosSpace.tight),
                  TraceReference(id: traceId!),
                ],
                if (action != null && onAction != null) ...[
                  const SizedBox(height: CosSpace.tight),
                  CosButton(
                    label: action!,
                    onPressed: onAction,
                    variant: CosButtonVariant.secondary,
                    size: CosButtonSize.small,
                    icon: Icons.refresh_rounded,
                  ),
                ],
              ],
            ),
          ),
        ],
      ),
    );
  }
}

/// An error's trace id, in mono, with a button that copies it - the design
/// system's "show a copyable trace id".
class TraceReference extends StatelessWidget {
  const TraceReference({super.key, required this.id});

  final String id;

  @override
  Widget build(BuildContext context) {
    final t = context.tokens;
    final l = AppLocalizations.of(context);
    return Container(
      padding: const EdgeInsetsDirectional.only(start: CosSpace.base),
      decoration: BoxDecoration(
        color: t.colorSurfacePaper,
        borderRadius: BorderRadius.circular(CosRadius.inner),
      ),
      child: Row(
        mainAxisSize: MainAxisSize.min,
        children: [
          Flexible(
            child: Text(
              l.errorReference(id),
              style: CosMobileType.overline.copyWith(
                color: t.colorTextMuted,
                letterSpacing: 0,
              ),
            ),
          ),
          CosIconButton(
            icon: Icons.copy_rounded,
            tooltip: l.copyReference,
            onPressed: () {
              Clipboard.setData(ClipboardData(text: id));
              ScaffoldMessenger.maybeOf(
                context,
              )?.showSnackBar(SnackBar(content: Text(l.copied)));
            },
          ),
        ],
      ),
    );
  }
}

/// A one-line notice for a form: what went wrong, offline drawn as offline.
class InlineNotice extends StatelessWidget {
  const InlineNotice({
    super.key,
    required this.message,
    this.offline = false,
    this.tone,
  });

  final String message;
  final bool offline;

  /// A notice that is not a problem - "Saved on this phone" is info.
  final CosTone? tone;

  @override
  Widget build(BuildContext context) {
    final t = context.tokens;
    final (bg, ink, icon) = switch ((offline, tone)) {
      (true, _) => (
        t.stateOfflineBg,
        t.stateOfflineInk,
        Icons.cloud_off_rounded,
      ),
      (_, final CosTone tone) => (
        tone.bg(t),
        tone.ink(t),
        Icons.info_outline_rounded,
      ),
      _ => (t.stateErrorBg, t.stateErrorInk, Icons.error_outline_rounded),
    };
    return Semantics(
      liveRegion: true,
      child: Container(
        key: ValueKey(offline ? 'notice-offline' : 'notice-error'),
        padding: const EdgeInsets.symmetric(
          horizontal: CosSpace.base + 2,
          vertical: CosSpace.base,
        ),
        decoration: BoxDecoration(
          color: bg,
          borderRadius: BorderRadius.circular(CosRadius.inner),
        ),
        child: Row(
          crossAxisAlignment: CrossAxisAlignment.start,
          children: [
            Icon(icon, color: ink, size: 20),
            const SizedBox(width: CosSpace.tight + 2),
            Expanded(
              child: Text(
                message,
                style: context
                    .style(CosMobileType.caption, ink)
                    .copyWith(fontWeight: CosWeight.semibold),
              ),
            ),
          ],
        ),
      ),
    );
  }
}

/// The offline strip at the top of a screen: content stays readable with
/// the time it was saved, and the count of what is waiting to send (the
/// design system's offline rule). It slides away when the phone is back.
class OfflineBanner extends StatelessWidget {
  const OfflineBanner({
    super.key,
    required this.offline,
    required this.savedAt,
    this.queued = 0,
    this.onRetry,
  });

  final bool offline;

  /// "8:12 AM" - when what is on screen was fetched.
  final String savedAt;
  final int queued;
  final VoidCallback? onRetry;

  @override
  Widget build(BuildContext context) {
    final t = context.tokens;
    final l = AppLocalizations.of(context);
    final strip = Container(
      key: const ValueKey('offline-banner'),
      margin: const EdgeInsets.only(bottom: CosSpace.base),
      padding: const EdgeInsetsDirectional.only(
        start: CosSpace.base + 2,
        top: 6,
        bottom: 6,
        end: 4,
      ),
      decoration: BoxDecoration(
        color: t.stateOfflineBg,
        borderRadius: BorderRadius.circular(CosRadius.inner),
      ),
      child: Row(
        children: [
          Icon(Icons.cloud_off_rounded, size: 20, color: t.stateOfflineInk),
          const SizedBox(width: CosSpace.tight + 2),
          Expanded(
            child: Column(
              crossAxisAlignment: CrossAxisAlignment.start,
              mainAxisSize: MainAxisSize.min,
              children: [
                Text(
                  l.offlineSince(savedAt),
                  style: context
                      .style(CosMobileType.caption, t.stateOfflineInk)
                      .copyWith(fontWeight: CosWeight.semibold),
                ),
                if (queued > 0)
                  Text(
                    l.queuedCount(queued),
                    style: context.style(
                      CosMobileType.caption,
                      t.stateOfflineInk,
                    ),
                  ),
              ],
            ),
          ),
          if (onRetry != null)
            CosIconButton(
              icon: Icons.refresh_rounded,
              tooltip: l.retry,
              onPressed: onRetry,
              color: t.stateOfflineInk,
            ),
        ],
      ),
    );
    final shown = offline
        ? Semantics(liveRegion: true, child: strip)
        : const SizedBox(width: double.infinity);
    // Under reduced motion, no AnimatedSize at all: one with a zero duration
    // finishes its animation inside its own layout when the strip's height
    // changes (a "waiting to send" line arriving), which Flutter asserts on.
    if (context.reduceMotion) return shown;
    return AnimatedSize(
      duration: CosMotion.slow,
      curve: CosMotion.ease,
      alignment: Alignment.topCenter,
      child: shown,
    );
  }
}

/// The small "will send when online" mark under something queued on the
/// phone: a clock and the words, in the offline ink.
class QueuedMarker extends StatelessWidget {
  const QueuedMarker({super.key, this.label});

  final String? label;

  @override
  Widget build(BuildContext context) {
    final t = context.tokens;
    final text = label ?? AppLocalizations.of(context).willSendOnline;
    return Row(
      mainAxisSize: MainAxisSize.min,
      children: [
        Icon(Icons.schedule_rounded, size: 14, color: t.stateOfflineInk),
        const SizedBox(width: 4),
        Flexible(
          child: Text(
            text,
            style: context
                .style(CosMobileType.caption, t.stateOfflineInk)
                .copyWith(fontWeight: CosWeight.semibold),
          ),
        ),
      ],
    );
  }
}

/// Whether this build names backlog items on screen ("arrives with
/// S3-MOB-17"). A debug build does, so whoever is building the app can see
/// what fills a gap; a profile or release build never does - an id nobody at
/// a school can look up reads as a fault, not a promise (S3-MOB-18).
///
/// A variable only so a test can play a release build; nothing else sets it.
@visibleForTesting
bool showBacklogItems = kDebugMode;

/// [item] in a build that names backlog items, otherwise null. Everything
/// that would put an item id on screen goes through this.
String? backlogItem(String item) => showBacklogItems ? item : null;

/// A part of the app that is being built: drawn calmly, naming the item that
/// builds it in a debug build, so a build handed to somebody does not look
/// broken - or finished. The convention the sign-in screen's disabled SSO
/// buttons set (docs/design/README.md, row 11). A release build says only
/// that it is on its way ([backlogItem]).
class ComingSoon extends StatelessWidget {
  const ComingSoon({
    super.key,
    required this.feature,
    required this.item,
    this.illustration = CosIllustrationKind.empty,
  });

  final String feature;
  final String item;
  final CosIllustrationKind illustration;

  @override
  Widget build(BuildContext context) {
    final t = context.tokens;
    final l = AppLocalizations.of(context);
    return CosCard(
      key: ValueKey('coming-$item'),
      padding: const EdgeInsets.all(CosMobileLayout.gutter),
      child: Column(
        mainAxisSize: MainAxisSize.min,
        children: [
          CosIllustration(illustration),
          const SizedBox(height: CosSpace.base),
          Text(
            l.comingSoonTitle(feature),
            textAlign: TextAlign.center,
            style: context.style(CosMobileType.title),
          ),
          const SizedBox(height: 6),
          Text(
            switch (backlogItem(item)) {
              final shown? => l.comingSoonBody(shown),
              null => l.comingSoonBodyLater,
            },
            textAlign: TextAlign.center,
            style: context.style(CosMobileType.body, t.colorTextMuted),
          ),
        ],
      ),
    );
  }
}
