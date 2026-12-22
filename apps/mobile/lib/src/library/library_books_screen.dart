import 'package:flutter/material.dart';
import 'package:flutter_riverpod/flutter_riverpod.dart';

import 'package:campus_os_mobile_core/l10n/app_localizations.dart';
import 'package:campus_os_mobile_core/parent/parent_failure.dart';
import 'package:campus_os_mobile_core/theme/cos_tokens.dart';
import 'package:campus_os_mobile_core/ui/kit.dart';
import '../parent/parent_parts.dart';
import 'library_books.dart';

/// Library books (S4-MOB-50), read-only: a parent's child's ([studentId]) or,
/// with [studentId] null, the signed-in pupil's own.
///
/// Copies set aside to collect first, because they are kept only a few days;
/// then the books out, the overdue first and in red, with the due day and how
/// often each was renewed; the holds still waiting with their place; fines
/// owed, paid at the school's desk (the app takes no money for them); and the
/// books returned.
///
/// Five states: the skeleton while asking; empty when nothing was ever
/// borrowed; the phone's copy with its age when offline (or the offline panel
/// when nothing was kept); the error panel; and no-permission.
class LibraryBooksScreen extends ConsumerWidget {
  const LibraryBooksScreen({super.key, this.studentId});

  final String? studentId;

  @override
  Widget build(BuildContext context, WidgetRef ref) {
    final l = AppLocalizations.of(context);
    final who = studentId ?? ownBooks;
    final state = ref.watch(libraryBooksProvider(who));
    final notifier = ref.read(libraryBooksProvider(who).notifier);

    final List<Widget> content;
    final fetched = state.value;
    if (fetched == null) {
      content = [
        if (state.error case final ParentFailure failure)
          failurePanel(
            context,
            failure,
            forbidden: l.booksNotShared,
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
          title: l.booksNoneTitle,
          message: l.booksNoneBody,
        ),
      ];
    } else {
      final v = fetched.value;
      final ready = v.ready;
      final out = v.out;
      final waiting = v.waiting;
      final owed = v.owed;
      final returned = v.returned;
      content = [
        StaleBanner(fetched: fetched, onRetry: notifier.refresh, hint: true),
        if (ready.isNotEmpty) ...[
          CosSectionHeader(title: l.booksReady),
          _Card(
            rows: [
              for (final h in ready)
                CosListRow(
                  key: ValueKey('ready-${h.id}'),
                  leading: Icon(
                    Icons.bookmark_added_rounded,
                    color: CosTone.positive.ink(context.tokens),
                  ),
                  title: h.title,
                  subtitle: h.readyUntil == null
                      ? null
                      : h.expired
                      ? l.booksExpired(shortDate(context, h.readyUntil!))
                      : l.booksCollectBy(shortDate(context, h.readyUntil!)),
                  trailingText: h.accessionNo,
                ),
            ],
          ),
        ],
        if (out.isNotEmpty) ...[
          CosSectionHeader(title: l.booksOut),
          _Card(
            rows: [
              for (final b in out)
                CosListRow(
                  key: ValueKey('out-${b.id}'),
                  leading: Icon(
                    key: b.overdue ? const Key('overdue') : null,
                    b.overdue
                        ? Icons.warning_amber_rounded
                        : Icons.menu_book_rounded,
                    color: b.overdue
                        ? CosTone.alert.ink(context.tokens)
                        : context.tokens.colorTextMuted,
                  ),
                  title: b.title,
                  subtitle: [
                    if (b.overdue)
                      l.booksOverdueDays(b.daysOverdue)
                    else
                      l.booksDue(shortDate(context, b.dueOn)),
                    if (b.renewals > 0) l.booksRenewed(b.renewals),
                    if (b.finePaise > 0)
                      l.booksFineLine(rupeesFromPaise(b.finePaise)),
                  ].join(' · '),
                  trailingText: b.overdue ? l.booksOverdueShort : null,
                  trailingTone: b.overdue ? CosTone.alert : null,
                ),
            ],
          ),
        ],
        if (waiting.isNotEmpty) ...[
          CosSectionHeader(title: l.booksWaiting),
          _Card(
            rows: [
              for (final h in waiting)
                CosListRow(
                  key: ValueKey('waiting-${h.id}'),
                  title: h.title,
                  subtitle: h.position == null
                      ? null
                      : l.booksPosition(h.position!),
                ),
            ],
          ),
        ],
        if (owed.isNotEmpty) ...[
          CosSectionHeader(title: l.booksFines),
          _Card(
            rows: [
              for (final b in owed)
                CosListRow(
                  key: ValueKey('owed-${b.id}'),
                  title: b.title,
                  subtitle: b.out
                      ? l.booksDue(shortDate(context, b.dueOn))
                      : l.booksReturnedOn(shortDate(context, b.returnedOn!)),
                  trailingText: rupeesFromPaise(b.finePaise),
                  trailingTone: CosTone.attention,
                ),
              CosListRow(
                key: const Key('owed-total'),
                title: l.booksFinesTotal(rupeesFromPaise(v.owedPaise)),
                subtitle: l.booksFinesNote,
              ),
            ],
          ),
        ],
        if (returned.isNotEmpty) ...[
          CosSectionHeader(title: l.booksReturned),
          _Card(
            rows: [
              for (final b in returned)
                CosListRow(
                  key: ValueKey('returned-${b.id}'),
                  title: b.title,
                  subtitle: b.outcome == 'lost'
                      ? l.booksLost
                      : l.booksReturnedOn(shortDate(context, b.returnedOn!)),
                ),
            ],
          ),
        ],
      ];
    }

    return Scaffold(
      appBar: CosAppBar(title: l.booksTitle),
      body: RefreshIndicator(
        onRefresh: notifier.refresh,
        child: ListView(
          key: const Key('library-books'),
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

class _Card extends StatelessWidget {
  const _Card({required this.rows});

  final List<Widget> rows;

  @override
  Widget build(BuildContext context) => CosCard(
    padding: EdgeInsets.zero,
    child: CosListGroup(children: rows),
  );
}
