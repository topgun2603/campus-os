import 'dart:convert';

import 'package:campus_os_mobile_core/api.dart';
import 'package:campus_os_mobile_core/auth/auth_controller.dart';
import 'package:campus_os_mobile_core/learn/learn_failure.dart';
import 'package:campus_os_mobile_core/learn/learn_gateway.dart';
import 'package:campus_os_mobile_core/learn/learn_models.dart';
import 'package:campus_os_mobile_core/store.dart';
import 'package:campus_os_mobile_core/upgrade/upgrade_gate.dart';
import 'package:dio/dio.dart';
import 'package:flutter_riverpod/flutter_riverpod.dart';
import 'package:flutter_test/flutter_test.dart';

import 'support.dart';

typedef Answer = ({int status, Object? body});

/// The real generated client and the real token interceptor, over a fake
/// server, so what is tested is the wire: paths, bodies and status codes.
Future<(ApiLearnGateway, FakeHttp)> gatewayOver(
  Answer Function(RequestOptions request) handle,
) async {
  final http = FakeHttp(handle);
  final container = ProviderContainer(
    overrides: [
      appBuildProvider.overrideWith((ref) async => 0),
      keyValueStoreProvider.overrideWithValue(
        MemoryKeyValueStore({StoreKeys.session: storedSession()}),
      ),
      authGatewayProvider.overrideWithValue(FakeAuthGateway()),
      apiBaseUrlProvider.overrideWithValue('https://api.example.test'),
      httpClientAdapterProvider.overrideWithValue(http),
    ],
  );
  addTearDown(container.dispose);
  await container.read(authControllerProvider.future);
  return (ApiLearnGateway(container.read(apiProvider)), http);
}

Map<String, Object?> courseJson(
  String id,
  String title,
  String classId,
  String subjectId,
) => {
  'id': id,
  'branchId': '00000000-0000-0000-0000-00000000000b',
  'title': title,
  'summary': null,
  'academicYear': '2026-27',
  'status': 'published',
  'itemCount': 4,
  'activeEnrolments': 38,
  'classId': classId,
  'subjectId': subjectId,
  'publishedAt': '2026-10-01T00:00:00.000Z',
};

Map<String, Object?> academicClass(
  String id,
  String name,
  int ordinal, {
  bool active = true,
}) => {
  'id': id,
  'name': name,
  'ordinal': ordinal,
  'academicYear': '2026-27',
  'branchId': '00000000-0000-0000-0000-00000000000b',
  'active': active,
  'sections': <Object?>[],
};

Map<String, Object?> academicSubject(String id, String name, int ordinal) => {
  'id': id,
  'code': name.substring(0, 3).toUpperCase(),
  'name': name,
  'ordinal': ordinal,
  'academicYear': '2026-27',
  'branchId': '00000000-0000-0000-0000-00000000000b',
  'active': true,
  'classIds': <Object?>[],
};

void main() {
  test(
    'the catalogue: published courses, with names grouped across campuses',
    () async {
      final (gateway, http) = await gatewayOver(
        (r) => switch (r.path) {
          '/v1/learning/courses' => (
            status: 200,
            body: {
              'items': [
                courseJson('c1', 'Quadratics', 'k8a', 'sm'),
                courseJson('c2', 'Motion', 'k8b', 'sp'),
              ],
              'page': 1,
              'pageSize': 200,
              'total': 2,
            },
          ),
          '/v1/academic' => (
            status: 200,
            body: {
              'academicYear': '2026-27',
              'years': ['2026-27'],
              'branches': <Object?>[],
              'classes': [
                academicClass('k8b', 'Grade 8', 8),
                academicClass('k3', 'Grade 3', 3),
                academicClass('k8a', 'Grade 8', 8),
                academicClass('kold', 'Grade 13', 13, active: false),
              ],
              'subjects': [
                academicSubject('sp', 'Physics', 2),
                academicSubject('sm', 'Mathematics', 1),
              ],
            },
          ),
          _ => (status: 500, body: null),
        },
      );

      final catalogue = await gateway.catalogue();

      final list = http.seen.firstWhere(
        (r) => r.path == '/v1/learning/courses',
      );
      expect(list.queryParameters['status'], 'published');
      expect(list.headers['Authorization'], 'Bearer access-stored');
      expect(
        [for (final c in catalogue.courses) c.title],
        ['Quadratics', 'Motion'],
      );
      // In the school's order; one "Grade 8" for both campuses; retired left out.
      expect(
        [for (final c in catalogue.classes) c.name],
        ['Grade 3', 'Grade 8'],
      );
      expect(catalogue.classes.last.ids, {'k8a', 'k8b'});
      expect(
        [for (final s in catalogue.subjects) s.name],
        ['Mathematics', 'Physics'],
      );
      expect(catalogue.subjectName('sp'), 'Physics');
    },
  );

  test(
    'a person who cannot read the year still gets the courses, without chips',
    () async {
      final (gateway, _) = await gatewayOver(
        (r) => switch (r.path) {
          '/v1/learning/courses' => (
            status: 200,
            body: {
              'items': [courseJson('c1', 'Quadratics', 'k8a', 'sm')],
              'page': 1,
              'pageSize': 200,
              'total': 1,
            },
          ),
          _ => (
            status: 403,
            body: {'message': 'No read access to student records.'},
          ),
        },
      );

      final catalogue = await gateway.catalogue();
      expect(catalogue.courses, hasLength(1));
      expect(catalogue.classes, isEmpty);
    },
  );

  test('a refused catalogue is forbidden, not empty', () async {
    final (gateway, _) = await gatewayOver(
      (_) => (status: 403, body: {'message': 'No access to the LMS.'}),
    );
    await expectLater(
      gateway.catalogue(),
      throwsA(
        isA<LearnFailure>().having(
          (f) => f.kind,
          'kind',
          LearnFailureKind.forbidden,
        ),
      ),
    );
  });

  test('a course with no listing is not for sale, not an error', () async {
    final (gateway, _) = await gatewayOver(
      (_) => (status: 404, body: {'message': 'The course is not for sale.'}),
    );
    expect(await gateway.price('c1'), isNull);
  });

  test('the price is the server’s, to the paisa', () async {
    final (gateway, _) = await gatewayOver(
      (_) => (
        status: 200,
        body: {
          'id': 'l1',
          'courseId': 'c1',
          'pricePaise': 49900,
          'gstRateBp': 1800,
          'taxPaise': 8982,
          'totalPaise': 58882,
          'hsnSac': '999293',
          'creatorUserId': 'u1',
          'creatorShareBp': 7000,
          'onSale': true,
          'creatorName': 'Meera Pillai',
        },
      ),
    );
    final price = (await gateway.price('c1'))!;
    expect(price.totalPaise, 58882);
    expect(price.taxPaise, 8982);
    expect(price.creatorName, 'Meera Pillai');
  });

  test('buying names the child and nothing about money', () async {
    final (gateway, http) = await gatewayOver(
      (_) => (
        status: 201,
        body: {
          'purchaseId': 'p1',
          'paymentId': 'pay1',
          'orderId': 'order_X',
          'seats': 1,
          'pricePaise': 49900,
          'taxPaise': 8982,
          'amountPaise': 58882,
          'currency': 'INR',
          'keyId': 'rzp_test_1',
        },
      ),
    );
    final checkout = await gateway.buy(
      courseId: 'c1',
      studentId: 'child-kavya',
    );

    final sent = http.seen.single;
    expect(sent.method, 'POST');
    expect(sent.path, '/v1/learning/purchases');
    final body = jsonDecode(jsonEncode(sent.data)) as Map<String, dynamic>;
    expect(body, {'courseId': 'c1', 'studentId': 'child-kavya'});
    expect(checkout.orderId, 'order_X');
    expect(checkout.amountPaise, 58882);
  });

  test('status codes become the failures the screens draw', () async {
    for (final (status, kind) in [
      (402, LearnFailureKind.notEntitled),
      (403, LearnFailureKind.forbidden),
      (404, LearnFailureKind.notFound),
      (409, LearnFailureKind.alreadyHeld),
      (422, LearnFailureKind.notForSale),
      (500, LearnFailureKind.server),
    ]) {
      final (gateway, _) = await gatewayOver(
        (_) => (status: status, body: {'message': 'no'}),
      );
      await expectLater(
        gateway.playback('item-1'),
        throwsA(isA<LearnFailure>().having((f) => f.kind, 'kind', kind)),
        reason: '$status',
      );
    }
  });

  test('a dropped connection is offline', () {
    final error = DioException(
      requestOptions: RequestOptions(path: '/v1/learning/courses'),
      type: DioExceptionType.connectionError,
    );
    expect(LearnFailure.of(error).kind, LearnFailureKind.offline);
  });

  test(
    'progress goes as the contract shapes it, and the stored row comes back',
    () async {
      final (gateway, http) = await gatewayOver(
        (_) => (
          status: 201,
          body: {
            'records': [
              {
                'studentId': 'child-kavya',
                'contentItemId': 'item-1',
                'furthestPositionMs': 600000,
                'watchedMs': 5000,
                'firstOpenedAt': '2026-10-22T05:00:00.000Z',
                'attempts': 0,
                'completedAt': null,
              },
            ],
            'skipped': 0,
          },
        ),
      );
      final stored = await gateway.syncProgress([
        ProgressPacket(
          studentId: 'child-kavya',
          contentItemId: 'item-1',
          furthestPositionMs: 700000,
          watchedMs: 5000,
          completed: false,
          clientTs: DateTime.utc(2026, 10, 22, 5),
          idempotencyKey: 'progress:child-kavya:item-1:3',
        ),
      ]);

      final body =
          jsonDecode(jsonEncode(http.seen.single.data)) as Map<String, dynamic>;
      expect(body['packets'], [
        {
          'clientTs': '2026-10-22T05:00:00.000Z',
          'completed': false,
          'contentItemId': 'item-1',
          'furthestPositionMs': 700000,
          'idempotencyKey': 'progress:child-kavya:item-1:3',
          'studentId': 'child-kavya',
          'watchedMs': 5000,
        },
      ]);
      // Clamped by the server to the end of the film, and that is what is kept.
      expect(stored.single.furthestPositionMs, 600000);
    },
  );
}
