import 'package:campus_os_api/campus_os_api.dart' as api;
import 'package:dio/dio.dart';
import 'package:flutter_riverpod/flutter_riverpod.dart';

import 'package:campus_os_mobile_core/api.dart';
import 'package:campus_os_mobile_core/auth/auth_interceptor.dart';

/// One short on the feed (S4-MOB-05, ADR-0024): what the public API sends,
/// nothing more. No tenant and no playback id ever reach the phone.
class FeedShort {
  const FeedShort({
    required this.id,
    required this.caption,
    required this.durationSeconds,
    required this.sellerName,
    required this.sellerSlug,
    required this.thumbnailVersion,
    this.courseSlug,
    this.courseTitle,
    this.courseTotalPaise,
    this.likeCount = 0,
  });

  factory FeedShort.fromJson(Map<String, dynamic> j) {
    final seller = (j['seller'] as Map?)?.cast<String, dynamic>() ?? const {};
    final course = (j['course'] as Map?)?.cast<String, dynamic>();
    return FeedShort(
      id: j['id'] as String,
      caption: (j['caption'] as String?) ?? '',
      durationSeconds: (j['durationSeconds'] as num?)?.toInt() ?? 0,
      sellerName: (seller['name'] as String?) ?? '',
      sellerSlug: seller['slug'] as String?,
      thumbnailVersion: (j['thumbnailVersion'] as String?) ?? '0',
      courseSlug: course?['slug'] as String?,
      courseTitle: course?['title'] as String?,
      courseTotalPaise: (course?['totalPaise'] as num?)?.toInt(),
      likeCount: (j['likeCount'] as num?)?.toInt() ?? 0,
    );
  }

  final String id;
  final String caption;
  final int durationSeconds;
  final String sellerName;
  final String? sellerSlug;
  final String thumbnailVersion;
  final String? courseSlug;
  final String? courseTitle;
  final int? courseTotalPaise;

  /// How many accounts like it (S4-API-36). Who they are is never sent.
  final int likeCount;
}

/// A like as the API answers it: whether this account likes it now, and the
/// count after.
class ShortLike {
  const ShortLike({required this.liked, required this.count});
  final bool liked;
  final int count;
}

class ShortsPage {
  const ShortsPage(this.items, this.nextCursor);
  final List<FeedShort> items;
  final String? nextCursor;
}

/// Why a shorts call did not succeed, in the screen's terms.
enum ShortsFailureKind { offline, notFound, already, signIn, server }

class ShortsFailure implements Exception {
  const ShortsFailure(this.kind);
  final ShortsFailureKind kind;

  factory ShortsFailure.of(Object error) {
    if (error is ShortsFailure) return error;
    if (error is DioException) {
      switch (error.type) {
        case DioExceptionType.connectionTimeout:
        case DioExceptionType.sendTimeout:
        case DioExceptionType.receiveTimeout:
        case DioExceptionType.connectionError:
          return const ShortsFailure(ShortsFailureKind.offline);
        default:
          break;
      }
      return ShortsFailure(switch (error.response?.statusCode) {
        404 => ShortsFailureKind.notFound,
        409 => ShortsFailureKind.already,
        401 || 403 => ShortsFailureKind.signIn,
        _ => ShortsFailureKind.server,
      });
    }
    return const ShortsFailure(ShortsFailureKind.server);
  }
}

abstract interface class ShortsGateway {
  Future<ShortsPage> feed({String? cursor});

  /// A short-lived HLS URL for one short on the feed.
  Future<Uri> playback(String id);

  /// The thumbnail's address, asked with its version so a new one is new.
  Uri thumbnail(FeedShort short);

  Future<void> report(String id, String reason);

  /// Likes the short, or stops liking it (S4-API-36). Idempotent.
  Future<ShortLike> setLike(String id, {required bool like});

  /// Which of [ids] this account likes: the feed itself is public.
  Future<Set<String>> liked(List<String> ids);

  /// The id the course screen opens, from the slug the feed carries.
  Future<String> courseId(String slug);
}

final shortsGatewayProvider = Provider<ShortsGateway>(
  (ref) =>
      ApiShortsGateway(ref.watch(apiProvider), ref.watch(apiBaseUrlProvider)),
);

/// Plain JSON, as chat is: the feed is a handful of fields.
class ApiShortsGateway implements ShortsGateway {
  ApiShortsGateway(api.CampusOsApi client, this._base)
    : _dio = client.dio,
      _signedIn = signedInDio(client.dio);

  final Dio _dio;
  final Dio _signedIn;
  final String _base;

  Future<T> _guard<T>(Future<T> Function() call) async {
    try {
      return await call();
    } on Object catch (error) {
      throw ShortsFailure.of(error);
    }
  }

  @override
  Future<ShortsPage> feed({String? cursor}) => _guard(() async {
    final r = await _dio.get<dynamic>(
      '/v1/market/shorts',
      queryParameters: {'cursor': ?cursor},
    );
    final body = (r.data as Map).cast<String, dynamic>();
    return ShortsPage([
      for (final s in (body['items'] as List?) ?? const [])
        FeedShort.fromJson((s as Map).cast<String, dynamic>()),
    ], body['nextCursor'] as String?);
  });

  @override
  Future<Uri> playback(String id) => _guard(() async {
    final r = await _dio.get<dynamic>('/v1/market/shorts/$id/playback');
    return Uri.parse((r.data as Map)['url'] as String);
  });

  @override
  Uri thumbnail(FeedShort short) => Uri.parse(
    '$_base/v1/market/shorts/${short.id}/thumbnail?v=${Uri.encodeQueryComponent(short.thumbnailVersion)}',
  );

  @override
  Future<String> courseId(String slug) => _guard(() async {
    final r = await _dio.get<dynamic>(
      '/v1/market/courses/${Uri.encodeComponent(slug)}',
    );
    return (r.data as Map)['id'] as String;
  });

  @override
  Future<void> report(String id, String reason) => _guard(() async {
    await _signedIn.post<dynamic>(
      '/v1/open/shorts/$id/reports',
      data: {'reason': reason},
    );
  });

  @override
  Future<ShortLike> setLike(String id, {required bool like}) =>
      _guard(() async {
        final path = '/v1/open/shorts/$id/like';
        final r = like
            ? await _signedIn.put<dynamic>(path)
            : await _signedIn.delete<dynamic>(path);
        final body = (r.data as Map).cast<String, dynamic>();
        return ShortLike(
          liked: body['liked'] as bool? ?? like,
          count: (body['likeCount'] as num?)?.toInt() ?? 0,
        );
      });

  @override
  Future<Set<String>> liked(List<String> ids) => _guard(() async {
    if (ids.isEmpty) return const <String>{};
    final r = await _signedIn.get<dynamic>(
      '/v1/open/shorts/liked',
      queryParameters: {'ids': ids.take(50).join(',')},
    );
    return {
      for (final id in ((r.data as Map)['liked'] as List?) ?? const [])
        id as String,
    };
  });
}
