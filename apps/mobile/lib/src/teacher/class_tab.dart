import 'package:flutter/material.dart';
import 'package:flutter_riverpod/flutter_riverpod.dart';
import 'package:go_router/go_router.dart';

import '../chat/chat_classes.dart';
import '../chat/chat_entry.dart';
import '../chat/chat_failure.dart';
import '../chat/class_groups.dart';
import '../home/school_drawer.dart';
import 'package:campus_os_mobile_core/l10n/app_localizations.dart';
import 'package:campus_os_mobile_core/sync/local_database.dart';
import 'package:campus_os_mobile_core/theme/cos_tokens.dart';
import 'package:campus_os_mobile_core/ui/kit.dart';
import 'teacher_data.dart';
import 'teacher_routes.dart';
import 'teacher_widgets.dart';
import 'today_tab.dart';

/// The Class tab: the way into Messages, the teacher's sections, each with
/// today's register, and a search across every child they teach. Rows open a section's roster and a
/// child's profile - all from the phone, so it reads without a signal.
///
/// Its title sits in a pinned top bar with the side panel's button, and a
/// line under the bar says how the day's registers stand (S4-MOB-37).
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
    // The class groups need the network; the cards do not (S4-MOB-35).
    final classes = ref.watch(myClassesProvider);
    final groupFailure = classes.hasError
        ? ChatFailure.of(classes.error!)
        : null;
    final groupsHidden =
        !mayOpenGroups(ref) || groupFailure?.kind == ChatFailureKind.forbidden;

    final gate = mirrorState(
      context,
      ref,
      status,
      loading: const RosterSkeleton(rows: 4),
    );
    // No two of this teacher's sections wear the same colour (S4-MOB-37).
    // Worked out from the phone's own sections, so a card is the colour it
    // will stay before the class groups have loaded.
    final hues = ClassHue.assign([for (final s in sections) s.section.id]);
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
            CosSectionHeader(title: l.teacherSectionsTitle),
            if (!groupsHidden && groupFailure != null)
              _GroupsNotice(
                offline: groupFailure.kind == ChatFailureKind.offline,
                onRetry: () => ref.invalidate(myClassesProvider),
              ),
            for (var i = 0; i < sections.length; i++)
              Appear(
                index: i,
                child: _SectionHero(
                  key: Key('class-section-${sections[i].section.id}'),
                  today: sections[i],
                  hue:
                      hues[sections[i].section.id] ??
                      ClassHue.of(sections[i].section.id),
                  mine: classes.value
                      ?.where((c) => c.sectionId == sections[i].section.id)
                      .firstOrNull,
                  hidden: groupsHidden,
                  // Loaded and this section is not among them: nothing to open.
                  unknown:
                      classes.value != null &&
                      !classes.value!.any(
                        (c) => c.sectionId == sections[i].section.id,
                      ),
                  ready: classes.hasValue && groupFailure == null,
                ),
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

    return CosTabPage(
      header: CosPageHeader(
        bar: true,
        title: l.teacherClassTitle,
        leading: const DrawerMenuButton(),
      ),
      body: ListView(
        key: const Key('class-scroll'),
        padding: EdgeInsets.zero,
        children: [
          CosContent(
            child: Padding(
              padding: const EdgeInsets.only(
                top: CosSpace.base,
                bottom: CosSpace.section,
              ),
              // Messages first: parents, pupils and colleagues, whatever the
              // register is doing.
              child: CosStack(
                children: [
                  if (gate == null && sections.isNotEmpty)
                    _DayLine(sections: sections),
                  const MessagesEntry(),
                  ...body,
                ],
              ),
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
          illustration: CosIllustrationKind.search,
          compact: true,
        ),
      ];
    }
    return [
      CosListGroup(
        children: [
          for (final s in found)
            CosListRow(
              key: Key('found-${s.id}'),
              leading: CosAvatar(name: s.fullName),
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
              SizedBox(width: CosSpace.base),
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
          CosSectionHeader(title: l.teacherRosterTitle),
          _RosterList(students: students, marks: marks.value!),
        ],
      ];
    }

    return Scaffold(
      appBar: CosAppBar(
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
        padding: const EdgeInsets.only(top: CosSpace.tight),
        children: [
          CosContent(
            child: Padding(
              padding: const EdgeInsets.only(bottom: CosSpace.section),
              child: CosStack(children: body),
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
        const SizedBox(width: CosSpace.base),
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
    return CosListGroup(
      children: [
        for (final s in students)
          () {
            final mine = byStudent[s.id] ?? const <LocalAttendanceMark>[];
            final share = attendedShare(mine);
            final pct = share == null ? null : percentOf(share);
            return CosListRow(
              key: Key('roster-${s.id}'),
              leading: CosAvatar(name: s.fullName),
              title: s.fullName,
              subtitle: s.admissionNo,
              trailingText: pct == null ? null : '$pct%',
              trailingTone: pct == null
                  ? null
                  : pct < 75
                  ? CosTone.alert
                  : pct < 90
                  ? CosTone.attention
                  : CosTone.positive,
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

/// The line under the bar: the time of day and how the registers stand.
/// "Good morning - 2 registers still to take", and once they are all in,
/// "All registers taken. Gold star!".
class _DayLine extends ConsumerWidget {
  const _DayLine({required this.sections});

  final List<SectionToday> sections;

  @override
  Widget build(BuildContext context, WidgetRef ref) {
    final l = AppLocalizations.of(context);
    final t = context.tokens;
    final hour = ref.watch(teacherHourProvider);
    final hello = hour < 12
        ? l.greetingMorning
        : hour < 17
        ? l.greetingAfternoon
        : l.greetingEvening;
    final withPupils = sections.where((s) => s.size > 0);
    final toTake = withPupils.where((s) => !s.taken).length;
    final done = withPupils.isNotEmpty && toTake == 0;
    final text = done
        ? l.classLineAllTaken
        : toTake == 0
        ? hello
        : l.classLineToTake(hello, toTake);
    return Row(
      key: const Key('class-day-line'),
      children: [
        Icon(
          done
              ? Icons.star_rounded
              : hour < 17
              ? Icons.wb_sunny_rounded
              : Icons.nights_stay_rounded,
          size: 18,
          color: t.tintAmberInk,
        ),
        const SizedBox(width: CosSpace.tight),
        Expanded(
          child: Text(
            text,
            style: context.style(CosMobileType.label, t.colorTextSecondary),
          ),
        ),
      ],
    );
  }
}

/// Today's share of marked children who are in the room, or null when
/// nobody is marked yet.
double? inRoomShare(SectionToday s) {
  var marked = 0, attended = 0;
  for (final line in s.view.lines) {
    final r = line.recorded;
    if (r == null) continue;
    marked++;
    if (r.attended) attended++;
  }
  return marked == 0 ? null : attended / marked;
}

/// Why the class groups cannot be opened from here, with a way to try again.
class _GroupsNotice extends StatelessWidget {
  const _GroupsNotice({required this.offline, required this.onRetry});

  final bool offline;
  final VoidCallback onRetry;

  @override
  Widget build(BuildContext context) {
    final l = AppLocalizations.of(context);
    return Padding(
      padding: const EdgeInsets.only(bottom: CosSpace.tight),
      child: CosStack(
        gap: CosSpace.tight,
        children: [
          InlineNotice(
            message: offline ? l.classGroupsOffline : l.classGroupsError,
            offline: offline,
          ),
          Align(
            alignment: AlignmentDirectional.centerStart,
            child: CosButton(
              key: const Key('class-groups-retry'),
              label: l.retry,
              variant: CosButtonVariant.tonal,
              size: CosButtonSize.small,
              onPressed: onRetry,
            ),
          ),
        ],
      ),
    );
  }
}

/// One section as a hero card (S4-MOB-35): the section large on its own
/// gradient, today's register as a ring, and the two class groups a tap away.
class _SectionHero extends ConsumerWidget {
  const _SectionHero({
    super.key,
    required this.today,
    required this.hue,
    required this.mine,
    required this.hidden,
    required this.unknown,
    required this.ready,
  });

  final SectionToday today;

  /// The class's colour: its Parents group's, and this card's.
  final ClassHue hue;
  final MyClass? mine;

  /// Chat may not be opened by this person: no buttons at all.
  final bool hidden;

  /// The groups loaded and this section is not in them.
  final bool unknown;

  /// The groups loaded: the buttons can be pressed.
  final bool ready;

  @override
  Widget build(BuildContext context, WidgetRef ref) {
    final l = AppLocalizations.of(context);
    final sec = today.section;
    final opening = ref.watch(openingGroupProvider);
    final cls = sec.className ?? '';
    final digits = RegExp(r'\d+').firstMatch(cls)?.group(0);
    final title =
        (mine == null ? null : classMonogram(mine!.sectionName)) ??
        (cls.isEmpty
            ? sec.section.name
            : '${digits ?? initialsOf(cls)}-${sec.section.name}');
    final share = inRoomShare(today);
    final caption = today.size == 0
        ? ''
        : today.marked == 0
        ? l.classRingNotTaken
        : today.taken
        ? (today.view.waiting > 0 ? l.teacherPillWaiting : l.classRingInRoom)
        : l.teacherPillPartial(today.marked, today.size);
    final subjects = mine?.subjects ?? const <String>[];
    final subtitle = [
      if (subjects.isNotEmpty) subjects.join(', '),
      if (sec.section.room != null) l.teacherRoom(sec.section.room!),
    ].join(' · ');
    final chips = [
      if (sec.isClassTeacher) l.teacherClassTeacher,
      l.teacherStudents(today.size),
    ];

    Widget button(String audience, String label, IconData icon) {
      final g = mine?.group(audience);
      final key = groupKey(sec.id, audience);
      final groupHue = audienceHue(hue, audience);
      // A Builder, so the paper plane leaves from the button itself.
      return Builder(
        builder: (at) => ClassGroupButton(
          key: Key('message-$audience-${sec.id}'),
          hue: hue,
          accent: groupHue,
          label: label,
          icon: icon,
          unread: g?.unreadCount ?? 0,
          busy: opening == key,
          onPressed: ready && mine != null && opening == null
              ? () => openClassGroup(
                  context,
                  ref,
                  sectionId: sec.id,
                  audience: audience,
                  channelId: g?.channelId,
                  from: at,
                  hue: groupHue,
                )
              : null,
        ),
      );
    }

    final showButtons = !hidden && !unknown;
    return Padding(
      padding: const EdgeInsets.only(bottom: CosSpace.base),
      child: ClassHeroCard(
        hue: hue,
        doodle: ClassDoodle.forSubject(subjects.firstOrNull),
        title: title,
        eyebrow: sec.className,
        subtitle: subtitle,
        chips: chips,
        ring: today.size == 0
            ? null
            : ClassRing(value: share, caption: caption),
        semanticLabel: l.classCardSemantic(sec.label, chips.join(', ')),
        onTap: () => context.push(sectionPath(sec.id)),
        actions: showButtons
            ? Row(
                children: [
                  Expanded(
                    child: button(
                      'parents',
                      l.classMessageParents,
                      Icons.family_restroom_rounded,
                    ),
                  ),
                  const SizedBox(width: CosSpace.tight),
                  Expanded(
                    child: button(
                      'pupils',
                      l.classMessagePupils,
                      Icons.school_rounded,
                    ),
                  ),
                ],
              )
            : null,
      ),
    );
  }
}
