import 'dart:async';

import 'package:flutter_riverpod/flutter_riverpod.dart';

import '../sync/outbox_handlers.dart';
import '../sync/outbox_providers.dart';
import '../sync/sync_providers.dart';
import 'teacher_data.dart';

/// What the teacher has changed on screen and not yet submitted.
class DraftMark {
  const DraftMark({this.state, this.note});

  /// Null: the state was not touched, only the remark.
  final MarkState? state;

  /// Null: the remark was not touched.
  final String? note;

  DraftMark copyWith({MarkState? state, String? note}) =>
      DraftMark(state: state ?? this.state, note: note ?? this.note);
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
  final n = draft?.note ?? line.recordedNote;
  return n == null || n.trim().isEmpty ? null : n.trim();
}

/// One register's draft. Lives as long as the register is on screen; a
/// draft is half a minute's work, and what is submitted is in the outbox,
/// which survives anything.
final registerDraftProvider = NotifierProvider.autoDispose
    .family<RegisterDraftController, RegisterDraft, RegisterKey>(
      RegisterDraftController.new,
    );

class RegisterDraftController extends Notifier<RegisterDraft> {
  RegisterDraftController(this.key);

  final RegisterKey key;

  @override
  RegisterDraft build() => const RegisterDraft();

  void _change(String studentId, DraftMark Function(DraftMark) f) {
    final next = {...state.changes};
    next[studentId] = f(next[studentId] ?? const DraftMark());
    state = RegisterDraft(changes: next);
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
      (d) => DraftMark(state: to, note: typed.isEmpty ? d.note : typed),
    );
  }

  /// Everybody to one state.
  void markAll(Iterable<RegisterLine> lines, MarkState to) {
    final next = {...state.changes};
    for (final l in lines) {
      next[l.student.id] = (next[l.student.id] ?? const DraftMark()).copyWith(
        state: to,
      );
    }
    state = RegisterDraft(changes: next);
  }

  void discardChanges() => state = const RegisterDraft();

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
          // Failed or outranked: the teacher is submitting it again.
          (draft != null && line.queued != null && !line.queued!.waiting);
      if (send) out.add((studentId: line.student.id, state: to, note: note));
    }
    return out;
  }

  /// Queues the register in the outbox and returns at once - the outbox
  /// sends it now if it can and later if it cannot. Nothing here waits for a
  /// network: a register taken in a corridor with no signal is taken.
  Future<SubmittedRegister?> submit(RegisterView view) async {
    final outbox = ref.read(outboxProvider);
    if (outbox == null) return null;
    final changes = state.changes;
    final marks = toSend(view, changes);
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
    if (ref.mounted) state = RegisterDraft(submitted: done);
    return done;
  }
}
