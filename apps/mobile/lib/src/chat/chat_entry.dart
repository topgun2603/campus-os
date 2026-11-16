import 'package:flutter/material.dart';
import 'package:flutter_riverpod/flutter_riverpod.dart';
import 'package:go_router/go_router.dart';

import 'package:campus_os_mobile_core/l10n/app_localizations.dart';
import 'package:campus_os_mobile_core/ui/kit.dart';
import 'chat_controller.dart';
import 'chat_format.dart';
import 'chat_routes.dart';

/// The way into Messages from the Class tab, in the student and teacher apps
/// (the parent app has a Messages tab of its own). One row that says what is
/// waiting - the newest unread line, or that everything is read - and opens
/// the chat list.
class MessagesEntry extends ConsumerWidget {
  const MessagesEntry({super.key});

  @override
  Widget build(BuildContext context, WidgetRef ref) {
    final l = AppLocalizations.of(context);
    final chat = ref.watch(chatControllerProvider);
    final unread = chat.unreadTotal;
    final waiting = chat.list
        .where((c) => c.unreadCount > 0 && !c.muted)
        .firstOrNull;
    final last = waiting == null
        ? null
        : chat.threadOf(waiting.id).messages.firstOrNull;
    final String subtitle;
    if (waiting != null) {
      final line = last == null ? null : previewOf(l, last);
      subtitle = line == null
          ? '${waiting.name} · ${l.chatUnread(unread)}'
          : '${waiting.name}: $line';
    } else if (chat.list.isNotEmpty) {
      subtitle = l.messagesEntryAllRead;
    } else {
      subtitle = l.messagesEntryEmpty;
    }
    // The classroom's chalkboard, not a class's gradient: Messages is not
    // one of the classes under it, and must not look like one (S4-MOB-37).
    return ChalkboardCard(
      key: const Key('messages-entry'),
      title: l.navMessages,
      subtitle: subtitle,
      unread: unread,
      semanticLabel: unread > 0
          ? '${l.navMessages}, ${l.chatUnread(unread)}, $subtitle'
          : '${l.navMessages}, $subtitle',
      onTap: () => context.push(chatListPath),
    );
  }
}
