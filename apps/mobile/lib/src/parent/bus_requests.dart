import 'package:flutter/material.dart';
import 'package:flutter_riverpod/flutter_riverpod.dart';
import 'package:intl/intl.dart';

import 'package:campus_os_mobile_core/l10n/app_localizations.dart';
import 'package:campus_os_mobile_core/theme/ais_tokens.dart';
import 'package:campus_os_mobile_core/ui/kit.dart';
import 'bus_live.dart';

/// Telling the bus (S4-TRA-07): a day off it, which takes effect at once, and a
/// new stop, which waits for the transport desk.
///
/// A person presses these on a phone in their hand, so they ask the server and say
/// plainly when that failed. Sending twice is safe: a sheet keeps one key.

/// Read and written for one child, so telling the bus redraws this card and the
/// hero above it.
final busRidingProvider = FutureProvider.autoDispose.family<BusRiding, String>(
  (ref, studentId) => ref.watch(busGatewayProvider).riding(studentId),
  retry: (_, _) => null,
);

String _key(String what, String studentId) =>
    '$what:$studentId:${DateTime.now().microsecondsSinceEpoch}';

String _iso(DateTime d) =>
    '${d.year.toString().padLeft(4, '0')}-${d.month.toString().padLeft(2, '0')}-${d.day.toString().padLeft(2, '0')}';

String _day(BuildContext context, String iso) => MaterialLocalizations.of(
  context,
).formatMediumDate(DateTime.parse(iso));

String _session(AppLocalizations l, String session) => switch (session) {
  'morning' => l.busSessionMorning,
  'evening' => l.busSessionEvening,
  _ => l.busSessionBoth,
};

/// Monday 1, as the server counts, in the app's language.
String _weekday(BuildContext context, int day) =>
    DateFormat.E(Localizations.localeOf(context).toString()).format(
      DateTime.utc(2024, 1, day),
    );

/// Who is off the bus today, above the answer about where the bus is.
class BusOffToday extends StatelessWidget {
  const BusOffToday({super.key, required this.name, required this.session});

  final String name;
  final String session;

  @override
  Widget build(BuildContext context) {
    final l = AppLocalizations.of(context);
    return StatusPill(
      key: const Key('bus-off-today'),
      tone: AisTone.attention,
      icon: Icons.event_busy_rounded,
      label: switch (session) {
        'morning' => l.busOffMorning(name),
        'evening' => l.busOffEvening(name),
        _ => l.busOffToday(name),
      },
    );
  }
}

class BusRequestsCard extends ConsumerStatefulWidget {
  const BusRequestsCard({
    super.key,
    required this.studentId,
    required this.name,
  });

  final String studentId;
  final String name;

  @override
  ConsumerState<BusRequestsCard> createState() => _BusRequestsCardState();
}

class _BusRequestsCardState extends ConsumerState<BusRequestsCard> {
  bool _busy = false;
  String? _failure;

  void _refresh() {
    ref.invalidate(busRidingProvider(widget.studentId));
    ref.invalidate(childBusProvider(widget.studentId));
  }

  Future<void> _act(Future<void> Function(BusGateway gateway) work) async {
    final l = AppLocalizations.of(context);
    setState(() {
      _busy = true;
      _failure = null;
    });
    try {
      await work(ref.read(busGatewayProvider));
      _refresh();
    } on Object {
      if (mounted) setState(() => _failure = l.busRequestFailed);
    } finally {
      if (mounted) setState(() => _busy = false);
    }
  }

  Future<void> _notRiding() async {
    final done = await showModalBottomSheet<bool>(
      context: context,
      isScrollControlled: true,
      builder: (_) =>
          _NotRidingSheet(studentId: widget.studentId, name: widget.name),
    );
    if (done == true) _refresh();
  }

  Future<void> _changeStop(BusRiding riding) async {
    final done = await showModalBottomSheet<bool>(
      context: context,
      isScrollControlled: true,
      builder: (_) => _StopSheet(
        studentId: widget.studentId,
        name: widget.name,
        routes: riding.routes,
      ),
    );
    if (done == true) _refresh();
  }

  @override
  Widget build(BuildContext context) {
    final l = AppLocalizations.of(context);
    final t = context.tokens;
    final riding = ref.watch(busRidingProvider(widget.studentId));
    final value = riding.value;
    final waiting =
        value?.stopChanges.any((c) => c.status == 'pending') ?? false;

    return AisCard(
      key: const Key('bus-requests'),
      child: AisStack(
        gap: AisSpace.base,
        children: [
          Text(l.busRequestsTitle, style: context.style(AisMobileType.title)),
          Text(
            l.busRequestsLead,
            style: context.style(AisMobileType.caption, t.colorTextMuted),
          ),
          Row(
            children: [
              Expanded(
                child: AisButton(
                  key: const Key('bus-not-riding'),
                  label: l.busNotRidingAction,
                  expand: true,
                  onPressed: value == null || _busy ? null : _notRiding,
                ),
              ),
              const SizedBox(width: AisSpace.tight),
              Expanded(
                child: AisButton(
                  key: const Key('bus-change-stop'),
                  label: l.busChangeStopAction,
                  expand: true,
                  variant: AisButtonVariant.secondary,
                  // One question at a time: the row below says it is waiting.
                  onPressed: value == null || waiting || _busy
                      ? null
                      : () => _changeStop(value),
                ),
              ),
            ],
          ),
          if (riding.hasError && value == null)
            Text(
              l.busRequestFailed,
              key: const Key('bus-requests-failed'),
              style: context.style(AisMobileType.caption, t.colorSemanticDanger),
            ),
          if (_failure != null)
            Text(
              _failure!,
              key: const Key('bus-request-failed'),
              style: context.style(AisMobileType.caption, t.colorSemanticDanger),
            ),
          for (final off in value?.notRiding ?? const <NotRidingDay>[])
            _Row(
              key: Key('bus-off-${off.id}'),
              title: off.from == off.to
                  ? _day(context, off.from)
                  : '${_day(context, off.from)} – ${_day(context, off.to)}',
              subtitle: _session(l, off.session),
              action: l.busRidingAfterAll,
              actionKey: Key('bus-riding-after-all-${off.id}'),
              onAction: _busy
                  ? null
                  : () => _act(
                      (g) => g.cancelNotRiding(widget.studentId, off.id),
                    ),
            ),
          for (final change
              in (value?.stopChanges ?? const <StopChange>[]).take(3))
            _Row(
              key: Key('bus-change-${change.id}'),
              title: l.busStopTo(change.toStopName, change.toRouteCode),
              subtitle: change.weekdays == null
                  ? l.busStopFrom(_day(context, change.effectiveFrom))
                  : l.busStopEvery(
                      change.weekdays!
                          .map((d) => _weekday(context, d))
                          .join(', '),
                      _day(context, change.effectiveFrom),
                    ),
              note: change.decisionReason,
              pill: StatusPill(
                key: Key('bus-change-status-${change.status}'),
                tone: switch (change.status) {
                  'approved' => AisTone.positive,
                  'rejected' => AisTone.attention,
                  _ => AisTone.info,
                },
                label: switch (change.status) {
                  'pending' => l.busStopWaiting,
                  'approved' => l.busStopApproved,
                  'rejected' => l.busStopDeclined,
                  'withdrawn' => l.busStopWithdrawn,
                  _ => l.busStopEnded,
                },
              ),
              action: change.status == 'pending'
                  ? l.busStopTakeBack
                  : change.status == 'approved' && change.weekdays != null
                  ? l.busStopEnd
                  : null,
              actionKey: Key('bus-change-close-${change.id}'),
              onAction: _busy
                  ? null
                  : () => _act(
                      (g) => g.withdrawStopChange(widget.studentId, change.id),
                    ),
            ),
        ],
      ),
    );
  }
}

class _Row extends StatelessWidget {
  const _Row({
    super.key,
    required this.title,
    required this.subtitle,
    required this.actionKey,
    required this.onAction,
    this.action,
    this.note,
    this.pill,
  });

  final String title;
  final String subtitle;
  final String? note;
  final Widget? pill;
  final String? action;
  final Key actionKey;
  final VoidCallback? onAction;

  @override
  Widget build(BuildContext context) {
    final t = context.tokens;
    return Column(
      crossAxisAlignment: CrossAxisAlignment.start,
      children: [
        Row(
          children: [
            Expanded(
              child: Text(title, style: context.style(AisMobileType.subtitle)),
            ),
            ?pill,
          ],
        ),
        Text(
          subtitle,
          style: context.style(AisMobileType.caption, t.colorTextMuted),
        ),
        if (note != null && note!.isNotEmpty)
          Padding(
            padding: const EdgeInsets.only(top: AisSpace.tight),
            child: Text(note!, style: context.style(AisMobileType.body)),
          ),
        if (action != null)
          Padding(
            padding: const EdgeInsets.only(top: AisSpace.tight),
            child: AisButton(
              key: actionKey,
              label: action!,
              variant: AisButtonVariant.secondary,
              onPressed: onAction,
            ),
          ),
      ],
    );
  }
}

/// The frame both sheets share: over the keyboard, and scrollable under it.
class _Sheet extends StatelessWidget {
  const _Sheet({
    required this.sheetKey,
    required this.title,
    required this.children,
  });

  final Key sheetKey;
  final String title;
  final List<Widget> children;

  @override
  Widget build(BuildContext context) => SafeArea(
    child: Padding(
      padding: EdgeInsets.only(bottom: MediaQuery.viewInsetsOf(context).bottom),
      child: SingleChildScrollView(
        key: sheetKey,
        padding: const EdgeInsets.all(AisMobileLayout.gutter),
        child: AisStack(
          gap: AisSpace.base,
          children: [
            Text(title, style: context.style(AisMobileType.title)),
            ...children,
          ],
        ),
      ),
    ),
  );
}

class _NotRidingSheet extends ConsumerStatefulWidget {
  const _NotRidingSheet({required this.studentId, required this.name});

  final String studentId;
  final String name;

  @override
  ConsumerState<_NotRidingSheet> createState() => _NotRidingSheetState();
}

class _NotRidingSheetState extends ConsumerState<_NotRidingSheet> {
  late final String _sendKey = _key('not-riding', widget.studentId);
  final _reason = TextEditingController();
  late DateTime _from = DateUtils.dateOnly(DateTime.now());
  late DateTime _to = _from;
  String _session = 'both';
  bool _busy = false;
  String? _failure;

  @override
  void dispose() {
    _reason.dispose();
    super.dispose();
  }

  void _setDays(DateTime from, DateTime to) => setState(() {
    _from = from;
    _to = to;
  });

  Future<void> _choose() async {
    final today = DateUtils.dateOnly(DateTime.now());
    final range = await showDateRangePicker(
      context: context,
      firstDate: today,
      lastDate: today.add(const Duration(days: 120)),
      initialDateRange: DateTimeRange(start: _from, end: _to),
    );
    if (range != null) _setDays(range.start, range.end);
  }

  Future<void> _send() async {
    final l = AppLocalizations.of(context);
    setState(() {
      _busy = true;
      _failure = null;
    });
    try {
      await ref
          .read(busGatewayProvider)
          .markNotRiding(
            widget.studentId,
            key: _sendKey,
            from: _iso(_from),
            to: _iso(_to),
            session: _session,
            reason: _reason.text.trim(),
          );
      if (mounted) Navigator.of(context).pop(true);
    } on BusRefused catch (refused) {
      if (mounted) setState(() => _failure = refused.message);
    } on Object {
      if (mounted) setState(() => _failure = l.busRequestFailed);
    } finally {
      if (mounted) setState(() => _busy = false);
    }
  }

  @override
  Widget build(BuildContext context) {
    final l = AppLocalizations.of(context);
    final t = context.tokens;
    final today = DateUtils.dateOnly(DateTime.now());
    final tomorrow = today.add(const Duration(days: 1));
    final isToday = _from == today && _to == today;
    final isTomorrow = _from == tomorrow && _to == tomorrow;
    return _Sheet(
      sheetKey: const Key('bus-not-riding-sheet'),
      title: l.busNotRidingSheetTitle(widget.name),
      children: [
        Text(l.busWhichDays, style: context.style(AisMobileType.label)),
        Wrap(
          spacing: AisSpace.tight,
          children: [
            ChoiceChip(
              key: const Key('bus-day-today'),
              label: Text(l.busDayToday),
              selected: isToday,
              onSelected: (_) => _setDays(today, today),
            ),
            ChoiceChip(
              key: const Key('bus-day-tomorrow'),
              label: Text(l.busDayTomorrow),
              selected: isTomorrow,
              onSelected: (_) => _setDays(tomorrow, tomorrow),
            ),
            ChoiceChip(
              key: const Key('bus-day-choose'),
              label: Text(
                isToday || isTomorrow
                    ? l.busDayChoose
                    : '${_day(context, _iso(_from))} – ${_day(context, _iso(_to))}',
              ),
              selected: !isToday && !isTomorrow,
              onSelected: (_) => _choose(),
            ),
          ],
        ),
        Text(l.busWhichTrips, style: context.style(AisMobileType.label)),
        Wrap(
          spacing: AisSpace.tight,
          children: [
            for (final session in const ['morning', 'evening', 'both'])
              ChoiceChip(
                key: Key('bus-session-$session'),
                label: Text(switch (session) {
                  'morning' => l.busSessionMorning,
                  'evening' => l.busSessionEvening,
                  _ => l.busSessionBoth,
                }),
                selected: _session == session,
                onSelected: (_) => setState(() => _session = session),
              ),
          ],
        ),
        TextField(
          key: const Key('bus-off-reason'),
          controller: _reason,
          maxLength: 300,
          decoration: InputDecoration(labelText: l.busReasonOptional),
        ),
        if (_failure != null)
          Text(
            _failure!,
            key: const Key('bus-sheet-failed'),
            style: context.style(AisMobileType.caption, t.colorSemanticDanger),
          ),
        AisButton(
          key: const Key('bus-off-send'),
          label: l.busTellBus,
          expand: true,
          busy: _busy,
          onPressed: _busy ? null : _send,
        ),
      ],
    );
  }
}

class _StopSheet extends ConsumerStatefulWidget {
  const _StopSheet({
    required this.studentId,
    required this.name,
    required this.routes,
  });

  final String studentId;
  final String name;
  final List<BusRouteOption> routes;

  @override
  ConsumerState<_StopSheet> createState() => _StopSheetState();
}

class _StopSheetState extends ConsumerState<_StopSheet> {
  late final String _sendKey = _key('stop-change', widget.studentId);
  final _reason = TextEditingController();
  String? _routeId;
  String? _stopId;
  bool _weekly = false;
  final _weekdays = <int>{};
  late DateTime _first = DateUtils.dateOnly(
    DateTime.now(),
  ).add(const Duration(days: 1));
  bool _busy = false;
  String? _failure;

  @override
  void dispose() {
    _reason.dispose();
    super.dispose();
  }

  bool get _ready =>
      _stopId != null && (!_weekly || _weekdays.isNotEmpty) && !_busy;

  Future<void> _pickFirst() async {
    final today = DateUtils.dateOnly(DateTime.now());
    final chosen = await showDatePicker(
      context: context,
      firstDate: today,
      lastDate: today.add(const Duration(days: 120)),
      initialDate: _first,
    );
    if (chosen != null) setState(() => _first = chosen);
  }

  Future<void> _send() async {
    final l = AppLocalizations.of(context);
    setState(() {
      _busy = true;
      _failure = null;
    });
    try {
      await ref
          .read(busGatewayProvider)
          .askStopChange(
            widget.studentId,
            key: _sendKey,
            toStopId: _stopId!,
            effectiveFrom: _iso(_first),
            weekdays: _weekly ? (_weekdays.toList()..sort()) : null,
            reason: _reason.text.trim(),
          );
      if (mounted) Navigator.of(context).pop(true);
    } on BusRefused catch (refused) {
      if (mounted) setState(() => _failure = refused.message);
    } on Object {
      if (mounted) setState(() => _failure = l.busRequestFailed);
    } finally {
      if (mounted) setState(() => _busy = false);
    }
  }

  @override
  Widget build(BuildContext context) {
    final l = AppLocalizations.of(context);
    final t = context.tokens;
    final route = widget.routes.where((r) => r.id == _routeId).firstOrNull;
    return _Sheet(
      sheetKey: const Key('bus-stop-sheet'),
      title: l.busStopSheetTitle(widget.name),
      children: [
        DropdownButtonFormField<String>(
          key: const Key('bus-stop-route'),
          initialValue: _routeId,
          isExpanded: true,
          decoration: InputDecoration(labelText: l.busStopRoute),
          items: [
            for (final r in widget.routes)
              DropdownMenuItem(
                value: r.id,
                child: Text('${r.code} · ${r.name}'),
              ),
          ],
          onChanged: (id) => setState(() {
            _routeId = id;
            _stopId = null;
          }),
        ),
        DropdownButtonFormField<String>(
          key: ValueKey('bus-stop-stop-$_routeId'),
          initialValue: _stopId,
          isExpanded: true,
          decoration: InputDecoration(labelText: l.busStopStop),
          items: [
            for (final s in route?.stops ?? const <BusStopOption>[])
              DropdownMenuItem(
                value: s.id,
                child: Text(
                  s.pickupAt == null ? s.name : '${s.name} · ${s.pickupAt}',
                ),
              ),
          ],
          onChanged: route == null
              ? null
              : (id) => setState(() => _stopId = id),
        ),
        Wrap(
          spacing: AisSpace.tight,
          children: [
            ChoiceChip(
              key: const Key('bus-stop-from-date'),
              label: Text(l.busStopFromDate),
              selected: !_weekly,
              onSelected: (_) => setState(() => _weekly = false),
            ),
            ChoiceChip(
              key: const Key('bus-stop-some-days'),
              label: Text(l.busStopSomeDays),
              selected: _weekly,
              onSelected: (_) => setState(() => _weekly = true),
            ),
          ],
        ),
        if (_weekly)
          Wrap(
            spacing: AisSpace.tight,
            children: [
              for (var day = 1; day <= 7; day++)
                FilterChip(
                  key: Key('bus-weekday-$day'),
                  label: Text(_weekday(context, day)),
                  selected: _weekdays.contains(day),
                  onSelected: (on) => setState(
                    () => on ? _weekdays.add(day) : _weekdays.remove(day),
                  ),
                ),
            ],
          ),
        AisButton(
          key: const Key('bus-stop-first-day'),
          label: l.busStopFirstDay(_day(context, _iso(_first))),
          variant: AisButtonVariant.secondary,
          icon: Icons.event_rounded,
          onPressed: _pickFirst,
        ),
        TextField(
          key: const Key('bus-stop-reason'),
          controller: _reason,
          maxLength: 300,
          decoration: InputDecoration(labelText: l.busReasonOptional),
        ),
        if (_failure != null)
          Text(
            _failure!,
            key: const Key('bus-sheet-failed'),
            style: context.style(AisMobileType.caption, t.colorSemanticDanger),
          ),
        AisButton(
          key: const Key('bus-stop-send'),
          label: l.busStopSend,
          expand: true,
          busy: _busy,
          onPressed: _ready ? _send : null,
        ),
      ],
    );
  }
}
