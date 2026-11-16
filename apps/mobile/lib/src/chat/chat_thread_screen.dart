import 'dart:async';
import 'dart:convert';

import 'package:flutter/material.dart';
import 'package:flutter/services.dart';
import 'package:flutter_riverpod/flutter_riverpod.dart';
import 'package:go_router/go_router.dart';

import 'package:campus_os_mobile_core/l10n/app_localizations.dart';
import 'package:campus_os_mobile_core/sync/local_database.dart';
import 'package:campus_os_mobile_core/sync/outbox_handlers.dart';
import 'package:campus_os_mobile_core/sync/outbox_providers.dart';
import 'package:campus_os_mobile_core/theme/cos_tokens.dart';
import 'package:campus_os_mobile_core/ui/kit.dart';

import 'chat_classes.dart';
import 'chat_controller.dart';
import 'chat_failure.dart';
import 'chat_format.dart';
import 'chat_gateway.dart';
import 'chat_list_screen.dart';
import 'chat_media.dart';
import 'chat_models.dart';
import 'chat_routes.dart';
import 'class_groups.dart';

/// One conversation: bubbles, ticks, replies, reactions, voice, photos and
/// documents (S3-MOB-16).
///
/// Nothing is offered that the server would refuse (README sections 1, 7 and
/// 10): an observer, a seat that has ended and a conversation that is not
/// open get a sentence in place of the composer; edit is offered for fifteen
/// minutes; pin only to the moderator; an announcement channel's composer is
/// the moderator's alone.
class ChatThreadScreen extends ConsumerStatefulWidget {
  const ChatThreadScreen({
    super.key,
    required this.channelId,
    this.focusMessageId,
  });

  final String channelId;

  /// A search hit's message; the thread opens on the conversation it is in.
  final String? focusMessageId;

  @override
  ConsumerState<ChatThreadScreen> createState() => _ChatThreadScreenState();
}

/// One unsent message of mine, read back from the outbox.
class _Unsent {
  const _Unsent({
    required this.entryId,
    required this.messageId,
    required this.body,
    required this.failed,
    required this.hasFile,
    required this.createdAt,
  });

  final int entryId;
  final String messageId;
  final String body;
  final bool failed;
  final bool hasFile;
  final DateTime createdAt;
}

class _ChatThreadScreenState extends ConsumerState<ChatThreadScreen> {
  final _composer = TextEditingController();
  final _scroll = ScrollController();
  ChatMessage? _reply;
  ChatMessage? _editing;
  bool _recording = false;
  int _uploading = 0;
  String? _playing;
  double _progress = 0;
  late final ChatController _chat;
  late final VoicePlayer _voice;

  @override
  void initState() {
    super.initState();
    _chat = ref.read(chatControllerProvider.notifier);
    _voice = ref.read(voicePlayerProvider);
    _scroll.addListener(() {
      if (_scroll.hasClients && _scroll.position.extentAfter < 400) {
        unawaited(_chat.loadOlder(widget.channelId));
      }
    });
    _composer.addListener(
      () => _chat.typingChanged(widget.channelId, _composer.text),
    );
    Future<void>(() => _chat.openThread(widget.channelId));
  }

  @override
  void dispose() {
    // After this frame: changing provider state while the tree unmounts
    // marks defunct watchers dirty.
    final chat = _chat;
    final id = widget.channelId;
    Future<void>.microtask(() => chat.closeThread(id));
    _composer.dispose();
    _scroll.dispose();
    unawaited(_voice.stop());
    super.dispose();
  }

  void _toast(String message) =>
      showAisToast(context, message, icon: Icons.error_outline_rounded);

  /// What a failed act says: README section 10, in words.
  String _say(AppLocalizations l, Object error, {String? fallback}) =>
      switch (ChatFailure.of(error).kind) {
        ChatFailureKind.offline => l.messagesNeedsConnection,
        ChatFailureKind.forbidden => l.messagesNotAllowed,
        ChatFailureKind.notFound => l.messagesGone,
        ChatFailureKind.tooLarge => l.messagesTooLarge,
        ChatFailureKind.unsupported => l.messagesUnsupported,
        _ => fallback ?? l.messagesActionFailed,
      };

  // --------------------------------------------------------------- sending

  Future<void> _send() async {
    final l = AppLocalizations.of(context);
    final text = _composer.text.trim();
    if (text.isEmpty) return;
    if (text.length > maxBodyLength) return _toast(l.messagesTooLong);
    final editing = _editing;
    if (editing != null) {
      try {
        await _chat.edit(editing, text);
        _composer.clear();
        setState(() => _editing = null);
      } on Object catch (error) {
        if (!mounted) return;
        _toast(
          ChatFailure.of(error).kind == ChatFailureKind.conflict
              ? l.messagesEditTooLate
              : _say(l, error),
        );
      }
      return;
    }
    final outbox = ref.read(outboxProvider);
    if (outbox == null) return;
    final reply = _reply;
    _composer.clear();
    setState(() => _reply = null);
    _chat.stopTyping(widget.channelId);
    await outbox.sendChat(
      channelId: widget.channelId,
      body: text,
      replyToMessageId: reply?.id,
    );
  }

  /// A file is two calls: upload it into the conversation, then send a
  /// message naming the upload. The upload needs a connection; the send then
  /// rides the outbox like any message.
  Future<void> _sendFile({
    required String path,
    required String name,
    required String kind,
    int? durationMs,
  }) async {
    final l = AppLocalizations.of(context);
    final outbox = ref.read(outboxProvider);
    if (outbox == null) return;
    final reply = _reply;
    setState(() => _uploading++);
    try {
      final file = await ref
          .read(chatGatewayProvider)
          .upload(
            widget.channelId,
            path: path,
            fileName: name,
            kind: kind,
            durationMs: durationMs,
          );
      await outbox.sendChat(
        channelId: widget.channelId,
        body: '',
        replyToMessageId: reply?.id,
        attachmentIds: [file.id],
      );
      if (mounted) setState(() => _reply = null);
    } on Object catch (error) {
      if (mounted) _toast(_say(l, error));
    } finally {
      if (mounted) setState(() => _uploading--);
    }
  }

  Future<void> _attach() async {
    final l = AppLocalizations.of(context);
    final choice = await showAisSheet<String>(
      context,
      title: l.chatAttach,
      scrollable: true,
      builder: (context) => Column(
        mainAxisSize: MainAxisSize.min,
        children: [
          CosListRow(
            chevron: false,
            title: l.messagesAttachCamera,
            leading: const Icon(Icons.photo_camera_outlined),
            onTap: () => Navigator.of(context).pop('camera'),
          ),
          CosListRow(
            chevron: false,
            title: l.messagesAttachPhoto,
            leading: const Icon(Icons.photo_library_outlined),
            onTap: () => Navigator.of(context).pop('gallery'),
          ),
          CosListRow(
            chevron: false,
            title: l.messagesAttachDocument,
            leading: const Icon(Icons.description_outlined),
            onTap: () => Navigator.of(context).pop('document'),
          ),
        ],
      ),
    );
    if (choice == null) return;
    await _pick(choice);
  }

  /// The camera, the gallery or a document, then the send.
  Future<void> _pick(String choice) async {
    final picker = ref.read(attachmentPickerProvider);
    final picked = choice == 'document'
        ? await picker.document()
        : await picker.photo(camera: choice == 'camera');
    if (picked == null || !mounted) return;
    await _sendFile(path: picked.path, name: picked.name, kind: picked.kind);
  }

  Future<void> _startVoice() async {
    final l = AppLocalizations.of(context);
    final ok = await ref.read(voiceRecorderProvider).start();
    if (!mounted) return;
    if (!ok) return _toast(l.messagesMicDenied);
    setState(() => _recording = true);
  }

  Future<void> _finishVoice({required bool send}) async {
    final recorder = ref.read(voiceRecorderProvider);
    setState(() => _recording = false);
    if (!send) return recorder.cancel();
    final voice = await recorder.stop();
    if (voice == null || voice.durationMs < 500 || !mounted) return;
    await _sendFile(
      path: voice.path,
      name: 'voice-${DateTime.now().millisecondsSinceEpoch}.m4a',
      kind: 'voice',
      durationMs: voice.durationMs,
    );
  }

  // ------------------------------------------------------------ the unsent

  List<_Unsent> _unsent() {
    final queued =
        ref.watch(outboxUnsentProvider(ChatSendHandler.kindName)).value ??
        const <OutboxEntry>[];
    final failed = (ref.watch(outboxAttentionProvider).value ?? const [])
        .where((e) => e.kind == ChatSendHandler.kindName)
        .toList();
    final out = <_Unsent>[];
    final seen = <int>{};
    for (final e in [...queued, ...failed]) {
      if (!seen.add(e.id)) continue;
      try {
        final p = jsonDecode(e.payload) as Map<String, dynamic>;
        if (p['channelId'] != widget.channelId) continue;
        out.add(
          _Unsent(
            entryId: e.id,
            messageId: p['messageId'] as String,
            body: (p['body'] as String?) ?? '',
            failed: failed.contains(e),
            hasFile: ((p['attachmentIds'] as List?) ?? const []).isNotEmpty,
            createdAt: e.createdAt,
          ),
        );
      } on Object {
        continue;
      }
    }
    out.sort((a, b) => b.createdAt.compareTo(a.createdAt));
    return out;
  }

  Future<void> _unsentMenu(_Unsent u) {
    final l = AppLocalizations.of(context);
    final outbox = ref.read(outboxProvider);
    // Trying again where the seat has ended, or nobody may write, is a 403
    // again: only discarding is offered there.
    final canWrite =
        ref.read(chatControllerProvider).channels[widget.channelId]?.canWrite ??
        false;
    return showAisSheet<void>(
      context,
      title: l.outboxFailed,
      scrollable: true,
      builder: (context) => Column(
        mainAxisSize: MainAxisSize.min,
        children: [
          if (canWrite)
            CosListRow(
              chevron: false,
              title: l.outboxTryAgain,
              leading: const Icon(Icons.refresh_rounded),
              onTap: () {
                Navigator.of(context).pop();
                outbox?.retry(u.entryId);
              },
            ),
          CosListRow(
            chevron: false,
            title: l.outboxDiscard,
            leading: const Icon(Icons.delete_outline_rounded),
            onTap: () {
              Navigator.of(context).pop();
              outbox?.discard(u.entryId);
            },
          ),
        ],
      ),
    );
  }

  // ------------------------------------------------------------- the menu

  Future<void> _menu(ChatMessage m, ChatChannel channel) async {
    final l = AppLocalizations.of(context);
    final me = ref.read(chatControllerProvider).me;
    final mine = m.ownedBy(me);
    final canEdit = mine && channel.canWrite && m.canEdit(me);
    final act = await showAisSheet<String>(
      context,
      title: m.authorLabel,
      scrollable: true,
      builder: (context) => Column(
        mainAxisSize: MainAxisSize.min,
        children: [
          if (channel.canReact && m.takesReaction)
            Padding(
              padding: const EdgeInsets.symmetric(
                horizontal: CosMobileLayout.gutter,
                vertical: CosSpace.tight,
              ),
              child: Row(
                mainAxisAlignment: MainAxisAlignment.spaceBetween,
                children: [
                  for (final e in reactionEmoji.entries)
                    _ReactionButton(
                      name: e.key,
                      emoji: e.value,
                      selected: m.myReaction == e.key,
                      onTap: () => Navigator.of(context).pop('react:${e.key}'),
                    ),
                ],
              ),
            ),
          if (channel.canWrite && !m.withdrawn && !m.held)
            CosListRow(
              chevron: false,
              title: l.messagesReply,
              leading: const Icon(Icons.reply_rounded),
              onTap: () => Navigator.of(context).pop('reply'),
            ),
          if ((m.body ?? '').isNotEmpty)
            CosListRow(
              chevron: false,
              title: l.messagesCopy,
              leading: const Icon(Icons.copy_rounded),
              onTap: () => Navigator.of(context).pop('copy'),
            ),
          if (canEdit)
            CosListRow(
              chevron: false,
              title: l.messagesEdit,
              leading: const Icon(Icons.edit_outlined),
              onTap: () => Navigator.of(context).pop('edit'),
            ),
          if (channel.canPin && !m.withdrawn && !m.held)
            CosListRow(
              chevron: false,
              title: m.pinned ? l.messagesUnpinMessage : l.messagesPinMessage,
              leading: const Icon(Icons.push_pin_outlined),
              onTap: () => Navigator.of(context).pop('pin'),
            ),
          if (!mine && !m.withdrawn && !channel.seatEnded)
            CosListRow(
              chevron: false,
              title: l.messagesReport,
              leading: const Icon(Icons.flag_outlined),
              onTap: () => Navigator.of(context).pop('report'),
            ),
          if ((mine || channel.isModerator) &&
              !m.withdrawn &&
              !channel.seatEnded)
            CosListRow(
              chevron: false,
              title: l.messagesWithdraw,
              leading: const Icon(Icons.undo_rounded),
              onTap: () => Navigator.of(context).pop('withdraw'),
            ),
        ],
      ),
    );
    if (act == null || !mounted) return;
    try {
      switch (act) {
        case 'reply':
          setState(() {
            _editing = null;
            _reply = m;
          });
        case 'copy':
          await Clipboard.setData(ClipboardData(text: m.body ?? ''));
          if (mounted) showAisToast(context, l.messagesCopied);
        case 'edit':
          setState(() {
            _reply = null;
            _editing = m;
            _composer.text = m.body ?? '';
          });
        case 'pin':
          await _chat.pin(m, pinned: !m.pinned);
        case 'report':
          final reason = await _askReason(
            title: l.messagesReportTitle,
            body: l.messagesReportBody,
            hint: l.messagesReportHint,
            action: l.messagesReportSend,
            max: 500,
          );
          if (reason == null) return;
          await _chat.report(m, reason);
          if (mounted) showAisToast(context, l.messagesReported);
        case 'withdraw':
          final reason = await _askReason(
            title: l.messagesWithdrawTitle,
            body: l.messagesWithdrawBody,
            hint: l.messagesWithdrawHint,
            action: l.messagesWithdraw,
            max: 280,
          );
          if (reason == null) return;
          await _chat.withdraw(m, reason);
          if (mounted) showAisToast(context, l.messagesWithdrawn);
        default:
          if (act.startsWith('react:')) {
            await _chat.react(m, act.substring(6));
          }
      }
    } on Object catch (error) {
      if (mounted) _toast(_say(l, error));
    }
  }

  Future<String?> _askReason({
    required String title,
    required String body,
    required String hint,
    required String action,
    required int max,
  }) => showAisSheet<String>(
    context,
    title: title,
    scrollable: true,
    builder: (context) =>
        _ReasonForm(body: body, hint: hint, action: action, max: max),
  );

  Future<void> _play(ChatMessage m, ChatAttachment a) async {
    final player = ref.read(voicePlayerProvider);
    if (_playing == a.id) {
      await player.stop();
      if (mounted) setState(() => _playing = null);
      return;
    }
    final l = AppLocalizations.of(context);
    try {
      final bytes = await ref.read(attachmentBytesProvider(a.id).future);
      if (!mounted) return;
      setState(() {
        _playing = a.id;
        _progress = 0;
      });
      await player.play(
        bytes,
        onProgress: (p) {
          if (mounted) setState(() => _progress = p);
        },
        onDone: () {
          if (mounted) {
            setState(() {
              _playing = null;
              _progress = 0;
            });
          }
        },
      );
    } on Object catch (error) {
      if (mounted) _toast(_say(l, error));
    }
  }

  Future<void> _openDocument(ChatAttachment a) async {
    final l = AppLocalizations.of(context);
    try {
      final bytes = await ref.read(attachmentBytesProvider(a.id).future);
      await ref.read(fileOpenerProvider).open(bytes, a.fileName);
    } on Object catch (error) {
      if (mounted) _toast(_say(l, error));
    }
  }

  void _members(ChatChannel channel) {
    final l = AppLocalizations.of(context);
    showAisSheet<void>(
      context,
      title: l.messagesMembers,
      subtitle: channel.name,
      scrollable: true,
      builder: (context) => Flexible(
        child: ListView(
          shrinkWrap: true,
          children: [
            for (final m in channel.members.where((m) => !m.left))
              CosListRow(
                title: m.label,
                leading: CosAvatar(name: m.label, size: 36),
                trailing: m.memberRole == 'moderator'
                    ? const ModeratorBadge()
                    : null,
              ),
          ],
        ),
      ),
    );
  }

  void _pins(ChatThread thread) {
    final l = AppLocalizations.of(context);
    showAisSheet<void>(
      context,
      title: l.messagesPinnedMessages,
      scrollable: true,
      builder: (context) => Flexible(
        child: ListView(
          shrinkWrap: true,
          children: [
            for (final m in thread.pins)
              CosListRow(
                title: m.authorLabel,
                subtitle: previewOf(l, m),
                leading: const Icon(Icons.push_pin_rounded),
              ),
          ],
        ),
      ),
    );
  }

  // ------------------------------------------------------------------ build

  @override
  Widget build(BuildContext context) {
    final l = AppLocalizations.of(context);
    final chat = ref.watch(chatControllerProvider);
    final channel = chat.channels[widget.channelId];
    final thread = chat.threadOf(widget.channelId);
    final unsent = _unsent();

    // The outbox landed a send: bring the thread up to date even if the
    // socket is not there to say so.
    ref.listen(outboxUnsentProvider(ChatSendHandler.kindName), (prev, next) {
      final before = prev?.value?.length ?? 0;
      if ((next.value?.length ?? 0) < before) {
        unawaited(_chat.refreshThread(widget.channelId));
      }
    });

    // A class group is drawn in its class's colour: header, wall and bubbles.
    final group = channel != null && channel.isClassGroup ? channel : null;
    Widget accented(Widget body) =>
        group == null ? body : ClassAccent(hue: _hueOf(group), child: body);

    return Scaffold(
      appBar: _appBar(context, l, chat, channel, thread),
      body: accented(
        Column(
          children: [
            if (channel != null &&
                (!chat.connected || ref.watch(chatFeedProvider).stale))
              SavedChatsNotice(connected: chat.connected),
            if (thread.pins.isNotEmpty)
              _PinnedBar(
                text: previewOf(l, thread.pins.first),
                onTap: () => _pins(thread),
              ),
            Expanded(
              child: ChatWallpaper(
                child: Column(
                  children: [
                    Expanded(
                      child: _body(context, l, chat, channel, thread, unsent),
                    ),
                    if (channel != null && thread.load == ChatLoad.ready)
                      _bottom(context, l, channel),
                  ],
                ),
              ),
            ),
          ],
        ),
      ),
    );
  }

  /// A class group's colour: its class's for Parents, the companion for
  /// Pupils - the colour of its bubble in the strip (S4-MOB-37).
  ClassHue _hueOf(ChatChannel group) => audienceHue(
    classHueOf(ref.watch(classHuesProvider), group.sectionId!),
    group.audience,
  );

  PreferredSizeWidget _appBar(
    BuildContext context,
    AppLocalizations l,
    ChatState chat,
    ChatChannel? channel,
    ChatThread thread,
  ) {
    final typingNames = chat.typing[widget.channelId]?.values.toList() ?? [];
    // Who, not the sentence: the header words it ("… is typing").
    final typing = typingNames.firstOrNull;
    final members = channel?.members.where((m) => !m.left).length ?? 0;
    final actions = [
      if (channel != null)
        CosIconButton(
          icon: Icons.search_rounded,
          tooltip: l.messagesSearchTooltip,
          onInk: channel.isClassGroup,
          onPressed: () => context.push(
            '$chatSearchPath?channel=${channel.id}&name=${Uri.encodeComponent(channel.name)}',
          ),
        ),
      if (channel != null && !channel.seatEnded)
        CosIconButton(
          icon: Icons.more_vert_rounded,
          tooltip: l.messagesMute,
          onInk: channel.isClassGroup,
          onPressed: () => showChatActions(context, ref, channel),
        ),
    ];
    if (channel != null && channel.isClassGroup) {
      // The class's gradient, its section as a badge, who it is for and how
      // many are in it (S4-MOB-35).
      final hue = _hueOf(channel);
      final audience = audienceLabel(l, channel.audience!);
      return PreferredSize(
        preferredSize: const Size.fromHeight(CosMobileLayout.appBar + 8),
        child: AppBar(
          key: const Key('class-group-header'),
          titleSpacing: 0,
          toolbarHeight: CosMobileLayout.appBar + 8,
          foregroundColor: Colors.white,
          iconTheme: const IconThemeData(color: Colors.white),
          backgroundColor: hue.from,
          surfaceTintColor: Colors.transparent,
          systemOverlayStyle: SystemUiOverlayStyle.light,
          flexibleSpace: DecoratedBox(
            decoration: BoxDecoration(gradient: hue.gradient),
          ),
          title: GestureDetector(
            onTap: members > 0 ? () => _members(channel) : null,
            // Header chrome: large text grows it, but not past the bar.
            child: MediaQuery.withClampedTextScaling(
              maxScaleFactor: 1.3,
              child: ClassHeaderTitle(
                hue: hue,
                mark: classMarkOf(channel.name),
                name: channel.name,
                subtitle: members > 0
                    ? l.classGroupLine(audience, l.chatMembers(members))
                    : audience,
                typing: typing == null ? null : l.chatTypingName(typing),
              ),
            ),
          ),
          actions: actions,
        ),
      );
    }
    return PreferredSize(
      preferredSize: const Size.fromHeight(CosMobileLayout.appBar),
      child: AppBar(
        titleSpacing: 0,
        title: GestureDetector(
          onTap: channel != null && channel.isGroup && members > 0
              ? () => _members(channel)
              : null,
          child: ChatHeaderTitle(
            name: channel?.name ?? '',
            subtitle: channel == null
                ? null
                : channel.isGroup
                ? (members > 0 ? l.chatMembers(members) : null)
                : channel.topic,
            group: channel?.isGroup ?? false,
            typing: typing,
            moderated: channel?.moderatorUserId != null,
          ),
        ),
        actions: actions,
      ),
    );
  }

  Widget _body(
    BuildContext context,
    AppLocalizations l,
    ChatState chat,
    ChatChannel? channel,
    ChatThread thread,
    List<_Unsent> unsent,
  ) {
    final empty = thread.messages.isEmpty && unsent.isEmpty;
    if (empty) {
      return ListView(
        children: [
          CosContent(
            child: Padding(
              padding: const EdgeInsets.all(CosSpace.base),
              child: switch (thread.load) {
                ChatLoad.loading => const SkeletonList(rows: 5),
                ChatLoad.offline => StatePanel(
                  state: ScreenState.offline,
                  title: l.messagesOfflineTitle,
                  message: l.messagesOfflineBody,
                  action: l.messagesRetry,
                  onAction: () => _chat.openThread(widget.channelId),
                ),
                ChatLoad.noPermission => StatePanel(
                  state: ScreenState.noPermission,
                  title: l.messagesThreadGoneTitle,
                  message: l.messagesThreadGoneBody,
                ),
                ChatLoad.error => StatePanel(
                  state: ScreenState.error,
                  title: l.messagesErrorTitle,
                  message: l.messagesErrorBody,
                  action: l.messagesRetry,
                  onAction: () => _chat.openThread(widget.channelId),
                ),
                ChatLoad.ready => StatePanel(
                  state: ScreenState.empty,
                  title: channel != null && channel.isClassGroup
                      ? l.classThreadEmptyTitle
                      : l.messagesThreadEmptyTitle,
                  message: l.messagesThreadEmptyBody,
                  illustration: CosIllustrationKind.messages,
                ),
              },
            ),
          ),
        ],
      );
    }

    final me = chat.me;
    final serverIds = {for (final m in thread.messages) m.id};
    final pending = [
      for (final u in unsent)
        if (!serverIds.contains(u.messageId)) u,
    ];
    final rows = <Widget>[];

    // Somebody else typing: the dots, where their next message will land.
    final typingNames = chat.typing[widget.channelId]?.values.toList() ?? [];
    if (typingNames.isNotEmpty) {
      rows.add(
        TypingIndicator(
          key: const Key('typing-bubble'),
          name: (channel?.isGroup ?? false) ? typingNames.first : null,
        ),
      );
    }

    for (final u in pending) {
      rows.add(
        _row(
          MessageBubble(
            key: Key('unsent-${u.messageId}'),
            own: true,
            text: u.body.isNotEmpty ? u.body : l.messagesAttachmentPending,
            time: bubbleTime(context, u.createdAt),
            status: u.failed ? MessageStatus.failed : MessageStatus.queued,
            onRetry: u.failed ? () => _unsentMenu(u) : null,
            onLongPress: u.failed ? () => _unsentMenu(u) : null,
          ),
        ),
      );
    }

    final msgs = thread.messages;
    for (var i = 0; i < msgs.length; i++) {
      final m = msgs[i];
      final older = i + 1 < msgs.length ? msgs[i + 1] : null;
      final newer = i > 0 ? msgs[i - 1] : null;
      bool joins(ChatMessage? o) =>
          o != null &&
          o.authorUserId == m.authorUserId &&
          sameDay(o.receivedAt, m.receivedAt);
      final up = joins(older);
      final down = joins(newer);
      final position = !up && !down
          ? BubblePosition.single
          : !up
          ? BubblePosition.first
          : down
          ? BubblePosition.middle
          : BubblePosition.last;
      final own = m.ownedBy(me);
      final showName = !own && (channel?.isGroup ?? false) && !up;
      rows.addAll(
        _messageRows(context, l, m, thread, channel, position, own, showName),
      );
      if (older == null || !sameDay(older.receivedAt, m.receivedAt)) {
        rows.add(DaySeparator(label: dayLabel(context, m.receivedAt)));
      }
    }
    // The start of the conversation: who can read it, said where it begins.
    if (thread.nextBefore == null &&
        !thread.loadingOlder &&
        (channel?.moderatorUserId != null)) {
      rows.add(
        const Padding(
          key: Key('moderated-banner'),
          padding: EdgeInsets.only(top: CosSpace.tight, bottom: CosSpace.tight),
          child: ModeratedBanner(),
        ),
      );
    }
    if (thread.loadingOlder) {
      rows.add(
        const Padding(
          padding: EdgeInsets.all(CosSpace.base),
          child: Center(
            child: SizedBox(
              width: 24,
              height: 24,
              child: CircularProgressIndicator(strokeWidth: 2),
            ),
          ),
        ),
      );
    }

    return ListView(
      key: const Key('thread-list'),
      controller: _scroll,
      reverse: true,
      padding: const EdgeInsets.symmetric(
        horizontal: CosSpace.base,
        vertical: CosSpace.tight,
      ),
      children: rows,
    );
  }

  Widget _row(Widget child) =>
      Padding(padding: const EdgeInsets.symmetric(vertical: 1), child: child);

  List<Widget> _messageRows(
    BuildContext context,
    AppLocalizations l,
    ChatMessage m,
    ChatThread thread,
    ChatChannel? channel,
    BubblePosition position,
    bool own,
    bool showName,
  ) {
    final time = bubbleTime(context, m.receivedAt);
    final status = own ? statusOf(m) : null;
    final name = showName ? m.authorLabel : null;
    final reactions = [
      for (final e in m.reactions.entries)
        Reaction(
          reactionEmoji[e.key] ?? e.key,
          e.value,
          mine: m.myReaction == e.key,
        ),
    ];
    ReplyQuote? quote;
    final replied = m.replyToMessageId == null
        ? null
        : thread.messageById(m.replyToMessageId!);
    if (replied != null) {
      quote = ReplyQuote(
        name: replied.authorLabel,
        text: previewOf(l, replied),
        own: own,
      );
    }
    final canAct = channel != null;
    Widget wrap(Widget bubble) {
      Widget w = GestureDetector(
        key: Key('msg-${m.id}'),
        behavior: HitTestBehavior.translucent,
        onLongPress: canAct ? () => _menu(m, channel) : null,
        child: _row(bubble),
      );
      if (channel != null && channel.canWrite && !m.withdrawn && !m.held) {
        // Swipe to reply: the bubble springs back, the quote opens.
        w = Dismissible(
          key: ValueKey('swipe-${m.id}'),
          direction: DismissDirection.startToEnd,
          dismissThresholds: const {DismissDirection.startToEnd: 0.25},
          confirmDismiss: (_) async {
            setState(() {
              _editing = null;
              _reply = m;
            });
            return false;
          },
          background: const Align(
            alignment: AlignmentDirectional.centerStart,
            child: Padding(
              padding: EdgeInsets.symmetric(horizontal: CosSpace.base),
              child: Icon(Icons.reply_rounded),
            ),
          ),
          child: w,
        );
      }
      return w;
    }

    if (m.withdrawn) {
      return [
        wrap(
          MessageBubble(
            own: own,
            text: l.chatWithdrawn,
            time: time,
            position: position,
            senderName: name,
            withdrawn: true,
            withdrawnReason: m.withdrawnReason,
          ),
        ),
      ];
    }

    final out = <Widget>[];
    final body = (m.body ?? '').trim();
    final files = m.attachments;
    // One message may draw as several bubbles (a photo, a voice note, the
    // words): the quote rides on the first, the reactions on the last.
    final words = body.isNotEmpty && !files.any((a) => a.isImage);
    final count = files.length + (words ? 1 : 0);
    ReplyQuote? quoteAt(int i) => i == 0 ? quote : null;
    List<Reaction> reactionsAt(int i) => i == count - 1 ? reactions : const [];
    var captioned = false;
    for (final a in files) {
      final i = out.length;
      if (a.isImage) {
        final caption = !captioned && body.isNotEmpty ? body : null;
        captioned = captioned || caption != null;
        out.add(
          wrap(
            _ImageMessage(
              attachment: a,
              own: own,
              time: time,
              status: status,
              position: position,
              senderName: name,
              caption: caption,
              reply: quoteAt(i),
              reactions: reactionsAt(i),
              onOpen: () => _openImage(a),
            ),
          ),
        );
      } else if (a.isVoice) {
        out.add(
          wrap(
            VoiceNoteBubble(
              own: own,
              duration: clockDuration(a.durationMs),
              waveform: _wave(a.id),
              time: time,
              progress: _playing == a.id ? _progress : 0,
              playing: _playing == a.id,
              onPlay: () => _play(m, a),
              status: status,
              position: position,
              senderName: name,
              reply: quoteAt(i),
              reactions: reactionsAt(i),
            ),
          ),
        );
      } else {
        out.add(
          wrap(
            DocumentBubble(
              own: own,
              name: a.fileName,
              details: sizeLabel(a.bytes),
              extension: extensionOf(a.fileName),
              time: time,
              status: status,
              position: position,
              senderName: name,
              reply: quoteAt(i),
              reactions: reactionsAt(i),
              onOpen: () => _openDocument(a),
            ),
          ),
        );
      }
    }
    if (body.isNotEmpty && !captioned) {
      final i = out.length;
      out.add(
        wrap(
          MessageBubble(
            own: own,
            text: body,
            time: time,
            status: status,
            position: position,
            senderName: name,
            reply: quoteAt(i),
            reactions: reactionsAt(i),
            edited: m.edited,
          ),
        ),
      );
    }
    if (out.isEmpty) return const [];
    if (own && m.held) {
      out.add(SystemNotice(text: l.messagesHeld, icon: Icons.schedule_rounded));
    }
    // Newest first in a reversed list: the notice sits under its bubble.
    return out.reversed.toList();
  }

  static List<double> _wave(String id) => [
    for (var i = 0; i < 36; i++)
      0.25 + 0.75 * ((id.codeUnitAt(i % id.length) * (i + 3)) % 17) / 17,
  ];

  void _openImage(ChatAttachment a) {
    showDialog<void>(
      context: context,
      builder: (context) => _ImageViewer(attachment: a),
    );
  }

  Widget _bottom(
    BuildContext context,
    AppLocalizations l,
    ChatChannel channel,
  ) {
    if (!channel.canWrite) {
      final notice = channel.seatEnded
          ? l.messagesEndedNotice
          : channel.awaitingModerator
          ? l.messagesPendingNotice
          : !channel.open
          ? l.messagesClosedNotice
          : channel.isObserver
          ? l.messagesObserverNotice
          : null;
      if (notice == null) {
        // An announcement channel: only the moderator posts.
        return const SafeArea(top: false, child: AnnouncementBanner());
      }
      return SafeArea(
        top: false,
        child: Padding(
          padding: const EdgeInsets.all(CosSpace.base),
          child: InlineNotice(message: notice, tone: CosTone.info),
        ),
      );
    }
    if (_recording) {
      return _RecordingBar(
        onCancel: () => _finishVoice(send: false),
        onSend: () => _finishVoice(send: true),
        onLimit: () => _finishVoice(send: true),
      );
    }
    return Column(
      mainAxisSize: MainAxisSize.min,
      children: [
        if (_uploading > 0)
          InlineNotice(message: l.messagesUploading, tone: CosTone.info),
        ChatComposer(
          controller: _composer,
          onSend: _send,
          onAttach: _attach,
          onCamera: () => _pick('camera'),
          onVoice: _startVoice,
          replyTo: _editing != null
              ? ReplyQuote(name: l.messagesEditing, text: _editing!.body ?? '')
              : _reply == null
              ? null
              : ReplyQuote(
                  name: _reply!.authorLabel,
                  text: previewOf(l, _reply!),
                ),
          onCancelReply: () => setState(() {
            if (_editing != null) _composer.clear();
            _editing = null;
            _reply = null;
          }),
        ),
      ],
    );
  }
}

class _PinnedBar extends StatelessWidget {
  const _PinnedBar({required this.text, required this.onTap});

  final String text;
  final VoidCallback onTap;

  @override
  Widget build(BuildContext context) {
    final t = context.tokens;
    final l = AppLocalizations.of(context);
    return Pressable(
      onTap: onTap,
      child: Container(
        key: const Key('pinned-bar'),
        color: t.colorSurfaceCard,
        padding: const EdgeInsets.symmetric(
          horizontal: CosMobileLayout.gutter,
          vertical: CosSpace.tight,
        ),
        child: Row(
          children: [
            Icon(Icons.push_pin_rounded, size: 18, color: t.colorTextMuted),
            const SizedBox(width: CosSpace.tight),
            Expanded(
              child: Text(
                '${l.messagesPinnedBar}: $text',
                maxLines: 1,
                overflow: TextOverflow.ellipsis,
                style: CosMobileType.caption.copyWith(
                  color: t.colorTextPrimary,
                ),
              ),
            ),
          ],
        ),
      ),
    );
  }
}

class _ReactionButton extends StatelessWidget {
  const _ReactionButton({
    required this.name,
    required this.emoji,
    required this.selected,
    required this.onTap,
  });

  final String name;
  final String emoji;
  final bool selected;
  final VoidCallback onTap;

  @override
  Widget build(BuildContext context) {
    final t = context.tokens;
    return Semantics(
      button: true,
      selected: selected,
      label: name,
      excludeSemantics: true,
      child: Pressable(
        onTap: onTap,
        borderRadius: BorderRadius.circular(24),
        child: Container(
          key: Key('react-$name'),
          width: 44,
          height: 48,
          alignment: Alignment.center,
          decoration: BoxDecoration(
            color: selected
                ? t.colorAccentIndigo.withValues(alpha: 0.16)
                : null,
            borderRadius: BorderRadius.circular(24),
          ),
          child: Text(emoji, style: const TextStyle(fontSize: 24)),
        ),
      ),
    );
  }
}

class _ImageMessage extends ConsumerWidget {
  const _ImageMessage({
    required this.attachment,
    required this.own,
    required this.time,
    required this.position,
    this.status,
    this.senderName,
    this.caption,
    this.onOpen,
    this.reply,
    this.reactions = const [],
  });

  final ChatAttachment attachment;
  final ReplyQuote? reply;
  final List<Reaction> reactions;
  final bool own;
  final String time;
  final MessageStatus? status;
  final BubblePosition position;
  final String? senderName;
  final String? caption;
  final VoidCallback? onOpen;

  @override
  Widget build(BuildContext context, WidgetRef ref) {
    final bytes = ref.watch(attachmentBytesProvider(attachment.id));
    return ImageBubble(
      own: own,
      time: time,
      image: bytes.value == null ? null : MemoryImage(bytes.value!),
      aspectRatio: attachment.aspectRatio,
      caption: caption,
      status: status,
      position: position,
      senderName: senderName,
      reply: reply,
      reactions: reactions,
      onOpen: bytes.value == null ? null : onOpen,
    );
  }
}

class _ImageViewer extends ConsumerWidget {
  const _ImageViewer({required this.attachment});

  final ChatAttachment attachment;

  @override
  Widget build(BuildContext context, WidgetRef ref) {
    final bytes = ref.watch(attachmentBytesProvider(attachment.id)).value;
    return Dialog.fullscreen(
      child: Stack(
        children: [
          Center(
            child: bytes == null
                ? const SizedBox.shrink()
                : InteractiveViewer(child: Image.memory(bytes)),
          ),
          SafeArea(
            child: Align(
              alignment: AlignmentDirectional.topEnd,
              child: CosIconButton(
                icon: Icons.close_rounded,
                tooltip: MaterialLocalizations.of(context).closeButtonTooltip,
                onPressed: () => Navigator.of(context).pop(),
              ),
            ),
          ),
        ],
      ),
    );
  }
}

/// The recording strip that takes the composer's place: a timer, the live
/// level, cancel and send. Stops itself at the server's five minutes.
class _RecordingBar extends ConsumerStatefulWidget {
  const _RecordingBar({
    required this.onCancel,
    required this.onSend,
    required this.onLimit,
  });

  final VoidCallback onCancel;
  final VoidCallback onSend;
  final VoidCallback onLimit;

  @override
  ConsumerState<_RecordingBar> createState() => _RecordingBarState();
}

class _RecordingBarState extends ConsumerState<_RecordingBar> {
  int _ms = 0;
  double _level = 0;
  Timer? _timer;
  StreamSubscription<double>? _sub;

  @override
  void initState() {
    super.initState();
    _timer = Timer.periodic(const Duration(milliseconds: 250), (_) {
      if (!mounted) return;
      setState(() => _ms += 250);
      if (_ms >= maxVoiceMs) widget.onLimit();
    });
    _sub = ref
        .read(voiceRecorderProvider)
        .level
        .listen((v) => mounted ? setState(() => _level = v) : null);
  }

  @override
  void dispose() {
    _timer?.cancel();
    _sub?.cancel();
    super.dispose();
  }

  @override
  Widget build(BuildContext context) {
    final t = context.tokens;
    final l = AppLocalizations.of(context);
    return DecoratedBox(
      decoration: BoxDecoration(
        color: t.colorSurfaceCard,
        border: Border(top: BorderSide(color: t.colorBorderHairline)),
      ),
      child: SafeArea(
        top: false,
        child: Padding(
          padding: const EdgeInsets.fromLTRB(4, 6, 8, 6),
          child: Row(
            key: const Key('recording-bar'),
            children: [
              CosIconButton(
                icon: Icons.delete_outline_rounded,
                tooltip: l.messagesRecordCancel,
                onPressed: widget.onCancel,
              ),
              Icon(
                Icons.fiber_manual_record_rounded,
                color: t.colorSemanticDanger,
                size: 14,
              ),
              const SizedBox(width: 6),
              Text(
                clockDuration(_ms),
                style: context
                    .style(CosMobileType.body, t.colorTextPrimary)
                    .copyWith(fontFeatures: tabularFigures),
              ),
              const SizedBox(width: CosSpace.base),
              Expanded(
                child: ClipRRect(
                  borderRadius: BorderRadius.circular(4),
                  child: LinearProgressIndicator(
                    value: _level.clamp(0.05, 1.0),
                    minHeight: 6,
                    color: t.colorAccentIndigo,
                    backgroundColor: t.colorSurfacePaper,
                  ),
                ),
              ),
              const SizedBox(width: 4),
              CosIconButton(
                icon: Icons.send_rounded,
                tooltip: l.messagesRecordSend,
                filled: true,
                onPressed: widget.onSend,
              ),
            ],
          ),
        ),
      ),
    );
  }
}

class _ReasonForm extends StatefulWidget {
  const _ReasonForm({
    required this.body,
    required this.hint,
    required this.action,
    required this.max,
  });

  final String body;
  final String hint;
  final String action;
  final int max;

  @override
  State<_ReasonForm> createState() => _ReasonFormState();
}

class _ReasonFormState extends State<_ReasonForm> {
  final _field = TextEditingController();

  @override
  void dispose() {
    _field.dispose();
    super.dispose();
  }

  @override
  Widget build(BuildContext context) {
    final t = context.tokens;
    return Padding(
      padding: EdgeInsets.fromLTRB(
        CosMobileLayout.gutter,
        0,
        CosMobileLayout.gutter,
        MediaQuery.viewInsetsOf(context).bottom + CosSpace.base,
      ),
      child: Column(
        mainAxisSize: MainAxisSize.min,
        crossAxisAlignment: CrossAxisAlignment.stretch,
        children: [
          Text(
            widget.body,
            style: CosMobileType.body.copyWith(color: t.colorTextMuted),
          ),
          const SizedBox(height: CosSpace.base),
          TextField(
            key: const Key('reason-field'),
            controller: _field,
            maxLength: widget.max,
            maxLines: 3,
            minLines: 1,
            decoration: InputDecoration(hintText: widget.hint),
            onChanged: (_) => setState(() {}),
          ),
          const SizedBox(height: CosSpace.tight),
          CosButton(
            label: widget.action,
            expand: true,
            onPressed: _field.text.trim().isEmpty
                ? null
                : () => Navigator.of(context).pop(_field.text.trim()),
          ),
        ],
      ),
    );
  }
}
