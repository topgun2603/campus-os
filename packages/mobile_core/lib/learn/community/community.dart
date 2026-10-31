import 'package:ai_school_api/ai_school_api.dart' as api;
import 'package:dio/dio.dart';
import 'package:flutter_riverpod/flutter_riverpod.dart';

import '../../api.dart';
import '../../auth/auth_interceptor.dart';
import '../learn_failure.dart';

/// A course's reviews and doubts in the learning app (S4-MOB-10), read and
/// written through the same API as the website (S4-API-34, S4-API-35).
/// Plain JSON, as the lesson content is: a handful of fields each.
///
/// Every list pages by number - `page`, `pageSize`, and a total - so the
/// screens grow a list as the learner scrolls and say how many there are.

// ------------------------------------------------------------------ reviews

class ReviewReply {
  const ReviewReply({required this.body, required this.sellerName});
  final String body;
  final String sellerName;
}

class CourseReview {
  const CourseReview({
    required this.id,
    required this.stars,
    required this.reviewerName,
    required this.createdAt,
    this.body,
    this.edited = false,
    this.reply,
    this.hidden = false,
  });

  factory CourseReview.fromJson(Map<String, dynamic> j) {
    final reply = (j['reply'] as Map?)?.cast<String, dynamic>();
    return CourseReview(
      id: j['id'] as String,
      stars: ((j['stars'] as num?) ?? 1).toInt().clamp(1, 5),
      body: j['body'] as String?,
      reviewerName: (j['reviewerName'] as String?) ?? '',
      createdAt:
          DateTime.tryParse((j['createdAt'] as String?) ?? '') ??
          DateTime(2000),
      edited: j['editedAt'] != null,
      hidden: j['status'] == 'hidden',
      reply: reply == null
          ? null
          : ReviewReply(
              body: (reply['body'] as String?) ?? '',
              sellerName: (reply['sellerName'] as String?) ?? '',
            ),
    );
  }

  final String id;
  final int stars;
  final String? body;
  final String reviewerName;
  final DateTime createdAt;
  final bool edited;
  final ReviewReply? reply;

  /// The writer's own, taken down by the platform.
  final bool hidden;
}

class RatingSummary {
  const RatingSummary({
    required this.count,
    required this.byStars,
    this.average,
  });

  factory RatingSummary.fromJson(Map<String, dynamic>? j) {
    final raw = (j?['byStars'] as List?) ?? const [];
    return RatingSummary(
      average: (j?['average'] as num?)?.toDouble(),
      count: ((j?['count'] as num?) ?? 0).toInt(),
      byStars: [
        for (var i = 0; i < 5; i++)
          i < raw.length ? (raw[i] as num).toInt() : 0,
      ],
    );
  }

  final double? average;
  final int count;

  /// 1 to 5 stars, in that order.
  final List<int> byStars;
}

class Paged<T> {
  const Paged({
    required this.items,
    required this.total,
    required this.page,
    required this.pageSize,
  });
  final List<T> items;
  final int total;
  final int page;
  final int pageSize;
  bool get hasMore => page * pageSize < total;
}

class ReviewPage extends Paged<CourseReview> {
  const ReviewPage({
    required super.items,
    required super.total,
    required super.page,
    required super.pageSize,
    required this.summary,
  });
  final RatingSummary summary;
}

class MyReview {
  const MyReview({required this.mayReview, this.review});
  final bool mayReview;
  final CourseReview? review;
}

// ------------------------------------------------------------------- doubts

class DoubtSummary {
  const DoubtSummary({
    required this.id,
    required this.title,
    required this.body,
    required this.authorName,
    required this.mine,
    required this.commentCount,
    required this.answered,
    required this.hidden,
    required this.lastActivityAt,
    this.lessonId,
    this.lessonTitle,
  });

  factory DoubtSummary.fromJson(Map<String, dynamic> j) => DoubtSummary(
    id: j['id'] as String,
    title: (j['title'] as String?) ?? '',
    body: (j['body'] as String?) ?? '',
    authorName: (j['authorName'] as String?) ?? '',
    mine: j['mine'] == true,
    lessonId: j['lessonId'] as String?,
    lessonTitle: j['lessonTitle'] as String?,
    commentCount: ((j['commentCount'] as num?) ?? 0).toInt(),
    answered: j['answered'] == true,
    hidden: j['status'] == 'hidden',
    lastActivityAt:
        DateTime.tryParse((j['lastActivityAt'] as String?) ?? '') ??
        DateTime(2000),
  );

  final String id;
  final String title;
  final String body;
  final String authorName;
  final bool mine;
  final String? lessonId;
  final String? lessonTitle;
  final int commentCount;
  final bool answered;
  final bool hidden;
  final DateTime lastActivityAt;
}

class DoubtReply {
  const DoubtReply({
    required this.id,
    required this.byTeacher,
    required this.authorName,
    required this.mine,
    required this.body,
    required this.isAnswer,
    required this.createdAt,
  });

  final String id;
  final bool byTeacher;
  final String authorName;
  final bool mine;
  final String body;
  final bool isAnswer;
  final DateTime createdAt;
}

class DoubtThread {
  const DoubtThread({
    required this.doubt,
    required this.replies,
    required this.mayMarkAnswer,
  });

  factory DoubtThread.fromJson(Map<String, dynamic> j) => DoubtThread(
    doubt: DoubtSummary.fromJson(j),
    mayMarkAnswer: j['mayMarkAnswer'] == true,
    replies: [
      for (final c in (j['comments'] as List?) ?? const [])
        DoubtReply(
          id: (c as Map)['id'] as String,
          byTeacher: c['authorKind'] == 'creator',
          authorName: (c['authorName'] as String?) ?? '',
          mine: c['mine'] == true,
          body: (c['body'] as String?) ?? '',
          isAnswer: c['isAnswer'] == true,
          createdAt:
              DateTime.tryParse((c['createdAt'] as String?) ?? '') ??
              DateTime(2000),
        ),
    ],
  );

  final DoubtSummary doubt;
  final List<DoubtReply> replies;
  final bool mayMarkAnswer;
}

class DoubtPage extends Paged<DoubtSummary> {
  const DoubtPage({
    required super.items,
    required super.total,
    required super.page,
    required super.pageSize,
    required this.answered,
    required this.unanswered,
  });
  final int answered;
  final int unanswered;
}

/// What the doubts list is narrowed to.
class DoubtFilter {
  const DoubtFilter({this.lessonId, this.answered, this.mine = false});
  final String? lessonId;
  final bool? answered;
  final bool mine;

  DoubtFilter copy({
    String? Function()? lessonId,
    bool? Function()? answered,
    bool? mine,
  }) => DoubtFilter(
    lessonId: lessonId == null ? this.lessonId : lessonId(),
    answered: answered == null ? this.answered : answered(),
    mine: mine ?? this.mine,
  );

  @override
  bool operator ==(Object other) =>
      other is DoubtFilter &&
      other.lessonId == lessonId &&
      other.answered == answered &&
      other.mine == mine;

  @override
  int get hashCode => Object.hash(lessonId, answered, mine);
}

// ------------------------------------------------------------------ gateway

abstract interface class CommunityGateway {
  /// The course page's reviews, by the course's public address. [stars]
  /// narrows to those stars; the summary always counts every review.
  Future<ReviewPage> reviews(String slug, {int page = 1, int? stars});
  Future<MyReview> myReview(String seatId);
  Future<CourseReview> writeReview(
    String seatId, {
    required int stars,
    String? body,
  });
  Future<void> removeReview(String seatId);

  Future<DoubtPage> doubts(String seatId, DoubtFilter filter, {int page = 1});
  Future<DoubtThread> thread(String seatId, String doubtId);
  Future<DoubtThread> ask(
    String seatId, {
    required String title,
    required String body,
    String? lessonId,
    required String idempotencyKey,
  });
  Future<DoubtThread> reply(
    String seatId,
    String doubtId, {
    required String body,
    required String idempotencyKey,
  });
  Future<DoubtThread> markAnswer(
    String seatId,
    String doubtId,
    String? commentId,
  );
}

final communityGatewayProvider = Provider<CommunityGateway>(
  (ref) => ApiCommunityGateway(ref.watch(apiProvider)),
);

const _pageSize = 10;

class ApiCommunityGateway implements CommunityGateway {
  ApiCommunityGateway(api.AiSchoolApi client) : _dio = signedInDio(client.dio);

  final Dio _dio;

  Future<T> _guard<T>(Future<T> Function() call) async {
    try {
      return await call();
    } on Object catch (error) {
      throw LearnFailure.of(error);
    }
  }

  Map<String, dynamic> _map(Response<dynamic> r) =>
      (r.data as Map).cast<String, dynamic>();

  @override
  Future<ReviewPage> reviews(String slug, {int page = 1, int? stars}) =>
      _guard(() async {
        final j = _map(
          await _dio.get<dynamic>(
            '/v1/market/courses/$slug/reviews',
            queryParameters: {
              'page': page,
              'pageSize': _pageSize,
              if (stars != null) 'stars': '$stars',
            },
          ),
        );
        return ReviewPage(
          items: [
            for (final r in (j['items'] as List?) ?? const [])
              CourseReview.fromJson((r as Map).cast<String, dynamic>()),
          ],
          total: ((j['total'] as num?) ?? 0).toInt(),
          page: ((j['page'] as num?) ?? page).toInt(),
          pageSize: ((j['pageSize'] as num?) ?? _pageSize).toInt(),
          summary: RatingSummary.fromJson(
            (j['summary'] as Map?)?.cast<String, dynamic>(),
          ),
        );
      });

  @override
  Future<MyReview> myReview(String seatId) => _guard(() async {
    final j = _map(
      await _dio.get<dynamic>('/v1/open/purchases/$seatId/review'),
    );
    final r = (j['review'] as Map?)?.cast<String, dynamic>();
    return MyReview(
      mayReview: j['mayReview'] == true,
      review: r == null ? null : CourseReview.fromJson(r),
    );
  });

  @override
  Future<CourseReview> writeReview(
    String seatId, {
    required int stars,
    String? body,
  }) => _guard(() async {
    final j = _map(
      await _dio.put<dynamic>(
        '/v1/open/purchases/$seatId/review',
        data: {
          'stars': stars,
          'body': (body?.trim().isEmpty ?? true) ? null : body!.trim(),
        },
      ),
    );
    return CourseReview.fromJson(j);
  });

  @override
  Future<void> removeReview(String seatId) => _guard(() async {
    await _dio.delete<dynamic>('/v1/open/purchases/$seatId/review');
  });

  @override
  Future<DoubtPage> doubts(String seatId, DoubtFilter filter, {int page = 1}) =>
      _guard(() async {
        final j = _map(
          await _dio.get<dynamic>(
            '/v1/open/purchases/$seatId/doubts',
            queryParameters: {
              'page': page,
              'pageSize': _pageSize,
              if (filter.lessonId != null) 'lessonId': filter.lessonId,
              if (filter.answered != null) 'answered': '${filter.answered}',
              if (filter.mine) 'mine': 'true',
            },
          ),
        );
        final f = (j['facets'] as Map?)?.cast<String, dynamic>();
        return DoubtPage(
          items: [
            for (final d in (j['items'] as List?) ?? const [])
              DoubtSummary.fromJson((d as Map).cast<String, dynamic>()),
          ],
          total: ((j['total'] as num?) ?? 0).toInt(),
          page: ((j['page'] as num?) ?? page).toInt(),
          pageSize: ((j['pageSize'] as num?) ?? _pageSize).toInt(),
          answered: ((f?['answered'] as num?) ?? 0).toInt(),
          unanswered: ((f?['unanswered'] as num?) ?? 0).toInt(),
        );
      });

  @override
  Future<DoubtThread> thread(String seatId, String doubtId) => _guard(
    () async => DoubtThread.fromJson(
      _map(
        await _dio.get<dynamic>('/v1/open/purchases/$seatId/doubts/$doubtId'),
      ),
    ),
  );

  @override
  Future<DoubtThread> ask(
    String seatId, {
    required String title,
    required String body,
    String? lessonId,
    required String idempotencyKey,
  }) => _guard(() async {
    final r = await _dio.post<dynamic>(
      '/v1/open/purchases/$seatId/doubts',
      data: {
        'title': title.trim(),
        'body': body.trim(),
        'lessonId': ?lessonId,
        'idempotencyKey': idempotencyKey,
      },
    );
    return DoubtThread.fromJson(_map(r));
  });

  @override
  Future<DoubtThread> reply(
    String seatId,
    String doubtId, {
    required String body,
    required String idempotencyKey,
  }) => _guard(() async {
    final r = await _dio.post<dynamic>(
      '/v1/open/purchases/$seatId/doubts/$doubtId/comments',
      data: {'body': body.trim(), 'idempotencyKey': idempotencyKey},
    );
    return DoubtThread.fromJson(_map(r));
  });

  @override
  Future<DoubtThread> markAnswer(
    String seatId,
    String doubtId,
    String? commentId,
  ) => _guard(() async {
    final r = await _dio.post<dynamic>(
      '/v1/open/purchases/$seatId/doubts/$doubtId/answer',
      data: {'commentId': commentId},
    );
    return DoubtThread.fromJson(_map(r));
  });
}
