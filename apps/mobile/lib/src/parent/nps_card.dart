import 'package:dio/dio.dart';
import 'package:flutter/material.dart';
import 'package:flutter_riverpod/flutter_riverpod.dart';

import 'package:campus_os_api/campus_os_api.dart' as api;
import 'package:campus_os_mobile_core/api.dart';
import 'package:campus_os_mobile_core/auth/auth_interceptor.dart';
import 'package:campus_os_mobile_core/l10n/app_localizations.dart';
import 'package:campus_os_mobile_core/theme/cos_tokens.dart';
import 'package:campus_os_mobile_core/ui/kit.dart';

/// The quarter's "would you recommend us" question, on the parent's home
/// (S4-PLT-41).
///
/// The API decides whether to ask: a guardian of a child here, not yet
/// answered or waved away this quarter. 0 to 10, an optional comment, and
/// "you may call me" - the only way a parent's name reaches the platform.
/// "Not now" is an answer too, and the card does not come back until the
/// next quarter.
///
/// The card is an optional question, not a screen: while it loads, offline,
/// or when the server cannot be reached, it draws nothing, and the home is
/// exactly as it was.
abstract interface class NpsGateway {
  /// Whether to ask now. False when this person is not asked here.
  Future<bool> ask();

  /// A score with an optional comment and consent, or "not now" with none.
  Future<void> answer({int? score, String comment = '', bool mayContact = false});
}

/// Read and written by hand, as the chat endpoints are: two small bodies, and
/// a phone on an older build keeps working when the server adds a field.
class ApiNpsGateway implements NpsGateway {
  ApiNpsGateway(api.CampusOsApi client) : _dio = signedInDio(client.dio);

  final Dio _dio;

  @override
  Future<bool> ask() async {
    final response = await _dio.get<Object?>(
      '/v1/me/nps',
      queryParameters: {'app': 'parent'},
    );
    final body = response.data;
    return body is Map && body['ask'] == true;
  }

  @override
  Future<void> answer({
    int? score,
    String comment = '',
    bool mayContact = false,
  }) async {
    await _dio.post<Object?>(
      '/v1/me/nps',
      data: {
        'app': 'parent',
        if (score != null) 'score': score,
        if (score != null && comment.trim().isNotEmpty) 'comment': comment.trim(),
        if (score != null) 'mayContact': mayContact,
      },
    );
  }
}

final npsGatewayProvider = Provider<NpsGateway>(
  (ref) => ApiNpsGateway(ref.watch(apiProvider)),
);

/// Whether to show the card. Any failure is "no": the question can wait.
final npsAskProvider = FutureProvider.autoDispose<bool>((ref) async {
  try {
    return await ref.watch(npsGatewayProvider).ask();
  } on Object {
    return false;
  }
}, retry: (_, _) => null);

/// The tone a score reads in: red to amber to green, as the scale does.
CosTone npsTone(int score) => score >= 9
    ? CosTone.positive
    : score >= 7
    ? CosTone.attention
    : CosTone.alert;

class NpsCard extends ConsumerStatefulWidget {
  const NpsCard({super.key});

  @override
  ConsumerState<NpsCard> createState() => _NpsCardState();
}

class _NpsCardState extends ConsumerState<NpsCard> {
  int? _score;
  bool _mayContact = false;
  bool _busy = false;
  bool _sent = false;
  bool _gone = false;
  bool _failed = false;
  final _comment = TextEditingController();

  @override
  void dispose() {
    _comment.dispose();
    super.dispose();
  }

  Future<void> _send({required bool notNow}) async {
    setState(() {
      _busy = true;
      _failed = false;
    });
    try {
      await ref
          .read(npsGatewayProvider)
          .answer(
            score: notNow ? null : _score,
            comment: _comment.text,
            mayContact: _mayContact,
          );
      if (!mounted) return;
      setState(() {
        _sent = !notNow;
        _gone = notNow;
      });
    } on DioException catch (e) {
      if (!mounted) return;
      // Already answered on another phone: nothing left to ask.
      setState(() => e.response?.statusCode == 409 ? _gone = true : _failed = true);
    } on Object {
      if (mounted) setState(() => _failed = true);
    } finally {
      if (mounted) setState(() => _busy = false);
    }
  }

  @override
  Widget build(BuildContext context) {
    final ask = ref.watch(npsAskProvider).value ?? false;
    if (!ask || _gone) return const SizedBox.shrink();
    final l = AppLocalizations.of(context);
    final t = context.tokens;

    if (_sent) {
      return CosCard(
        key: const ValueKey('nps-thanks'),
        kind: CosCardKind.tinted,
        tone: CosTone.positive,
        child: Text(
          l.parentNpsThanks,
          style: context.style(CosMobileType.label, CosTone.positive.ink(t)),
        ),
      );
    }

    return CosCard(
      key: const ValueKey('nps-card'),
      child: CosStack(
        gap: CosSpace.base,
        children: [
          Row(
            crossAxisAlignment: CrossAxisAlignment.start,
            children: [
              Expanded(
                child: Text(
                  l.parentNpsQuestion,
                  style: context.style(CosMobileType.subtitle, t.colorTextPrimary),
                ),
              ),
              CosButton(
                key: const ValueKey('nps-not-now'),
                label: l.parentNpsNotNow,
                variant: CosButtonVariant.text,
                size: CosButtonSize.small,
                onPressed: _busy ? null : () => _send(notNow: true),
              ),
            ],
          ),
          Wrap(
            spacing: 6,
            runSpacing: 6,
            children: [
              for (var n = 0; n <= 10; n++)
                _ScoreChip(
                  score: n,
                  selected: _score == n,
                  onTap: () => setState(() => _score = n),
                ),
            ],
          ),
          Row(
            mainAxisAlignment: MainAxisAlignment.spaceBetween,
            children: [
              Text(
                l.parentNpsUnlikely,
                style: context.style(CosMobileType.caption, t.colorTextMuted),
              ),
              Text(
                l.parentNpsLikely,
                style: context.style(CosMobileType.caption, t.colorTextMuted),
              ),
            ],
          ),
          if (_score != null) ...[
            TextField(
              key: const ValueKey('nps-comment'),
              controller: _comment,
              maxLength: 1000,
              minLines: 2,
              maxLines: 4,
              decoration: InputDecoration(hintText: l.parentNpsComment),
            ),
            CheckboxListTile(
              key: const ValueKey('nps-may-call'),
              contentPadding: EdgeInsets.zero,
              controlAffinity: ListTileControlAffinity.leading,
              value: _mayContact,
              onChanged: (v) => setState(() => _mayContact = v ?? false),
              title: Text(
                l.parentNpsMayCall,
                style: context.style(CosMobileType.caption, t.colorTextPrimary),
              ),
            ),
            CosButton(
              key: const ValueKey('nps-send'),
              label: l.parentNpsSend,
              busy: _busy,
              expand: true,
              onPressed: _busy ? null : () => _send(notNow: false),
            ),
          ],
          if (_failed) InlineNotice(message: l.parentNpsFailed),
        ],
      ),
    );
  }
}

class _ScoreChip extends StatelessWidget {
  const _ScoreChip({
    required this.score,
    required this.selected,
    required this.onTap,
  });

  final int score;
  final bool selected;
  final VoidCallback onTap;

  @override
  Widget build(BuildContext context) {
    final t = context.tokens;
    final tone = npsTone(score);
    return Semantics(
      button: true,
      selected: selected,
      label: '$score',
      child: InkWell(
        key: ValueKey('nps-score-$score'),
        onTap: onTap,
        borderRadius: BorderRadius.circular(10),
        child: AnimatedContainer(
          duration: const Duration(milliseconds: 150),
          width: 40,
          height: 40,
          alignment: Alignment.center,
          decoration: BoxDecoration(
            color: selected ? tone.mark(t) : tone.bg(t),
            borderRadius: BorderRadius.circular(10),
          ),
          child: Text(
            '$score',
            style: context.style(
              CosMobileType.label,
              selected ? t.colorTextOnInk : tone.ink(t),
            ),
          ),
        ),
      ),
    );
  }
}
