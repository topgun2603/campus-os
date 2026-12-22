import 'package:flutter/material.dart';
import 'package:flutter_riverpod/flutter_riverpod.dart';

import '../l10n/app_localizations.dart';
import '../parent/parent_failure.dart';
import '../theme/cos_tokens.dart';
import '../ui/kit.dart';
import 'push_client.dart';
import 'push_gateway.dart';
import 'push_service.dart';
import 'settings_controller.dart';

const notificationSettingsPath = '/settings/notifications';

/// Which events reach this person, and how: push, WhatsApp, SMS (S3-MOB-10).
///
/// The title sits in the kit's app bar, which is the pinned header - it stays
/// where it is while the cards scroll under it. All five states: a skeleton in
/// the shape of the cards while it loads; an empty panel if the server lists no
/// events; the last saved copy, switches off, when offline; an error with a
/// retry; and a kind refusal when this login may not have choices at all.
class NotificationSettingsScreen extends ConsumerWidget {
  const NotificationSettingsScreen({super.key});

  @override
  Widget build(BuildContext context, WidgetRef ref) {
    final l = AppLocalizations.of(context);
    final settings = ref.watch(notificationSettingsProvider);
    final controller = ref.read(notificationSettingsProvider.notifier);

    final List<Widget> content;
    final view = settings.value;
    if (view == null) {
      final error = settings.error;
      content = [
        if (error != null)
          failurePanel(
            context,
            error is ParentFailure ? error : ParentFailure.of(error),
            forbidden: l.notifNoPermission,
            onRetry: controller.retry,
          )
        else
          const _Skeleton(),
      ];
    } else if (view.choices.events.isEmpty) {
      content = [
        StatePanel(
          state: ScreenState.empty,
          title: l.notifEmptyTitle,
          message: l.notifEmptyBody,
        ),
      ];
    } else {
      content = [
        if (view.offlineCopy)
          InlineNotice(message: l.notifOfflineCopy, offline: true),
        const _PermissionBanner(),
        Text(
          l.notifIntro,
          style: context.style(
            CosMobileType.body,
            context.tokens.colorTextMuted,
          ),
        ),
        _QuietCard(view: view),
        if (!view.choices.hasPhone)
          InlineNotice(
            key: const Key('needs-phone'),
            message: l.notifNeedsPhone,
            tone: CosTone.info,
          ),
        for (final event in view.choices.events)
          _EventCard(event: event, view: view),
      ];
    }

    return Scaffold(
      appBar: CosAppBar(title: l.notifTitle),
      body: ListView(
        key: const Key('notification-settings'),
        physics: const AlwaysScrollableScrollPhysics(),
        padding: const EdgeInsets.only(
          top: CosSpace.loose,
          bottom: CosSpace.section,
        ),
        children: [
          CosContent(
            child: CosStack(gap: CosSpace.base, children: content),
          ),
        ],
      ),
    );
  }
}

/// Shows a snackbar when a change was put back.
void _saveFailed(BuildContext context) {
  final l = AppLocalizations.of(context);
  ScaffoldMessenger.of(context)
    ..hideCurrentSnackBar()
    ..showSnackBar(SnackBar(content: Text(l.notifSaveFailed)));
}

class _QuietCard extends ConsumerWidget {
  const _QuietCard({required this.view});

  final SettingsView view;

  @override
  Widget build(BuildContext context, WidgetRef ref) {
    final l = AppLocalizations.of(context);
    return CosCard(
      child: _SwitchRow(
        key: const Key('quiet-hours'),
        title: l.notifQuietTitle,
        subtitle: l.notifQuietBody,
        value: view.choices.quietHours,
        enabled: !view.offlineCopy,
        onChanged: (on) async {
          final saved = await ref
              .read(notificationSettingsProvider.notifier)
              .setQuietHours(on);
          if (!saved && context.mounted) _saveFailed(context);
        },
      ),
    );
  }
}

class _EventCard extends ConsumerWidget {
  const _EventCard({required this.event, required this.view});

  final EventChoice event;
  final SettingsView view;

  @override
  Widget build(BuildContext context, WidgetRef ref) {
    final l = AppLocalizations.of(context);
    final t = context.tokens;
    final notifier = ref.read(notificationSettingsProvider.notifier);
    final editable = !view.offlineCopy;
    final name = eventName(l, event.kind);

    Future<void> change(Future<bool> Function() save) async {
      final saved = await save();
      if (!saved && context.mounted) _saveFailed(context);
    }

    return CosCard(
      key: ValueKey('event-${event.kind}'),
      padding: const EdgeInsets.symmetric(
        horizontal: CosMobileLayout.cardPadding,
        vertical: CosSpace.tight,
      ),
      child: Column(
        crossAxisAlignment: CrossAxisAlignment.start,
        children: [
          Padding(
            padding: const EdgeInsets.only(top: CosSpace.tight),
            child: Semantics(
              header: true,
              child: Text(name, style: context.style(CosMobileType.title)),
            ),
          ),
          _SwitchRow(
            key: ValueKey('${event.kind}-push'),
            title: l.notifChannelPush,
            semanticLabel: '$name, ${l.notifChannelPush}',
            value: event.push,
            enabled: editable,
            onChanged: (on) =>
                change(() => notifier.setChannel(event.kind, push: on)),
          ),
          _SwitchRow(
            key: ValueKey('${event.kind}-whatsapp'),
            title: l.notifChannelWhatsapp,
            semanticLabel: '$name, ${l.notifChannelWhatsapp}',
            value: event.whatsapp,
            enabled: editable && view.choices.hasPhone,
            onChanged: (on) =>
                change(() => notifier.setChannel(event.kind, whatsapp: on)),
          ),
          _SwitchRow(
            key: ValueKey('${event.kind}-sms'),
            title: l.notifChannelSms,
            semanticLabel: '$name, ${l.notifChannelSms}',
            value: event.sms,
            enabled: editable && view.choices.hasPhone,
            onChanged: (on) =>
                change(() => notifier.setChannel(event.kind, sms: on)),
          ),
          if (!view.choices.hasPhone)
            Padding(
              padding: const EdgeInsets.only(bottom: CosSpace.tight),
              child: Text(
                l.notifNeedsPhoneShort,
                style: context.style(CosMobileType.caption, t.colorTextMuted),
              ),
            ),
        ],
      ),
    );
  }
}

/// A label and a switch, 48dp tall at the least, the whole row the target.
class _SwitchRow extends StatelessWidget {
  const _SwitchRow({
    super.key,
    required this.title,
    required this.value,
    required this.enabled,
    required this.onChanged,
    this.subtitle,
    this.semanticLabel,
  });

  final String title;
  final String? subtitle;
  final String? semanticLabel;
  final bool value;
  final bool enabled;
  final ValueChanged<bool> onChanged;

  @override
  Widget build(BuildContext context) {
    return Semantics(
      container: true,
      label: semanticLabel ?? title,
      toggled: value,
      enabled: enabled,
      child: ExcludeSemantics(
        child: CosListRow(
          title: title,
          subtitle: subtitle,
          dense: true,
          enabled: enabled,
          chevron: false,
          onTap: enabled ? () => onChanged(!value) : null,
          trailing: Switch(value: value, onChanged: enabled ? onChanged : null),
        ),
      ),
    );
  }
}

/// A banner when the phone's system settings have notifications off, with the
/// one thing that can be done about it from here.
class _PermissionBanner extends ConsumerWidget {
  const _PermissionBanner();

  @override
  Widget build(BuildContext context, WidgetRef ref) {
    final l = AppLocalizations.of(context);
    final permission = ref.watch(pushPermissionProvider).value;
    if (permission == null || permission == PushPermission.granted) {
      return const SizedBox.shrink();
    }
    final canAsk = permission == PushPermission.notDetermined;
    return CosCard(
      key: const Key('permission-off'),
      kind: CosCardKind.tinted,
      tone: CosTone.attention,
      child: Column(
        crossAxisAlignment: CrossAxisAlignment.start,
        children: [
          Text(
            l.notifPermissionOffTitle,
            style: context.style(CosMobileType.subtitle),
          ),
          const SizedBox(height: 2),
          Text(
            canAsk ? l.notifPermissionOffBody : l.notifPermissionBlocked,
            style: context.style(CosMobileType.caption),
          ),
          if (canAsk) ...[
            const SizedBox(height: CosSpace.base),
            CosButton(
              key: const Key('permission-allow'),
              label: l.notifPermissionAllow,
              icon: Icons.notifications_active_rounded,
              size: CosButtonSize.small,
              onPressed: () async {
                await ref.read(pushServiceProvider).allowNotifications();
                ref.invalidate(pushPermissionProvider);
              },
            ),
          ],
        ],
      ),
    );
  }
}

/// Cards where the cards will be, so nothing shifts when the choices land.
class _Skeleton extends StatelessWidget {
  const _Skeleton();

  @override
  Widget build(BuildContext context) {
    return const Shimmer(
      key: Key('state-loading'),
      child: CosStack(
        gap: CosSpace.base,
        children: [
          SkeletonInsightCard(visual: false),
          SkeletonInsightCard(visual: false),
          SkeletonInsightCard(visual: false),
        ],
      ),
    );
  }
}

/// The friendly name of an event, in the app's language.
String eventName(AppLocalizations l, String kind) => switch (kind) {
  'chat_message' => l.notifEventChatMessage,
  'notice' => l.notifEventNotice,
  'homework' => l.notifEventHomework,
  'fee_due' => l.notifEventFeeDue,
  'payment_receipt' => l.notifEventPaymentReceipt,
  'absence_alert' => l.notifEventAbsenceAlert,
  'pupil_login' => l.notifEventPupilLogin,
  'pre_trip_failed' => l.notifEventPreTripFailed,
  'stop_change_decided' => l.notifEventStopChangeDecided,
  'paper_due' => l.notifEventPaperDue,
  'library' => l.notifEventLibrary,
  _ => kind,
};
