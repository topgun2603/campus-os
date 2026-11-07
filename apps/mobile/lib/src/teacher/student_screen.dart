import 'package:clock/clock.dart';
import 'package:flutter/material.dart';
import 'package:flutter_riverpod/flutter_riverpod.dart';

import 'package:campus_os_mobile_core/l10n/app_localizations.dart';
import 'package:campus_os_mobile_core/sync/local_database.dart';
import 'package:campus_os_mobile_core/theme/ais_tokens.dart';
import 'package:campus_os_mobile_core/ui/kit.dart';
import 'school_week.dart';
import 'teacher_data.dart';
import 'teacher_widgets.dart';

/// A child, as far as this teacher may see them.
///
/// Everything here is the phone's mirror of the student feed, which the
/// server narrows to the teacher's reach and their role's field mask: a
/// withheld field (medical or counsellor notes) is never sent, so it is not
/// on the phone and not drawn - there is no "hidden" placeholder to give
/// away that something exists. A child who leaves the teacher's reach is
/// deleted from the phone by the next pull, and this screen says so.
class StudentScreen extends ConsumerWidget {
  const StudentScreen({super.key, required this.studentId});

  final String studentId;

  @override
  Widget build(BuildContext context, WidgetRef ref) {
    final l = AppLocalizations.of(context);
    final student = ref.watch(teacherStudentProvider(studentId));
    final marks = ref.watch(studentMarksProvider(studentId));
    final sections = ref.watch(teacherSectionsProvider).value ?? const [];
    final today = ref.watch(teacherTodayProvider);
    final status = watchMirror(
      ref,
      rosterFeeds,
      hasRows: student.value != null,
    );

    final loading = KeyedSubtree(
      key: const ValueKey('state-loading'),
      child: Shimmer(
        child: AisStack(
          children: const [
            SkeletonInsightCard(visual: false),
            SkeletonInsightCard(),
            SkeletonList(rows: 3),
          ],
        ),
      ),
    );
    final gate = mirrorState(context, ref, status, loading: loading);
    final List<Widget> body;
    String? title;
    if (gate != null) {
      body = [gate];
    } else if (student.isLoading || marks.isLoading) {
      body = [loading];
    } else if (student.hasError || marks.hasError) {
      body = [
        StatePanel(
          state: ScreenState.error,
          title: l.teacherErrorTitle,
          message: l.teacherErrorBody,
          action: l.retry,
          onAction: () {
            ref.invalidate(teacherStudentProvider(studentId));
            ref.invalidate(studentMarksProvider(studentId));
          },
        ),
      ];
    } else if (student.value == null) {
      body = [
        StatePanel(
          state: ScreenState.empty,
          title: l.teacherStudentGoneTitle,
          message: l.teacherGoneBody,
        ),
      ];
    } else {
      final s = student.value!;
      title = s.fullName;
      final section = sections.where((x) => x.id == s.sectionId).firstOrNull;
      body = [
        TeacherOfflineBanner(status: status),
        _Identity(student: s, section: section),
        // Before anything else: what a teacher must know before a sports day.
        ..._notes(context, s),
        _AttendanceInsight(
          marks: marks.value!,
          today: today,
          calendar: ref
              .watch(schoolWeeksProvider)
              .value
              ?.forBranch(student.value?.branchId ?? ''),
        ),
        ..._absences(context, marks.value!),
        _Details(student: s),
        Text(
          l.teacherMaskNote,
          style: context.style(
            AisMobileType.caption,
            context.tokens.colorTextMuted,
          ),
        ),
      ];
    }

    return Scaffold(
      appBar: AisAppBar(title: title ?? l.teacherStudentTitle),
      body: ListView(
        padding: const EdgeInsets.only(top: AisSpace.tight),
        children: [
          AisContent(
            child: Padding(
              padding: const EdgeInsets.only(bottom: AisSpace.section),
              child: AisStack(gap: AisSpace.loose, children: body),
            ),
          ),
        ],
      ),
    );
  }

  List<Widget> _absences(
    BuildContext context,
    List<LocalAttendanceMark> marks,
  ) {
    final l = AppLocalizations.of(context);
    final off = dayMarks(
      marks,
    ).where((m) => m.state != 'present').take(8).toList();
    return [
      AisSectionHeader(title: l.teacherRecentAbsences),
      if (off.isEmpty)
        StatePanel(
          state: ScreenState.empty,
          title: l.teacherNoAbsences,
          compact: true,
        )
      else
        AisListGroup(
          children: [
            for (final m in off)
              AisListRow(
                dense: true,
                title: longDay(context, m.attendanceDate),
                subtitle: m.note,
                trailing: MarkPill(
                  state: MarkState.parse(m.state) ?? MarkState.absent,
                ),
              ),
          ],
        ),
    ];
  }

  /// The notes the field mask let through - each only when the server sent
  /// it. A teacher reads a medical note before a sports day, so it is the
  /// tinted card here, not a line in the details.
  List<Widget> _notes(BuildContext context, LocalStudent s) {
    final l = AppLocalizations.of(context);
    Widget note(String key, String label, String text, IconData icon) =>
        AisCard(
          key: Key(key),
          kind: AisCardKind.tinted,
          tone: AisTone.attention,
          child: Row(
            crossAxisAlignment: CrossAxisAlignment.start,
            children: [
              Icon(
                icon,
                color: AisTone.attention.ink(context.tokens),
                size: 22,
              ),
              const SizedBox(width: AisSpace.base),
              Expanded(
                child: Column(
                  crossAxisAlignment: CrossAxisAlignment.start,
                  children: [
                    AisOverline(label),
                    const SizedBox(height: 4),
                    Text(text, style: context.style(AisMobileType.body)),
                  ],
                ),
              ),
            ],
          ),
        );
    return [
      if (s.medicalNotes case final m? when m.trim().isNotEmpty)
        note(
          'note-medical',
          l.teacherMedicalNote,
          m,
          Icons.medical_information_rounded,
        ),
      if (s.counsellorNotes case final c? when c.trim().isNotEmpty)
        note(
          'note-counsellor',
          l.teacherCounsellorNote,
          c,
          Icons.psychology_rounded,
        ),
    ];
  }
}

class _Identity extends StatelessWidget {
  const _Identity({required this.student, required this.section});

  final LocalStudent student;
  final TeacherSection? section;

  @override
  Widget build(BuildContext context) {
    final l = AppLocalizations.of(context);
    final t = context.tokens;
    final enrolled = student.status == 'enrolled';
    return AisCard(
      child: Row(
        children: [
          AisAvatar(name: student.fullName, size: AisMobileLayout.avatarLarge),
          const SizedBox(width: AisSpace.base),
          Expanded(
            child: Column(
              crossAxisAlignment: CrossAxisAlignment.start,
              children: [
                Text(
                  student.fullName,
                  style: context.style(AisMobileType.title),
                ),
                Text(
                  [
                    ?section?.label,
                    l.teacherAdmissionNo(student.admissionNo),
                  ].join(' · '),
                  style: context.style(AisMobileType.caption, t.colorTextMuted),
                ),
                if (!enrolled) ...[
                  const SizedBox(height: AisSpace.tight),
                  StatusPill(
                    label: _status(l, student.status),
                    tone: AisTone.attention,
                  ),
                ],
              ],
            ),
          ),
        ],
      ),
    );
  }
}

String _status(AppLocalizations l, String status) => switch (status) {
  'enrolled' => l.teacherStatusEnrolled,
  'suspended' => l.teacherStatusSuspended,
  'withdrawn' => l.teacherStatusWithdrawn,
  'alumni' => l.teacherStatusAlumni,
  _ => status,
};

/// Attendance over the school days the phone holds, this week as a strip.
class _AttendanceInsight extends StatelessWidget {
  const _AttendanceInsight({
    required this.marks,
    required this.today,
    this.calendar,
  });

  final List<LocalAttendanceMark> marks;
  final String today;

  /// The campus's real calendar, once fetched or cached; null until then.
  final SchoolWeek? calendar;

  @override
  Widget build(BuildContext context) {
    final l = AppLocalizations.of(context);
    final from = dayOf(
      parseDay(today).subtract(const Duration(days: historyDays)),
    );
    final recent = dayMarks(
      marks,
    ).where((m) => m.attendanceDate.compareTo(from) >= 0).toList();
    final share = attendedShare(recent);
    final day = parseDay(today);
    final monday = day.subtract(Duration(days: day.weekday - 1));
    final byDay = {for (final m in dayMarks(marks)) m.attendanceDate: m};
    final week = <DayMark>[];
    final labels = <String>[];
    for (var i = 0; i < 6; i++) {
      final d = monday.add(Duration(days: i));
      final key = dayOf(d);
      labels.add(weekday(context, d));
      final m = MarkState.parse(byDay[key]?.state);
      week.add(switch (m) {
        MarkState.present => DayMark.present,
        MarkState.absent => DayMark.absent,
        MarkState.late => DayMark.late,
        // No register: a day the calendar says the campus is shut is a day
        // off; any other unmarked day is simply not marked (yet).
        null =>
          key.compareTo(today) > 0 ||
                  (calendar ?? const SchoolWeek.assumed()).isSchoolDay(key)
              ? DayMark.upcoming
              : DayMark.holiday,
      });
    }
    final attended = recent
        .where((m) => MarkState.parse(m.state)?.attended ?? false)
        .length;
    return InsightCard(
      key: const Key('insight-student-attendance'),
      label: l.teacherStudentAttendanceLabel(historyDays ~/ 7),
      icon: Icons.event_available_rounded,
      hue: AisHue.academics,
      sentence: share == null
          ? l.teacherNoMarksYet
          : l.teacherStudentInRoom(attended, recent.length),
      support: share == null ? null : l.teacherPercentOfDays(percentOf(share)),
      tone: share != null && share < 0.75 ? AisTone.attention : null,
      visual: WeekStrip(
        days: week,
        labels: labels,
        today: day.weekday <= 6 ? day.weekday - 1 : null,
      ),
      placement: InsightVisualPlacement.below,
    );
  }
}

class _Details extends StatelessWidget {
  const _Details({required this.student});

  final LocalStudent student;

  @override
  Widget build(BuildContext context) {
    final l = AppLocalizations.of(context);
    final born = student.dateOfBirth;
    final rows = <Widget>[
      if (born != null)
        AisListRow(
          dense: true,
          title: fullDate(context, born),
          subtitle: l.teacherBorn(_age(born)),
        ),
      if (student.gender case final g? when g.isNotEmpty)
        AisListRow(dense: true, title: g, subtitle: l.teacherGender),
      AisListRow(
        dense: true,
        title: _status(l, student.status),
        subtitle: l.teacherStatus,
      ),
    ];
    return AisStack(
      children: [
        AisSectionHeader(title: l.teacherDetails),
        AisListGroup(inset: AisMobileLayout.cardPadding, children: rows),
      ],
    );
  }

  static int _age(String born) {
    final b = parseDay(born);
    final now = clock.now();
    var years = now.year - b.year;
    if (now.month < b.month || (now.month == b.month && now.day < b.day)) {
      years--;
    }
    return years;
  }
}
