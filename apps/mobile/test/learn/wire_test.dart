import 'dart:convert';
import 'dart:io';

import 'package:campus_os_api/campus_os_api.dart' as api;
import 'package:campus_os_mobile_core/api.dart';
import 'package:campus_os_mobile_core/auth/auth_controller.dart';
import 'package:campus_os_mobile_core/learn/doubts/doubts_gateway.dart';
import 'package:campus_os_mobile_core/learn/homework/homework_api_gateway.dart';
import 'package:campus_os_mobile_core/learn/homework/homework_models.dart';
import 'package:campus_os_mobile_core/learn/learn_failure.dart';
import 'package:campus_os_mobile_core/learn/practice/practice_gateway.dart';
import 'package:campus_os_mobile_core/learn/practice/practice_models.dart';
import 'package:campus_os_mobile_core/store.dart';
import 'package:flutter_riverpod/flutter_riverpod.dart';
import 'package:flutter_test/flutter_test.dart';

import '../support.dart';

typedef Answer = ({int status, Object? body});

/// The real generated client and token interceptor over a fake server: what
/// is tested is the wire - paths, queries, bodies and what is read back.
Future<(api.CampusOsApi, FakeHttp)> clientOver(
  Answer Function(dynamic request) handle,
) async {
  final http = FakeHttp((r) => handle(r));
  final container = ProviderContainer(
    overrides: [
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
  return (container.read(apiProvider), http);
}

const hw1 = '00000000-0000-0000-0000-0000000000a1';
const sec1 = '00000000-0000-0000-0000-0000000000b1';

Map<String, Object?> detail({String id = hw1}) => {
  'id': id,
  'kind': 'homework',
  'title': 'Quadratics · Exercise 4.2',
  'subjectId': null,
  'subjectName': 'Mathematics',
  'instructions': 'Show every step.',
  'setById': 'u1',
  'setByName': 'Ms Iyer',
  'sectionId': sec1,
  'sectionName': 'Grade 8 A',
  'setAt': '2026-10-20T04:00:00.000Z',
  'dueAt': '2026-10-24T14:30:00.000Z',
  'maxMarks': 10,
  'attachments': [
    {
      'id': 'f1',
      'name': 'Sheet.pdf',
      'kind': 'pdf',
      'contentType': 'application/pdf',
      'sizeBytes': 4800,
      'width': null,
      'height': null,
      'url': '/v1/homework/files/f1',
    },
  ],
  'accepts': ['text', 'photo'],
};

Map<String, Object?> standing(String state, {String? id}) => {
  'id': id,
  'state': state,
  'attempt': state == 'not_started' ? 0 : 1,
  'submittedAt': state == 'not_started' ? null : '2026-10-22T13:00:00.000Z',
  'receivedAt': state == 'not_started' ? null : '2026-10-22T13:00:01.000Z',
  'late': false,
  'missing': state == 'missing',
  'text': '',
  'files': [],
  'marks': state == 'marked' ? 8.5 : null,
  'feedback': state == 'marked' ? 'Neat.' : null,
  'markedByName': state == 'marked' ? 'Ms Iyer' : null,
  'markedAt': state == 'marked' ? '2026-10-23T05:00:00.000Z' : null,
};

const entry = {
  'id': 's1',
  'homeworkId': hw1,
  'studentId': 'stu-1',
  'studentName': 'Asha Menon',
  'state': 'submitted',
  'attempt': 1,
  'submittedAt': '2026-10-22T13:00:00.000Z',
  'receivedAt': '2026-10-22T13:00:01.000Z',
  'late': true,
  'text': 'x = 2',
  'files': [],
  'marks': null,
  'feedback': null,
  'returned': false,
  'markedByName': null,
  'markedAt': null,
};

void main() {
  group('homework over the wire', () {
    test('a pupil\'s list: GET /v1/homework?studentId=, states read', () async {
      final (client, http) = await clientOver(
        (r) => (
          status: 200,
          body: [
            {'homework': detail(), 'submission': standing('marked', id: 's1')},
            {'homework': detail(id: 'hw2'), 'submission': standing('missing')},
          ],
        ),
      );
      final list = await ApiHomeworkGateway(client).forStudent('stu-1');
      expect(http.seen.single.path, '/v1/homework');
      expect(http.seen.single.queryParameters['studentId'], 'stu-1');
      final done = list.first;
      expect(done.submission.state, SubmissionState.marked);
      expect(done.submission.marks, 8.5);
      expect(done.homework.subjectName, 'Mathematics');
      expect(done.homework.maxMarks, 10);
      expect(done.homework.dueAt, DateTime.utc(2026, 10, 24, 14, 30).toLocal());
      expect(done.homework.attachments.single.kind, HomeworkFileKind.pdf);
      expect(done.homework.accepts, {
        SubmissionFormat.text,
        SubmissionFormat.photo,
      });
      // Missing is not-started once due has passed, which due() works out.
      expect(list.last.submission.state, SubmissionState.notStarted);
    });

    test('hand-in: photos upload first, then ids and the key go', () async {
      final dir = await Directory.systemTemp.createTemp('hw');
      addTearDown(() => dir.delete(recursive: true));
      final photo = File('${dir.path}/page.jpg')..writeAsBytesSync([1, 2, 3]);
      final (client, http) = await clientOver((r) {
        if (r.path == '/v1/homework/uploads') {
          return (
            status: 201,
            body: {
              'uploadId': 'up-1',
              'id': 'up-1',
              'name': 'page.jpg',
              'kind': 'photo',
              'contentType': 'image/jpeg',
              'sizeBytes': 3,
              'width': 1,
              'height': 1,
              'url': '/v1/homework/files/up-1',
            },
          );
        }
        return (
          status: 200,
          body: {
            'replayed': false,
            'item': {'homework': detail(), 'submission': standing('submitted')},
          },
        );
      });
      final gateway = ApiHomeworkGateway(client);
      await gateway.submit(
        studentId: 'stu-1',
        homeworkId: hw1,
        text: 'x = 2',
        files: [
          HomeworkFile(
            name: 'page.jpg',
            kind: HomeworkFileKind.photo,
            path: photo.path,
          ),
        ],
        clientTs: '2026-10-22T13:00:00.000Z',
        idempotencyKey: 'k-1',
      );
      expect(http.seen.map((o) => o.path), [
        '/v1/homework/uploads',
        '/v1/homework/$hw1/submissions',
      ]);
      final sent = jsonDecode(jsonEncode(http.seen.last.data)) as Map;
      expect(sent['studentId'], 'stu-1');
      expect(sent['text'], 'x = 2');
      expect(sent['files'], [
        {'uploadId': 'up-1'},
      ]);
      expect(sent['idempotencyKey'], 'k-1');
      expect(sent['clientTs'], '2026-10-22T13:00:00.000Z');

      // A retry of the same hand-in does not upload the photo again.
      await gateway.submit(
        studentId: 'stu-1',
        homeworkId: hw1,
        text: 'x = 2',
        files: [
          HomeworkFile(
            name: 'page.jpg',
            kind: HomeworkFileKind.photo,
            path: photo.path,
          ),
        ],
        clientTs: '2026-10-22T13:00:00.000Z',
        idempotencyKey: 'k-1',
      );
      expect(
        http.seen.where((o) => o.path == '/v1/homework/uploads'),
        hasLength(1),
      );
    });

    test('marked work is closed: 409 is a refusal, not a retry', () async {
      final (client, _) = await clientOver(
        (r) => (status: 409, body: {'message': 'Marked work is closed.'}),
      );
      await expectLater(
        ApiHomeworkGateway(client).submit(
          studentId: 'stu-1',
          homeworkId: hw1,
          text: 'again',
          files: const [],
          clientTs: '2026-10-22T13:00:00.000Z',
          idempotencyKey: 'k-2',
        ),
        throwsA(
          isA<LearnFailure>().having(
            (f) => f.kind,
            'kind',
            LearnFailureKind.alreadyHeld,
          ),
        ),
      );
    });

    test('the teacher: set, mark and the stack', () async {
      final (client, http) = await clientOver((r) {
        if (r.path == '/v1/homework/mine') {
          return (
            status: 200,
            body: [
              {
                'homework': detail(),
                'rosterCount': 32,
                'submittedCount': 6,
                'markedCount': 1,
                'returnedCount': 0,
                'lateCount': 1,
                'missingCount': 0,
                'oldestUnmarkedAt': '2026-10-22T13:00:00.000Z',
              },
            ],
          );
        }
        if (r.path == '/v1/homework') {
          return (status: 201, body: {'replayed': false, 'homework': []});
        }
        if (r.path.endsWith('/mark')) {
          return (status: 200, body: {'replayed': false, 'submission': entry});
        }
        return (status: 200, body: [entry]);
      });
      final gateway = ApiHomeworkGateway(client);
      final mine = await gateway.forTeacher();
      expect(mine.single.toMark, 5);
      expect(mine.single.rosterCount, 32);
      expect(mine.single.oldestUnmarkedAt, isNotNull);
      final stack = await gateway.submissions(hw1);
      expect(stack.single.studentName, 'Asha Menon');
      expect(stack.single.late, isTrue);

      await gateway.create(
        NewHomework(
          title: 'Probability',
          subjectName: 'Maths',
          subjectId: '00000000-0000-0000-0000-0000000000c1',
          sectionIds: const [sec1],
          dueAt: DateTime.utc(2026, 10, 30, 14),
          maxMarks: 10,
        ),
        clientTs: '2026-10-22T13:00:00.000Z',
        idempotencyKey: 'k-3',
      );
      final created = jsonDecode(jsonEncode(http.seen.last.data)) as Map;
      expect(created['subjectId'], '00000000-0000-0000-0000-0000000000c1');
      expect(created.containsKey('subjectName'), isFalse);
      expect(created['sectionIds'], [sec1]);
      expect(created['accepts'], unorderedEquals(['text', 'photo']));
      expect(created['idempotencyKey'], 'k-3');

      await gateway.mark(
        submissionId: 's1',
        marks: 8,
        feedback: 'Good',
        clientTs: '2026-10-23T05:00:00.000Z',
        idempotencyKey: 'k-4',
      );
      expect(http.seen.last.path, '/v1/homework/submissions/s1/mark');
      final marked = jsonDecode(jsonEncode(http.seen.last.data)) as Map;
      expect(marked['marks'], 8);
      expect(marked['returnForRedo'], false);
    });
  });

  group('practice over the wire', () {
    const set1 = '00000000-0000-0000-0000-0000000000d1';
    const q1 = '00000000-0000-0000-0000-0000000000e1';
    const q2 = '00000000-0000-0000-0000-0000000000e2';

    test('a set arrives with no answers; the attempt brings them', () async {
      final (client, http) = await clientOver((r) {
        if (r.path == '/v1/learning/practice') {
          return (
            status: 200,
            body: [
              {
                'id': set1,
                'title': 'Quadratics',
                'subjectId': sec1,
                'subjectName': 'Mathematics',
                'topic': null,
                'source': 'suggested',
                'reason': 'Fractions tripped you up.',
                'setByName': 'Ms Iyer',
                'createdAt': '2026-10-20T04:00:00.000Z',
                'questions': [
                  {
                    'id': q1,
                    'prompt': '2 + 2?',
                    'options': ['4', '5'],
                  },
                  {
                    'id': q2,
                    'prompt': '3 + 3?',
                    'options': ['6', '7'],
                  },
                ],
                'attempts': 0,
                'best': null,
              },
            ],
          );
        }
        return (
          status: 201,
          body: {
            'id': 'att-1',
            'setId': set1,
            'studentId': 'stu-1',
            'correct': 1,
            'answered': 2,
            'total': 2,
            'clientTs': '2026-10-22T13:00:00.000Z',
            'recordedAt': '2026-10-22T13:00:01.000Z',
            'replayed': false,
            'review': [
              {
                'questionId': q1,
                'prompt': '2 + 2?',
                'options': ['4', '5'],
                'choice': 0,
                'answer': 0,
                'correct': true,
                'explanation': 'Two and two.',
              },
              {
                'questionId': q2,
                'prompt': '3 + 3?',
                'options': ['6', '7'],
                'choice': 1,
                'answer': 0,
                'correct': false,
                'explanation': null,
              },
            ],
          },
        );
      });
      final gateway = ApiPracticeGateway(client);
      final sets = await gateway.sets('stu-1');
      expect(http.seen.single.queryParameters['studentId'], 'stu-1');
      expect(sets.single.source, PracticeSource.suggested);
      expect(sets.single.questions.every((q) => q.answer == null), isTrue);

      final result = await gateway.attempt(
        studentId: 'stu-1',
        setId: set1,
        choices: {q1: 0, q2: null},
        clientTs: '2026-10-22T13:00:00.000Z',
        idempotencyKey: 'practice-1',
      );
      expect(http.seen.last.path, '/v1/learning/practice/$set1/attempts');
      final sent = jsonDecode(jsonEncode(http.seen.last.data)) as Map;
      expect(sent['idempotencyKey'], 'practice-1');
      expect(sent['responses'], [
        {'questionId': q1, 'choice': 0},
        {'questionId': q2, 'choice': null},
      ]);
      // A score the phone worked out is never sent.
      expect(sent.containsKey('correct'), isFalse);
      expect((result.correct, result.total), (1, 2));
      expect(result.revealed.first.explanation, 'Two and two.');
      expect(result.revealed.last.answer, 0);
    });
  });

  group('doubts count', () {
    test('the teacher\'s unanswered doubts are the server\'s total', () async {
      final (client, http) = await clientOver(
        (r) =>
            (status: 200, body: {'items': [], 'nextBefore': null, 'total': 4}),
      );
      expect(await ApiDoubtsGateway(client).unansweredCount(), 4);
      expect(http.seen.single.path, '/v1/chat/doubts/unanswered');
    });
  });
}
