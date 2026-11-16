import 'dart:async';

import 'package:flutter/material.dart';
import 'package:flutter_riverpod/flutter_riverpod.dart';
import 'package:go_router/go_router.dart';

import 'package:campus_os_mobile_core/auth/my_access.dart';
import 'package:campus_os_mobile_core/flavor.dart';
import 'package:campus_os_mobile_core/l10n/app_localizations.dart';
import 'package:campus_os_mobile_core/sync/local_reads.dart';
import 'package:campus_os_mobile_core/sync/sync_providers.dart';
import 'package:campus_os_mobile_core/theme/cos_tokens.dart';
import 'package:campus_os_mobile_core/ui/kit.dart';
import 'chat_classes.dart';
import 'chat_controller.dart';
import 'chat_failure.dart';
import 'chat_routes.dart';

/// Which class group is being opened right now (`sectionId:audience`), so its
/// button and its bubble can show they are working and take no second tap.
class OpeningGroup extends Notifier<String?> {
  @override
  String? build() => null;

  void set(String? key) => state = key;
}

final openingGroupProvider = NotifierProvider<OpeningGroup, String?>(
  OpeningGroup.new,
);

String groupKey(String sectionId, String audience) => '$sectionId:$audience';

/// The sections on this phone, by id: a teacher's are the ones they teach
/// (the feed sends a section when the teacher reaches a child in it). Read
/// from the phone's own copy, so the colours are there without a signal and
/// do not change when `my-classes` answers.
final _mirrorSectionIdsProvider = StreamProvider.autoDispose<List<String>>((
  ref,
) {
  final db = ref.watch(localDatabaseProvider);
  if (db == null) return Stream.value(const []);
  return db.watchSections().map((rows) => [for (final s in rows) s.id]);
});

/// Each of the teacher's sections and its colour, no two alike
/// ([ClassHue.assign], S4-MOB-37). Empty where the phone holds no sections -
/// a parent's, a pupil's - and before the first read; [classHueOf] falls
/// back to the section's hashed hue there.
final classHuesProvider = Provider.autoDispose<Map<String, ClassHue>>(
  (ref) => ClassHue.assign(
    ref.watch(_mirrorSectionIdsProvider).value ?? const <String>[],
  ),
);

/// The colour of section [sectionId]'s class: the one shared out to it among
/// the teacher's sections, or its hashed hue where that list is not known.
ClassHue classHueOf(Map<String, ClassHue> hues, String sectionId) =>
    hues[sectionId] ?? ClassHue.of(sectionId);

/// A class's two groups differ: Parents wear the class's hue, Pupils its
/// companion.
ClassHue audienceHue(ClassHue classHue, String? audience) =>
    audience == 'pupils' ? classHue.companion : classHue;

/// "Parents" or "Pupils": who a class group is for, in the reader's language.
String audienceLabel(AppLocalizations l, String audience) =>
    audience == 'pupils' ? l.classAudiencePupils : l.classAudienceParents;

/// Whether the signed-in person may open class groups at all: chat held for
/// writing. While the school's answer is not in, they may - the server
/// refuses the rest, and the screens read that refusal.
bool mayOpenGroups(WidgetRef ref) {
  final access = ref.watch(myAccessProvider).value;
  return access == null || access.can('chat', 'W');
}

/// Opens a section's group and then its thread. A group already open (and
/// known to the list) goes straight to its thread; otherwise the server is
/// asked - idempotently - and the thread is pushed once it answers.
///
/// As the thread opens, a paper plane leaves [from] - the button or bubble
/// that was tapped - in the group's [hue] (S4-MOB-37).
Future<void> openClassGroup(
  BuildContext context,
  WidgetRef ref, {
  required String sectionId,
  required String audience,
  String? channelId,
  BuildContext? from,
  ClassHue? hue,
}) async {
  final l = AppLocalizations.of(context);
  final opening = ref.read(openingGroupProvider.notifier);
  if (ref.read(openingGroupProvider) != null) return;
  void plane() {
    if (from != null && hue != null) {
      flyPaperPlane(from, color: hue.ink(context));
    }
  }

  final known =
      channelId != null &&
      ref.read(chatControllerProvider).channels.containsKey(channelId);
  if (known) {
    plane();
    unawaited(context.push(chatThreadPath(channelId)));
    return;
  }
  opening.set(groupKey(sectionId, audience));
  try {
    final channel = await ref
        .read(chatControllerProvider.notifier)
        .openSectionGroup(sectionId, audience);
    ref.invalidate(myClassesProvider);
    if (!context.mounted) return;
    plane();
    unawaited(context.push(chatThreadPath(channel.id)));
  } on Object catch (error) {
    if (!context.mounted) return;
    final f = ChatFailure.of(error);
    showAisToast(
      context,
      f.kind == ChatFailureKind.offline
          ? l.messagesOfflineTitle
          : l.classGroupOpenFailed,
      icon: Icons.error_outline_rounded,
    );
  } finally {
    opening.set(null);
  }
}

/// The strip at the top of Messages: one round bubble per class group.
///
/// A teacher's comes from `my-classes`, so a group nobody has opened yet is
/// there too, and tapping it opens it. A parent's or pupil's is the section
/// channels in their ordinary list: they only ever hold the groups they are
/// in. Draws nothing when there is nothing to show.
class ClassGroupsStrip extends ConsumerWidget {
  const ClassGroupsStrip({super.key, required this.flavor});

  final Flavor flavor;

  @override
  Widget build(BuildContext context, WidgetRef ref) {
    final l = AppLocalizations.of(context);
    final chat = ref.watch(chatControllerProvider);
    final opening = ref.watch(openingGroupProvider);
    final hues = ref.watch(classHuesProvider);
    final items = <Widget>[];

    if (flavor == Flavor.teacher) {
      if (!mayOpenGroups(ref)) return const SizedBox.shrink();
      final classes = ref.watch(myClassesProvider);
      final loaded = classes.value;
      if (loaded == null) {
        final failure = classes.hasError
            ? ChatFailure.of(classes.error!)
            : null;
        if (failure == null || failure.kind == ChatFailureKind.forbidden) {
          return const SizedBox.shrink();
        }
        // Offline or failed: say so, with a way to try again.
        return _Retry(
          offline: failure.kind == ChatFailureKind.offline,
          onRetry: () => ref.invalidate(myClassesProvider),
        );
      }
      for (final c in loaded) {
        for (final audience in classAudiences) {
          final g = c.group(audience);
          final key = groupKey(c.sectionId, audience);
          final label = l.classGroupLabel(
            c.sectionName,
            audienceLabel(l, audience),
          );
          final hue = audienceHue(classHueOf(hues, c.sectionId), audience);
          items.add(
            // A Builder, so the paper plane leaves from the bubble itself.
            Builder(
              key: Key('group-bubble-$key'),
              builder: (at) => ClassBubble(
                hue: hue,
                mark: classMonogram(c.sectionName),
                label: label,
                unread: g.unreadCount,
                busy: opening == key,
                // Nobody has opened it yet: a bell to ring.
                unopened: !g.opened,
                semanticLabel: [
                  label,
                  if (g.unreadCount > 0) l.chatUnread(g.unreadCount),
                  if (!g.opened) l.classBubbleUnopened,
                ].join(', '),
                onTap: () => openClassGroup(
                  context,
                  ref,
                  sectionId: c.sectionId,
                  audience: audience,
                  channelId: g.channelId,
                  from: at,
                  hue: hue,
                ),
              ),
            ),
          );
        }
      }
    } else {
      for (final c in chat.list) {
        if (c.kind != 'section') continue;
        final audience = c.audience;
        final mark = classMarkOf(c.name);
        final label = audience == null
            ? c.name
            : l.classGroupLabel(mark, audienceLabel(l, audience));
        final hue = audienceHue(
          classHueOf(hues, c.sectionId ?? c.id),
          audience,
        );
        items.add(
          Builder(
            key: Key('group-bubble-${c.id}'),
            builder: (at) => ClassBubble(
              hue: hue,
              mark: mark,
              label: label,
              unread: c.unreadCount,
              semanticLabel: [
                label,
                if (c.unreadCount > 0) l.chatUnread(c.unreadCount),
              ].join(', '),
              onTap: () {
                flyPaperPlane(at, color: hue.ink(context));
                unawaited(context.push(chatThreadPath(c.id)));
              },
            ),
          ),
        );
      }
    }
    if (items.isEmpty) return const SizedBox.shrink();

    return Column(
      key: const Key('class-groups-strip'),
      crossAxisAlignment: CrossAxisAlignment.start,
      children: [
        CosSectionHeader(title: l.chatClassGroups),
        SizedBox(
          height: ClassBubble.stripHeight(context),
          child: ListView.separated(
            scrollDirection: Axis.horizontal,
            clipBehavior: Clip.none,
            padding: const EdgeInsets.symmetric(vertical: 2),
            itemCount: items.length,
            separatorBuilder: (_, _) => const SizedBox(width: CosSpace.tight),
            itemBuilder: (_, i) => items[i],
          ),
        ),
        const SizedBox(height: CosSpace.tight),
      ],
    );
  }
}

class _Retry extends StatelessWidget {
  const _Retry({required this.offline, required this.onRetry});

  final bool offline;
  final VoidCallback onRetry;

  @override
  Widget build(BuildContext context) {
    final l = AppLocalizations.of(context);
    return Padding(
      key: const Key('class-groups-retry'),
      padding: const EdgeInsets.symmetric(vertical: CosSpace.tight),
      child: CosStack(
        gap: CosSpace.tight,
        children: [
          InlineNotice(
            message: offline ? l.classGroupsOffline : l.classGroupsError,
            offline: offline,
          ),
          Align(
            alignment: AlignmentDirectional.centerStart,
            child: CosButton(
              label: l.retry,
              variant: CosButtonVariant.tonal,
              size: CosButtonSize.small,
              onPressed: onRetry,
            ),
          ),
        ],
      ),
    );
  }
}
