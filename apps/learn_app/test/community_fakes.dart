import 'package:ai_school_mobile_core/learn/community/community.dart';
import 'package:ai_school_mobile_core/learn/learn_failure.dart';
import 'package:ai_school_mobile_core/learn/learn_models.dart';

import 'learn_fakes.dart';

/// The course's reviews and doubts (S4-MOB-10), faked: what each call was
/// asked, and a failure to throw instead when one is set.

final at = DateTime(2026, 10, 22, 8);

CourseReview review(
  String id,
  int stars,
  String? body, {
  String name = 'Meena',
  ReviewReply? reply,
}) => CourseReview(
  id: id,
  stars: stars,
  body: body,
  reviewerName: name,
  createdAt: at,
  reply: reply,
);

DoubtSummary doubt(
  String id,
  String title, {
  bool answered = false,
  int replies = 0,
  bool mine = false,
  String? lesson,
}) => DoubtSummary(
  id: id,
  title: title,
  body: 'Where does it come from? \$2a\$ in the formula.',
  authorName: 'Arun',
  mine: mine,
  commentCount: replies,
  answered: answered,
  hidden: false,
  lastActivityAt: at,
  lessonId: lesson == null ? null : 'item-1',
  lessonTitle: lesson,
);

class FakeCommunity implements CommunityGateway {
  final reviewQueries = <({int page, int? stars})>[];
  final doubtQueries = <DoubtFilter>[];
  final written = <({int stars, String? body})>[];
  final asked = <({String title, String lessonId, String key})>[];
  final replies = <({String body, String key})>[];
  final marked = <String?>[];
  LearnFailure? writeFailure;
  MyReview mine = const MyReview(mayReview: true);

  List<CourseReview> all = [
    review(
      'r1',
      5,
      'Clear and patient. The worked examples made it click.',
      reply: const ReviewReply(body: 'Thank you!', sellerName: 'Meera Pillai'),
    ),
    review('r2', 4, 'Good, but lesson 2 is a little fast.', name: 'Arun'),
    review('r3', 2, null, name: 'Dev'),
  ];

  @override
  Future<ReviewPage> reviews(String slug, {int page = 1, int? stars}) async {
    reviewQueries.add((page: page, stars: stars));
    final found = stars == null
        ? all
        : all.where((r) => r.stars == stars).toList();
    final pageItems = found.skip((page - 1) * 2).take(2).toList();
    return ReviewPage(
      items: pageItems,
      total: found.length,
      page: page,
      pageSize: 2,
      summary: const RatingSummary(
        average: 4.1,
        count: 12,
        byStars: [1, 1, 1, 3, 6],
      ),
    );
  }

  @override
  Future<MyReview> myReview(String seatId) async => mine;

  @override
  Future<CourseReview> writeReview(
    String seatId, {
    required int stars,
    String? body,
  }) async {
    if (writeFailure != null) throw writeFailure!;
    written.add((stars: stars, body: body));
    mine = MyReview(
      mayReview: true,
      review: review('mine', stars, body, name: 'Kavya'),
    );
    return mine.review!;
  }

  @override
  Future<void> removeReview(String seatId) async =>
      mine = const MyReview(mayReview: true);

  List<DoubtSummary> doubts_ = [
    doubt(
      'd1',
      'Why is the discriminant negative here?',
      answered: true,
      replies: 2,
      lesson: 'What is speed?',
    ),
    doubt('d2', 'How do I choose the middle-term split?', replies: 1),
    doubt('d3', 'Is completing the square on the board exam?', mine: true),
  ];

  @override
  Future<DoubtPage> doubts(
    String seatId,
    DoubtFilter filter, {
    int page = 1,
  }) async {
    doubtQueries.add(filter);
    final found = doubts_
        .where(
          (d) =>
              (filter.answered == null || d.answered == filter.answered) &&
              (!filter.mine || d.mine) &&
              (filter.lessonId == null || d.lessonId == filter.lessonId),
        )
        .toList();
    return DoubtPage(
      items: found,
      total: found.length,
      page: 1,
      pageSize: 10,
      answered: 1,
      unanswered: 2,
    );
  }

  DoubtThread threadOf(String id, {String? answer}) => DoubtThread(
    doubt: doubts_.firstWhere(
      (d) => d.id == id,
      orElse: () => doubt(id, 'A new doubt', mine: true),
    ),
    mayMarkAnswer: true,
    replies: [
      DoubtReply(
        id: 'c1',
        byTeacher: false,
        authorName: 'Dev',
        mine: false,
        body: 'I think it means no real roots?',
        isAnswer: answer == 'c1',
        createdAt: at,
      ),
      DoubtReply(
        id: 'c2',
        byTeacher: true,
        authorName: 'Meera Pillai',
        mine: false,
        body: 'Yes - when \$D < 0\$ there are **no real roots**.',
        isAnswer: answer == 'c2',
        createdAt: at,
      ),
    ],
  );

  @override
  Future<DoubtThread> thread(String seatId, String doubtId) async =>
      threadOf(doubtId, answer: 'c2');

  @override
  Future<DoubtThread> ask(
    String seatId, {
    required String title,
    required String body,
    String? lessonId,
    required String idempotencyKey,
  }) async {
    asked.add((title: title, lessonId: lessonId ?? '', key: idempotencyKey));
    return threadOf('new');
  }

  @override
  Future<DoubtThread> reply(
    String seatId,
    String doubtId, {
    required String body,
    required String idempotencyKey,
  }) async {
    replies.add((body: body, key: idempotencyKey));
    return threadOf(doubtId, answer: 'c2');
  }

  @override
  Future<DoubtThread> markAnswer(
    String seatId,
    String doubtId,
    String? commentId,
  ) async {
    marked.add(commentId);
    return threadOf(doubtId, answer: commentId);
  }
}

/// The motion course, held, with its public address and its rating.
const heldMotion = CourseDetail(
  course: Course(
    id: 'course-motion',
    title: 'Motion and measurement',
    summary: 'Speed, distance and time, with experiments you can do at home.',
    lessonCount: 2,
    slug: 'motion-and-measurement',
    ratingAverage: 4.1,
    ratingCount: 12,
  ),
  ownerName: 'Meera Pillai',
  lessons: [lessonOne, lessonTwo],
  seatId: 'seat-1',
);
