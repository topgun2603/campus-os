import 'package:flutter/material.dart';
import 'package:flutter_riverpod/flutter_riverpod.dart';
import 'package:go_router/go_router.dart';

import 'package:campus_os_mobile_core/l10n/app_localizations.dart';
import 'package:campus_os_mobile_core/sync/outbox_handlers.dart';
import 'package:campus_os_mobile_core/sync/outbox_providers.dart';
import 'package:campus_os_mobile_core/theme/cos_tokens.dart';
import 'package:campus_os_mobile_core/ui/kit.dart';
import 'package:campus_os_mobile_core/learn/learn_failure.dart';
import 'package:campus_os_mobile_core/learn/learn_parts.dart';
import 'package:campus_os_mobile_core/learn/learner.dart';
import 'package:campus_os_mobile_core/learn/doubts/doubts_gateway.dart';
import 'package:campus_os_mobile_core/learn/doubts/doubts_models.dart';
import 'package:campus_os_mobile_core/learn/doubts/doubts_providers.dart';
import 'package:campus_os_mobile_core/learn/doubts/thread_widgets.dart';

enum DoubtFilter { open, answered, waiting }

/// Doubts inside a tab: the questions pupils asked in class channels and
/// study groups, open ones first.
///
/// A pupil sees their class's doubts - their own marked "yours" - and asks a
/// new one; a teacher sees every open doubt in their channels, answers from
/// the thread, and takes on study groups pupils asked for ("waiting").
class DoubtsView extends ConsumerStatefulWidget {
  const DoubtsView({super.key, required this.staff});

  /// The teacher's view: the "waiting groups" queue, no "ask" button.
  final bool staff;

  @override
  ConsumerState<DoubtsView> createState() => _DoubtsViewState();
}

class _DoubtsViewState extends ConsumerState<DoubtsView> {
  DoubtFilter _filter = DoubtFilter.open;

  @override
  Widget build(BuildContext context) {
    final l = AppLocalizations.of(context);
    final doubts = ref.watch(doubtsProvider);
    final waiting = widget.staff ? ref.watch(awaitingGroupsProvider) : null;
    final me = ref.watch(learnUserIdProvider);

    return CosStack(
      gap: CosSpace.base,
      children: [
        if (!widget.staff)
          CosButton(
            key: const Key('ask-doubt'),
            label: l.learnDoubtAsk,
            icon: Icons.help_rounded,
            expand: true,
            onPressed: () => showAskDoubt(context),
          ),
        LearnAsync<List<Doubt>>(
          value: doubts,
          errorTitle: l.learnDoubtErrorTitle,
          onRetry: () => ref.invalidate(learnChannelsProvider),
          loading: const SkeletonList(rows: 4),
          data: (all) {
            final open = [
              for (final d in all)
                if (!d.answered) d,
            ];
            final answered = [
              for (final d in all)
                if (d.answered) d,
            ];
            final groups = waiting?.value ?? const <LearnChannel>[];
            final shown = switch (_filter) {
              DoubtFilter.open => open,
              DoubtFilter.answered => answered,
              DoubtFilter.waiting => const <Doubt>[],
            };
            return CosStack(
              gap: CosSpace.base,
              children: [
                LearnSegments(
                  segments: [
                    LearnSegment(
                      'open',
                      l.learnDoubtOpen(open.length),
                      Icons.help_outline_rounded,
                    ),
                    LearnSegment(
                      'answered',
                      l.learnDoubtAnswered(answered.length),
                      Icons.check_circle_outline_rounded,
                    ),
                    if (widget.staff)
                      LearnSegment(
                        'waiting',
                        l.learnDoubtWaiting(groups.length),
                        Icons.group_add_rounded,
                      ),
                  ],
                  selected: _filter.name,
                  onSelect: (id) =>
                      setState(() => _filter = DoubtFilter.values.byName(id)),
                ),
                if (_filter == DoubtFilter.waiting)
                  WaitingGroups(groups: waiting!)
                else if (shown.isEmpty)
                  StatePanel(
                    state: ScreenState.empty,
                    illustration: _filter == DoubtFilter.open
                        ? CosIllustrationKind.success
                        : null,
                    title: _filter == DoubtFilter.open
                        ? l.learnDoubtNoneOpenTitle
                        : l.learnDoubtNoneAnsweredTitle,
                    message: _filter == DoubtFilter.open
                        ? (widget.staff
                              ? l.learnDoubtNoneOpenStaff
                              : l.learnDoubtNoneOpenBody)
                        : l.learnDoubtNoneAnsweredBody,
                  )
                else
                  for (var i = 0; i < shown.length; i++)
                    Appear(
                      index: i,
                      child: DoubtCard(doubt: shown[i], me: me),
                    ),
              ],
            );
          },
        ),
      ],
    );
  }
}

/// One doubt: who asked, where, the question, and whether a teacher has
/// answered.
class DoubtCard extends StatelessWidget {
  const DoubtCard({super.key, required this.doubt, required this.me});

  final Doubt doubt;
  final String? me;

  @override
  Widget build(BuildContext context) {
    final l = AppLocalizations.of(context);
    final t = context.tokens;
    final q = doubt.question;
    final mine = me != null && q.authorUserId == me;
    final staffAnswer = doubt.answers.where((a) => !a.withdrawn).lastOrNull;
    return CosCard(
      key: Key('doubt-${q.id}'),
      onTap: () => context.push('/learning/doubts/${q.channelId}/${q.id}'),
      child: Column(
        crossAxisAlignment: CrossAxisAlignment.start,
        children: [
          Row(
            children: [
              CosAvatar(name: mine ? l.chatYou : q.authorLabel, size: 32),
              const SizedBox(width: CosSpace.tight),
              Expanded(
                child: Column(
                  crossAxisAlignment: CrossAxisAlignment.start,
                  children: [
                    Text(
                      mine ? l.learnDoubtYours : q.authorLabel,
                      style: context.style(CosMobileType.label),
                    ),
                    Text(
                      '${doubt.channel.name} · ${agoOf(l, q.receivedAt)}',
                      maxLines: 2,
                      style: context.style(
                        CosMobileType.caption,
                        t.colorTextMuted,
                      ),
                    ),
                  ],
                ),
              ),
              StatusPill(
                label: doubt.answered
                    ? l.learnDoubtAnsweredPill
                    : l.learnDoubtOpenPill,
                tone: doubt.answered ? CosTone.positive : CosTone.attention,
                icon: doubt.answered ? Icons.check_rounded : null,
              ),
            ],
          ),
          const SizedBox(height: CosSpace.tight),
          Text(
            q.body ?? '',
            maxLines: 4,
            overflow: TextOverflow.ellipsis,
            style: context.style(CosMobileType.body),
          ),
          if (staffAnswer != null) ...[
            const SizedBox(height: CosSpace.tight),
            Container(
              padding: const EdgeInsets.all(CosSpace.tight + 2),
              decoration: BoxDecoration(
                color: t.colorSurfacePaper,
                borderRadius: BorderRadius.circular(CosRadius.inner),
              ),
              child: Row(
                crossAxisAlignment: CrossAxisAlignment.start,
                children: [
                  Icon(
                    Icons.subdirectory_arrow_right_rounded,
                    size: 18,
                    color: t.colorTextMuted,
                  ),
                  const SizedBox(width: 6),
                  Expanded(
                    child: Text(
                      '${staffAnswer.authorUserId == me ? l.chatYou : staffAnswer.authorLabel}: ${staffAnswer.body ?? ''}',
                      maxLines: 2,
                      overflow: TextOverflow.ellipsis,
                      style: context.style(
                        CosMobileType.caption,
                        t.colorTextSecondary,
                      ),
                    ),
                  ),
                ],
              ),
            ),
          ],
          if (q.queued) ...[
            const SizedBox(height: CosSpace.tight),
            const QueuedMarker(),
          ],
        ],
      ),
    );
  }
}

/// Study groups pupils asked for, waiting for a member of staff - each one
/// tap to take on (and be seated as its moderator).
class WaitingGroups extends ConsumerStatefulWidget {
  const WaitingGroups({super.key, required this.groups});

  final AsyncValue<List<LearnChannel>> groups;

  @override
  ConsumerState<WaitingGroups> createState() => _WaitingGroupsState();
}

class _WaitingGroupsState extends ConsumerState<WaitingGroups> {
  final _busy = <String>{};

  Future<void> _takeOn(LearnChannel c) async {
    final me = ref.read(learnUserIdProvider);
    if (me == null) return;
    setState(() => _busy.add(c.id));
    final l = AppLocalizations.of(context);
    try {
      await ref.read(doubtsGatewayProvider).takeOn(c.id, me);
      ref
        ..invalidate(awaitingGroupsProvider)
        ..invalidate(learnChannelsProvider);
      if (mounted) {
        showAisToast(
          context,
          l.learnGroupTakenOn(c.name),
          icon: Icons.check_rounded,
        );
      }
    } on Object catch (error) {
      if (mounted) {
        showAisToast(
          context,
          LearnFailure.of(error).kind == LearnFailureKind.offline
              ? l.learnNeedsConnection
              : l.learnGroupTakeOnFailed,
        );
      }
    } finally {
      if (mounted) setState(() => _busy.remove(c.id));
    }
  }

  @override
  Widget build(BuildContext context) {
    final l = AppLocalizations.of(context);
    final t = context.tokens;
    return LearnAsync<List<LearnChannel>>(
      value: widget.groups,
      errorTitle: l.learnDoubtErrorTitle,
      onRetry: () => ref.invalidate(awaitingGroupsProvider),
      loading: const SkeletonList(rows: 2),
      data: (groups) => groups.isEmpty
          ? StatePanel(
              state: ScreenState.empty,
              title: l.learnGroupNoneWaitingTitle,
              message: l.learnGroupNoneWaitingBody,
            )
          : CosStack(
              children: [
                for (final c in groups)
                  CosCard(
                    key: Key('waiting-${c.id}'),
                    child: Column(
                      crossAxisAlignment: CrossAxisAlignment.stretch,
                      children: [
                        Row(
                          children: [
                            ModuleMark(
                              icon: Icons.groups_rounded,
                              seed: c.name,
                            ),
                            const SizedBox(width: CosSpace.base),
                            Expanded(
                              child: Column(
                                crossAxisAlignment: CrossAxisAlignment.start,
                                children: [
                                  Text(
                                    c.name,
                                    style: context.style(
                                      CosMobileType.subtitle,
                                    ),
                                  ),
                                  if (c.topic != null)
                                    Text(
                                      c.topic!,
                                      style: context.style(
                                        CosMobileType.caption,
                                        t.colorTextMuted,
                                      ),
                                    ),
                                ],
                              ),
                            ),
                          ],
                        ),
                        const SizedBox(height: CosSpace.base),
                        Text(
                          l.learnGroupTakeOnHint,
                          style: context.style(
                            CosMobileType.caption,
                            t.colorTextSecondary,
                          ),
                        ),
                        const SizedBox(height: CosSpace.tight),
                        CosButton(
                          label: l.learnGroupTakeOn,
                          icon: Icons.verified_user_rounded,
                          variant: CosButtonVariant.tonal,
                          busy: _busy.contains(c.id),
                          onPressed: _busy.contains(c.id)
                              ? null
                              : () => _takeOn(c),
                        ),
                      ],
                    ),
                  ),
              ],
            ),
    );
  }
}

/// The sheet a pupil asks a doubt in: which class or group, and the
/// question. It goes through the outbox, so it is asked even with no signal.
Future<void> showAskDoubt(BuildContext context, {String? channelId}) {
  final l = AppLocalizations.of(context);
  return showAisSheet<void>(
    context,
    title: l.learnDoubtAsk,
    subtitle: l.learnDoubtAskSubtitle,
    scrollable: true,
    builder: (context) => _AskDoubt(channelId: channelId),
  );
}

class _AskDoubt extends ConsumerStatefulWidget {
  const _AskDoubt({this.channelId});

  final String? channelId;

  @override
  ConsumerState<_AskDoubt> createState() => _AskDoubtState();
}

class _AskDoubtState extends ConsumerState<_AskDoubt> {
  final _text = TextEditingController();
  String? _channel;
  bool _sending = false;

  @override
  void initState() {
    super.initState();
    _channel = widget.channelId;
  }

  @override
  void dispose() {
    _text.dispose();
    super.dispose();
  }

  Future<void> _send() async {
    final outbox = ref.read(outboxProvider);
    final channel = _channel;
    if (outbox == null || channel == null || _text.text.trim().isEmpty) return;
    setState(() => _sending = true);
    await outbox.sendChat(channelId: channel, body: _text.text.trim());
    if (!mounted) return;
    final l = AppLocalizations.of(context);
    Navigator.of(context).pop();
    showAisToast(context, l.learnDoubtAsked, icon: Icons.check_rounded);
  }

  @override
  Widget build(BuildContext context) {
    final l = AppLocalizations.of(context);
    final channels = ref.watch(learnChannelsProvider);
    return LearnSheetBody(
      child: LearnAsync<List<LearnChannel>>(
        value: channels,
        compact: true,
        errorTitle: l.learnDoubtErrorTitle,
        onRetry: () => ref.invalidate(learnChannelsProvider),
        loading: const SkeletonList(rows: 2),
        data: (all) {
          final where = [
            for (final c in all)
              if (c.holdsDoubts && c.canPost) c,
          ];
          if (where.isEmpty) {
            return StatePanel(
              state: ScreenState.empty,
              compact: true,
              title: l.learnDoubtNowhereTitle,
              message: l.learnDoubtNowhereBody,
            );
          }
          _channel ??= where.first.id;
          return Column(
            crossAxisAlignment: CrossAxisAlignment.stretch,
            children: [
              Wrap(
                spacing: CosSpace.tight,
                children: [
                  for (final c in where)
                    CosChoiceChip(
                      label: c.name,
                      icon: c.kind == ChannelKind.group
                          ? Icons.groups_rounded
                          : Icons.class_rounded,
                      selected: _channel == c.id,
                      onTap: () => setState(() => _channel = c.id),
                    ),
                ],
              ),
              const SizedBox(height: CosSpace.base),
              TextField(
                key: const Key('doubt-text'),
                controller: _text,
                autofocus: true,
                minLines: 3,
                maxLines: 8,
                onChanged: (_) => setState(() {}),
                textCapitalization: TextCapitalization.sentences,
                decoration: InputDecoration(
                  hintText: l.learnDoubtHint,
                  border: OutlineInputBorder(
                    borderRadius: BorderRadius.circular(
                      CosMobileRadius.control,
                    ),
                  ),
                ),
              ),
              const SizedBox(height: CosSpace.tight),
              const ModeratedBanner(),
              const SizedBox(height: CosSpace.base),
              CosButton(
                key: const Key('doubt-send'),
                label: l.learnDoubtSend,
                icon: Icons.send_rounded,
                expand: true,
                busy: _sending,
                onPressed: _text.text.trim().isEmpty || _sending ? null : _send,
              ),
            ],
          );
        },
      ),
    );
  }
}

/// Whether anything learning sent through chat is still on the phone: for
/// a "will send" note on a tab.
final queuedChatCountProvider = Provider.autoDispose<int>(
  (ref) =>
      ref.watch(outboxUnsentProvider(ChatSendHandler.kindName)).value?.length ??
      0,
);
