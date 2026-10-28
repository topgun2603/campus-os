import 'package:clock/clock.dart';
import 'package:flutter/foundation.dart';
import 'package:flutter/material.dart';
import 'package:flutter_riverpod/flutter_riverpod.dart';
import 'package:go_router/go_router.dart';

import '../auth/auth_controller.dart';
import '../flavor.dart';
import '../l10n/app_localizations.dart';
import '../locale.dart';
import '../push/notification_settings_screen.dart';
import '../router.dart';
import '../sync/needs_attention.dart';
import '../sync/outbox_providers.dart';
import '../theme/ais_tokens.dart';
import '../ui/kit.dart';

/// The account menu on a home header. Sign-out is one tap behind it so it
/// is not hit by accident: signing back in costs an SMS. The language switch
/// sits beside it. In a debug build it
/// also opens the design kit's gallery.
class AccountMenu extends ConsumerWidget {
  const AccountMenu({super.key});

  @override
  Widget build(BuildContext context, WidgetRef ref) {
    final l = AppLocalizations.of(context);
    final t = context.tokens;
    return PopupMenuButton<void>(
      key: const Key('account-menu'),
      tooltip: l.account,
      icon: Icon(Icons.account_circle_rounded, color: t.colorTextOnInk),
      itemBuilder: (context) => [
        if (kDebugMode)
          PopupMenuItem<void>(
            key: const Key('open-gallery'),
            onTap: () => context.push(galleryPath),
            child: ListTile(
              leading: const Icon(Icons.palette_rounded),
              title: Text(l.designKit),
            ),
          ),
        // The sign-in screen's language switch, here too: once signed in
        // there was no way back to Hindi short of the phone's own settings
        // (seen on the phone, S3-MOB-18). It names the other language in
        // that language - "हिन्दी" in English, "English" in Hindi.
        PopupMenuItem<void>(
          key: const Key('account-language'),
          onTap: () => ref
              .read(localeProvider.notifier)
              .toggle(Localizations.localeOf(context)),
          child: ListTile(
            leading: const Icon(Icons.translate_rounded),
            title: Text(l.languageToggle),
          ),
        ),
        PopupMenuItem<void>(
          key: const Key('account-notifications'),
          onTap: () => context.push(notificationSettingsPath),
          child: ListTile(
            leading: const Icon(Icons.notifications_rounded),
            title: Text(l.accountNotifications),
          ),
        ),
        // Only when something is stuck: the way in for a phone whose banner
        // was scrolled past.
        if ((ref.watch(outboxSummaryProvider).value?.needsAttention ?? 0) > 0)
          PopupMenuItem<void>(
            key: const Key('account-attention'),
            onTap: () => context.push(attentionPath),
            child: ListTile(
              leading: const Icon(Icons.sync_problem_rounded),
              title: Text(l.attentionMenu),
            ),
          ),
        PopupMenuItem<void>(
          key: const Key('sign-out'),
          onTap: () => signOutChecked(context, ref),
          child: ListTile(
            leading: const Icon(Icons.logout_rounded),
            title: Text(l.signOut),
          ),
        ),
      ],
    );
  }
}

/// Signs out, but first warns when the outbox still holds changes the
/// school has not got (S3-MOB-19): sign-out deletes them with the database.
/// Nothing unsent, no question.
Future<void> signOutChecked(BuildContext context, WidgetRef ref) async {
  final summary = ref.read(outboxSummaryProvider).value;
  final unsent = (summary?.queued ?? 0) + (summary?.failed ?? 0);
  if (unsent > 0) {
    final l = AppLocalizations.of(context);
    final go = await showDialog<bool>(
      context: context,
      builder: (context) => AlertDialog(
        key: const Key('sign-out-unsent'),
        title: Text(l.signOutUnsentTitle),
        content: Text(l.signOutUnsentBody(unsent)),
        actions: [
          TextButton(
            key: const Key('sign-out-stay'),
            onPressed: () => Navigator.of(context).pop(false),
            child: Text(l.signOutStay),
          ),
          TextButton(
            key: const Key('sign-out-anyway'),
            onPressed: () => Navigator.of(context).pop(true),
            child: Text(l.signOutAnyway),
          ),
        ],
      ),
    );
    if (go != true) return;
  }
  await ref.read(authControllerProvider.notifier).signOut();
}

/// "Good morning" by the phone's clock.
String greeting(AppLocalizations l) {
  final hour = clock.now().hour;
  if (hour < 12) return l.greetingMorning;
  if (hour < 17) return l.greetingAfternoon;
  return l.greetingEvening;
}

/// The tabs of each app, from the prototype (docs/design/prototype.dc.html):
/// five per flavour, the first always home.
List<AisDestination> destinationsFor(Flavor flavor, AppLocalizations l) =>
    switch (flavor) {
      Flavor.parent => [
        AisDestination(
          id: 'home',
          label: l.navHome,
          icon: Icons.home_outlined,
          selectedIcon: Icons.home_rounded,
        ),
        AisDestination(
          id: 'bus',
          label: l.navBus,
          icon: Icons.directions_bus_outlined,
          selectedIcon: Icons.directions_bus_rounded,
        ),
        AisDestination(
          id: 'fees',
          label: l.navFees,
          icon: Icons.account_balance_wallet_outlined,
          selectedIcon: Icons.account_balance_wallet_rounded,
        ),
        AisDestination(
          id: 'learn',
          label: l.navLearn,
          icon: Icons.auto_stories_outlined,
          selectedIcon: Icons.auto_stories_rounded,
        ),
        AisDestination(
          id: 'messages',
          label: l.navMessages,
          icon: Icons.chat_bubble_outline_rounded,
          selectedIcon: Icons.chat_bubble_rounded,
        ),
      ],
      Flavor.student => [
        AisDestination(
          id: 'home',
          label: l.navToday,
          icon: Icons.wb_sunny_outlined,
          selectedIcon: Icons.wb_sunny_rounded,
        ),
        AisDestination(
          id: 'homework',
          label: l.navHomework,
          icon: Icons.edit_note_outlined,
          selectedIcon: Icons.edit_note_rounded,
        ),
        AisDestination(
          id: 'practice',
          label: l.navPractice,
          icon: Icons.bolt_outlined,
          selectedIcon: Icons.bolt_rounded,
        ),
        AisDestination(
          id: 'learn',
          label: l.navLearn,
          icon: Icons.auto_stories_outlined,
          selectedIcon: Icons.auto_stories_rounded,
        ),
        AisDestination(
          id: 'class',
          label: l.navClass,
          icon: Icons.forum_outlined,
          selectedIcon: Icons.forum_rounded,
        ),
      ],
      Flavor.teacher => [
        AisDestination(
          id: 'home',
          label: l.navToday,
          icon: Icons.wb_sunny_outlined,
          selectedIcon: Icons.wb_sunny_rounded,
        ),
        AisDestination(
          id: 'attendance',
          label: l.navAttendance,
          icon: Icons.fact_check_outlined,
          selectedIcon: Icons.fact_check_rounded,
        ),
        AisDestination(
          id: 'homework',
          label: l.navHomework,
          icon: Icons.edit_note_outlined,
          selectedIcon: Icons.edit_note_rounded,
        ),
        AisDestination(
          id: 'library',
          label: l.navLibrary,
          icon: Icons.local_library_outlined,
          selectedIcon: Icons.local_library_rounded,
        ),
        AisDestination(
          id: 'class',
          label: l.navClass,
          icon: Icons.forum_outlined,
          selectedIcon: Icons.forum_rounded,
        ),
      ],
      Flavor.learn => [
        AisDestination(
          id: 'home',
          label: l.navHome,
          icon: Icons.home_outlined,
          selectedIcon: Icons.home_rounded,
        ),
        AisDestination(
          id: 'explore',
          label: l.navExplore,
          icon: Icons.explore_outlined,
          selectedIcon: Icons.explore_rounded,
        ),
        AisDestination(
          id: 'shorts',
          label: l.navShorts,
          icon: Icons.slow_motion_video_outlined,
          selectedIcon: Icons.slow_motion_video_rounded,
        ),
        AisDestination(
          id: 'you',
          label: l.navYou,
          icon: Icons.person_outline_rounded,
          selectedIcon: Icons.person_rounded,
        ),
      ],
    };

/// Which backlog item builds a tab that is not here yet, and its picture.
({String item, AisIllustrationKind picture}) comingFor(
  Flavor flavor,
  String id,
) => switch ((flavor, id)) {
  (_, 'messages' || 'class') => (
    item: 'S3-MOB-16',
    picture: AisIllustrationKind.messages,
  ),
  (Flavor.parent, _) => (item: 'S3-MOB-06', picture: AisIllustrationKind.empty),
  (Flavor.student, 'homework' || 'practice') ||
  (
    Flavor.teacher,
    'homework' || 'library',
  ) => (item: 'S3-MOB-17', picture: AisIllustrationKind.empty),
  (Flavor.student, _) => (
    item: 'S3-MOB-07',
    picture: AisIllustrationKind.empty,
  ),
  (Flavor.teacher, _) => (
    item: 'S3-MOB-08',
    picture: AisIllustrationKind.empty,
  ),
  (Flavor.learn, _) => (item: 'S3-MOB-21', picture: AisIllustrationKind.empty),
};

/// A tab whose screen is not built yet: its title, and a calm card saying
/// which item brings it.
class ComingTab extends StatelessWidget {
  const ComingTab({super.key, required this.flavor, required this.destination});

  final Flavor flavor;
  final AisDestination destination;

  @override
  Widget build(BuildContext context) {
    final coming = comingFor(flavor, destination.id);
    return AisTabPage(
      header: AisPageHeader(title: destination.label),
      body: ListView(
        padding: EdgeInsets.zero,
        children: [
          AisContent(
            child: Padding(
              padding: const EdgeInsets.only(bottom: AisSpace.section),
              child: ComingSoon(
                feature: destination.label,
                item: coming.item,
                illustration: coming.picture,
              ),
            ),
          ),
        ],
      ),
    );
  }
}

/// Four shortcuts under a home header, each opening its tab.
class HomeShortcuts extends StatelessWidget {
  const HomeShortcuts({super.key, required this.destinations});

  /// The destinations to offer, after home; the first four are shown.
  final List<AisDestination> destinations;

  static const _hues = [
    AisHue.operations,
    AisHue.finance,
    AisHue.academics,
    AisHue.exams,
  ];

  @override
  Widget build(BuildContext context) {
    final scope = AisShellScope.maybeOf(context);
    final shown = destinations.where((d) => d.id != 'home').take(4).toList();
    return Row(
      crossAxisAlignment: CrossAxisAlignment.start,
      children: [
        for (var i = 0; i < shown.length; i++) ...[
          if (i > 0) const SizedBox(width: AisSpace.tight + 2),
          Expanded(
            child: QuickTile(
              key: Key('shortcut-${shown[i].id}'),
              label: shown[i].label,
              icon: shown[i].selectedIcon,
              hue: _hues[i % _hues.length],
              onTap: scope == null ? null : () => scope.select(shown[i].id),
            ),
          ),
        ],
      ],
    );
  }
}
