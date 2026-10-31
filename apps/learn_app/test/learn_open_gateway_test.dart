import 'dart:convert';

import 'package:ai_school_mobile_core/api.dart';
import 'package:ai_school_mobile_core/auth/auth_controller.dart';
import 'package:ai_school_mobile_core/auth/auth_gateway.dart';
import 'package:ai_school_mobile_core/flavor.dart';
import 'package:ai_school_mobile_core/learn/learn_failure.dart';
import 'package:ai_school_mobile_core/learn/learn_gateway.dart';
import 'package:ai_school_mobile_core/learn/learn_models.dart';
import 'package:ai_school_mobile_core/learn_app/open_gateway.dart';
import 'package:ai_school_mobile_core/learn_app/open_models.dart';
import 'package:ai_school_mobile_core/store.dart';
import 'package:ai_school_mobile_core/upgrade/upgrade_gate.dart';
import 'package:dio/dio.dart';
import 'package:flutter_riverpod/flutter_riverpod.dart';
import 'package:flutter_test/flutter_test.dart';

import 'support.dart';

typedef Answer = ({int status, Object? body});

/// The real generated client over a fake server, as learn_gateway_test.dart
/// does for the school's store: what is tested is the wire.
Future<(ProviderContainer, FakeHttp)> over(
  Answer Function(RequestOptions request) handle, {
  Flavor flavor = Flavor.learn,
}) async {
  final http = FakeHttp(handle);
  final container = ProviderContainer(
    overrides: [
      appBuildProvider.overrideWith((ref) async => 0),
      appFlavorProvider.overrideWithValue(flavor),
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
  return (container, http);
}

Future<(OpenLearnGateway, FakeHttp)> storeOver(
  Answer Function(RequestOptions request) handle, {
  String? learnerId,
}) async {
  final (container, http) = await over(handle);
  return (
    OpenLearnGateway(container.read(apiProvider), learnerId: learnerId),
    http,
  );
}

Future<(ApiOpenGateway, FakeHttp)> familyOver(
  Answer Function(RequestOptions request) handle,
) async {
  final (container, http) = await over(handle);
  return (ApiOpenGateway(container.read(apiProvider)), http);
}

Map<String, Object?> networkCourse(
  String id,
  String title, {
  String? subject,
  String? klass,
  String status = 'listed',
}) => {
  'id': id,
  'title': title,
  'summary': null,
  'classLabel': klass,
  'subjectLabel': subject,
  'lessonCount': 3,
  'sellerName': 'Meera Pillai',
  'pricePaise': 49900,
  'gstRateBp': 1800,
  'taxPaise': 8982,
  'totalPaise': 58882,
  'status': status,
  'held': false,
  'refundPolicy': 'Within 7 days, if under 20% is watched.',
  'ratingCount': 0,
};

Map<String, Object?> purchaseJson(
  String id, {
  String courseId = 'c1',
  String? learnerId,
  bool access = true,
  String status = 'paid',
}) => {
  'id': id,
  'courseId': courseId,
  'courseTitle': 'Motion',
  'sellerName': 'Meera Pillai',
  'pricePaise': 49900,
  'taxPaise': 8982,
  'totalPaise': 58882,
  'status': status,
  'access': access,
  'refundable': true,
  'refundableUntil': '2026-10-29T00:00:00.000Z',
  'watchedBp': 1250,
  'createdAt': '2026-10-22T10:00:00.000Z',
  'paidAt': '2026-10-22T10:01:00.000Z',
  'invoiceNumber': 'MP/2627/0007',
  'learnerId': learnerId,
};

Map<String, Object?> lessonJson(
  String id,
  int position, {
  bool done = false,
  bool required = true,
}) => {
  'contentItemId': id,
  'position': position,
  'title': 'Lesson $position',
  'kind': 'video',
  'required': required,
  'lockedUntilPreviousComplete': false,
  'hasMedia': true,
  'durationSeconds': 600,
  'progress': done
      ? {
          'contentItemId': id,
          'furthestPositionMs': 600000,
          'watchedMs': 610000,
          'firstOpenedAt': '2026-10-23T10:00:00.000Z',
          'completedAt': '2026-10-23T10:10:00.000Z',
        }
      : null,
};

Map<String, dynamic> bodyOf(RequestOptions r) =>
    jsonDecode(jsonEncode(r.data)) as Map<String, dynamic>;

ProgressPacket packet(String seat, String lesson, {String key = 'k'}) =>
    ProgressPacket(
      studentId: seat,
      contentItemId: lesson,
      furthestPositionMs: 1000,
      watchedMs: 900,
      completed: false,
      clientTs: DateTime.utc(2026, 10, 28, 10),
      idempotencyKey: '$key:$seat:$lesson',
    );

void main() {
  group('the gateway is chosen by flavor', () {
    test('the learning app reads the open catalogue', () async {
      final (container, _) = await over((_) => (status: 500, body: null));
      expect(container.read(learnGatewayProvider), isA<OpenLearnGateway>());
    });

    test('a school app keeps its school store', () async {
      final (container, _) = await over(
        (_) => (status: 500, body: null),
        flavor: Flavor.parent,
      );
      expect(container.read(learnGatewayProvider), isA<ApiLearnGateway>());
    });
  });

  group('the open store', () {
    test('lists only listed courses, filtered by their labels', () async {
      final (gateway, _) = await storeOver(
        (r) => (
          status: 200,
          body: [
            networkCourse('c1', 'Motion', subject: 'Physics', klass: 'Grade 8'),
            networkCourse('c2', 'Algebra', subject: 'Mathematics'),
            networkCourse('c3', 'Old', subject: 'Physics', status: 'withdrawn'),
          ],
        ),
      );
      final catalogue = await gateway.catalogue();
      expect([for (final c in catalogue.courses) c.id], ['c1', 'c2']);
      expect(
        [for (final s in catalogue.subjects) s.name],
        ['Mathematics', 'Physics'],
      );
      expect(
        catalogue.subjectName(catalogue.courses.first.subjectId),
        'Physics',
      );
      expect(
        filterCourses(
          catalogue,
          const StoreQuery().toggleClass('Grade 8'),
        ).single.id,
        'c1',
      );
    });

    test(
      'the price is the listing\'s, with GST and the refund promise',
      () async {
        final (gateway, _) = await storeOver(
          (r) => (status: 200, body: networkCourse('c1', 'Motion')),
        );
        final price = (await gateway.price('c1'))!;
        expect(price.totalPaise, 58882);
        expect(price.taxPaise, 8982);
        expect(price.refundPolicy, contains('7 days'));
        expect(price.onSale, isTrue);
      },
    );

    test(
      'a course not bought hides its lessons; bought, they come ticked',
      () async {
        var bought = false;
        final (gateway, http) = await storeOver(
          (r) => switch (r.path) {
            '/v1/open/courses/c1' => (
              status: 200,
              body: networkCourse('c1', 'Motion'),
            ),
            '/v1/open/purchases' => (
              status: 200,
              body: [if (bought) purchaseJson('p1')],
            ),
            '/v1/open/purchases/p1/lessons' => (
              status: 200,
              body: {
                'purchaseId': 'p1',
                'courseTitle': 'Motion',
                'sellerName': 'Meera Pillai',
                'watchedBp': 3333,
                'lessons': [
                  lessonJson('l2', 2),
                  lessonJson('l1', 1, done: true),
                ],
              },
            ),
            _ => (status: 500, body: null),
          },
        );

        final before = await gateway.course('c1');
        expect(before.lessonsLocked, isTrue);
        expect(before.lessons, isEmpty);
        expect(before.seatId, isNull);
        expect(before.course.lessonCount, 3);

        bought = true;
        final after = await gateway.course('c1');
        expect(after.lessonsLocked, isFalse);
        expect(after.seatId, 'p1');
        expect([for (final x in after.lessons) x.contentItemId], ['l1', 'l2']);
        expect([for (final x in after.lessons) x.done], [true, false]);

        final progress = (await gateway.progress('c1')).single;
        expect(progress.requiredComplete, 1);
        expect(progress.requiredTotal, 2);
        expect(progress.finished, isFalse);
        expect(http.seen.where((r) => r.path.endsWith('/lessons')), isNotEmpty);
      },
    );

    test('a child\'s seat is not the parent\'s', () async {
      final (gateway, _) = await storeOver(
        (r) => (
          status: 200,
          body: [
            purchaseJson('p-parent'),
            purchaseJson('p-child', courseId: 'c2', learnerId: 'child-1'),
          ],
        ),
        learnerId: 'child-1',
      );
      final held = await gateway.entitlements();
      expect(held.single.courseId, 'c2');
      expect(held.single.studentId, 'child-1');
    });

    test('buys for the chosen child, and a 503 is "nothing charged"', () async {
      var answer = (
        status: 201,
        body: <String, Object?>{
          'purchaseId': 'p9',
          'orderId': 'order_1',
          'amountPaise': 58882,
          'currency': 'INR',
          'keyId': 'rzp_test_1',
          'sellerName': 'Meera Pillai',
          'refundPolicy': 'Within 7 days.',
          'ratingCount': 0,
        },
      );
      final (gateway, http) = await storeOver((r) => answer);
      final checkout = await gateway.buy(courseId: 'c1', studentId: 'child-1');
      expect(checkout.purchaseId, 'p9');
      expect(http.seen.single.path, '/v1/open/courses/c1/purchases');
      expect(bodyOf(http.seen.single)['learnerId'], 'child-1');

      answer = (status: 503, body: <String, Object?>{});
      await expectLater(
        gateway.buy(courseId: 'c1'),
        throwsA(
          isA<LearnFailure>().having(
            (f) => f.kind,
            'kind',
            LearnFailureKind.unavailable,
          ),
        ),
      );
    });

    test('a replayed buy (409) says the seat is held', () async {
      final (gateway, _) = await storeOver((r) => (status: 409, body: null));
      await expectLater(
        gateway.buy(courseId: 'c1'),
        throwsA(
          isA<LearnFailure>().having(
            (f) => f.kind,
            'kind',
            LearnFailureKind.alreadyHeld,
          ),
        ),
      );
    });

    test('the purchase\'s status is the server\'s, with its invoice', () async {
      final (gateway, _) = await storeOver(
        (r) => (status: 200, body: [purchaseJson('p1')]),
      );
      final p = await gateway.purchase('p1');
      expect(p.status, PurchaseStatus.paid);
      expect(p.invoiceNumber, 'MP/2627/0007');
      await expectLater(gateway.purchase('nope'), throwsA(isA<LearnFailure>()));
    });

    test(
      'no purchase, no playback - and nothing asked of the server',
      () async {
        final (gateway, http) = await storeOver(
          (r) => (status: 200, body: <Object?>[]),
        );
        await expectLater(
          gateway.playback('l1', courseId: 'c1'),
          throwsA(
            isA<LearnFailure>().having(
              (f) => f.kind,
              'kind',
              LearnFailureKind.notEntitled,
            ),
          ),
        );
        expect(http.seen.where((r) => r.path.contains('playback')), isEmpty);
      },
    );

    test('plays a bought lesson through its purchase', () async {
      final (gateway, http) = await storeOver(
        (r) => switch (r.path) {
          '/v1/open/purchases' => (status: 200, body: [purchaseJson('p1')]),
          '/v1/open/purchases/p1/lessons/l1/playback' => (
            status: 200,
            body: {
              'contentItemId': 'l1',
              'url': '/v1/learning/media/abc',
              'expiresAt': '2026-10-28T10:10:00.000Z',
              'expiresInSeconds': 600,
              'contentType': 'video/mp4',
              'provider': 'file',
            },
          ),
          _ => (status: 500, body: null),
        },
      );
      final grant = await gateway.playback('l1', courseId: 'c1');
      expect(grant.url, '/v1/learning/media/abc');
      expect(http.seen.last.path, '/v1/open/purchases/p1/lessons/l1/playback');
    });
  });

  group('progress', () {
    test('goes per purchase, with each packet\'s own key', () async {
      final (gateway, http) = await storeOver(
        (r) => (
          status: 200,
          body: {
            'watchedBp': 500,
            'records': [
              for (final p in bodyOf(r)['packets'] as List)
                {
                  'contentItemId': (p as Map)['contentItemId'],
                  'furthestPositionMs': 1000,
                  'watchedMs': 900,
                  'firstOpenedAt': '2026-10-28T10:00:00.000Z',
                  'completedAt': null,
                },
            ],
          },
        ),
      );
      final stored = await gateway.syncProgress([
        packet('p1', 'l1'),
        packet('p2', 'l9'),
        packet('p1', 'l2'),
      ]);
      expect(
        [for (final r in http.seen) r.path],
        ['/v1/open/purchases/p1/progress', '/v1/open/purchases/p2/progress'],
      );
      final first = bodyOf(http.seen.first)['packets'] as List;
      expect(
        [for (final p in first) (p as Map)['idempotencyKey']],
        ['k:p1:l1', 'k:p1:l2'],
      );
      // The answer names the purchase back, so the outbox matches each row.
      expect(
        {for (final s in stored) '${s.studentId}/${s.contentItemId}'},
        {'p1/l1', 'p1/l2', 'p2/l9'},
      );
    });

    test('a refunded purchase (402) drops only its own packets', () async {
      final (gateway, _) = await storeOver(
        (r) => r.path.contains('/p1/')
            ? (status: 402, body: null)
            : (
                status: 200,
                body: {
                  'watchedBp': 500,
                  'records': [
                    {
                      'contentItemId': 'l9',
                      'furthestPositionMs': 1000,
                      'watchedMs': 900,
                      'firstOpenedAt': '2026-10-28T10:00:00.000Z',
                    },
                  ],
                },
              ),
      );
      final stored = await gateway.syncProgress([
        packet('p1', 'l1'),
        packet('p2', 'l9'),
      ]);
      expect(stored.single.studentId, 'p2');
    });

    test('a server failure stops the send, to be retried whole', () async {
      final (gateway, _) = await storeOver((r) => (status: 500, body: null));
      await expectLater(
        gateway.syncProgress([packet('p1', 'l1')]),
        throwsA(
          isA<LearnFailure>().having(
            (f) => f.kind,
            'kind',
            LearnFailureKind.server,
          ),
        ),
      );
    });
  });

  // S4-MOB-03 over S4-API-23: the form's 18+ confirmation travels as
  // adultConfirmed, and the API's refusal of anything else is its own answer.
  group('the open sign-up', () {
    Future<(ApiAuthGateway, FakeHttp)> signUpOver(
      Answer Function(RequestOptions request) handle,
    ) async {
      final (container, http) = await over(handle);
      return (ApiAuthGateway(container.read(apiProvider)), http);
    }

    test('sends the confirmation as it was ticked', () async {
      final (gateway, http) = await signUpOver(
        (r) => (
          status: 200,
          body: {
            'accessToken': 'access',
            'refreshToken': 'refresh',
            'expiresIn': 900,
            'familyId': 'family-1',
            'created': true,
          },
        ),
      );
      final pair = await gateway.signUpOpen(
        phone: '+919876543210',
        code: '123456',
        fullName: 'Priya',
        adultConfirmed: true,
      );
      expect(pair.accessToken, 'access');
      expect(http.seen.single.path, endsWith('/v1/open/signup'));
      final body = bodyOf(http.seen.single);
      expect(body['adultConfirmed'], isTrue);
      expect(body.containsKey('dateOfBirth'), isFalse);
      expect(body.containsKey('parentPhone'), isFalse);
    });

    test(
      'a refusal without it (422) is AdultOnlyRefusal, not a wrong code',
      () async {
        final (gateway, http) = await signUpOver(
          (r) => (
            status: 422,
            body: {
              'statusCode': 422,
              'message':
                  'Only adults sign up. A parent adds their children from '
                  'their own account after signing up.',
            },
          ),
        );
        await expectLater(
          gateway.signUpOpen(
            phone: '+919876543210',
            code: '123456',
            fullName: 'Priya',
            adultConfirmed: false,
          ),
          throwsA(isA<AdultOnlyRefusal>()),
        );
        expect(bodyOf(http.seen.single)['adultConfirmed'], isFalse);
      },
    );

    test('a wrong code (401) is still a plain refusal', () async {
      final (gateway, _) = await signUpOver((r) => (status: 401, body: null));
      await expectLater(
        gateway.signUpOpen(
          phone: '+919876543210',
          code: '000000',
          fullName: 'Priya',
          adultConfirmed: true,
        ),
        throwsA(
          isA<AuthFailure>()
              .having((f) => f.kind, 'kind', AuthFailureKind.rejected)
              .having((f) => f is AdultOnlyRefusal, 'adult only', isFalse),
        ),
      );
    });
  });

  group('the family', () {
    test('adds a child with the consent version and the key', () async {
      final (gateway, http) = await familyOver(
        (r) => (
          status: 201,
          body: {
            'id': 'child-1',
            'fullName': 'Aarav Sharma',
            'consentId': 'consent-1',
            'consentVersion': '2026-10-v1',
            'consentGivenAt': '2026-10-28T10:00:00.000Z',
          },
        ),
      );
      final child = await gateway.addChild(
        fullName: 'Aarav Sharma',
        consentVersion: '2026-10-v1',
        idempotencyKey: 'key-12345678',
      );
      expect(child.id, 'child-1');
      final body = bodyOf(http.seen.single);
      expect(body['idempotencyKey'], 'key-12345678');
      expect(body['consent'], {'textVersion': '2026-10-v1', 'accepted': true});
    });

    test('a consent to an old text (409) is "consent changed"', () async {
      final (gateway, _) = await familyOver((r) => (status: 409, body: null));
      await expectLater(
        gateway.addChild(
          fullName: 'Aarav',
          consentVersion: 'old',
          idempotencyKey: 'key-12345678',
        ),
        throwsA(
          isA<LearnFailure>().having(
            (f) => f.kind,
            'kind',
            LearnFailureKind.consentChanged,
          ),
        ),
      );
    });

    test('a wrong link code (400) and too many (429) say so', () async {
      var status = 400;
      final (gateway, _) = await familyOver(
        (r) => (status: status, body: null),
      );
      Future<void> link() => gateway.link(
        schoolSlug: 'greenwood-public',
        code: 'ABCDE-12345',
        relationship: 'Mother',
        consentVersion: 'v1',
      );
      await expectLater(
        link(),
        throwsA(
          isA<LearnFailure>().having(
            (f) => f.kind,
            'kind',
            LearnFailureKind.invalidCode,
          ),
        ),
      );
      status = 429;
      await expectLater(
        link(),
        throwsA(
          isA<LearnFailure>().having(
            (f) => f.kind,
            'kind',
            LearnFailureKind.tooMany,
          ),
        ),
      );
      status = 409;
      await expectLater(
        link(),
        throwsA(
          isA<LearnFailure>().having(
            (f) => f.kind,
            'kind',
            LearnFailureKind.consentChanged,
          ),
        ),
      );
    });

    test('no refund asked is null, not a failure', () async {
      final (gateway, _) = await familyOver((r) => (status: 404, body: null));
      expect(await gateway.refund('p1'), isNull);
    });

    test(
      'a refund the server refuses is a failure the page can name',
      () async {
        var status = 422;
        final (gateway, _) = await familyOver(
          (r) => (status: status, body: null),
        );
        await expectLater(
          gateway.askRefund('p1', reason: 'Not for me'),
          throwsA(
            isA<LearnFailure>().having(
              (f) => f.kind,
              'kind',
              LearnFailureKind.notForSale,
            ),
          ),
        );
        status = 502;
        await expectLater(
          gateway.askRefund('p1', reason: 'Not for me'),
          throwsA(
            isA<LearnFailure>().having(
              (f) => f.kind,
              'kind',
              LearnFailureKind.unavailable,
            ),
          ),
        );
      },
    );

    test('reads purchases with their refund state', () async {
      final (gateway, _) = await familyOver(
        (r) => (
          status: 200,
          body: [
            {
              ...purchaseJson('p1'),
              'refundable': false,
              'refundRefusal': 'window_closed',
              'refundRequestStatus': 'open',
            },
          ],
        ),
      );
      final p = (await gateway.purchases()).single;
      expect(p.refundRefusal, RefundRefusal.windowClosed);
      expect(p.refundStatus, RefundStatus.open);
      expect(p.canAskRefund, isFalse);
      expect(p.invoiceNumber, 'MP/2627/0007');
    });
  });
}
