import 'package:flutter/material.dart';
import 'package:flutter_riverpod/flutter_riverpod.dart';
import 'package:go_router/go_router.dart';

import 'package:campus_os_mobile_core/l10n/app_localizations.dart';
import 'package:campus_os_mobile_core/parent/parent_failure.dart';
import 'package:campus_os_mobile_core/theme/cos_tokens.dart';
import 'package:campus_os_mobile_core/ui/kit.dart';
import '../parent/parent_parts.dart';
import '../parent/parent_routes.dart';
import 'kit_items.dart';

/// Books and kit (S4-MOB-29), read-only: a parent's child's ([studentId]) or,
/// with [studentId] null, the signed-in member of staff's own ("My items").
///
/// Each kit, line by line, with what came, what is still to come, and who
/// collected it when; then the returnables to bring back with their due day,
/// the overdue first and in red; then, for a child, the charged items with
/// their amount and invoice, which open the child's fees.
///
/// Five states: the skeleton while asking; empty when the school has set and
/// given nothing; the phone's copy with its age when offline (or the offline
/// panel when nothing was kept); the error panel; and no-permission.
class KitItemsScreen extends ConsumerWidget {
  const KitItemsScreen({super.key, this.studentId});

  final String? studentId;

  @override
  Widget build(BuildContext context, WidgetRef ref) {
    final l = AppLocalizations.of(context);
    final who = studentId ?? mine;
    final state = ref.watch(kitItemsProvider(who));
    final notifier = ref.read(kitItemsProvider(who).notifier);

    final List<Widget> content;
    final fetched = state.value;
    if (fetched == null) {
      content = [
        if (state.error case final ParentFailure failure)
          failurePanel(
            context,
            failure,
            forbidden: l.kitNotShared,
            onRetry: notifier.refresh,
          )
        else if (state.hasError)
          failurePanel(
            context,
            const ParentFailure(ParentFailureKind.server),
            onRetry: notifier.refresh,
          )
        else
          const Shimmer(
            key: Key('state-loading'),
            child: CosStack(
              gap: CosSpace.loose,
              children: [
                SkeletonInsightCard(visual: false),
                SkeletonInsightCard(visual: false),
              ],
            ),
          ),
      ];
    } else if (fetched.value.isEmpty) {
      content = [
        StaleBanner(fetched: fetched, onRetry: notifier.refresh, hint: true),
        StatePanel(
          state: ScreenState.empty,
          title: l.kitNoneTitle,
          message: l.kitNoneBody,
        ),
      ];
    } else {
      final v = fetched.value;
      final back = v.toReturn;
      final given = v.givenOutsideKits;
      content = [
        StaleBanner(fetched: fetched, onRetry: notifier.refresh, hint: true),
        if (back.isNotEmpty) ...[
          CosSectionHeader(title: l.kitReturnables),
          _ReturnCard(items: back),
        ],
        for (final kit in v.kits) _KitCard(kit: kit, holder: v.holderName),
        if (given.isNotEmpty) ...[
          CosSectionHeader(title: l.kitHeld),
          CosCard(
            padding: EdgeInsets.zero,
            child: CosListGroup(
              children: [
                for (final h in given)
                  CosListRow(
                    title: h.itemName,
                    subtitle: shortDate(context, h.issuedOn),
                    trailingText: '× ${h.qty}',
                  ),
              ],
            ),
          ),
        ],
        if (v.charges.isNotEmpty) ...[
          CosSectionHeader(
            title: l.kitCharges,
            action: studentId == null ? null : l.kitOpenFees,
            onAction: studentId == null
                ? null
                : () => context.push(ParentPaths.childFees(studentId!)),
          ),
          _ChargesCard(items: v),
        ],
      ];
    }

    return Scaffold(
      appBar: CosAppBar(title: studentId == null ? l.kitMineTitle : l.kitTitle),
      body: RefreshIndicator(
        onRefresh: notifier.refresh,
        child: ListView(
          key: const Key('kit-items'),
          physics: const AlwaysScrollableScrollPhysics(),
          padding: EdgeInsets.only(
            top: CosSpace.loose,
            bottom: CosSpace.section + MediaQuery.viewPaddingOf(context).bottom,
          ),
          children: [
            CosContent(
              child: CosStack(gap: CosSpace.base, children: content),
            ),
          ],
        ),
      ),
    );
  }
}

class _KitCard extends StatelessWidget {
  const _KitCard({required this.kit, required this.holder});

  final KitSet kit;
  final String holder;

  @override
  Widget build(BuildContext context) {
    final l = AppLocalizations.of(context);
    final t = context.tokens;
    final heading = [kit.name, ?kit.termName].join(' · ');
    return CosCard(
      key: ValueKey('kit-${kit.id}'),
      padding: EdgeInsets.zero,
      child: Column(
        crossAxisAlignment: CrossAxisAlignment.start,
        mainAxisSize: MainAxisSize.min,
        children: [
          Padding(
            padding: const EdgeInsets.fromLTRB(
              CosMobileLayout.cardPadding,
              CosMobileLayout.cardPadding,
              CosMobileLayout.cardPadding,
              CosSpace.tight,
            ),
            child: Row(
              children: [
                ModuleMark(
                  icon: Icons.menu_book_rounded,
                  hue: CosHue.academics,
                  size: 32,
                ),
                const SizedBox(width: CosSpace.tight),
                Expanded(
                  child: Text(
                    heading,
                    maxLines: 2,
                    overflow: TextOverflow.ellipsis,
                    style: context.style(CosMobileType.subtitle),
                  ),
                ),
                const SizedBox(width: CosSpace.tight),
                StatusPill(
                  label: kit.pending == 0
                      ? l.kitAllReceived
                      : l.kitPendingTotal('${kit.pending}'),
                  tone: kit.pending == 0 ? CosTone.positive : CosTone.attention,
                ),
              ],
            ),
          ),
          CosListGroup(
            children: [
              for (final line in kit.lines)
                CosListRow(
                  title: '${line.itemName} × ${line.entitled}',
                  subtitle: _lineSub(context, line),
                  trailingText: line.pending > 0
                      ? l.kitPending('${line.pending}')
                      : l.kitReceived('${line.received}'),
                  trailingTone: line.pending > 0
                      ? CosTone.attention
                      : CosTone.positive,
                ),
            ],
          ),
          if (kit.lines.isEmpty)
            Padding(
              padding: const EdgeInsets.all(CosMobileLayout.cardPadding),
              child: Text(
                l.kitNoneBody,
                style: context.style(CosMobileType.caption, t.colorTextMuted),
              ),
            ),
        ],
      ),
    );
  }

  String _lineSub(BuildContext context, KitLine line) {
    final l = AppLocalizations.of(context);
    final parts = <String>[
      if (line.charged && line.pricePaise != null)
        l.kitPriceEach(rupeesFromPaise(line.pricePaise!))
      else if (!line.charged)
        l.kitFree,
      if (line.lastHandedOn != null)
        l.kitCollectedBy(switch (line.lastCollectedBy) {
          'self' => firstName(holder),
          'guardian' =>
            line.lastCollectorName ??
                line.lastCollectorRelationship ??
                l.kitCollectorParent,
          _ => line.lastCollectorName ?? l.kitCollectorParent,
        }, shortDate(context, line.lastHandedOn!)),
    ];
    return parts.join(' · ');
  }
}

class _ReturnCard extends StatelessWidget {
  const _ReturnCard({required this.items});

  final List<HeldItem> items;

  @override
  Widget build(BuildContext context) {
    final l = AppLocalizations.of(context);
    return CosCard(
      padding: EdgeInsets.zero,
      child: CosListGroup(
        children: [
          for (final h in items)
            CosListRow(
              key: ValueKey('return-${h.id}'),
              leading: Icon(
                key: h.overdue ? const Key('overdue') : null,
                h.overdue
                    ? Icons.warning_amber_rounded
                    : Icons.assignment_return_rounded,
                color: h.overdue
                    ? CosTone.alert.ink(context.tokens)
                    : context.tokens.colorTextMuted,
              ),
              title: h.outstanding > 1
                  ? '${h.itemName} × ${h.outstanding}'
                  : h.itemName,
              subtitle: [
                if (h.dueOn != null)
                  h.overdue
                      ? l.kitOverdue(shortDate(context, h.dueOn!))
                      : l.kitDueOn(shortDate(context, h.dueOn!)),
                ?h.kitName,
              ].join(' · '),
              trailingText: h.overdue ? l.kitOverdueShort : null,
              trailingTone: h.overdue ? CosTone.alert : null,
            ),
        ],
      ),
    );
  }
}

class _ChargesCard extends StatelessWidget {
  const _ChargesCard({required this.items});

  final KitItems items;

  @override
  Widget build(BuildContext context) {
    final l = AppLocalizations.of(context);
    return CosCard(
      padding: EdgeInsets.zero,
      child: CosListGroup(
        children: [
          for (final c in items.charges)
            CosListRow(
              key: ValueKey('charge-${c.id}'),
              title: c.itemName,
              subtitle: l.kitChargeLine('${c.qty}', c.invoiceNumber),
              trailingText: rupeesFromPaise(c.amountPaise),
            ),
          CosListRow(
            key: const Key('charged-total'),
            title: l.kitChargedTotal(rupeesFromPaise(items.chargedTotalPaise)),
          ),
        ],
      ),
    );
  }
}
