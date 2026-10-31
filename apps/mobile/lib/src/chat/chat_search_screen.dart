import 'dart:async';

import 'package:flutter/material.dart';
import 'package:flutter_riverpod/flutter_riverpod.dart';
import 'package:go_router/go_router.dart';

import 'package:ai_school_mobile_core/l10n/app_localizations.dart';
import 'package:ai_school_mobile_core/theme/ais_tokens.dart';
import 'package:ai_school_mobile_core/ui/kit.dart';
import 'chat_failure.dart';
import 'chat_format.dart';
import 'chat_gateway.dart';
import 'chat_models.dart';
import 'chat_routes.dart';

typedef ChatSearchQuery = ({String q, String? channelId});

/// What I can read that matches (`GET /search`). The server searches only
/// what my seats read: never after a seat ended, never a withdrawn message.
final chatSearchProvider = FutureProvider.autoDispose
    .family<List<ChatHit>, ChatSearchQuery>(
      (ref, query) => ref
          .watch(chatGatewayProvider)
          .search(query.q, channelId: query.channelId),
      retry: (_, _) => null,
    );

class ChatSearchScreen extends ConsumerStatefulWidget {
  const ChatSearchScreen({super.key, this.channelId, this.channelName});

  /// Limits the search to one conversation.
  final String? channelId;
  final String? channelName;

  @override
  ConsumerState<ChatSearchScreen> createState() => _ChatSearchScreenState();
}

class _ChatSearchScreenState extends ConsumerState<ChatSearchScreen> {
  final _field = TextEditingController();
  Timer? _debounce;
  String _q = '';

  @override
  void dispose() {
    _debounce?.cancel();
    _field.dispose();
    super.dispose();
  }

  void _changed(String v) {
    _debounce?.cancel();
    _debounce = Timer(const Duration(milliseconds: 350), () {
      if (mounted) setState(() => _q = v.trim());
    });
  }

  @override
  Widget build(BuildContext context) {
    final l = AppLocalizations.of(context);
    return Scaffold(
      appBar: AisAppBar(
        title: l.messagesSearchTitle,
        subtitle: widget.channelName,
      ),
      body: SafeArea(
        top: false,
        child: ListView(
          children: [
            AisContent(
              child: Padding(
                padding: const EdgeInsets.symmetric(vertical: AisSpace.base),
                child: AisStack(
                  gap: AisSpace.base,
                  children: [
                    TextField(
                      key: const Key('message-search'),
                      controller: _field,
                      autofocus: true,
                      onChanged: _changed,
                      maxLength: 100,
                      buildCounter:
                          (
                            _, {
                            required currentLength,
                            required isFocused,
                            maxLength,
                          }) => null,
                      textInputAction: TextInputAction.search,
                      decoration: InputDecoration(
                        hintText: l.messagesSearchHint,
                        prefixIcon: const Icon(Icons.search_rounded),
                      ),
                    ),
                    if (_q.length < 2)
                      InlineNotice(
                        message: l.messagesSearchMin,
                        tone: AisTone.info,
                      )
                    else
                      _results(context, l),
                  ],
                ),
              ),
            ),
          ],
        ),
      ),
    );
  }

  Widget _results(BuildContext context, AppLocalizations l) {
    final query = (q: _q, channelId: widget.channelId);
    return ref
        .watch(chatSearchProvider(query))
        .when(
          loading: () => const SkeletonList(rows: 3),
          error: (error, _) {
            final f = ChatFailure.of(error);
            return StatePanel(
              state: f.kind == ChatFailureKind.offline
                  ? ScreenState.offline
                  : f.kind == ChatFailureKind.forbidden
                  ? ScreenState.noPermission
                  : ScreenState.error,
              title: f.kind == ChatFailureKind.offline
                  ? l.messagesOfflineTitle
                  : f.kind == ChatFailureKind.forbidden
                  ? l.messagesNoPermissionTitle
                  : l.messagesErrorTitle,
              message: f.kind == ChatFailureKind.forbidden
                  ? l.messagesNoPermissionBody
                  : l.messagesErrorBody,
              action: l.messagesRetry,
              onAction: () => ref.invalidate(chatSearchProvider(query)),
            );
          },
          data: (hits) => hits.isEmpty
              ? StatePanel(
                  state: ScreenState.empty,
                  title: l.messagesSearchNone,
                  message: l.messagesSearchNoneBody,
                  illustration: AisIllustrationKind.search,
                )
              : AisStack(
                  gap: AisSpace.tight,
                  children: [
                    for (final h in hits)
                      AisListRow(
                        key: Key('hit-${h.message.id}'),
                        title: h.channelName,
                        subtitle:
                            '${h.message.authorLabel}: ${previewOf(l, h.message)}',
                        trailingText: listTime(context, h.message.receivedAt),
                        leading: AisAvatar(name: h.channelName),
                        boxed: true,
                        onTap: () => context.push(
                          '${chatThreadPath(h.message.channelId)}?message=${h.message.id}',
                        ),
                      ),
                  ],
                ),
        );
  }
}
