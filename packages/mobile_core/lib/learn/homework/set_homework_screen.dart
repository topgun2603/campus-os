import 'package:clock/clock.dart';
import 'package:flutter/material.dart';
import 'package:flutter_riverpod/flutter_riverpod.dart';

import '../../l10n/app_localizations.dart';
import '../../sync/local_database.dart';
import '../../sync/local_reads.dart';
import '../../sync/outbox_providers.dart';
import '../../sync/sync_providers.dart';
import '../../theme/ais_tokens.dart';
import '../../ui/kit.dart';
import '../learn_outbox.dart';
import '../learn_parts.dart';
import '../library/library_providers.dart';
import '../preview.dart';
import 'homework_models.dart';

/// A section a teacher can set homework for, named the way a school says
/// it: "Grade 8 · A".
typedef SectionChoice = ({String id, String name});

/// The sections on this phone, from the local mirror the sync keeps
/// (S3-MOB-02): what the teacher's grants reach, offline too.
final _classesProvider = StreamProvider.autoDispose((ref) {
  final db = ref.watch(localDatabaseProvider);
  return db == null
      ? const Stream<List<LocalClass>>.empty()
      : db.watchClasses();
});

final _sectionsProvider = StreamProvider.autoDispose((ref) {
  final db = ref.watch(localDatabaseProvider);
  return db == null
      ? const Stream<List<LocalSection>>.empty()
      : db.watchSections();
});

final homeworkSectionsProvider =
    Provider.autoDispose<AsyncValue<List<SectionChoice>>>((ref) {
      final classes = ref.watch(_classesProvider);
      final sections = ref.watch(_sectionsProvider);
      if (classes.value == null || sections.value == null) {
        return const AsyncLoading();
      }
      final names = {for (final c in classes.value!) c.id: c.name};
      final order = {
        for (var i = 0; i < classes.value!.length; i++) classes.value![i].id: i,
      };
      final rows =
          [
            for (final s in sections.value!)
              if (names.containsKey(s.classId))
                (
                  id: s.id,
                  name: '${names[s.classId]} · ${s.name}',
                  at: order[s.classId]!,
                ),
          ]..sort((a, b) {
            final byClass = a.at.compareTo(b.at);
            return byClass != 0 ? byClass : a.name.compareTo(b.name);
          });
      return AsyncData([for (final r in rows) (id: r.id, name: r.name)]);
    });

/// Setting homework: what, for whom, by when, how it is handed in. Queued
/// through the outbox, so it can be set on a bus with no signal and goes
/// when there is one.
class SetHomeworkScreen extends ConsumerStatefulWidget {
  const SetHomeworkScreen({super.key});

  @override
  ConsumerState<SetHomeworkScreen> createState() => _SetHomeworkScreenState();
}

class _SetHomeworkScreenState extends ConsumerState<SetHomeworkScreen> {
  final _title = TextEditingController();
  final _instructions = TextEditingController();
  final _subject = TextEditingController();
  HomeworkKind _kind = HomeworkKind.homework;
  final _sections = <String>{};
  late DateTime _due = _defaultDue();
  int? _maxMarks = 10;
  final _accepts = {SubmissionFormat.text, SubmissionFormat.photo};
  bool _tried = false;
  bool _busy = false;

  /// Tomorrow at eight in the evening: when most homework is due.
  static DateTime _defaultDue() {
    final now = clock.now();
    return DateTime(now.year, now.month, now.day + 1, 20);
  }

  @override
  void dispose() {
    _title.dispose();
    _instructions.dispose();
    _subject.dispose();
    super.dispose();
  }

  bool get _valid =>
      _title.text.trim().isNotEmpty &&
      _subject.text.trim().isNotEmpty &&
      _sections.isNotEmpty &&
      _accepts.isNotEmpty;

  Future<void> _pickDue() async {
    final now = clock.now();
    final day = await showDatePicker(
      context: context,
      initialDate: _due,
      firstDate: DateTime(now.year, now.month, now.day),
      lastDate: DateTime(now.year + 1, now.month, now.day),
    );
    if (day == null || !mounted) return;
    final time = await showTimePicker(
      context: context,
      initialTime: TimeOfDay.fromDateTime(_due),
    );
    if (!mounted) return;
    setState(() {
      _due = DateTime(
        day.year,
        day.month,
        day.day,
        time?.hour ?? _due.hour,
        time?.minute ?? _due.minute,
      );
    });
  }

  String? _subjectIdFor(String name) {
    final subjects = ref.read(librarySubjectsProvider).value ?? const [];
    final ids = subjects.where((s) => s.name == name).expand((s) => s.ids);
    final unique = ids.toSet();
    return unique.length == 1 ? unique.first : null;
  }

  Future<void> _submit(List<SectionChoice> sections) async {
    setState(() => _tried = true);
    if (!_valid) return;
    final outbox = ref.read(outboxProvider);
    if (outbox == null) return;
    setState(() => _busy = true);
    await outbox.setHomework(
      NewHomework(
        title: _title.text.trim(),
        kind: _kind,
        subjectName: _subject.text.trim(),
        // Two campuses' "Maths" are one chip with two ids; the server wants
        // the one on the sections' campus, so send an id only when it is
        // unambiguous.
        subjectId: _subjectIdFor(_subject.text.trim()),
        sectionIds: _sections.toList(),
        dueAt: _due,
        instructions: _instructions.text.trim(),
        maxMarks: _maxMarks,
        accepts: _accepts,
      ),
    );
    if (!mounted) return;
    final names = [
      for (final s in sections)
        if (_sections.contains(s.id)) s.name,
    ].join(', ');
    final l = AppLocalizations.of(context);
    showAisToast(context, l.learnSetDone(names), icon: Icons.check_rounded);
    Navigator.of(context).maybePop();
  }

  @override
  Widget build(BuildContext context) {
    final l = AppLocalizations.of(context);
    final t = context.tokens;
    final sections = ref.watch(homeworkSectionsProvider);
    final subjects = ref.watch(librarySubjectsProvider).value ?? const [];
    final offline = watchOffline(ref);

    InputDecoration field(String label, {String? hint, String? error}) =>
        InputDecoration(
          labelText: label,
          hintText: hint,
          errorText: error,
          border: OutlineInputBorder(
            borderRadius: BorderRadius.circular(AisMobileRadius.control),
          ),
        );

    final sectionList = sections.value ?? const <SectionChoice>[];
    return Scaffold(
      appBar: AisAppBar(title: l.learnHwSetNew),
      body: SafeArea(
        top: false,
        child: ListView(
          padding: EdgeInsets.zero,
          children: [
            AisContent(
              child: Padding(
                padding: const EdgeInsets.only(
                  top: AisSpace.tight,
                  bottom: AisSpace.section,
                ),
                child: AisStack(
                  children: [
                    if (ref.watch(learnPreviewProvider))
                      PreviewBanner(message: l.learnHwTeacherPreview),
                    if (offline)
                      InlineNotice(message: l.learnSetOffline, offline: true),
                    Wrap(
                      spacing: AisSpace.tight,
                      children: [
                        for (final k in HomeworkKind.values)
                          AisChoiceChip(
                            key: Key('kind-${k.name}'),
                            label: k == HomeworkKind.homework
                                ? l.learnHwHomework
                                : l.learnHwAssignment,
                            selected: _kind == k,
                            onTap: () => setState(() => _kind = k),
                          ),
                      ],
                    ),
                    TextField(
                      key: const Key('set-title'),
                      controller: _title,
                      onChanged: (_) => setState(() {}),
                      textCapitalization: TextCapitalization.sentences,
                      decoration: field(
                        l.learnSetTitle,
                        hint: l.learnSetTitleHint,
                        error: _tried && _title.text.trim().isEmpty
                            ? l.learnSetRequired
                            : null,
                      ),
                    ),
                    TextField(
                      key: const Key('set-subject'),
                      controller: _subject,
                      onChanged: (_) => setState(() {}),
                      textCapitalization: TextCapitalization.words,
                      decoration: field(
                        l.learnSetSubject,
                        error: _tried && _subject.text.trim().isEmpty
                            ? l.learnSetRequired
                            : null,
                      ),
                    ),
                    if (subjects.isNotEmpty)
                      Wrap(
                        spacing: AisSpace.tight,
                        children: [
                          for (final s in subjects.take(8))
                            AisChoiceChip(
                              label: s.name,
                              selected: _subject.text.trim() == s.name,
                              onTap: () =>
                                  setState(() => _subject.text = s.name),
                            ),
                        ],
                      ),
                    AisSectionHeader(title: l.learnSetFor),
                    if (sections.isLoading && sectionList.isEmpty)
                      const Shimmer(child: SkeletonListRow())
                    else if (sectionList.isEmpty)
                      StatePanel(
                        state: ScreenState.empty,
                        compact: true,
                        title: l.learnSetNoSections,
                      )
                    else
                      Wrap(
                        spacing: AisSpace.tight,
                        children: [
                          for (final s in sectionList)
                            AisChoiceChip(
                              key: Key('section-${s.id}'),
                              label: s.name,
                              selected: _sections.contains(s.id),
                              onTap: () => setState(() {
                                if (!_sections.remove(s.id)) {
                                  _sections.add(s.id);
                                }
                              }),
                            ),
                        ],
                      ),
                    if (_tried && _sections.isEmpty)
                      Text(
                        l.learnSetPickSection,
                        style: context.style(
                          AisMobileType.caption,
                          AisTone.alert.ink(t),
                        ),
                      ),
                    AisListRow(
                      key: const Key('set-due'),
                      boxed: true,
                      leading: Icon(
                        Icons.event_rounded,
                        color: t.colorTextSecondary,
                      ),
                      title: l.learnSetDue,
                      subtitle:
                          '${dayOf(context, _due)}, ${timeOf(context, _due)}',
                      onTap: _pickDue,
                    ),
                    AisSectionHeader(title: l.learnSetMarks),
                    Wrap(
                      spacing: AisSpace.tight,
                      children: [
                        for (final m in const [5, 10, 20, 25, 50])
                          AisChoiceChip(
                            label: '$m',
                            selected: _maxMarks == m,
                            onTap: () => setState(() => _maxMarks = m),
                          ),
                        AisChoiceChip(
                          label: l.learnSetNoMarks,
                          selected: _maxMarks == null,
                          onTap: () => setState(() => _maxMarks = null),
                        ),
                      ],
                    ),
                    AisSectionHeader(title: l.learnSetHandIn),
                    Wrap(
                      spacing: AisSpace.tight,
                      children: [
                        for (final f in SubmissionFormat.values)
                          AisChoiceChip(
                            label: switch (f) {
                              SubmissionFormat.text => l.learnSetFormatText,
                              SubmissionFormat.photo => l.learnSetFormatPhoto,
                              SubmissionFormat.file => l.learnSetFormatFile,
                            },
                            selected: _accepts.contains(f),
                            onTap: () => setState(() {
                              if (!_accepts.remove(f)) _accepts.add(f);
                            }),
                          ),
                      ],
                    ),
                    TextField(
                      key: const Key('set-instructions'),
                      controller: _instructions,
                      minLines: 3,
                      maxLines: 8,
                      textCapitalization: TextCapitalization.sentences,
                      decoration: field(
                        l.learnSetInstructions,
                        hint: l.learnSetInstructionsHint,
                      ),
                    ),
                    AisButton(
                      key: const Key('set-submit'),
                      label: l.learnHwSetNew,
                      icon: Icons.send_rounded,
                      size: AisButtonSize.large,
                      expand: true,
                      busy: _busy,
                      onPressed: _busy ? null : () => _submit(sectionList),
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
}
