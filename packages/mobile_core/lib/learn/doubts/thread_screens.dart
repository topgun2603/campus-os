import 'package:flutter/material.dart';
import 'package:flutter_riverpod/flutter_riverpod.dart';

import '../../l10n/app_localizations.dart';
import '../../sync/local_database.dart';
import '../../sync/outbox_handlers.dart';
import '../../sync/outbox_providers.dart';
import '../../theme/ais_tokens.dart';
import '../../ui/kit.dart';
import '../learn_failure.dart';
import '../learn_parts.dart';
import '../learner.dart';
import 'doubts_gateway.dart';
import 'doubts_models.dart';
import 'doubts_providers.dart';
import 'thread_widgets.dart';

/// One doubt: the question, every answer to it, and a reply box - a pupil
/// follows up, a teacher answers. Replies go through the outbox, quoted to
/// the question.
class DoubtScreen extends ConsumerStatefulWidget {
  const DoubtScreen({
    super.key,
    required this.channelId,
    required this.messageId,
  });

  final String channelId;
  final String messageId;

  @override
  ConsumerState<DoubtScreen> createState() => _DoubtScreenState();
}

class _DoubtScreenState extends ConsumerState<DoubtScreen> {
  final _reply = TextEditingController();

  @override
  void dispose() {
    _reply.dispose();
    super.dispose();
  }

  Future<void> _send() async {
    final text = _reply.text.trim();
    final outbox = ref.read(outboxProvider);
    if (text.isEmpty || outbox == null) return;
    _reply.clear();
    await outbox.sendChat(
      channelId: widget.channelId,
      body: text,
      replyToMessageId: widget.messageId,
    );
  }

  @override
  Widget build(BuildContext context) {
    final l = AppLocalizations.of(context);
    final me = ref.watch(learnUserIdProvider);
    final thread = ref.watch(threadProvider(widget.channelId));
    final t = thread.value;
    final doubt = t == null
        ? null
        : doubtsIn(
            t,
            me: me,
          ).where((d) => d.question.id == widget.messageId).firstOrNull;
    final canPost = t?.channel.canPost ?? false;

    return Scaffold(
      appBar: AisAppBar(title: l.learnDoubtTitle, subtitle: t?.channel.name),
      body: SafeArea(
        top: false,
        child: Column(
          children: [
            Expanded(
              child: RefreshIndicator(
                onRefresh: () async =>
                    ref.invalidate(serverThreadProvider(widget.channelId)),
                child: ListView(
                  padding: const EdgeInsets.fromLTRB(
                    AisSpace.base,
                    AisSpace.tight,
                    AisSpace.base,
                    AisSpace.base,
                  ),
                  children: [
                    LearnAsync<ChannelThread>(
                      value: thread,
                      errorTitle: l.learnDoubtErrorTitle,
                      onRetry: () => ref.invalidate(
                        serverThreadProvider(widget.channelId),
                      ),
                      loading: const SkeletonList(rows: 3),
                      data: (_) => doubt == null
                          ? StatePanel(
                              state: ScreenState.empty,
                              illustration: AisIllustrationKind.search,
                              title: l.learnDoubtGoneTitle,
                              message: l.learnDoubtGoneBody,
                            )
                          : Column(
                              crossAxisAlignment: CrossAxisAlignment.stretch,
                              children: [
                                ModeratedBanner(
                                  body: t!.moderatorName == null
                                      ? null
                                      : l.learnGroupModeratedBy(
                                          t.moderatorName!,
                                        ),
                                ),
                                const SizedBox(height: AisSpace.tight),
                                ...threadBubbles(
                                  context,
                                  messages: [doubt.question, ...doubt.answers],
                                  me: me,
                                ),
                                if (doubt.answers.isEmpty)
                                  Padding(
                                    padding: const EdgeInsets.only(
                                      top: AisSpace.base,
                                    ),
                                    child: SystemNotice(
                                      text: l.learnDoubtNoAnswerYet,
                                      icon: Icons.hourglass_top_rounded,
                                    ),
                                  ),
                              ],
                            ),
                    ),
                  ],
                ),
              ),
            ),
            if (doubt != null && canPost)
              ChatComposer(
                controller: _reply,
                onSend: _send,
                replyTo: ReplyQuote(
                  name: doubt.question.authorUserId == me
                      ? l.chatYou
                      : doubt.question.authorLabel,
                  text: doubt.question.body ?? '',
                ),
              )
            else if (t != null && !canPost)
              Padding(
                padding: const EdgeInsets.all(AisSpace.base),
                child: AnnouncementBanner(
                  title: l.learnGroupReadOnlyTitle,
                  body: l.learnGroupReadOnlyBody,
                ),
              ),
          ],
        ),
      ),
    );
  }
}

/// A study group (or a class channel): the whole thread, WhatsApp-style,
/// moderated by a named teacher. A moderator long-presses a message to take
/// it back, saying why.
class GroupScreen extends ConsumerStatefulWidget {
  const GroupScreen({super.key, required this.channelId});

  final String channelId;

  @override
  ConsumerState<GroupScreen> createState() => _GroupScreenState();
}

class _GroupScreenState extends ConsumerState<GroupScreen> {
  final _text = TextEditingController();
  final _scroll = ScrollController();
  ChannelMessage? _replyTo;

  @override
  void dispose() {
    _text.dispose();
    _scroll.dispose();
    super.dispose();
  }

  Future<void> _send() async {
    final text = _text.text.trim();
    final outbox = ref.read(outboxProvider);
    if (text.isEmpty || outbox == null) return;
    _text.clear();
    final reply = _replyTo;
    setState(() => _replyTo = null);
    await outbox.sendChat(
      channelId: widget.channelId,
      body: text,
      replyToMessageId: reply?.id,
    );
  }

  Future<void> _actions(ChannelMessage m, bool moderator) async {
    final l = AppLocalizations.of(context);
    final choice = await showAisSheet<String>(
      context,
      title: l.learnGroupMessageActions,
      builder: (context) => Column(
        mainAxisSize: MainAxisSize.min,
        children: [
          AisListRow(
            leading: const Icon(Icons.reply_rounded),
            title: l.learnGroupReply,
            onTap: () => Navigator.of(context).pop('reply'),
          ),
          if (moderator)
            AisListRow(
              key: const Key('withdraw-message'),
              leading: const Icon(Icons.remove_circle_outline_rounded),
              title: l.learnGroupWithdraw,
              subtitle: l.learnGroupWithdrawHint,
              onTap: () => Navigator.of(context).pop('withdraw'),
            ),
        ],
      ),
    );
    if (!mounted) return;
    if (choice == 'reply') setState(() => _replyTo = m);
    if (choice == 'withdraw') await _withdraw(m);
  }

  Future<void> _withdraw(ChannelMessage m) async {
    final l = AppLocalizations.of(context);
    final why =
        (await showAisSheet<String>(
          context,
          title: l.learnGroupWithdraw,
          subtitle: l.learnGroupWithdrawWhy,
          scrollable: true,
          builder: (context) => const _WithdrawReason(),
        ))?.trim() ??
        '';
    if (why.isEmpty || !mounted) return;
    try {
      await ref.read(doubtsGatewayProvider).withdraw(m.id, why);
      ref.invalidate(serverThreadProvider(widget.channelId));
      if (mounted) showAisToast(context, l.learnGroupWithdrawn);
    } on Object catch (error) {
      if (!mounted) return;
      showAisToast(
        context,
        LearnFailure.of(error).kind == LearnFailureKind.offline
            ? l.learnNeedsConnection
            : l.learnGroupWithdrawFailed,
      );
    }
  }

  @override
  Widget build(BuildContext context) {
    final l = AppLocalizations.of(context);
    final me = ref.watch(learnUserIdProvider);
    final thread = ref.watch(threadProvider(widget.channelId));
    final t = thread.value;
    final moderator =
        t != null &&
        (t.channel.myRole == SeatRole.moderator ||
            (me != null && t.channel.moderatorUserId == me));
    // Sends this thread could not make: said here, with what to do.
    final entity = ChatSendHandler.entityOf(widget.channelId);
    final stuck = [
      for (final e in ref.watch(outboxAttentionProvider).value ?? const [])
        if (e.entity == entity && e.state == OutboxState.failed) e,
    ];

    return Scaffold(
      appBar: AppBar(
        titleSpacing: 0,
        leading: AisIconButton(
          icon: Icons.arrow_back_rounded,
          tooltip: MaterialLocalizations.of(context).backButtonTooltip,
          filled: true,
          onPressed: () => Navigator.of(context).maybePop(),
        ),
        title: ChatHeaderTitle(
          name: t?.channel.name ?? l.learnGroupTitle,
          subtitle: t == null ? null : l.chatMembers(t.currentMembers),
          group: true,
          moderated: true,
        ),
      ),
      body: SafeArea(
        top: false,
        child: Column(
          children: [
            Expanded(
              child: LearnAsync<ChannelThread>(
                value: thread,
                errorTitle: l.learnGroupErrorTitle,
                onRetry: () =>
                    ref.invalidate(serverThreadProvider(widget.channelId)),
                loading: const Padding(
                  padding: EdgeInsets.all(AisSpace.base),
                  child: SkeletonList(rows: 4),
                ),
                data: (t) => RefreshIndicator(
                  onRefresh: () async =>
                      ref.invalidate(serverThreadProvider(widget.channelId)),
                  child: ListView(
                    controller: _scroll,
                    reverse: true,
                    padding: const EdgeInsets.all(AisSpace.base),
                    children: [
                      // Reversed, so the newest is at the bottom and the
                      // list opens there.
                      ...[
                        ModeratedBanner(
                          body: t.moderatorName == null
                              ? null
                              : l.learnGroupModeratedBy(t.moderatorName!),
                        ),
                        if (t.channel.topic != null)
                          Padding(
                            padding: const EdgeInsets.only(top: AisSpace.tight),
                            child: SystemNotice(
                              text: t.channel.topic!,
                              icon: Icons.push_pin_rounded,
                            ),
                          ),
                        if (t.messages.isEmpty)
                          Padding(
                            padding: const EdgeInsets.only(top: AisSpace.loose),
                            child: StatePanel(
                              state: ScreenState.empty,
                              illustration: AisIllustrationKind.messages,
                              title: l.learnGroupEmptyTitle,
                              message: l.learnGroupEmptyBody,
                            ),
                          ),
                        ...threadBubbles(
                          context,
                          messages: t.messages,
                          me: me,
                          onLongPress: t.channel.canPost || moderator
                              ? (m) => _actions(m, moderator)
                              : null,
                        ),
                      ].reversed,
                    ],
                  ),
                ),
              ),
            ),
            for (final e in stuck)
              Padding(
                key: Key('stuck-${e.id}'),
                padding: const EdgeInsets.symmetric(horizontal: AisSpace.base),
                child: AisCard(
                  kind: AisCardKind.tinted,
                  tone: AisTone.alert,
                  padding: const EdgeInsets.all(AisSpace.tight + 2),
                  child: Row(
                    children: [
                      Expanded(
                        child: Text(
                          l.learnGroupSendFailed,
                          style: context.style(AisMobileType.caption),
                        ),
                      ),
                      AisButton(
                        label: l.outboxTryAgain,
                        variant: AisButtonVariant.text,
                        size: AisButtonSize.small,
                        onPressed: () => ref.read(outboxProvider)?.retry(e.id),
                      ),
                      AisButton(
                        label: l.outboxDiscard,
                        variant: AisButtonVariant.text,
                        size: AisButtonSize.small,
                        onPressed: () =>
                            ref.read(outboxProvider)?.discard(e.id),
                      ),
                    ],
                  ),
                ),
              ),
            if (t != null && t.channel.canPost)
              ChatComposer(
                controller: _text,
                onSend: _send,
                replyTo: _replyTo == null
                    ? null
                    : ReplyQuote(
                        name: _replyTo!.authorUserId == me
                            ? l.chatYou
                            : _replyTo!.authorLabel,
                        text: _replyTo!.body ?? '',
                      ),
                onCancelReply: () => setState(() => _replyTo = null),
              )
            else if (t != null)
              Padding(
                padding: const EdgeInsets.all(AisSpace.base),
                child: AnnouncementBanner(
                  title: t.channel.status == ChannelStatus.archived
                      ? l.learnGroupArchivedTitle
                      : l.learnGroupReadOnlyTitle,
                  body: t.channel.status == ChannelStatus.archived
                      ? l.learnGroupArchivedBody
                      : l.learnGroupReadOnlyBody,
                ),
              ),
          ],
        ),
      ),
    );
  }
}

/// Why a message is being taken back: required, and kept with the record.
class _WithdrawReason extends StatefulWidget {
  const _WithdrawReason();

  @override
  State<_WithdrawReason> createState() => _WithdrawReasonState();
}

class _WithdrawReasonState extends State<_WithdrawReason> {
  final _reason = TextEditingController();

  @override
  void dispose() {
    _reason.dispose();
    super.dispose();
  }

  @override
  Widget build(BuildContext context) {
    final l = AppLocalizations.of(context);
    return LearnSheetBody(
      child: Column(
        mainAxisSize: MainAxisSize.min,
        crossAxisAlignment: CrossAxisAlignment.stretch,
        children: [
          TextField(
            key: const Key('withdraw-reason'),
            controller: _reason,
            autofocus: true,
            maxLength: 280,
            onChanged: (_) => setState(() {}),
            decoration: InputDecoration(
              hintText: l.learnGroupWithdrawReasonHint,
              border: OutlineInputBorder(
                borderRadius: BorderRadius.circular(AisMobileRadius.control),
              ),
            ),
          ),
          const SizedBox(height: AisSpace.tight),
          AisButton(
            key: const Key('withdraw-confirm'),
            label: l.learnGroupWithdraw,
            variant: AisButtonVariant.destructive,
            expand: true,
            onPressed: _reason.text.trim().isEmpty
                ? null
                : () => Navigator.of(context).pop(_reason.text),
          ),
        ],
      ),
    );
  }
}
