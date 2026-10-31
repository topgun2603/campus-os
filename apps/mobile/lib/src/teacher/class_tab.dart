import 'package:flutter/material.dart';
import 'package:flutter_riverpod/flutter_riverpod.dart';
import 'package:go_router/go_router.dart';

import '../chat/chat_entry.dart';
import 'package:ai_school_mobile_core/l10n/app_localizations.dart';
import 'package:ai_school_mobile_core/sync/local_database.dart';
import 'package:ai_school_mobile_core/theme/ais_tokens.dart';
import 'package:ai_school_mobile_core/ui/kit.dart';
import 'teacher_data.dart';
import 'teacher_routes.dart';
import 'teacher_widgets.dart';
import 'today_tab.dart';

/// The Class tab: the way into Messages, the teacher's sections, each with
/// today's register, and a search across every child they teach. Rows open a section's roster and a
/// child's profile - all from the phone, so it reads without a signal.
class ClassTab extends ConsumerStatefulWidget {
  const ClassTab({super.key});

  @override
  ConsumerState<ClassTab> createState() => _ClassTabState();
}

class _ClassTabState extends ConsumerState<ClassTab> {
  final _search = TextEditingController();
  String _query = '';

  @override
  void dispose() {
    _search.dispose();
    super.dispose();
  }

  @override
  Widget build(BuildContext context) {
    final l = AppLocalizations.of(context);
    final insights = ref.watch(todayInsightsProvider);
    final students = ref.watch(teacherStudentsProvider).value ?? const [];
    final sections = insights.value?.sections ?? const <SectionToday>[];
    final status = watchMirror(ref, rosterFeeds, hasRows: sections.isNotEmpty);

    final gate = mirrorState(
      context,
      ref,
      status,
      loading: const RosterSkeleton(rows: 4),
    );
    final List<Widget> body;
    if (gate != null) {
      body = [gate];
    } else {
      body = switch (insights) {
        AsyncData(:final value) when value.sections.isEmpty => [
          StatePanel(
            state: ScreenState.empty,
            title: l.teacherNoSectionsTitle,
            message: l.teacherNoSectionsBody,
          ),
        ],
        AsyncData() => [
          TeacherOfflineBanner(status: status),
          _SearchField(
            controller: _search,
            onChanged: (q) => setState(() => _query = q.trim()),
          ),
          if (_query.isNotEmpty)
            ..._results(context, l, students, sections)
          else ...[
            AisSectionHeader(title: l.teacherSectionsTitle),
            AisListGroup(
              children: [
                for (final s in sections)
                  AisListRow(
                    key: Key('class-section-${s.section.id}'),
                    leading: SectionMark(section: s.section),
                    title: s.section.label,
                    subtitle: [
                      if (s.section.isClassTeacher) l.teacherClassTeacher,
                      l.teacherStudents(s.size),
                      if (s.section.section.room != null)
                        l.teacherRoom(s.section.section.room!),
                    ].join(' · '),
                    trailing: RegisterPill(today: s),
                    onTap: () => context.push(sectionPath(s.section.id)),
                  ),
              ],
            ),
          ],
        ],
        AsyncError() => [
          StatePanel(
            state: ScreenState.error,
            title: l.teacherErrorTitle,
            message: l.teacherErrorBody,
            action: l.retry,
            onAction: () => ref.invalidate(todayInsightsProvider),
          ),
        ],
        _ => [const RosterSkeleton(rows: 4)],
      };
    }

    return AisTabPage(
      header: AisPageHeader(
        title: l.teacherClassTitle,
        subtitle: l.teacherClassSubtitle,
      ),
      body: ListView(
        key: const Key('class-scroll'),
        padding: EdgeInsets.zero,
        children: [
          AisContent(
            child: Padding(
              padding: const EdgeInsets.only(bottom: AisSpace.section),
              // Messages first: parents, pupils and colleagues, whatever the
              // register is doing.
              child: AisStack(children: [const MessagesEntry(), ...body]),
            ),
          ),
        ],
      ),
    );
  }

  List<Widget> _results(
    BuildContext context,
    AppLocalizations l,
    List<LocalStudent> students,
    List<SectionToday> sections,
  ) {
    final q = _query.toLowerCase();
    final labels = {for (final s in sections) s.section.id: s.section.label};
    final found = students
        .where(
          (s) =>
              s.fullName.toLowerCase().contains(q) ||
              s.admissionNo.toLowerCase().contains(q),
        )
        .take(50)
        .toList();
    if (found.isEmpty) {
      return [
        StatePanel(
          state: ScreenState.empty,
          title: l.teacherSearchEmpty(_query),
          illustration: AisIllustrationKind.search,
          compact: true,
        ),
      ];
    }
    return [
      AisListGroup(
        children: [
          for (final s in found)
            AisListRow(
              key: Key('found-${s.id}'),
              leading: AisAvatar(name: s.fullName),
              title: s.fullName,
              subtitle: [?labels[s.sectionId], s.admissionNo].join(' · '),
              onTap: () => context.push(studentPath(s.id)),
            ),
        ],
      ),
    ];
  }
}

class _SearchField extends StatelessWidget {
  const _SearchField({required this.controller, required this.onChanged});

  final TextEditingController controller;
  final ValueChanged<String> onChanged;

  @override
  Widget build(BuildContext context) {
    final l = AppLocalizations.of(context);
    return TextField(
      key: const Key('student-search'),
      controller: controller,
      onChanged: onChanged,
      textInputAction: TextInputAction.search,
      decoration: InputDecoration(
        hintText: l.teacherSearchHint,
        prefixIcon: const Icon(Icons.search_rounded),
      ),
    );
  }
}

/// One section: who is in it and how its attendance is going, child by
/// child. Pushed from the Class tab.
class SectionScreen extends ConsumerWidget {
  const SectionScreen({super.key, required this.sectionId});

  final String sectionId;

  @override
  Widget build(BuildContext context, WidgetRef ref) {
    final l = AppLocalizations.of(context);
    final sections = ref.watch(teacherSectionsProvider);
    final section = sections.value?.where((s) => s.id == sectionId).firstOrNull;
    final roster = ref.watch(rosterProvider(sectionId));
    final marks = ref.watch(recentMarksProvider);
    final today = ref.watch(teacherTodayProvider);
    final status = watchMirror(ref, rosterFeeds, hasRows: section != null);

    final gate = mirrorState(
      context,
      ref,
      status,
      loading: const RosterSkeleton(),
    );
    final List<Widget> body;
    if (gate != null) {
      body = [gate];
    } else if (sections.isLoading || roster.isLoading || marks.isLoading) {
      body = [
        const Shimmer(
          child: Row(
            children: [
              Expanded(child: SkeletonStatTile()),
              SizedBox(width: AisSpace.base),
              Expanded(child: SkeletonStatTile()),
            ],
          ),
        ),
        const RosterSkeleton(),
      ];
    } else if (section == null) {
      body = [
        StatePanel(
          state: ScreenState.empty,
          title: l.teacherSectionGoneTitle,
          message: l.teacherGoneBody,
        ),
      ];
    } else if (roster.hasError || marks.hasError) {
      body = [
        StatePanel(
          state: ScreenState.error,
          title: l.teacherErrorTitle,
          message: l.teacherErrorBody,
          action: l.retry,
          onAction: () {
            ref.invalidate(rosterProvider(sectionId));
            ref.invalidate(recentMarksProvider);
          },
        ),
      ];
    } else {
      final students = roster.value!;
      body = [
        TeacherOfflineBanner(status: status),
        if (students.isEmpty)
          StatePanel(
            state: ScreenState.empty,
            title: l.teacherEmptySectionTitle(section.label),
            message: l.teacherEmptySectionBody,
          )
        else ...[
          _SectionStats(
            section: section,
            students: students,
            marks: marks.value!,
            today: today,
          ),
          AisSectionHeader(title: l.teacherRosterTitle),
          _RosterList(students: students, marks: marks.value!),
        ],
      ];
    }

    return Scaffold(
      appBar: AisAppBar(
        title: section?.label ?? l.teacherClassTitle,
        subtitle: section == null
            ? null
            : [
                if (section.isClassTeacher) l.teacherClassTeacher,
                if (section.section.room != null)
                  l.teacherRoom(section.section.room!),
              ].join(' · '),
      ),
      body: ListView(
        padding: const EdgeInsets.only(top: AisSpace.tight),
        children: [
          AisContent(
            child: Padding(
              padding: const EdgeInsets.only(bottom: AisSpace.section),
              child: AisStack(children: body),
            ),
          ),
        ],
      ),
    );
  }
}

/// This week against last week, and the size of the room.
class _SectionStats extends StatelessWidget {
  const _SectionStats({
    required this.section,
    required this.students,
    required this.marks,
    required this.today,
  });

  final TeacherSection section;
  final List<LocalStudent> students;
  final List<LocalAttendanceMark> marks;
  final String today;

  @override
  Widget build(BuildContext context) {
    final l = AppLocalizations.of(context);
    final ids = {for (final s in students) s.id};
    final mine = dayMarks(marks).where((m) => ids.contains(m.studentId));
    final day = parseDay(today);
    final monday = day.subtract(Duration(days: day.weekday - 1));
    final lastMonday = monday.subtract(const Duration(days: 7));
    String d(DateTime x) => dayOf(x);
    final thisWeek = attendedShare(
      mine.where((m) => m.attendanceDate.compareTo(d(monday)) >= 0),
    );
    final lastWeek = attendedShare(
      mine.where(
        (m) =>
            m.attendanceDate.compareTo(d(lastMonday)) >= 0 &&
            m.attendanceDate.compareTo(d(monday)) < 0,
      ),
    );
    final delta = thisWeek == null || lastWeek == null
        ? null
        : percentOf(thisWeek) - percentOf(lastWeek);
    final capacity = section.section.capacity;
    return Row(
      crossAxisAlignment: CrossAxisAlignment.start,
      children: [
        Expanded(
          child: StatTile(
            key: const Key('stat-students'),
            label: l.teacherRosterTitle,
            value: '${students.length}',
            count: students.length,
            note: capacity == null
                ? l.teacherEnrolled
                : l.teacherCapacity(capacity),
          ),
        ),
        const SizedBox(width: AisSpace.base),
        Expanded(
          child: StatTile(
            key: const Key('stat-week'),
            label: l.teacherThisWeek,
            value: thisWeek == null ? '—' : '${percentOf(thisWeek)}%',
            note: lastWeek == null
                ? l.teacherNoMarksLastWeek
                : l.teacherLastWeek(percentOf(lastWeek)),
            delta: delta == null || delta == 0
                ? null
                : DeltaChip(
                    label: '${delta.abs()}%',
                    direction: delta.sign,
                    good: delta > 0,
                  ),
          ),
        ),
      ],
    );
  }
}

class _RosterList extends StatelessWidget {
  const _RosterList({required this.students, required this.marks});

  final List<LocalStudent> students;
  final List<LocalAttendanceMark> marks;

  @override
  Widget build(BuildContext context) {
    final l = AppLocalizations.of(context);
    final byStudent = <String, List<LocalAttendanceMark>>{};
    for (final m in dayMarks(marks)) {
      (byStudent[m.studentId] ??= []).add(m);
    }
    return AisListGroup(
      children: [
        for (final s in students)
          () {
            final mine = byStudent[s.id] ?? const <LocalAttendanceMark>[];
            final share = attendedShare(mine);
            final pct = share == null ? null : percentOf(share);
            return AisListRow(
              key: Key('roster-${s.id}'),
              leading: AisAvatar(name: s.fullName),
              title: s.fullName,
              subtitle: s.admissionNo,
              trailingText: pct == null ? null : '$pct%',
              trailingTone: pct == null
                  ? null
                  : pct < 75
                  ? AisTone.alert
                  : pct < 90
                  ? AisTone.attention
                  : AisTone.positive,
              semanticLabel: pct == null
                  ? '${s.fullName}, ${l.teacherNoMarksYet}'
                  : '${s.fullName}, ${l.teacherAttendedShare(pct, historyDays ~/ 7)}',
              onTap: () => context.push(studentPath(s.id)),
            );
          }(),
      ],
    );
  }
}
