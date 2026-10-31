import 'dart:async';

import 'package:clock/clock.dart';
import 'package:drift/drift.dart';
import 'package:flutter_riverpod/flutter_riverpod.dart';

import 'package:ai_school_mobile_core/sync/local_database.dart';
import 'package:ai_school_mobile_core/sync/outbox_handlers.dart';
import 'package:ai_school_mobile_core/sync/outbox_providers.dart';
import 'package:ai_school_mobile_core/sync/sync_providers.dart';
import 'teacher_data.dart';

/// What the teacher has changed on screen and not yet submitted.
class DraftMark {
  const DraftMark({this.state, this.note, this.clearNote = false});

  /// Null: the state was not touched, only the remark.
  final MarkState? state;

  /// Null: the remark was not touched.
  final String? note;

  /// The teacher asked for the remark on file to be removed. Typing a new
  /// remark after asking withdraws the ask.
  final bool clearNote;

  DraftMark copyWith({MarkState? state, String? note}) => DraftMark(
    state: state ?? this.state,
    note: note ?? this.note,
    clearNote: note == null && clearNote,
  );
}

/// The register as the teacher is about to submit it: unsaved changes over
/// what is recorded, and present for everybody nobody has marked.
class RegisterDraft {
  const RegisterDraft({this.changes = const {}, this.submitted});

  final Map<String, DraftMark> changes;

  /// The last submit from this screen: what it queued, for the
  /// confirmation. Cleared by the next change.
  final SubmittedRegister? submitted;

  bool get dirty => changes.isNotEmpty;
}

class SubmittedRegister {
  const SubmittedRegister({
    required this.present,
    required this.absent,
    required this.late,
    required this.sent,
  });

  final int present;
  final int absent;
  final int late;

  /// How many marks went to the outbox (changes only - an unchanged child is
  /// not sent again).
  final int sent;
}

/// The state a line shows: the teacher's change, else what is recorded, else
/// present - the register's default, so a teacher taps only the children who
/// are not in the room.
MarkState effectiveState(RegisterLine line, DraftMark? draft) =>
    draft?.state ?? line.recorded ?? MarkState.present;

/// The remark a line shows.
String? effectiveNote(RegisterLine line, DraftMark? draft) {
  if (draft?.clearNote ?? false) return null;
  final n = draft?.note ?? line.recordedNote;
  return n == null || n.trim().isEmpty ? null : n.trim();
}

/// One register's draft. A draft is half a minute's work, and what is
/// submitted is in the outbox, which survives anything. The taps in between
/// are kept in the phone's database too (S3-MOB-24), so a call, a low-memory
/// kill or a flat battery in the middle of a register costs nothing: the
/// register opens again with the taps still on it, until it is submitted or
/// the teacher undoes them.
final registerDraftProvider = NotifierProvider.autoDispose
    .family<RegisterDraftController, RegisterDraft, RegisterKey>(
      RegisterDraftController.new,
    );

class RegisterDraftController extends Notifier<RegisterDraft> {
  RegisterDraftController(this.key);

  final RegisterKey key;

  /// Writes to the database in the order they were asked for.
  Future<void> _saving = Future.value();

  /// Drafts older than this are somebody else's old morning.
  static const keepFor = Duration(days: 14);

  @override
  RegisterDraft build() {
    final db = ref.read(localDatabaseProvider);
    if (db != null) unawaited(_restore(db));
    return const RegisterDraft();
  }

  String get _period => key.periodId ?? '';

  /// Puts back what was on the register when the app last stopped. A tap
  /// made since this controller was built (the database answered after the
  /// first touch) wins over the stored one for the same child.
  Future<void> _restore(LocalDatabase db) async {
    try {
      await (db.delete(db.registerDrafts)..where(
            (r) =>
                r.updatedAt.isSmallerThanValue(clock.now().subtract(keepFor)),
          ))
          .go();
      final rows =
          await (db.select(db.registerDrafts)..where(
                (r) =>
                    r.sectionId.equals(key.sectionId) &
                    r.date.equals(key.date) &
                    r.periodId.equals(_period),
              ))
              .get();
      if (rows.isEmpty || !ref.mounted) return;
      final stored = {
        for (final r in rows)
          r.studentId: DraftMark(
            state: MarkState.parse(r.state),
            note: r.note,
            clearNote: r.clearNote,
          ),
      };
      state = RegisterDraft(
        changes: {...stored, ...state.changes},
        submitted: state.submitted,
      );
    } on Object {
      // A draft that cannot be read is a draft the teacher taps again.
    }
  }

  /// Makes the stored draft equal [changes]: one transaction, queued behind
  /// the one before it, and never throws at a tap.
  void _persist(Map<String, DraftMark> changes) {
    final db = ref.read(localDatabaseProvider);
    if (db == null) return;
    final now = clock.now();
    _saving = _saving.then((_) async {
      try {
        await db.transaction(() async {
          await (db.delete(db.registerDrafts)..where(
                (r) =>
                    r.sectionId.equals(key.sectionId) &
                    r.date.equals(key.date) &
                    r.periodId.equals(_period),
              ))
              .go();
          for (final e in changes.entries) {
            await db
                .into(db.registerDrafts)
                .insert(
                  RegisterDraftsCompanion.insert(
                    sectionId: key.sectionId,
                    date: key.date,
                    periodId: Value(_period),
                    studentId: e.key,
                    state: Value(e.value.state?.name),
                    note: Value(e.value.note),
                    clearNote: Value(e.value.clearNote),
                    updatedAt: now,
                  ),
                );
          }
        });
      } on Object {
        // The taps are still on screen; only their keeping failed.
      }
    });
  }

  void _set(Map<String, DraftMark> changes) {
    state = RegisterDraft(changes: changes);
    _persist(changes);
  }

  void _change(String studentId, DraftMark Function(DraftMark) f) {
    final next = {...state.changes};
    next[studentId] = f(next[studentId] ?? const DraftMark());
    _set(next);
  }

  /// Sets one child's state.
  void mark(String studentId, MarkState to) =>
      _change(studentId, (d) => d.copyWith(state: to));

  /// Present to absent and back - the one tap a register is made of. Late
  /// goes to present, so a second tap always undoes.
  void toggle(RegisterLine line) {
    final now = effectiveState(line, state.changes[line.student.id]);
    mark(
      line.student.id,
      now == MarkState.present ? MarkState.absent : MarkState.present,
    );
  }

  /// A remark beside one child's mark. Up to 280 characters (the API's
  /// limit, and the database's).
  ///
  /// A blank remark leaves the one on file alone: the register cannot remove
  /// a remark (the API reads blank as "leave it", so a queued register cannot
  /// erase one typed since), and pretending it had would be a lie.
  void remark(String studentId, MarkState to, String note) {
    final typed = note.trim();
    _change(
      studentId,
      (d) => DraftMark(
        state: to,
        note: typed.isEmpty ? d.note : typed,
        // Typing a remark answers a request to remove the old one.
        clearNote: typed.isEmpty && d.clearNote,
      ),
    );
  }

  /// Asks for the remark on file beside one child's mark to be removed. The
  /// mark stays; the removal is its own request (the API's batch cannot do
  /// it), sent when the register is submitted.
  void clearRemark(String studentId, MarkState to) =>
      _change(studentId, (d) => DraftMark(state: to, clearNote: true));

  /// Everybody to one state.
  void markAll(Iterable<RegisterLine> lines, MarkState to) {
    final next = {...state.changes};
    for (final l in lines) {
      next[l.student.id] = (next[l.student.id] ?? const DraftMark()).copyWith(
        state: to,
      );
    }
    _set(next);
  }

  void discardChanges() => _set(const {});

  /// The marks a submit would send: every child whose mark is new, changed,
  /// or so far only a machine's (a bus boarding the teacher now confirms).
  /// A child already marked the same way by a teacher, or waiting in the
  /// outbox with the same mark, is not sent again.
  static List<({String studentId, MarkState state, String? note})> toSend(
    RegisterView view,
    Map<String, DraftMark> changes,
  ) {
    final out = <({String studentId, MarkState state, String? note})>[];
    for (final line in view.lines) {
      final draft = changes[line.student.id];
      final to = effectiveState(line, draft);
      final recorded = line.recorded;
      // A remark is sent only when the teacher typed one: the API reads a
      // missing remark as "leave it", which is what an untouched one means.
      final typed = draft?.note;
      final note = typed == null || typed.isEmpty ? null : typed;
      final noteChanged = note != null && note != line.recordedNote;
      final send =
          recorded == null ||
          line.byMachine ||
          to != recorded ||
          noteChanged ||
          _clearsRemark(line, draft) ||
          // Failed or outranked: the teacher is submitting it again.
          (draft != null && line.queued != null && !line.queued!.waiting);
      if (send) out.add((studentId: line.student.id, state: to, note: note));
    }
    return out;
  }

  /// Whether submitting removes the remark on file for this line: the
  /// teacher asked, and there is one to remove.
  static bool _clearsRemark(RegisterLine line, DraftMark? draft) =>
      (draft?.clearNote ?? false) &&
      (line.recordedNote?.trim().isNotEmpty ?? false);

  /// The children whose remark a submit removes.
  static List<String> toClear(
    RegisterView view,
    Map<String, DraftMark> changes,
  ) => [
    for (final line in view.lines)
      if (_clearsRemark(line, changes[line.student.id])) line.student.id,
  ];

  /// Queues the register in the outbox and returns at once - the outbox
  /// sends it now if it can and later if it cannot. Nothing here waits for a
  /// network: a register taken in a corridor with no signal is taken.
  Future<SubmittedRegister?> submit(RegisterView view) async {
    final outbox = ref.read(outboxProvider);
    if (outbox == null) return null;
    final changes = state.changes;
    final marks = toSend(view, changes);
    final clears = toClear(view, changes);
    // Queued without a send each, then sent once: the register reaches the
    // server as one request (the endpoint's "a batch is one act" - one audit
    // event for one submit), not as a first child alone followed by the
    // rest. The same entry `Outbox.markAttendance` makes - kind, cell and
    // payload are the handler's - with the send held back to the end.
    for (final m in marks) {
      await outbox.enqueue(
        kind: AttendanceMarkHandler.kindName,
        entity: AttendanceMarkHandler.entityOf(
          studentId: m.studentId,
          date: key.date,
          periodId: key.periodId,
        ),
        payload: {
          'studentId': m.studentId,
          'date': key.date,
          'state': m.state.name,
          'periodId': ?key.periodId,
          'note': ?m.note,
        },
        supersede: true,
        push: false,
      );
    }
    // After the marks, so a child whose mark and removal are both queued is
    // marked first (one entity, in the order made).
    for (final studentId in clears) {
      await outbox.enqueue(
        kind: AttendanceRemarkClearHandler.kindName,
        entity: AttendanceMarkHandler.entityOf(
          studentId: studentId,
          date: key.date,
          periodId: key.periodId,
        ),
        payload: {
          'studentId': studentId,
          'date': key.date,
          'periodId': ?key.periodId,
        },
        supersede: true,
        push: false,
      );
    }
    if (marks.isNotEmpty) {
      // A send already under way picks up only what was queued before its
      // last round; one more after it, so the register never waits for the
      // next sync. That one is a whole cycle, push then pull: an accepted
      // mark leaves the outbox at once, and until the pull brings the
      // server's row the roster showed the child as the default "present"
      // under a confirmation that counted them absent (seen on the phone,
      // S3-MOB-18).
      final sync = ref.read(syncControllerProvider.notifier);
      unawaited(sync.pushNow().then((_) => sync.syncNow()));
    }
    var present = 0, absent = 0, late = 0;
    for (final line in view.lines) {
      switch (effectiveState(line, changes[line.student.id])) {
        case MarkState.present:
          present++;
        case MarkState.absent:
          absent++;
        case MarkState.late:
          late++;
      }
    }
    final done = SubmittedRegister(
      present: present,
      absent: absent,
      late: late,
      sent: marks.length,
    );
    if (ref.mounted) {
      state = RegisterDraft(submitted: done);
      // Submitted: the outbox holds the register now, and the taps are no
      // longer a draft.
      _persist(const {});
    }
    return done;
  }
}
