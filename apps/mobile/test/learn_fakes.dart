import 'dart:async';

import 'package:campus_os_mobile_core/learn/checkout.dart';
import 'package:campus_os_mobile_core/learn/learn_failure.dart';
import 'package:campus_os_mobile_core/learn/learn_gateway.dart';
import 'package:campus_os_mobile_core/learn/learn_models.dart';
import 'package:campus_os_mobile_core/learn/lesson_video.dart';
import 'package:flutter/widgets.dart';

// ------------------------------------------------------------------ fixtures

/// Grade 8 is taught at two campuses, so it is two class ids under one name.
const grade3 = NamedFilter(name: 'Grade 3', ids: {'class-3'});
const grade8 = NamedFilter(
  name: 'Grade 8',
  ids: {'class-8-anna', 'class-8-mog'},
);
const maths = NamedFilter(name: 'Mathematics', ids: {'subject-maths'});
const physics = NamedFilter(name: 'Physics', ids: {'subject-physics'});

const motion = Course(
  id: 'course-motion',
  title: 'Motion and measurement',
  summary: 'Speed, distance and time, with experiments you can do at home.',
  lessonCount: 2,
  classId: 'class-8-anna',
  subjectId: 'subject-physics',
);

const quadratics = Course(
  id: 'course-quadratics',
  title: 'Quadratics, the full chapter',
  lessonCount: 4,
  classId: 'class-8-mog',
  subjectId: 'subject-maths',
);

const counting = Course(
  id: 'course-counting',
  title: 'Counting to a thousand',
  lessonCount: 3,
  classId: 'class-3',
  subjectId: 'subject-maths',
);

const catalogue = Catalogue(
  courses: [motion, quadratics, counting],
  classes: [grade3, grade8],
  subjects: [maths, physics],
);

const lessonOne = Lesson(
  contentItemId: 'item-1',
  position: 1,
  title: 'What is speed?',
  kind: LessonKind.video,
  durationSeconds: 600,
);

const lessonTwo = Lesson(
  contentItemId: 'item-2',
  position: 2,
  title: 'Measuring a journey',
  kind: LessonKind.video,
  durationSeconds: 480,
  lockedUntilPreviousComplete: true,
);

const motionDetail = CourseDetail(
  course: motion,
  ownerName: 'Meera Pillai',
  lessons: [lessonOne, lessonTwo],
);

/// ₹499 + 18% GST = ₹588.82, as the API computes it.
const motionPrice = Price(
  pricePaise: 49900,
  taxPaise: 8982,
  totalPaise: 58882,
  gstRateBp: 1800,
  onSale: true,
  creatorName: 'Meera Pillai',
);

const motionCheckout = Checkout(
  purchaseId: 'purchase-1',
  orderId: 'order_Nq8xYz1234abcd',
  keyId: 'rzp_test_1234567890',
  amountPaise: 58882,
  currency: 'INR',
);

Entitlement held(String courseId, {String? studentId, String? name}) =>
    Entitlement(
      courseId: courseId,
      courseTitle: courseId == motion.id ? motion.title : quadratics.title,
      active: true,
      studentId: studentId,
      studentName: name,
    );

final videoGrant = PlaybackGrant(
  url: '/v1/learning/media/grant-abc',
  contentType: 'video/mp4',
  expiresAt: DateTime.utc(2026, 10, 22, 10, 10),
  durationSeconds: 600,
);

// --------------------------------------------------------------- the gateway

/// The course store's API, faked. Each `...Failure` field, when set, is what
/// that call throws instead.
class FakeLearnGateway implements LearnGateway {
  FakeLearnGateway({
    this.catalogueValue = const Catalogue(courses: []),
    Map<String, CourseDetail>? courses,
    Map<String, Price?>? prices,
    List<Entitlement>? entitlementsValue,
    Map<String, List<ChildProgress>>? progressValue,
  }) : courses = courses ?? {motion.id: motionDetail},
       prices = prices ?? {motion.id: motionPrice},
       entitlementsValue = entitlementsValue ?? [],
       progressValue = progressValue ?? {};

  Catalogue catalogueValue;
  Map<String, CourseDetail> courses;
  Map<String, Price?> prices;
  List<Entitlement> entitlementsValue;
  Map<String, List<ChildProgress>> progressValue;
  Checkout checkoutValue = motionCheckout;
  PlaybackGrant grant = videoGrant;

  /// What each purchase poll answers, in order; the last one repeats.
  List<PurchaseStatus> purchaseStatuses = [PurchaseStatus.paid];

  /// Run when a poll answers paid: the webhook landing.
  void Function()? onPaid;

  LearnFailure? catalogueFailure;
  LearnFailure? courseFailure;
  LearnFailure? priceFailure;
  LearnFailure? entitlementsFailure;
  LearnFailure? buyFailure;
  LearnFailure? playbackFailure;
  LearnFailure? syncFailure;

  /// Holds catalogue() until completed, for the loading state.
  Completer<void>? catalogueGate;

  int catalogueCalls = 0;
  int entitlementCalls = 0;
  int purchaseCalls = 0;
  int playbackCalls = 0;
  final buys = <({String courseId, String? studentId})>[];
  final synced = <List<ProgressPacket>>[];

  @override
  Future<Catalogue> catalogue() async {
    catalogueCalls++;
    await catalogueGate?.future;
    if (catalogueFailure != null) throw catalogueFailure!;
    return catalogueValue;
  }

  @override
  Future<CourseDetail> course(String id) async {
    if (courseFailure != null) throw courseFailure!;
    return courses[id] ?? (throw const LearnFailure(LearnFailureKind.notFound));
  }

  @override
  Future<Price?> price(String courseId) async {
    if (priceFailure != null) throw priceFailure!;
    return prices[courseId];
  }

  @override
  Future<List<Entitlement>> entitlements() async {
    entitlementCalls++;
    if (entitlementsFailure != null) throw entitlementsFailure!;
    return entitlementsValue;
  }

  @override
  Future<Checkout> buy({required String courseId, String? studentId}) async {
    buys.add((courseId: courseId, studentId: studentId));
    if (buyFailure != null) throw buyFailure!;
    return checkoutValue;
  }

  @override
  Future<Purchase> purchase(String id) async {
    purchaseCalls++;
    final status = purchaseStatuses.length > 1
        ? purchaseStatuses.removeAt(0)
        : purchaseStatuses.single;
    if (status == PurchaseStatus.paid) onPaid?.call();
    return Purchase(
      id: id,
      courseId: motion.id,
      status: status,
      total: '₹588.82',
      invoiceNumber: status == PurchaseStatus.paid ? 'TX/2627/00042' : null,
    );
  }

  @override
  Future<PlaybackGrant> playback(
    String contentItemId, {
    String? courseId,
  }) async {
    playbackCalls++;
    if (playbackFailure != null) throw playbackFailure!;
    return grant;
  }

  @override
  Future<List<ChildProgress>> progress(String courseId) async =>
      progressValue[courseId] ?? const [];

  @override
  Future<List<StoredProgress>> syncProgress(
    List<ProgressPacket> packets,
  ) async {
    synced.add(packets);
    if (syncFailure != null) throw syncFailure!;
    return [
      for (final p in packets)
        StoredProgress(
          studentId: p.studentId,
          contentItemId: p.contentItemId,
          furthestPositionMs: p.furthestPositionMs,
          watchedMs: p.watchedMs,
          completed: p.completed,
        ),
    ];
  }
}

/// The aggregator's sheet, faked: it closes with [outcome].
class FakeCheckoutLauncher implements CheckoutLauncher {
  CheckoutOutcome outcome = CheckoutOutcome.completed;
  final opened = <({Checkout checkout, String description})>[];

  @override
  Future<CheckoutOutcome> open(
    Checkout checkout, {
    required String description,
  }) async {
    opened.add((checkout: checkout, description: description));
    return outcome;
  }
}

// ------------------------------------------------------------------- video

/// A video player the test drives: [at] moves it.
class FakeLessonVideo extends LessonVideo {
  FakeLessonVideo(this.url);

  final Uri url;
  bool _initialized = false;
  bool _playing = false;
  bool _error = false;
  Duration _position = Duration.zero;
  Duration total = const Duration(minutes: 10);
  final seeks = <Duration>[];
  bool disposed = false;

  /// Where the player is now, and whether it is playing.
  void at(Duration position, {bool? playing, bool error = false}) {
    _position = position;
    if (playing != null) _playing = playing;
    _error = error;
    notifyListeners();
  }

  @override
  Future<void> initialize() async => _initialized = true;
  @override
  Future<void> play() async {
    _playing = true;
    notifyListeners();
  }

  @override
  Future<void> pause() async {
    _playing = false;
    notifyListeners();
  }

  @override
  Future<void> seekTo(Duration position) async {
    seeks.add(position);
    _position = position;
  }

  @override
  bool get isInitialized => _initialized;
  @override
  bool get isPlaying => _playing;
  @override
  bool get hasError => _error;
  @override
  Duration get position => _position;
  @override
  Duration get duration => total;
  @override
  double get aspectRatio => 16 / 9;
  @override
  Widget view() => const SizedBox(key: Key('video-view'));

  @override
  void dispose() {
    disposed = true;
    super.dispose();
  }
}

/// Every video the lesson screen made, in order.
class FakeVideos {
  final made = <FakeLessonVideo>[];

  FakeLessonVideo get last => made.last;

  LessonVideo create(Uri url) {
    final video = FakeLessonVideo(url);
    made.add(video);
    return video;
  }
}
