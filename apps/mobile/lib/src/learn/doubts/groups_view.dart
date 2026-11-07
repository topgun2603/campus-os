import 'package:flutter/material.dart';
import 'package:flutter_riverpod/flutter_riverpod.dart';
import 'package:go_router/go_router.dart';

import 'package:campus_os_mobile_core/l10n/app_localizations.dart';
import 'package:campus_os_mobile_core/theme/ais_tokens.dart';
import 'package:campus_os_mobile_core/ui/kit.dart';
import 'package:campus_os_mobile_core/learn/learn_failure.dart';
import 'package:campus_os_mobile_core/learn/learn_parts.dart';
import 'package:campus_os_mobile_core/learn/doubts/doubts_gateway.dart';
import 'package:campus_os_mobile_core/learn/doubts/doubts_models.dart';
import 'package:campus_os_mobile_core/learn/doubts/doubts_providers.dart';
import 'doubts_view.dart';
import 'package:campus_os_mobile_core/learn/doubts/thread_widgets.dart';

/// Study groups inside a tab: the groups this person is in, each moderated
/// by a named member of staff. A pupil can ask the school for a new one; a
/// teacher sees the groups they moderate and those waiting for a teacher.
class GroupsView extends ConsumerWidget {
  const GroupsView({super.key, required this.staff});

  final bool staff;

  @override
  Widget build(BuildContext context, WidgetRef ref) {
    final l = AppLocalizations.of(context);
    final channels = ref.watch(learnChannelsProvider);
    final waiting = staff ? ref.watch(awaitingGroupsProvider) : null;
    return AisStack(
      gap: AisSpace.base,
      children: [
        if (!staff)
          AisButton(
            key: const Key('request-group'),
            label: l.learnGroupRequest,
            icon: Icons.group_add_rounded,
            variant: AisButtonVariant.secondary,
            expand: true,
            onPressed: () => _requestGroup(context, ref),
          ),
        LearnAsync<List<LearnChannel>>(
          value: channels,
          errorTitle: l.learnGroupErrorTitle,
          onRetry: () => ref.invalidate(learnChannelsProvider),
          loading: const SkeletonList(rows: 3),
          data: (all) {
            final groups =
                [
                  for (final c in all)
                    if (c.kind == ChannelKind.group ||
                        c.kind == ChannelKind.section)
                      c,
                ]..sort((a, b) {
                  final at = a.lastMessageAt, bt = b.lastMessageAt;
                  if (at == null || bt == null) return at == null ? 1 : -1;
                  return bt.compareTo(at);
                });
            return AisStack(
              gap: AisSpace.base,
              children: [
                if (groups.isEmpty)
                  StatePanel(
                    state: ScreenState.empty,
                    illustration: AisIllustrationKind.messages,
                    title: l.learnGroupNoneTitle,
                    message: staff
                        ? l.learnGroupNoneStaff
                        : l.learnGroupNoneBody,
                  )
                else
                  AisListGroup(
                    children: [
                      for (final c in groups)
                        ChatListRow(
                          key: Key('group-${c.id}'),
                          name: c.name,
                          preview:
                              c.topic ??
                              (c.kind == ChannelKind.section
                                  ? l.learnGroupClassChannel
                                  : l.learnGroupStudyGroup),
                          time: c.lastMessageAt == null
                              ? ''
                              : agoOf(l, c.lastMessageAt!),
                          unread: c.unread,
                          group: true,
                          onTap: () => context.push('/learning/groups/${c.id}'),
                        ),
                    ],
                  ),
                if (staff) ...[
                  AisSectionHeader(title: l.learnGroupWaitingSection),
                  WaitingGroups(groups: waiting!),
                ],
              ],
            );
          },
        ),
      ],
    );
  }

  Future<void> _requestGroup(BuildContext context, WidgetRef ref) {
    final l = AppLocalizations.of(context);
    return showAisSheet<void>(
      context,
      title: l.learnGroupRequest,
      subtitle: l.learnGroupRequestSubtitle,
      scrollable: true,
      builder: (context) => const _RequestGroup(),
    );
  }
}

class _RequestGroup extends ConsumerStatefulWidget {
  const _RequestGroup();

  @override
  ConsumerState<_RequestGroup> createState() => _RequestGroupState();
}

class _RequestGroupState extends ConsumerState<_RequestGroup> {
  final _name = TextEditingController();
  final _topic = TextEditingController();
  bool _busy = false;

  @override
  void dispose() {
    _name.dispose();
    _topic.dispose();
    super.dispose();
  }

  Future<void> _send(String branchId) async {
    final l = AppLocalizations.of(context);
    setState(() => _busy = true);
    try {
      await ref
          .read(doubtsGatewayProvider)
          .requestGroup(
            branchId: branchId,
            name: _name.text.trim(),
            topic: _topic.text.trim(),
          );
      if (!mounted) return;
      Navigator.of(context).pop();
      showAisToast(context, l.learnGroupRequested, icon: Icons.check_rounded);
    } on Object catch (error) {
      if (!mounted) return;
      setState(() => _busy = false);
      showAisToast(
        context,
        LearnFailure.of(error).kind == LearnFailureKind.offline
            ? l.learnNeedsConnection
            : l.learnGroupRequestFailed,
      );
    }
  }

  @override
  Widget build(BuildContext context) {
    final l = AppLocalizations.of(context);
    final channels = ref.watch(learnChannelsProvider).value ?? const [];
    // A group belongs to a campus: the pupil's own, read from the class
    // channel they sit in.
    final branchId = channels
        .where((c) => c.kind == ChannelKind.section)
        .followedBy(channels)
        .map((c) => c.branchId)
        .where((b) => b.isNotEmpty)
        .firstOrNull;
    InputDecoration field(String label, String hint) => InputDecoration(
      labelText: label,
      hintText: hint,
      border: OutlineInputBorder(
        borderRadius: BorderRadius.circular(AisMobileRadius.control),
      ),
    );
    return LearnSheetBody(
      child: Column(
        mainAxisSize: MainAxisSize.min,
        crossAxisAlignment: CrossAxisAlignment.stretch,
        children: [
          if (branchId == null)
            StatePanel(
              state: ScreenState.empty,
              compact: true,
              title: l.learnDoubtNowhereTitle,
              message: l.learnGroupNoCampus,
            )
          else ...[
            TextField(
              key: const Key('group-name'),
              controller: _name,
              maxLength: 120,
              onChanged: (_) => setState(() {}),
              textCapitalization: TextCapitalization.sentences,
              decoration: field(l.learnGroupName, l.learnGroupNameHint),
            ),
            TextField(
              controller: _topic,
              maxLength: 200,
              textCapitalization: TextCapitalization.sentences,
              decoration: field(l.learnGroupTopic, l.learnGroupTopicHint),
            ),
            InlineNotice(message: l.learnGroupRequestNote, tone: AisTone.info),
            const SizedBox(height: AisSpace.base),
            AisButton(
              key: const Key('group-send'),
              label: l.learnGroupRequestSend,
              icon: Icons.send_rounded,
              expand: true,
              busy: _busy,
              onPressed: _name.text.trim().isEmpty || _busy
                  ? null
                  : () => _send(branchId),
            ),
          ],
        ],
      ),
    );
  }
}
