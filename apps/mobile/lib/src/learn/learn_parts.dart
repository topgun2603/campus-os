import 'package:clock/clock.dart';
import 'package:flutter/material.dart';
import 'package:flutter_riverpod/flutter_riverpod.dart';
import 'package:intl/intl.dart';

import '../l10n/app_localizations.dart';
import '../sync/sync_providers.dart';
import '../theme/ais_tokens.dart';
import '../ui/kit.dart';
import 'homework/homework_models.dart';
import 'learn_widgets.dart';
import 'preview.dart';

/// The pieces every learning screen shares: the five states of a load, the
/// segment row a tab switches with, a subject's mark, and how a due date is
/// said.

/// A load as one of the design system's screen states. [data] draws what
/// came back; [loading] is a skeleton of it. A feature the server does not
/// serve yet is [comingTitle] and [comingBody] - not an error and not empty.
class LearnAsync<T> extends StatelessWidget {
  const LearnAsync({
    super.key,
    required this.value,
    required this.data,
    required this.loading,
    required this.errorTitle,
    this.offlineBody,
    this.comingTitle,
    this.comingBody,
    this.onRetry,
    this.compact = false,
  });

  final AsyncValue<T> value;
  final Widget Function(T value) data;
  final Widget loading;
  final String errorTitle;
  final String? offlineBody;
  final String? comingTitle;
  final String? comingBody;
  final VoidCallback? onRetry;
  final bool compact;

  @override
  Widget build(BuildContext context) {
    final l = AppLocalizations.of(context);
    // Fetching again keeps what is on screen: no skeleton flash on a pull
    // to refresh or after a queued change lands.
    if (value.hasValue && !value.hasError) return data(value.requireValue);
    return switch (value) {
      AsyncData(:final value) => data(value),
      AsyncError(:final error) when error is FeatureUnavailable => LearnComing(
        title: comingTitle ?? l.learnComingTitle,
        body: comingBody ?? l.learnComingBody,
        compact: compact,
      ),
      AsyncError(:final error) => LearnFailurePanel(
        error: error,
        errorTitle: errorTitle,
        offlineBody: offlineBody ?? l.learnOfflineGeneric,
        onRetry: onRetry,
        compact: compact,
      ),
      _ => Shimmer(key: const Key('state-loading'), child: loading),
    };
  }
}

/// One of a tab's sections: Library, Courses, Doubts, Groups.
class LearnSegment {
  const LearnSegment(this.id, this.label, this.icon, {this.badge = 0});

  final String id;
  final String label;
  final IconData icon;
  final int badge;
}

/// The row of sections under a tab's header. Chips rather than tabs: they
/// wrap to a second line in Hindi at 200% instead of clipping, and a
/// selected chip says so to TalkBack.
class LearnSegments extends StatelessWidget {
  const LearnSegments({
    super.key,
    required this.segments,
    required this.selected,
    required this.onSelect,
  });

  final List<LearnSegment> segments;
  final String selected;
  final ValueChanged<String> onSelect;

  @override
  Widget build(BuildContext context) => Wrap(
    spacing: AisSpace.tight,
    runSpacing: 0,
    children: [
      for (final s in segments)
        Stack(
          clipBehavior: Clip.none,
          children: [
            AisChoiceChip(
              key: Key('segment-${s.id}'),
              label: s.label,
              icon: s.icon,
              selected: s.id == selected,
              onTap: () => onSelect(s.id),
            ),
            if (s.badge > 0)
              PositionedDirectional(
                end: -4,
                top: 0,
                child: CountBadge(count: s.badge),
              ),
          ],
        ),
    ],
  );
}

/// A subject's mark: "MA" for Mathematics, as on the timetable and results
/// (it was "M" here alone), on a hue chosen from its name, the same on
/// every screen.
class SubjectMark extends StatelessWidget {
  const SubjectMark({super.key, required this.subject, this.size = 44});

  final String subject;
  final double size;

  @override
  Widget build(BuildContext context) =>
      ModuleMark(mark: markOf(subject), seed: subject, size: size);
}

/// "8:00 PM", "20:00" - the phone's own clock format.
String timeOf(BuildContext context, DateTime at) {
  final locale = Localizations.localeOf(context).toLanguageTag();
  return MediaQuery.alwaysUse24HourFormatOf(context)
      ? DateFormat.Hm(locale).format(at)
      : DateFormat.jm(locale).format(at);
}

/// "Fri 24 Oct".
String dayOf(BuildContext context, DateTime at) => DateFormat.MMMEd(
  Localizations.localeOf(context).toLanguageTag(),
).format(at);

/// When homework is due, in a pupil's words: "Due today, 8:00 PM", "Due
/// tomorrow", "Due Fri 24 Oct", "2 days late".
String dueLine(BuildContext context, StudentHomework h) {
  final l = AppLocalizations.of(context);
  final at = h.homework.dueAt;
  return switch (h.due()) {
    Due.overdue => l.learnDueLate(_daysLate(at)),
    Due.today => l.learnDueToday(timeOf(context, at)),
    Due.tomorrow => l.learnDueTomorrow(timeOf(context, at)),
    Due.thisWeek || Due.later => l.learnDueOn(dayOf(context, at)),
    Due.done => l.learnDueWas(dayOf(context, at)),
  };
}

/// The same, inside a sentence: "today, 8:00 PM", "tomorrow, 9:00 AM",
/// "Fri 24 Oct".
String whenShort(BuildContext context, DateTime at) {
  final l = AppLocalizations.of(context);
  final now = clock.now();
  final days = DateTime(
    at.year,
    at.month,
    at.day,
  ).difference(DateTime(now.year, now.month, now.day)).inDays;
  return switch (days) {
    0 => l.learnWhenToday(timeOf(context, at)),
    1 => l.learnWhenTomorrow(timeOf(context, at)),
    _ => dayOf(context, at),
  };
}

int _daysLate(DateTime due) {
  final days = clock.now().difference(due).inDays;
  return days < 1 ? 1 : days;
}

/// The pill that says where a pupil is with a piece of homework.
class HomeworkStatePill extends StatelessWidget {
  const HomeworkStatePill({
    super.key,
    required this.homework,
    this.queued = false,
  });

  final StudentHomework homework;
  final bool queued;

  @override
  Widget build(BuildContext context) {
    final l = AppLocalizations.of(context);
    final h = homework;
    if (queued) {
      return StatusPill(
        label: l.learnHwQueued,
        tone: AisTone.info,
        icon: Icons.schedule_rounded,
      );
    }
    return switch (h.submission.state) {
      SubmissionState.marked => StatusPill(
        label: h.homework.maxMarks == null
            ? l.learnHwChecked
            : l.learnHwMarks(
                _num(h.submission.marks ?? 0),
                h.homework.maxMarks!,
              ),
        tone: (h.score ?? 1) >= 0.5 ? AisTone.positive : AisTone.attention,
        icon: Icons.check_rounded,
      ),
      SubmissionState.submitted => StatusPill(
        label: h.late ? l.learnHwSubmittedLate : l.learnHwSubmitted,
        tone: AisTone.info,
        icon: Icons.done_rounded,
      ),
      SubmissionState.returned => StatusPill(
        label: l.learnHwReturned,
        tone: AisTone.attention,
        icon: Icons.replay_rounded,
      ),
      SubmissionState.notStarted => switch (h.due()) {
        Due.overdue => StatusPill(
          label: l.learnHwOverdue,
          tone: AisTone.alert,
          icon: Icons.priority_high_rounded,
        ),
        Due.today => StatusPill(
          label: l.learnHwDueToday,
          tone: AisTone.attention,
        ),
        _ => StatusPill(label: l.learnHwToDo, tone: AisTone.neutral),
      },
    };
  }
}

/// Marks as written on a page: "9", "9.5".
String _num(num n) =>
    n == n.roundToDouble() ? '${n.round()}' : n.toStringAsFixed(1);

String marksText(num n) => _num(n);

/// Whether the phone's last sync never reached the server: what the offline
/// banner shows over content that is still readable.
bool watchOffline(WidgetRef ref) =>
    ref.watch(syncControllerProvider.select((s) => s.offline));

/// A kind of library item, as a reader names it.
extension HomeworkFileIcon on HomeworkFileKind {
  IconData get icon => switch (this) {
    HomeworkFileKind.photo => Icons.photo_rounded,
    HomeworkFileKind.pdf => Icons.picture_as_pdf_rounded,
    HomeworkFileKind.file => Icons.description_rounded,
  };
}

/// "1.2 MB", "480 KB".
String sizeOf(int bytes) {
  if (bytes >= 1024 * 1024) {
    return '${(bytes / (1024 * 1024)).toStringAsFixed(1)} MB';
  }
  return '${(bytes / 1024).ceil()} KB';
}

/// A tile for one attached file: what it is, its name, and an action.
class FileTile extends StatelessWidget {
  const FileTile({
    super.key,
    required this.file,
    this.onRemove,
    this.removeLabel,
  });

  final HomeworkFile file;
  final VoidCallback? onRemove;
  final String? removeLabel;

  @override
  Widget build(BuildContext context) {
    final t = context.tokens;
    return Container(
      padding: const EdgeInsetsDirectional.fromSTEB(AisSpace.base, 4, 4, 4),
      decoration: BoxDecoration(
        color: t.colorSurfacePaper,
        borderRadius: BorderRadius.circular(AisRadius.inner),
      ),
      child: Row(
        children: [
          Icon(file.kind.icon, size: 22, color: t.colorTextSecondary),
          const SizedBox(width: AisSpace.tight + 2),
          Expanded(
            child: Padding(
              padding: const EdgeInsets.symmetric(vertical: AisSpace.tight),
              child: Column(
                crossAxisAlignment: CrossAxisAlignment.start,
                children: [
                  Text(
                    file.name,
                    maxLines: 2,
                    overflow: TextOverflow.ellipsis,
                    style: context.style(AisMobileType.label),
                  ),
                  if (file.sizeBytes != null)
                    Text(
                      sizeOf(file.sizeBytes!),
                      style: context.style(
                        AisMobileType.caption,
                        t.colorTextMuted,
                      ),
                    ),
                ],
              ),
            ),
          ),
          if (onRemove != null)
            AisIconButton(
              icon: Icons.close_rounded,
              tooltip: removeLabel ?? '',
              onPressed: onRemove,
            ),
        ],
      ),
    );
  }
}

/// What goes inside one of learning's sheets: the gutter the sheet's title
/// has, scrolling when it is taller than the room left, and clear of the
/// keyboard.
class LearnSheetBody extends StatelessWidget {
  const LearnSheetBody({super.key, required this.child});

  final Widget child;

  @override
  Widget build(BuildContext context) => SingleChildScrollView(
    padding: EdgeInsets.fromLTRB(
      AisMobileLayout.gutter,
      AisSpace.tight,
      AisMobileLayout.gutter,
      MediaQuery.viewInsetsOf(context).bottom,
    ),
    child: child,
  );
}
