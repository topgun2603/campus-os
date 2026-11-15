import 'package:flutter/material.dart';
import 'package:flutter_riverpod/flutter_riverpod.dart';
import 'package:go_router/go_router.dart';

import 'package:campus_os_mobile_core/l10n/app_localizations.dart';
import 'package:campus_os_mobile_core/theme/cos_tokens.dart';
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
    // The same classroom look as the cards under it (S4-MOB-35).
    final hue = ClassHue.indigo;
    const radius = BorderRadius.all(Radius.circular(CosMobileRadius.card));
    return Semantics(
      container: true,
      label: unread > 0
          ? '${l.navMessages}, ${l.chatUnread(unread)}, $subtitle'
          : '${l.navMessages}, $subtitle',
      child: Pressable(
        key: const Key('messages-entry'),
        onTap: () => context.push(chatListPath),
        borderRadius: radius,
        decoration: BoxDecoration(
          gradient: hue.gradient,
          borderRadius: radius,
          boxShadow: [
            BoxShadow(
              color: hue.from.withValues(alpha: 0.25),
              blurRadius: 14,
              offset: const Offset(0, 6),
            ),
          ],
        ),
        child: Padding(
          padding: const EdgeInsets.all(CosMobileLayout.cardPadding),
          child: Row(
            children: [
              Container(
                width: 44,
                height: 44,
                decoration: BoxDecoration(
                  color: Colors.white.withValues(alpha: 0.2),
                  shape: BoxShape.circle,
                ),
                child: const Icon(Icons.forum_rounded, color: Colors.white),
              ),
              const SizedBox(width: CosSpace.base),
              Expanded(
                child: Column(
                  crossAxisAlignment: CrossAxisAlignment.start,
                  children: [
                    Text(
                      l.navMessages,
                      style: CosMobileType.title.copyWith(color: Colors.white),
                    ),
                    Text(
                      subtitle,
                      maxLines: 2,
                      overflow: TextOverflow.ellipsis,
                      style: CosMobileType.caption.copyWith(
                        color: Colors.white.withValues(alpha: 0.92),
                      ),
                    ),
                  ],
                ),
              ),
              if (unread > 0)
                Container(
                  constraints: const BoxConstraints(
                    minWidth: 26,
                    minHeight: 26,
                  ),
                  padding: const EdgeInsets.symmetric(horizontal: 8),
                  alignment: Alignment.center,
                  decoration: BoxDecoration(
                    color: Colors.white,
                    borderRadius: BorderRadius.circular(CosRadius.pill),
                  ),
                  child: Text(
                    unread > 99 ? '99+' : '$unread',
                    style: CosMobileType.caption.copyWith(
                      color: hue.from,
                      fontWeight: CosWeight.black,
                    ),
                  ),
                )
              else
                const Icon(Icons.chevron_right_rounded, color: Colors.white),
            ],
          ),
        ),
      ),
    );
  }
}
