import 'package:flutter/material.dart';
import 'package:flutter_riverpod/flutter_riverpod.dart';
import 'package:go_router/go_router.dart';

import 'package:campus_os_mobile_core/flavor.dart';
import 'package:campus_os_mobile_core/l10n/app_localizations.dart';
import 'package:campus_os_mobile_core/sync/mirror_banner.dart';
import 'package:campus_os_mobile_core/sync/sync_providers.dart';
import 'package:campus_os_mobile_core/theme/cos_tokens.dart';
import 'package:campus_os_mobile_core/ui/kit.dart';
import 'chat_controller.dart';
import 'class_groups.dart';
import 'chat_format.dart';
import 'chat_gateway.dart';
import 'chat_models.dart';
import 'chat_routes.dart';
import '../home/school_drawer.dart';

/// The Messages tab: my chats, pinned first, newest first (S3-MOB-16).
///
/// The title and the three actions - search, archived, new chat - sit in one
/// top bar (S4-MOB-37). As the parent's tab the bar starts with the side
/// panel's button; pushed from a Class tab it starts with the back arrow.
/// Either way it is the only header the page has.
///
/// Everything the list shows is what the server's list gave: the chats I hold
/// a live seat in. A person can only start a chat from the picker, which
/// offers only who the safety rules allow.
class ChatsTab extends ConsumerWidget {
  const ChatsTab({super.key, required this.flavor});

  final Flavor flavor;

  @override
  Widget build(BuildContext context, WidgetRef ref) {
    final l = AppLocalizations.of(context);
    final chat = ref.watch(chatControllerProvider);
    final list = chat.list;
    return CosTabPage(
      header: CosPageHeader(
        bar: true,
        title: l.navMessages,
        leading: const DrawerMenuButton(),
        actions: [
          CosIconButton(
            key: const Key('messages-search'),
            icon: Icons.search_rounded,
            tooltip: l.messagesSearchTooltip,
            onInk: true,
            onPressed: () => context.push(chatSearchPath),
          ),
          CosIconButton(
            key: const Key('messages-archived'),
            icon: Icons.inventory_2_outlined,
            tooltip: l.messagesArchived,
            onInk: true,
            onPressed: () => context.push(chatArchivedPath),
          ),
          CosIconButton(
            key: const Key('messages-new'),
            icon: Icons.add_comment_rounded,
            tooltip: l.messagesNewChat,
            onInk: true,
            onPressed: chat.load == ChatLoad.noPermission
                ? null
                : () => context.push(chatNewPath),
          ),
        ],
      ),
      body: ListView(
        key: const Key('chat-list'),
        padding: EdgeInsets.zero,
        children: [
          CosContent(
            child: Padding(
              padding: const EdgeInsets.only(
                top: CosSpace.tight,
                bottom: CosSpace.section,
              ),
              child: Column(
                crossAxisAlignment: CrossAxisAlignment.stretch,
                children: [
                  // Class groups first: round, class-coloured, one tap away.
                  ClassGroupsStrip(flavor: flavor),
                  _body(context, ref, chat, list),
                ],
              ),
            ),
          ),
        ],
      ),
    );
  }

  Widget _body(
    BuildContext context,
    WidgetRef ref,
    ChatState chat,
    List<ChatChannel> list,
  ) {
    final l = AppLocalizations.of(context);
    void retry() => ref.read(chatControllerProvider.notifier).start();
    if (list.isEmpty) {
      return switch (chat.load) {
        ChatLoad.loading => const SkeletonList(rows: 6),
        ChatLoad.offline => StatePanel(
          state: ScreenState.offline,
          title: l.messagesOfflineTitle,
          message: l.messagesOfflineBody,
          action: l.messagesRetry,
          onAction: retry,
        ),
        ChatLoad.noPermission => StatePanel(
          state: ScreenState.noPermission,
          title: l.messagesNoPermissionTitle,
          message: l.messagesNoPermissionBody,
        ),
        ChatLoad.error => StatePanel(
          state: ScreenState.error,
          title: l.messagesErrorTitle,
          message: l.messagesErrorBody,
          action: l.messagesRetry,
          onAction: retry,
        ),
        ChatLoad.ready => StatePanel(
          state: ScreenState.empty,
          title: l.messagesEmptyTitle,
          message: l.messagesEmptyBody,
          action: l.messagesNewChat,
          onAction: () => context.push(chatNewPath),
          illustration: CosIllustrationKind.messages,
        ),
      };
    }
    // A class's two groups sit in the strip above, not among the people.
    final people = [
      for (final c in list)
        if (!c.isClassGroup) c,
    ];
    return CosStack(
      gap: CosSpace.tight,
      children: [
        if (!chat.connected || ref.watch(chatFeedProvider).stale)
          SavedChatsNotice(connected: chat.connected),
        for (var i = 0; i < people.length; i++)
          Appear(
            index: i,
            child: ChatRow(
              channel: people[i],
              onLongPress: () => showChatActions(context, ref, people[i]),
            ),
          ),
      ],
    );
  }
}

/// One conversation in a list.
class ChatRow extends ConsumerWidget {
  const ChatRow({super.key, required this.channel, this.onLongPress});

  final ChatChannel channel;
  final VoidCallback? onLongPress;

  @override
  Widget build(BuildContext context, WidgetRef ref) {
    final l = AppLocalizations.of(context);
    final chat = ref.watch(chatControllerProvider);
    final last = chat.threadOf(channel.id).messages.firstOrNull;
    final typing = chat.typing[channel.id]?.values.firstOrNull;
    final mine = last?.ownedBy(chat.me) ?? false;
    var preview = last == null ? l.messagesNoMessagesYet : previewOf(l, last);
    if (last != null && mine) {
      preview = l.messagesYouPrefix(preview);
    } else if (last != null && channel.isGroup && !last.withdrawn) {
      preview = '${last.authorLabel}: $preview';
    }
    return ChatListRow(
      key: Key('chat-${channel.id}'),
      name: channel.name,
      preview: preview,
      time: listTime(context, last?.receivedAt ?? channel.lastMessageAt),
      unread: channel.unreadCount,
      pinned: channel.pinned,
      muted: channel.muted,
      group: channel.isGroup,
      typing: typing != null,
      ownStatus: mine ? statusOf(last!) : null,
      onTap: () => context.push(chatThreadPath(channel.id)),
      onLongPress: onLongPress,
    );
  }
}

/// Pin, mute, archive: my own list, one long-press away. Only the actions
/// the server takes for a live seat are offered.
Future<void> showChatActions(
  BuildContext context,
  WidgetRef ref,
  ChatChannel channel,
) {
  final l = AppLocalizations.of(context);
  final controller = ref.read(chatControllerProvider.notifier);
  Future<void> run(Future<void> Function() act) async {
    Navigator.of(context).pop();
    try {
      await act();
    } on Object {
      if (context.mounted) {
        showAisToast(
          context,
          l.messagesActionFailed,
          icon: Icons.error_outline_rounded,
        );
      }
    }
  }

  return showAisSheet<void>(
    context,
    title: channel.name,
    scrollable: true,
    builder: (context) => Column(
      mainAxisSize: MainAxisSize.min,
      children: [
        CosListRow(
          title: channel.pinned ? l.messagesUnpin : l.messagesPin,
          leading: Icon(
            channel.pinned ? Icons.push_pin_outlined : Icons.push_pin_rounded,
          ),
          onTap: () => run(
            () => controller.preferences(channel.id, pinned: !channel.pinned),
          ),
        ),
        if (channel.muted)
          CosListRow(
            title: l.messagesUnmute,
            leading: const Icon(Icons.notifications_active_outlined),
            onTap: () =>
                run(() => controller.preferences(channel.id, mute: 'off')),
          )
        else ...[
          CosListRow(
            title: l.messagesMute8h,
            leading: const Icon(Icons.notifications_off_outlined),
            onTap: () =>
                run(() => controller.preferences(channel.id, mute: '8h')),
          ),
          CosListRow(
            title: l.messagesMute1w,
            leading: const Icon(Icons.notifications_off_outlined),
            onTap: () =>
                run(() => controller.preferences(channel.id, mute: '1w')),
          ),
          CosListRow(
            title: l.messagesMuteAlways,
            leading: const Icon(Icons.notifications_off_rounded),
            onTap: () =>
                run(() => controller.preferences(channel.id, mute: 'always')),
          ),
        ],
        CosListRow(
          title: channel.archived ? l.messagesUnarchive : l.messagesArchive,
          leading: Icon(
            channel.archived
                ? Icons.unarchive_outlined
                : Icons.inventory_2_outlined,
          ),
          onTap: () => run(
            () =>
                controller.preferences(channel.id, archived: !channel.archived),
          ),
        ),
      ],
    ),
  );
}

/// The archive folder: chats I put away, one tap from coming back.
final archivedChatsProvider = FutureProvider.autoDispose<List<ChatChannel>>(
  (ref) => ref.watch(chatGatewayProvider).channels(archived: true),
  retry: (_, _) => null,
);

class ArchivedChatsScreen extends ConsumerWidget {
  const ArchivedChatsScreen({super.key});

  @override
  Widget build(BuildContext context, WidgetRef ref) {
    final l = AppLocalizations.of(context);
    final archived = ref.watch(archivedChatsProvider);
    return Scaffold(
      appBar: CosAppBar(title: l.messagesArchived),
      body: SafeArea(
        top: false,
        child: ListView(
          children: [
            CosContent(
              child: Padding(
                padding: const EdgeInsets.symmetric(vertical: CosSpace.base),
                child: archived.when(
                  loading: () => const SkeletonList(rows: 3),
                  error: (e, _) => StatePanel(
                    state: ScreenState.error,
                    title: l.messagesErrorTitle,
                    message: l.messagesErrorBody,
                    action: l.messagesRetry,
                    onAction: () => ref.invalidate(archivedChatsProvider),
                  ),
                  data: (list) => list.isEmpty
                      ? StatePanel(
                          state: ScreenState.empty,
                          title: l.messagesArchivedEmpty,
                          illustration: CosIllustrationKind.messages,
                        )
                      : CosStack(
                          gap: CosSpace.tight,
                          children: [
                            for (final c in list)
                              ChatListRow(
                                key: Key('archived-${c.id}'),
                                name: c.name,
                                preview: c.topic ?? '',
                                time: listTime(context, c.lastMessageAt),
                                group: c.isGroup,
                                onTap: () => context.push(chatThreadPath(c.id)),
                                onLongPress: () async {
                                  await showChatActions(context, ref, c);
                                  ref.invalidate(archivedChatsProvider);
                                  await ref
                                      .read(chatControllerProvider.notifier)
                                      .refreshChannels();
                                },
                              ),
                          ],
                        ),
                ),
              ),
            ),
          ],
        ),
      ),
    );
  }
}

/// Over chats drawn from the phone's own copy: says when it was last updated
/// (S3-MOB-27), or, with nothing to date it by, that these are the saved ones.
class SavedChatsNotice extends ConsumerWidget {
  const SavedChatsNotice({super.key, required this.connected});

  final bool connected;

  @override
  Widget build(BuildContext context, WidgetRef ref) {
    final feed = ref.watch(chatFeedProvider);
    if (feed.stale && feed.savedAt != null) {
      return MirrorBanner(
        feed: feed,
        onRetry: () => ref.read(syncControllerProvider.notifier).syncNow(),
      );
    }
    return InlineNotice(
      message: AppLocalizations.of(context).messagesSavedOffline,
      offline: true,
    );
  }
}
