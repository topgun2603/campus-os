import 'package:ai_school_api/ai_school_api.dart' as api;
import 'package:built_collection/built_collection.dart';
import 'package:flutter_riverpod/flutter_riverpod.dart';

import '../api.dart';
import '../flavor.dart';
import '../learn_app/learner_switch.dart';
import '../learn_app/open_gateway.dart';
import '../upgrade/upgrade_gate.dart';
import 'learn_failure.dart';
import 'learn_models.dart';

/// The course store's endpoints (S3-API-03, S3-API-11), behind an interface a
/// test can fake. Every method throws [LearnFailure] and nothing else.
abstract interface class LearnGateway {
  /// Published courses, with the names of their classes and subjects.
  Future<Catalogue> catalogue();

  Future<CourseDetail> course(String id);

  /// What a seat costs, or null when the course is not for sale.
  Future<Price?> price(String courseId);

  /// The paid courses the signed-in person, or their children, hold.
  Future<List<Entitlement>> entitlements();

  /// Opens an order at the aggregator. [studentId] null buys the seat for the
  /// signed-in person; otherwise for that child.
  Future<Checkout> buy({required String courseId, String? studentId});

  Future<Purchase> purchase(String id);

  /// A short-lived link for one lesson. [courseId] is the course it is
  /// played in, when there is one: the open catalogue grants playback through
  /// the purchase of that course (S3-MOB-21).
  Future<PlaybackGrant> playback(String contentItemId, {String? courseId});

  /// The children this person reaches, and how far each got.
  Future<List<ChildProgress>> progress(String courseId);

  /// Sends a drained queue. Returns the rows as stored, one per accepted
  /// packet; packets for children out of reach are dropped by the server.
  Future<List<StoredProgress>> syncProgress(List<ProgressPacket> packets);
}

class ApiLearnGateway implements LearnGateway {
  ApiLearnGateway(this.client);

  final api.AiSchoolApi client;

  api.LearningApi get _learning => client.getLearningApi();

  Future<T> _guard<T>(Future<T> Function() call) async {
    try {
      return await call();
    } on Object catch (error) {
      throw LearnFailure.of(error);
    }
  }

  static T _body<T>(T? data) =>
      data ?? (throw const LearnFailure(LearnFailureKind.server));

  @override
  Future<Catalogue> catalogue() => _guard(() async {
    // The class and subject names come from the school's academic year.
    // They decorate the catalogue rather than gate it: a person who may read
    // courses but not the year's structure still gets the courses, without
    // the chips.
    final names = _names().then<_Names?>((n) => n, onError: (Object _) => null);
    final page = _body(
      (await _learning.listCourses(
        status: api.ListCoursesStatusParameter.published,
        pageSize: 200,
      )).data,
    );
    final named = await names;
    return Catalogue(
      courses: [for (final c in page.items) _course(c)],
      classes: named?.classes ?? const [],
      subjects: named?.subjects ?? const [],
    );
  });

  Future<_Names> _names() async {
    final year = _body((await client.getAcademicApi().getAcademicYear()).data);
    return _Names(
      classes: _group([
        for (final c in year.classes.where((c) => c.active))
          (name: c.name, id: c.id, ordinal: c.ordinal),
      ]),
      subjects: _group([
        for (final s in year.subjects.where((s) => s.active))
          (name: s.name, id: s.id, ordinal: s.ordinal),
      ]),
    );
  }

  /// One filter per name, in the school's order (the lowest ordinal any
  /// campus gives it).
  static List<NamedFilter> _group(
    List<({String name, String id, num ordinal})> rows,
  ) {
    final ids = <String, Set<String>>{};
    final order = <String, num>{};
    for (final row in rows) {
      (ids[row.name] ??= {}).add(row.id);
      final at = order[row.name];
      if (at == null || row.ordinal < at) order[row.name] = row.ordinal;
    }
    final names = ids.keys.toList()
      ..sort((a, b) {
        final byOrder = order[a]!.compareTo(order[b]!);
        return byOrder != 0 ? byOrder : a.compareTo(b);
      });
    return [for (final n in names) NamedFilter(name: n, ids: ids[n]!)];
  }

  static Course _course(api.CourseSummary c) => Course(
    id: c.id,
    title: c.title,
    summary: c.summary,
    lessonCount: c.itemCount.toInt(),
    classId: c.classId,
    subjectId: c.subjectId,
    academicYear: c.academicYear,
  );

  @override
  Future<CourseDetail> course(String id) => _guard(() async {
    final d = _body((await _learning.getCourse(id: id)).data);
    return CourseDetail(
      course: Course(
        id: d.id,
        title: d.title,
        summary: d.summary,
        lessonCount: d.itemCount.toInt(),
        classId: d.classId,
        subjectId: d.subjectId,
        academicYear: d.academicYear,
      ),
      ownerName: d.ownerName,
      lessons: [
        for (final e
            in d.items.toList()
              ..sort((a, b) => a.position.compareTo(b.position)))
          Lesson(
            contentItemId: e.contentItemId,
            position: e.position.toInt(),
            title: e.title,
            kind: _kind(e.kind),
            durationSeconds: e.durationSeconds?.toInt(),
            isRequired: e.isRequired,
            lockedUntilPreviousComplete: e.lockedUntilPreviousComplete,
            vertical: e.orientation?.name == 'vertical',
          ),
      ],
    );
  });

  static LessonKind _kind(api.ListLibraryKindParameter kind) => switch (kind) {
    api.ListLibraryKindParameter.video => LessonKind.video,
    api.ListLibraryKindParameter.notes => LessonKind.notes,
    api.ListLibraryKindParameter.questionBank => LessonKind.questionBank,
    api.ListLibraryKindParameter.pack => LessonKind.pack,
    api.ListLibraryKindParameter.text => LessonKind.text,
    api.ListLibraryKindParameter.quiz => LessonKind.quiz,
    api.ListLibraryKindParameter.assignment => LessonKind.assignment,
    _ => LessonKind.checkpoint,
  };

  @override
  Future<Price?> price(String courseId) async {
    try {
      final l = _body((await _learning.getCourseListing(id: courseId)).data);
      return Price(
        pricePaise: l.pricePaise.toInt(),
        taxPaise: l.taxPaise.toInt(),
        totalPaise: l.totalPaise.toInt(),
        gstRateBp: l.gstRateBp.toInt(),
        onSale: l.onSale,
        creatorName: l.creatorName,
      );
    } on Object catch (error) {
      final failure = LearnFailure.of(error);
      // 404 is the API's answer for "not for sale", which is a fact about
      // the course rather than a failure: a school's own free course.
      if (failure.kind == LearnFailureKind.notFound) return null;
      throw failure;
    }
  }

  @override
  Future<List<Entitlement>> entitlements() => _guard(() async {
    final rows = _body((await _learning.listCourseEntitlements()).data);
    return [
      for (final e in rows)
        Entitlement(
          courseId: e.courseId,
          courseTitle: e.courseTitle,
          active: e.status == api.CourseEntitlementStatus.active,
          studentId: e.studentId,
          studentName: e.studentName,
        ),
    ];
  });

  @override
  Future<Checkout> buy({required String courseId, String? studentId}) =>
      _guard(() async {
        final c = _body(
          (await _learning.buyCourse(
            buyCourse: api.BuyCourse(
              (b) => b
                ..courseId = courseId
                ..studentId = studentId,
            ),
          )).data,
        );
        return Checkout(
          purchaseId: c.purchaseId,
          orderId: c.orderId,
          keyId: c.keyId,
          amountPaise: c.amountPaise.toInt(),
          currency: c.currency,
        );
      });

  @override
  Future<Purchase> purchase(String id) => _guard(() async {
    final p = _body((await _learning.getCoursePurchase(id: id)).data);
    return Purchase(
      id: p.id,
      courseId: p.courseId,
      total: p.total,
      invoiceNumber: p.invoiceNumber,
      status: switch (p.status) {
        api.CoursePurchaseStatus.paid => PurchaseStatus.paid,
        api.CoursePurchaseStatus.failed => PurchaseStatus.failed,
        api.CoursePurchaseStatus.refunded => PurchaseStatus.refunded,
        _ => PurchaseStatus.pending,
      },
    );
  });

  @override
  Future<PlaybackGrant> playback(String contentItemId, {String? courseId}) =>
      _guard(() async {
        final g = _body(
          (await _learning.getPlaybackGrant(id: contentItemId)).data,
        );
        return PlaybackGrant(
          url: g.url,
          contentType: g.contentType,
          expiresAt: DateTime.parse(g.expiresAt),
          durationSeconds: g.durationSeconds?.toInt(),
        );
      });

  @override
  Future<List<ChildProgress>> progress(String courseId) => _guard(() async {
    final r = _body((await _learning.getCourseProgress(id: courseId)).data);
    return [
      for (final s in r.students)
        ChildProgress(
          studentId: s.studentId,
          studentName: s.studentName,
          requiredComplete: s.requiredComplete.toInt(),
          requiredTotal: s.requiredTotal.toInt(),
          watchedMs: s.watchedMs.toInt(),
          completedAt: s.completedAt == null
              ? null
              : DateTime.tryParse(s.completedAt!),
        ),
    ];
  });

  @override
  Future<List<StoredProgress>> syncProgress(List<ProgressPacket> packets) =>
      _guard(() async {
        final result = _body(
          (await _learning.syncLearningProgress(
            syncProgress: api.SyncProgress(
              (b) => b
                ..packets = ListBuilder([
                  for (final p in packets)
                    api.ProgressPacket(
                      (q) => q
                        ..studentId = p.studentId
                        ..contentItemId = p.contentItemId
                        ..furthestPositionMs = p.furthestPositionMs
                        ..watchedMs = p.watchedMs
                        ..completed = p.completed
                        ..clientTs = p.clientTs.toUtc().toIso8601String()
                        ..idempotencyKey = p.idempotencyKey,
                    ),
                ]),
            ),
          )).data,
        );
        return [
          for (final r in result.records)
            StoredProgress(
              studentId: r.studentId,
              contentItemId: r.contentItemId,
              furthestPositionMs: r.furthestPositionMs.toInt(),
              watchedMs: r.watchedMs.toInt(),
              completed: r.completedAt != null,
            ),
        ];
      });
}

class _Names {
  const _Names({required this.classes, required this.subjects});

  final List<NamedFilter> classes;
  final List<NamedFilter> subjects;
}

/// The store's gateway for this build. The learning app on its own reads the
/// open catalogue (`/v1/open/...`, S3-API-16) for whichever member of the
/// family is learning; the school apps read their school's. The screens are
/// the same either way (S3-MOB-21).
final learnGatewayProvider = Provider<LearnGateway>(
  (ref) => ref.watch(appFlavorProvider) == Flavor.learn
      ? OpenLearnGateway(
          ref.watch(apiProvider),
          learnerId: ref.watch(activeLearnerIdProvider),
        )
      : ApiLearnGateway(ref.watch(apiProvider)),
);
