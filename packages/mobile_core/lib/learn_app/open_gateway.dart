import 'package:ai_school_api/ai_school_api.dart' as api;
import 'package:built_collection/built_collection.dart';
import 'package:dio/dio.dart';
import 'package:flutter_riverpod/flutter_riverpod.dart';

import '../api.dart';
import '../learn/learn_failure.dart';
import '../learn/learn_gateway.dart';
import '../learn/learn_models.dart';
import '../learn/learn_widgets.dart';
import 'open_models.dart';

/// The course store for a learner with no school (S3-MOB-21): the network
/// catalogue Campus OS reviewed (`/v1/open/courses`), bought for the parent
/// or one of their children, and learnt through the purchase.
///
/// It answers the same questions as the school's store, so the store, course
/// and lesson screens are the school apps' own. What differs is underneath:
///
/// - Classes and subjects are the listing's labels, so a filter is a label
///   and the one "id" behind it is the label itself.
/// - A course's lessons are the buyer's only: before buying, the page says
///   how many there are ([CourseDetail.lessonsLocked]); after, each comes
///   with whether this learner finished it.
/// - Playback and progress go through the purchase - one learner, one
///   course - so the progress queue's "student" is the purchase id
///   ([CourseDetail.seatId]). Its idempotency keys and supersede rule are
///   unchanged, which is what keeps a replay safe.
///
/// [learnerId] is the family member it acts for: null for the parent, or a
/// child profile's id. Every method throws [LearnFailure] and nothing else.
class OpenLearnGateway implements LearnGateway {
  OpenLearnGateway(this.client, {this.learnerId});

  final api.AiSchoolApi client;
  final String? learnerId;

  /// The endpoint's own limit on one progress request.
  static const maxPackets = 200;

  /// A course on sale. Compared by name: the generator names an inline enum
  /// after the first schema that shares its values, so the Dart type behind
  /// `status` changes when an unrelated schema is added.
  static const _listed = 'listed';

  api.OpenLearningApi get _open => client.getOpenLearningApi();

  Future<T> _guard<T>(Future<T> Function() call) async {
    try {
      return await call();
    } on Object catch (error) {
      throw LearnFailure.of(error);
    }
  }

  static T _body<T>(T? data) =>
      data ?? (throw const LearnFailure(LearnFailureKind.server));

  static Course _course(api.NetworkCourse c) => Course(
    id: c.id,
    title: c.title,
    summary: c.summary,
    lessonCount: c.lessonCount.toInt(),
    // The listing names its class and subject; the name is the filter.
    classId: c.classLabel,
    subjectId: c.subjectLabel,
    slug: c.slug,
    ratingAverage: c.ratingAverage?.toDouble(),
    ratingCount: c.ratingCount.toInt(),
  );

  static List<NamedFilter> _labels(Iterable<String?> labels) {
    final names = {...labels.nonNulls}.toList()..sort();
    return [
      for (final n in names) NamedFilter(name: n, ids: {n}),
    ];
  }

  @override
  Future<Catalogue> catalogue() => _guard(() async {
    final rows = _body((await _open.listNetworkCourses()).data);
    final listed = [
      for (final c in rows)
        if (c.status.name == _listed) c,
    ];
    return Catalogue(
      courses: [for (final c in listed) _course(c)],
      classes: _labels(listed.map((c) => c.classLabel)),
      subjects: _labels(listed.map((c) => c.subjectLabel)),
    );
  });

  /// This learner's live purchase of [courseId], if there is one.
  Future<api.NetworkPurchase?> _seat(String courseId) async {
    final rows = _body((await _open.listNetworkPurchases()).data);
    return rows
        .where(
          (p) => p.courseId == courseId && p.learnerId == learnerId && p.access,
        )
        .firstOrNull;
  }

  Future<api.NetworkCourseLessons> _lessons(String purchaseId) async =>
      _body((await _open.listNetworkLessons(id: purchaseId)).data);

  @override
  Future<CourseDetail> course(String id) => _guard(() async {
    final listing = _open.getNetworkCourse(id: id);
    final seat = await _seat(id);
    final c = _body((await listing).data);
    if (seat == null) {
      return CourseDetail(
        course: _course(c),
        ownerName: c.sellerName,
        lessons: const [],
        lessonsLocked: true,
      );
    }
    // A seat the seller no longer honours (refunded there, or never
    // fulfilled) answers 402. The course still opens, its lessons locked,
    // rather than the whole page failing over one list (S4-MOB-22).
    final api.NetworkCourseLessons played;
    try {
      played = await _lessons(seat.id);
    } on DioException catch (e) {
      if (e.response?.statusCode != 402) rethrow;
      return CourseDetail(
        course: _course(c),
        ownerName: c.sellerName,
        lessons: const [],
        lessonsLocked: true,
      );
    }
    return CourseDetail(
      course: _course(c),
      ownerName: c.sellerName,
      seatId: seat.id,
      lessons: [
        for (final e
            in played.lessons.toList()
              ..sort((a, b) => a.position.compareTo(b.position)))
          Lesson(
            contentItemId: e.contentItemId,
            position: e.position.toInt(),
            title: e.title,
            kind: _kind(e.kind),
            durationSeconds: e.durationSeconds?.toInt(),
            isRequired: e.required_,
            lockedUntilPreviousComplete: e.lockedUntilPreviousComplete,
            done: e.progress?.completedAt != null,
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
      final c = _body((await _open.getNetworkCourse(id: courseId)).data);
      return Price(
        pricePaise: c.pricePaise.toInt(),
        taxPaise: c.taxPaise.toInt(),
        totalPaise: c.totalPaise.toInt(),
        gstRateBp: c.gstRateBp.toInt(),
        onSale: c.status.name == _listed,
        creatorName: c.sellerName,
        refundPolicy: c.refundPolicy,
      );
    } on Object catch (error) {
      final failure = LearnFailure.of(error);
      if (failure.kind == LearnFailureKind.notFound) return null;
      throw failure;
    }
  }

  @override
  Future<List<Entitlement>> entitlements() => _guard(() async {
    final rows = _body((await _open.listNetworkPurchases()).data);
    return [
      for (final p in rows)
        if (p.access && p.learnerId == learnerId)
          Entitlement(
            courseId: p.courseId,
            courseTitle: p.courseTitle,
            active: true,
            studentId: p.learnerId,
          ),
    ];
  });

  @override
  Future<Checkout> buy({required String courseId, String? studentId}) =>
      _guard(() async {
        final c = _body(
          (await _open.buyNetworkCourse(
            id: courseId,
            networkBuy: api.NetworkBuy((b) => b..learnerId = studentId),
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
    // There is no one-purchase route; the list is brought up to date with
    // each seller first, so it is the server's word on paid.
    final rows = _body((await _open.listNetworkPurchases()).data);
    final p =
        rows.where((r) => r.id == id).firstOrNull ??
        (throw const LearnFailure(LearnFailureKind.notFound));
    return Purchase(
      id: p.id,
      courseId: p.courseId,
      total: rupees(p.totalPaise.toInt()),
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
        final seat = courseId == null ? null : await _seat(courseId);
        // Nothing bought, nothing to play: the same answer the server gives.
        if (seat == null) {
          throw const LearnFailure(LearnFailureKind.notEntitled);
        }
        final g = _body(
          (await _open.getNetworkPlaybackGrant(
            id: seat.id,
            lessonId: contentItemId,
          )).data,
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
    final seat = await _seat(courseId);
    if (seat == null) return const [];
    final played = await _lessons(seat.id);
    final required = [
      for (final e in played.lessons)
        if (e.required_) e,
    ];
    final done = required.where((e) => e.progress?.completedAt != null);
    return [
      ChildProgress(
        // The learner's own id, so progressFor finds a child's row by it.
        studentId: learnerId ?? seat.id,
        studentName: '',
        requiredComplete: done.length,
        requiredTotal: required.length,
        watchedMs: played.lessons.fold<int>(
          0,
          (sum, e) => sum + (e.progress?.watchedMs.toInt() ?? 0),
        ),
        // Finished when every required lesson is; the latest of them is when.
        completedAt: required.isNotEmpty && done.length == required.length
            ? done
                  .map((e) => DateTime.tryParse(e.progress!.completedAt!))
                  .nonNulls
                  .fold<DateTime?>(
                    null,
                    (a, b) => a == null || b.isAfter(a) ? b : a,
                  )
            : null,
      ),
    ];
  });

  /// Sends a drained queue, one request per purchase. A purchase the server
  /// no longer plays (refunded, or not this family's) answers 4xx: its
  /// packets are left out of the answer, so the outbox marks only those as
  /// refused and the rest go through. Offline or a 5xx stops the whole send,
  /// and everything is tried again under the same keys.
  @override
  Future<List<StoredProgress>> syncProgress(List<ProgressPacket> packets) =>
      _guard(() async {
        final bySeat = <String, List<ProgressPacket>>{};
        for (final p in packets) {
          (bySeat[p.studentId] ??= []).add(p);
        }
        final stored = <StoredProgress>[];
        for (final MapEntry(key: seat, value: all) in bySeat.entries) {
          for (var i = 0; i < all.length; i += maxPackets) {
            final chunk = all.sublist(
              i,
              i + maxPackets > all.length ? all.length : i + maxPackets,
            );
            final api.NetworkProgressResult result;
            try {
              result = _body(
                (await _open.syncNetworkProgress(
                  id: seat,
                  networkProgressSync: api.NetworkProgressSync(
                    (b) => b
                      ..packets = ListBuilder([
                        for (final p in chunk)
                          api.NetworkProgressPacket(
                            (q) => q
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
            } on Object catch (error) {
              final failure = LearnFailure.of(error);
              if (_refusedForGood(failure)) continue;
              throw failure;
            }
            for (final r in result.records) {
              stored.add(
                StoredProgress(
                  studentId: seat,
                  contentItemId: r.contentItemId,
                  furthestPositionMs: r.furthestPositionMs.toInt(),
                  watchedMs: r.watchedMs.toInt(),
                  completed: r.completedAt != null,
                ),
              );
            }
          }
        }
        return stored;
      });

  /// A 4xx about this purchase: asking again will not change it.
  static bool _refusedForGood(LearnFailure failure) => switch (failure.kind) {
    LearnFailureKind.notEntitled ||
    LearnFailureKind.notFound ||
    LearnFailureKind.forbidden => true,
    // 400: the same lesson twice in one batch, which the outbox's
    // one-entry-per-lesson rule should never send.
    LearnFailureKind.server => _status(failure) == 400,
    _ => false,
  };

  static int? _status(LearnFailure failure) => statusOf(failure.cause);
}

/// The family's own endpoints in the learning app (S3-MOB-21): the family,
/// consent, children, school links, purchases and refunds. Every method
/// throws [LearnFailure] and nothing else.
abstract interface class OpenGateway {
  Future<OpenFamily> family();

  /// The current text a consent for [purpose] must agree to.
  Future<ConsentText> consentText(ConsentPurpose purpose);

  /// Adds a child, with consent to the text [consentVersion]. The same
  /// [idempotencyKey] again returns the child it already made. Throws
  /// [LearnFailureKind.consentChanged] when the text is no longer current.
  Future<OpenChild> addChild({
    required String fullName,
    required String consentVersion,
    required String idempotencyKey,
    String? gradeLabel,
    String? dateOfBirth,
  });

  /// Withdraws consent for a child, which removes their profile.
  Future<void> withdrawConsent(String childId, {String? reason});

  Future<List<SchoolLink>> links();

  /// Links to a school with its one-time code. Throws
  /// [LearnFailureKind.invalidCode], [LearnFailureKind.tooMany] or
  /// [LearnFailureKind.consentChanged].
  Future<SchoolLink> link({
    required String schoolSlug,
    required String code,
    required String relationship,
    required String consentVersion,
    String? learnerId,
  });

  Future<void> unlink(String linkId, {String? reason});

  /// Everything the family bought from the network, for anybody in it.
  Future<List<OpenPurchase>> purchases();

  /// The refund asked for on [purchaseId], or null when none was.
  Future<RefundRequest?> refund(String purchaseId);

  Future<RefundRequest> askRefund(String purchaseId, {required String reason});
}

class ApiOpenGateway implements OpenGateway {
  ApiOpenGateway(this.client);

  final api.AiSchoolApi client;

  api.OpenLearningApi get _open => client.getOpenLearningApi();
  api.FamilyLinksApi get _links => client.getFamilyLinksApi();

  Future<T> _guard<T>(
    Future<T> Function() call, {
    Map<int, LearnFailureKind> status = const {},
  }) async {
    try {
      return await call();
    } on Object catch (error) {
      final failure = LearnFailure.of(error);
      final mapped = status[statusOf(failure.cause)];
      throw mapped == null ? failure : LearnFailure(mapped, failure.cause);
    }
  }

  static T _body<T>(T? data) =>
      data ?? (throw const LearnFailure(LearnFailureKind.server));

  static OpenChild _child(api.ChildDto c) => OpenChild(
    id: c.id,
    fullName: c.fullName,
    gradeLabel: c.gradeLabel,
    dateOfBirth: c.dateOfBirth,
    consentVersion: c.consentVersion,
    consentGivenAt: c.consentGivenAt,
  );

  @override
  Future<OpenFamily> family() => _guard(() async {
    final f = _body((await _open.getOpenFamily()).data);
    return OpenFamily(
      id: f.id,
      displayName: f.displayName,
      children: [for (final c in f.children) _child(c)],
    );
  });

  @override
  Future<ConsentText> consentText(ConsentPurpose purpose) => _guard(() async {
    final t = _body(
      (await _open.getOpenConsentText(
        purpose: switch (purpose) {
          ConsentPurpose.childAccount =>
            api.GetOpenConsentTextPurposeParameter.childAccount,
          ConsentPurpose.schoolLink =>
            api.GetOpenConsentTextPurposeParameter.schoolLink,
        },
      )).data,
    );
    return ConsentText(purpose: purpose, version: t.version, body: t.body);
  });

  @override
  Future<OpenChild> addChild({
    required String fullName,
    required String consentVersion,
    required String idempotencyKey,
    String? gradeLabel,
    String? dateOfBirth,
  }) => _guard(
    () async => _child(
      _body(
        (await _open.addOpenChild(
          addChildDto: api.AddChildDto(
            (b) => b
              ..fullName = fullName
              ..gradeLabel = gradeLabel
              ..dateOfBirth = dateOfBirth
              ..idempotencyKey = idempotencyKey
              ..consent.textVersion = consentVersion
              ..consent.accepted = true,
          ),
        )).data,
      ),
    ),
    status: const {409: LearnFailureKind.consentChanged},
  );

  @override
  Future<void> withdrawConsent(String childId, {String? reason}) =>
      _guard(() async {
        await _open.withdrawOpenChildConsent(
          id: childId,
          withdrawConsentDto: api.WithdrawConsentDto((b) => b..reason = reason),
        );
      });

  static SchoolLink _link(api.SchoolLinkDto s) => SchoolLink(
    id: s.id,
    schoolName: s.schoolName,
    schoolSlug: s.schoolSlug,
    studentName: s.studentName,
    linkedAt: s.linkedAt,
    learnerId: s.learnerId,
    unlinkedAt: s.unlinkedAt,
  );

  @override
  Future<List<SchoolLink>> links() => _guard(() async {
    final rows = _body((await _links.listOpenSchoolLinks()).data);
    return [for (final s in rows) _link(s)];
  });

  @override
  Future<SchoolLink> link({
    required String schoolSlug,
    required String code,
    required String relationship,
    required String consentVersion,
    String? learnerId,
  }) => _guard(
    () async => _link(
      _body(
        (await _links.linkOpenFamilyToSchool(
          linkToSchoolDto: api.LinkToSchoolDto(
            (b) => b
              ..schoolSlug = schoolSlug
              ..code = code
              ..relationship = relationship
              ..learnerId = learnerId
              ..consent.textVersion = consentVersion
              ..consent.accepted = true,
          ),
        )).data,
      ),
    ),
    status: const {
      400: LearnFailureKind.invalidCode,
      409: LearnFailureKind.consentChanged,
    },
  );

  @override
  Future<void> unlink(String linkId, {String? reason}) => _guard(() async {
    await _links.unlinkOpenSchool(
      id: linkId,
      unlinkDto: api.UnlinkDto((b) => b..reason = reason),
    );
  });

  @override
  Future<List<OpenPurchase>> purchases() => _guard(() async {
    final rows = _body((await _open.listNetworkPurchases()).data);
    return [
      for (final p in rows)
        OpenPurchase(
          id: p.id,
          courseId: p.courseId,
          courseTitle: p.courseTitle,
          sellerName: p.sellerName,
          pricePaise: p.pricePaise.toInt(),
          taxPaise: p.taxPaise.toInt(),
          totalPaise: p.totalPaise.toInt(),
          status: switch (p.status) {
            api.CoursePurchaseStatus.paid => OpenPurchaseStatus.paid,
            api.CoursePurchaseStatus.failed => OpenPurchaseStatus.failed,
            api.CoursePurchaseStatus.refunded => OpenPurchaseStatus.refunded,
            _ => OpenPurchaseStatus.pending,
          },
          access: p.access,
          refundable: p.refundable,
          watchedBp: p.watchedBp.toInt(),
          createdAt: DateTime.tryParse(p.createdAt) ?? DateTime(2000),
          learnerId: p.learnerId,
          invoiceNumber: p.invoiceNumber,
          creditNoteNumber: p.creditNoteNumber,
          paidAt: parseWhen(p.paidAt),
          refundableUntil: parseWhen(p.refundableUntil),
          refundRefusal: switch (p.refundRefusal) {
            api.NetworkPurchaseRefundRefusal.notPaid => RefundRefusal.notPaid,
            api.NetworkPurchaseRefundRefusal.windowClosed =>
              RefundRefusal.windowClosed,
            api.NetworkPurchaseRefundRefusal.watchedTooMuch =>
              RefundRefusal.watchedTooMuch,
            _ => null,
          },
          refundStatus: switch (p.refundRequestStatus) {
            api.NetworkPurchaseRefundRequestStatus.refunding =>
              RefundStatus.refunding,
            api.NetworkPurchaseRefundRequestStatus.open => RefundStatus.open,
            api.NetworkPurchaseRefundRequestStatus.refunded =>
              RefundStatus.refunded,
            api.NetworkPurchaseRefundRequestStatus.declined =>
              RefundStatus.declined,
            api.NetworkPurchaseRefundRequestStatus.failed =>
              RefundStatus.failed,
            _ => null,
          },
        ),
    ];
  });

  static RefundRequest _refund(api.NetworkRefundRequest r) => RefundRequest(
    id: r.id,
    purchaseId: r.purchaseId,
    policy: r.route == api.NetworkRefundDisputeRoute.policy,
    totalPaise: r.totalPaise.toInt(),
    createdAt: DateTime.tryParse(r.createdAt) ?? DateTime(2000),
    creditNoteNumber: r.creditNoteNumber,
    decisionNote: r.decisionNote,
    status: switch (r.status) {
      api.NetworkRefundDisputeStatus.refunding => RefundStatus.refunding,
      api.NetworkRefundDisputeStatus.refunded => RefundStatus.refunded,
      api.NetworkRefundDisputeStatus.declined => RefundStatus.declined,
      api.NetworkRefundDisputeStatus.failed => RefundStatus.failed,
      _ => RefundStatus.open,
    },
  );

  @override
  Future<RefundRequest?> refund(String purchaseId) async {
    try {
      return _refund(
        _body((await _open.getNetworkRefund(id: purchaseId)).data),
      );
    } on Object catch (error) {
      final failure = LearnFailure.of(error);
      // 404 is "none asked for", a fact rather than a failure.
      if (failure.kind == LearnFailureKind.notFound) return null;
      throw failure;
    }
  }

  @override
  Future<RefundRequest> askRefund(
    String purchaseId, {
    required String reason,
  }) => _guard(
    () async => _refund(
      _body(
        (await _open.askNetworkRefund(
          id: purchaseId,
          networkRefundAsk: api.NetworkRefundAsk((b) => b..reason = reason),
        )).data,
      ),
    ),
  );
}

/// The HTTP status behind a failure's cause, when it was an answer.
int? statusOf(Object? cause) =>
    cause is DioException ? cause.response?.statusCode : null;

final openGatewayProvider = Provider<OpenGateway>(
  (ref) => ApiOpenGateway(ref.watch(apiProvider)),
);
