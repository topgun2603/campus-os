import 'package:ai_school_mobile/src/learn_app/shorts/shorts_gateway.dart';

/// A shorts feed a test sets up, recording what was asked (S4-MOB-05).
class FakeShortsGateway implements ShortsGateway {
  FakeShortsGateway({List<FeedShort>? items, this.failure, this.reportFailure})
    : items = items ?? [demoShort()];

  final List<FeedShort> items;
  ShortsFailure? failure;
  ShortsFailure? reportFailure;
  final played = <String>[];
  final reports = <(String, String)>[];
  final courseLookups = <String>[];

  @override
  Future<ShortsPage> feed({String? cursor}) async {
    final f = failure;
    if (f != null) throw f;
    return ShortsPage(items, null);
  }

  @override
  Future<Uri> playback(String id) async {
    played.add(id);
    return Uri.parse('https://stream.example.test/$id.m3u8?token=t');
  }

  @override
  Uri thumbnail(FeedShort short) => Uri.parse('https://api.example.test/v1/market/shorts/${short.id}/thumbnail');

  @override
  Future<void> report(String id, String reason) async {
    final f = reportFailure;
    if (f != null) throw f;
    reports.add((id, reason));
  }

  @override
  Future<String> courseId(String slug) async {
    courseLookups.add(slug);
    return 'course-for-$slug';
  }
}

FeedShort demoShort({String id = 's1', String? courseSlug = 'quadratics-abc123'}) => FeedShort(
  id: id,
  caption: 'The discriminant in 90 seconds',
  durationSeconds: 87,
  sellerName: 'Meera Iyer',
  sellerSlug: 'meera-iyer-abc123',
  thumbnailVersion: 'c1',
  courseSlug: courseSlug,
  courseTitle: courseSlug == null ? null : 'Quadratics made easy',
  courseTotalPaise: courseSlug == null ? null : 58882,
);
