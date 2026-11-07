import 'dart:convert';
import 'dart:io';

import 'package:campus_os_mobile_core/sync/synced_tables.dart';
import 'package:flutter_test/flutter_test.dart';

/// The feed is read as JSON rather than through the generated client
/// (feed.dart says why), so nothing would fail to compile if the contract
/// moved. This is what fails instead: every path, parameter, envelope field,
/// op and row field the phone reads, checked against contracts/openapi.json.
void main() {
  final spec =
      jsonDecode(File('../../contracts/openapi.json').readAsStringSync())
          as Map<String, dynamic>;
  final paths = spec['paths'] as Map<String, dynamic>;
  final schemas =
      (spec['components'] as Map<String, dynamic>)['schemas']
          as Map<String, dynamic>;

  Map<String, dynamic> resolve(Map<String, dynamic> schema) {
    final ref = schema[r'$ref'] as String?;
    if (ref == null) return schema;
    return schemas[ref.split('/').last] as Map<String, dynamic>;
  }

  Map<String, dynamic> properties(Map<String, dynamic> schema) {
    final own = <String, dynamic>{
      ...?(resolve(schema)['properties'] as Map<String, dynamic>?),
    };
    for (final part in (resolve(schema)['allOf'] as List?) ?? const []) {
      own.addAll(properties(part as Map<String, dynamic>));
    }
    return own;
  }

  /// The columns each mirror reads from `row`, as synced_tables.dart does.
  const rowFields = {
    'students': [
      'id', 'branchId', 'sectionId', 'admissionNo', 'fullName', //
      'dateOfBirth', 'gender', 'status', 'photoUpdatedAt', 'medicalNotes',
      'counsellorNotes', 'updatedAt',
    ],
    'sections': [
      'id', 'classId', 'name', 'room', 'capacity', 'classTeacherId', //
      'active', 'updatedAt',
    ],
    'classes': [
      'id', 'branchId', 'academicYear', 'name', 'ordinal', 'active', //
      'updatedAt',
    ],
    'attendance-marks': [
      'id', 'studentId', 'attendanceDate', 'periodId', 'state', 'source', //
      'note', 'updatedAt',
    ],
    'timetable-entries': [
      'id', 'branchId', 'sectionId', 'periodId', 'dayOfWeek', 'subjectId', //
      'teacherStaffId', 'room', 'updatedAt',
    ],
    'exam-results': [
      'id', 'studentId', 'examId', 'examName', 'academicYear', 'subjectId', //
      'subjectName', 'marks', 'absent', 'totalMarks', 'percentage', 'grade',
      'gradePoint', 'passed', 'remark', 'signedOffBy', 'publishedAt',
    ],
    'content-items': [
      'id', 'branchId', 'kind', 'title', 'description', 'classId', //
      'subjectId', 'origin', 'language', 'visibility', 'durationSeconds',
      'reviewState', 'updatedAt',
    ],
    'content-progress': [
      'id', 'studentId', 'contentItemId', 'furthestPositionMs', 'watchedMs', //
      'completedAt', 'scorePercent', 'attempts', 'updatedAt',
    ],
    'chat-channels': [
      'id', 'branchId', 'kind', 'sectionId', 'name', 'topic', 'status', //
      'moderatorUserId', 'memberRole', 'left', 'archivedAt', 'updatedAt',
    ],
    'chat-messages': [
      'id', 'channelId', 'authorUserId', 'authorLabel', 'body', //
      'receivedAt', 'withdrawn',
    ],
  };

  test('every synced table has a mapping here', () {
    expect({for (final t in syncedTables) t.feed}, rowFields.keys.toSet());
  });

  for (final table in syncedTables) {
    test('GET /v1/sync/${table.feed} is what the phone reads', () {
      final get =
          (paths['/v1/sync/${table.feed}'] as Map<String, dynamic>?)?['get']
              as Map<String, dynamic>?;
      expect(get, isNotNull, reason: 'the route is gone or renamed');

      final params = {
        for (final p in get!['parameters'] as List)
          (p as Map<String, dynamic>)['name']: p['in'],
      };
      expect(params['since'], 'query');
      expect(params['limit'], 'query');
      expect(get['security'], isNotEmpty, reason: 'signed in, with a token');

      final pageSchema =
          ((((get['responses'] as Map)['200'] as Map)['content']
                      as Map)['application/json']
                  as Map)['schema']
              as Map<String, dynamic>;
      final envelope = properties(pageSchema);
      expect(
        envelope.keys,
        containsAll(['reset', 'next', 'hasMore', 'changes']),
      );

      final change = properties(
        (envelope['changes'] as Map<String, dynamic>)['items']
            as Map<String, dynamic>,
      );
      final ops = resolve(change['op'] as Map<String, dynamic>)['enum'] as List;
      expect(
        ops.toSet().difference({'upsert', 'delete', 'evict'}),
        isEmpty,
        reason: 'an op the phone would skip',
      );
      if (ops.contains('evict')) {
        expect(change.keys, contains('studentId'));
      }

      final row = properties(change['row'] as Map<String, dynamic>);
      expect(row.keys, containsAll(rowFields[table.feed]!));
    });
  }
}
