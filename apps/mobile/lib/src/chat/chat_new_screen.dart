import 'dart:async';

import 'package:flutter/material.dart';
import 'package:flutter_riverpod/flutter_riverpod.dart';
import 'package:go_router/go_router.dart';

import 'package:campus_os_mobile_core/flavor.dart';
import 'package:campus_os_mobile_core/l10n/app_localizations.dart';
import 'package:campus_os_mobile_core/theme/ais_tokens.dart';
import 'package:campus_os_mobile_core/ui/kit.dart';
import 'package:campus_os_mobile_core/upgrade/upgrade_gate.dart';
import 'chat_controller.dart';
import 'chat_failure.dart';
import 'chat_format.dart';
import 'chat_gateway.dart';
import 'chat_models.dart';
import 'chat_routes.dart';

/// The people I may message, from the server's own rule (`GET /contacts`,
/// S3-API-28). The picker never filters or widens that list: whoever the
/// server leaves out is simply not here.
final chatContactsProvider = FutureProvider.autoDispose
    .family<List<ChatContact>, String>(
      (ref, q) => ref.watch(chatGatewayProvider).contacts(q: q),
      // A failure is shown, with a Try again, not retried behind a skeleton.
      retry: (_, _) => null,
    );

class NewChatScreen extends ConsumerStatefulWidget {
  const NewChatScreen({super.key});

  @override
  ConsumerState<NewChatScreen> createState() => _NewChatScreenState();
}

class _NewChatScreenState extends ConsumerState<NewChatScreen> {
  final _search = TextEditingController();
  Timer? _debounce;
  String _q = '';
  bool _opening = false;

  /// The reader is the child the contacts are listed for.
  bool get _pupil => ref.read(appFlavorProvider) == Flavor.student;

  @override
  void dispose() {
    _debounce?.cancel();
    _search.dispose();
    super.dispose();
  }

  void _changed(String value) {
    _debounce?.cancel();
    _debounce = Timer(const Duration(milliseconds: 300), () {
      if (mounted) setState(() => _q = value.trim());
    });
  }

  Future<void> _pick(ChatContact c) async {
    final l = AppLocalizations.of(context);
    var reason = c.reasons.first;
    // One conversation is about one child: ask which, when there are two.
    if (c.reasons.length > 1) {
      final chosen = await showAisSheet<ContactReason>(
        context,
        title: l.messagesNewPickChild,
        subtitle: c.label,
        builder: (context) => Column(
          mainAxisSize: MainAxisSize.min,
          children: [
            for (final r in c.reasons)
              AisListRow(
                title: r.studentLabel ?? reasonLine(l, r, pupil: _pupil),
                subtitle: reasonLine(l, r, pupil: _pupil),
                onTap: () => Navigator.of(context).pop(r),
              ),
          ],
        ),
      );
      if (chosen == null) return;
      reason = chosen;
    }
    if (!mounted) return;
    setState(() => _opening = true);
    try {
      final channel = await ref
          .read(chatControllerProvider.notifier)
          .openDirect(c, reason);
      if (!mounted) return;
      context.pushReplacement(chatThreadPath(channel.id));
    } on Object catch (error) {
      if (!mounted) return;
      setState(() => _opening = false);
      final f = ChatFailure.of(error);
      showAisToast(
        context,
        f.kind == ChatFailureKind.offline
            ? l.messagesOfflineTitle
            : l.messagesNewOpenFailed,
        icon: Icons.error_outline_rounded,
      );
    }
  }

  @override
  Widget build(BuildContext context) {
    final l = AppLocalizations.of(context);
    final contacts = ref.watch(chatContactsProvider(_q));
    return Scaffold(
      appBar: AisAppBar(title: l.messagesNewTitle),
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
                      key: const Key('contact-search'),
                      controller: _search,
                      onChanged: _changed,
                      textInputAction: TextInputAction.search,
                      decoration: InputDecoration(
                        hintText: l.messagesNewSearchHint,
                        prefixIcon: const Icon(Icons.search_rounded),
                      ),
                    ),
                    InlineNotice(
                      message: l.messagesNewSafety,
                      tone: AisTone.info,
                    ),
                    contacts.when(
                      loading: () => const SkeletonList(rows: 4),
                      error: (error, _) =>
                          _failure(context, l, ChatFailure.of(error)),
                      data: (list) => list.isEmpty
                          ? (_q.isEmpty
                                ? StatePanel(
                                    state: ScreenState.empty,
                                    title: l.messagesNewEmptyTitle,
                                    message: l.messagesNewEmptyBody,
                                    illustration: AisIllustrationKind.messages,
                                  )
                                : StatePanel(
                                    state: ScreenState.empty,
                                    title: l.messagesNewNoMatch,
                                    message: l.messagesNewNoMatchBody,
                                    illustration: AisIllustrationKind.search,
                                  ))
                          : AisStack(
                              gap: AisSpace.tight,
                              children: [
                                for (final c in list)
                                  AisListRow(
                                    key: Key('contact-${c.userId}'),
                                    title: c.label,
                                    subtitle: _subtitle(l, c),
                                    leading: AisAvatar(name: c.label),
                                    boxed: true,
                                    enabled: !_opening,
                                    onTap: () => _pick(c),
                                  ),
                              ],
                            ),
                    ),
                  ],
                ),
              ),
            ),
          ],
        ),
      ),
    );
  }

  String _subtitle(AppLocalizations l, ChatContact c) {
    if (c.reasons.isEmpty) return c.designation ?? '';
    // A person once, the reasons as the subtitle.
    return c.reasons.map((r) => reasonLine(l, r, pupil: _pupil)).join(' · ');
  }

  Widget _failure(BuildContext context, AppLocalizations l, ChatFailure f) =>
      switch (f.kind) {
        ChatFailureKind.offline => StatePanel(
          state: ScreenState.offline,
          title: l.messagesOfflineTitle,
          message: l.messagesOfflineBody,
          action: l.messagesRetry,
          onAction: () => ref.invalidate(chatContactsProvider),
        ),
        ChatFailureKind.forbidden => StatePanel(
          state: ScreenState.noPermission,
          title: l.messagesNoPermissionTitle,
          message: l.messagesNoPermissionBody,
        ),
        _ => StatePanel(
          state: ScreenState.error,
          title: l.messagesErrorTitle,
          message: l.messagesErrorBody,
          action: l.messagesRetry,
          onAction: () => ref.invalidate(chatContactsProvider),
        ),
      };
}
