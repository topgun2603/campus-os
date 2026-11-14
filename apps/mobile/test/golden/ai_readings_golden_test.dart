@Tags(['golden'])
library;

import 'package:campus_os_mobile/src/ai_readings/ai_readings.dart';
import 'package:campus_os_mobile/src/ai_readings/ai_readings_screen.dart';
import 'package:campus_os_mobile_core/sync/sync_providers.dart';
import 'package:flutter/material.dart';
import 'package:flutter_riverpod/flutter_riverpod.dart';
import 'package:flutter_test/flutter_test.dart';

import 'golden_support.dart';

/// A child's AI reading (S4-MOB-30), pinned as a phone shows it: 360 wide,
/// light, dark and Hindi. The newest reading - going well and next steps
/// before what to work on, and who checked it when - with an earlier one
/// below; and the empty state that says when a reading appears.
///
/// Regenerate after an intended change with
///
///     flutter test --update-goldens test/golden/ai_readings_golden_test.dart
void main() {
  Map<String, Object?> reading(String id, String summary, String at) => {
    'id': id,
    'studentId': 'kavya',
    'status': 'approved',
    'writtenWithAi': true,
    'checkedByTeacher': true,
    'asOf': at,
    'summary': summary,
    'strengths': [
      {
        'point': 'Comes to school every day and joins in class.',
        'figures': [
          {
            'key': 'attendance_30d',
            'area': 'attendance',
            'label': 'Attendance, last 30 days',
            'value': '100% (22 of 22 days)',
          },
        ],
      },
      {'point': 'Mathematics is well above the class average.', 'figures': []},
    ],
    'concerns': [
      {
        'point': 'Two homework tasks in English were not handed in.',
        'figures': [
          {
            'key': 'homework_60d',
            'area': 'homework',
            'label': 'Homework, last 60 days',
            'value': '8 of 10 handed in',
          },
        ],
      },
    ],
    'nextSteps': [
      {'step': 'Ten minutes of reading aloud each evening.'},
      {'step': 'Check the homework diary on Fridays.'},
    ],
    'approvedBy': 'Priya Nair',
    'approvedAt': at,
  };

  final full = {
    'studentId': 'kavya',
    'consent': 'granted',
    'items': [
      reading(
        'r2',
        'Kavya is settled this term: she comes every day and does well in '
            'mathematics. English homework needs a routine.',
        '2026-11-14T06:30:00.000Z',
      ),
      reading(
        'r1',
        'Kavya has made a steady start.',
        '2026-10-10T06:30:00.000Z',
      ),
    ],
  };
  final empty = {'studentId': 'kavya', 'consent': 'granted', 'items': []};

  for (final (name, body) in [('latest', full), ('empty', empty)]) {
    for (final look in Look.values) {
      testWidgets('$name · ${look.name}', (tester) async {
        await pumpKit(
          tester,
          ProviderScope(
            overrides: [
              aiReadingsGatewayProvider.overrideWithValue(_Gateway(body)),
              localDatabaseProvider.overrideWithValue(null),
            ],
            child: const SizedBox(
              height: 1400,
              child: AiReadingsScreen(studentId: 'kavya'),
            ),
          ),
          look: look,
          height: 1400,
        );
        await tester.pumpAndSettle();
        await expectLater(
          find.byKey(goldenRoot),
          matchesGoldenFile('goldens/ai_readings/$name.${look.name}.png'),
        );
      });
    }
  }
}

class _Gateway implements AiReadingsGateway {
  _Gateway(this.body);

  final Object body;

  @override
  Future<Object?> fetch(String studentId) async => body;
}
