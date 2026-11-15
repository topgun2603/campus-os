import 'package:flutter/foundation.dart';
import 'package:flutter_riverpod/flutter_riverpod.dart';

import 'chat_gateway.dart';

/// One of a section's two class groups, as `GET /v1/chat/my-classes` says it
/// (S4-API-111): who it is for, whether it has been opened yet, and what is
/// waiting in it.
@immutable
class ClassGroup {
  const ClassGroup({
    this.channelId,
    this.unreadCount = 0,
    this.lastMessageAt,
    this.lastMessagePreview,
  });

  factory ClassGroup.fromJson(Map<String, dynamic>? j) => ClassGroup(
    channelId: j?['channelId'] as String?,
    unreadCount: (j?['unreadCount'] as num?)?.toInt() ?? 0,
    lastMessageAt: DateTime.tryParse('${j?['lastMessageAt'] ?? ''}'),
    lastMessagePreview: j?['lastMessagePreview'] as String?,
  );

  /// Null until a teacher first opens it.
  final String? channelId;
  final int unreadCount;
  final DateTime? lastMessageAt;
  final String? lastMessagePreview;

  bool get opened => channelId != null;
}

/// A section the teacher teaches, with its two groups.
@immutable
class MyClass {
  const MyClass({
    required this.sectionId,
    required this.sectionName,
    this.className,
    this.branchId,
    this.subjects = const [],
    this.isClassTeacher = false,
    this.pupilCount = 0,
    this.guardianCount = 0,
    this.parents = const ClassGroup(),
    this.pupils = const ClassGroup(),
  });

  factory MyClass.fromJson(Map<String, dynamic> j) {
    final groups = (j['groups'] as Map?)?.cast<String, dynamic>();
    return MyClass(
      sectionId: j['sectionId'] as String,
      sectionName: j['sectionName'] as String,
      className: j['className'] as String?,
      branchId: j['branchId'] as String?,
      subjects: [for (final s in (j['subjects'] as List?) ?? const []) '$s'],
      isClassTeacher: j['isClassTeacher'] == true,
      pupilCount: (j['pupilCount'] as num?)?.toInt() ?? 0,
      guardianCount: (j['guardianCount'] as num?)?.toInt() ?? 0,
      parents: ClassGroup.fromJson(
        (groups?['parents'] as Map?)?.cast<String, dynamic>(),
      ),
      pupils: ClassGroup.fromJson(
        (groups?['pupils'] as Map?)?.cast<String, dynamic>(),
      ),
    );
  }

  final String sectionId;
  final String sectionName;
  final String? className;
  final String? branchId;
  final List<String> subjects;
  final bool isClassTeacher;
  final int pupilCount;
  final int guardianCount;
  final ClassGroup parents;
  final ClassGroup pupils;

  ClassGroup group(String audience) => audience == 'pupils' ? pupils : parents;
}

/// The teacher's sections and their groups. Needs the network: a failure is
/// shown, with a Try again, not retried behind a skeleton.
final myClassesProvider = FutureProvider.autoDispose<List<MyClass>>(
  (ref) => ref.watch(chatGatewayProvider).myClasses(),
  retry: (_, _) => null,
);

/// The two audiences of a class group, as the API names them.
const classAudiences = ['parents', 'pupils'];

/// "9-B" from a group's name: the name without its audience word, then its
/// last word ("Grade 9-B Parents" -> "9-B"). A name with no audience word is
/// returned as it is, shortened to its first word.
String classMarkOf(String name) {
  final words = name.trim().split(RegExp(r'\s+'));
  if (words.length > 1) {
    final last = words.last.toLowerCase();
    if (last == 'parents' || last == 'pupils') words.removeLast();
  }
  return words.last;
}

/// A bubble's monogram from a section's name: "Grade 10-A" -> "10-A". The
/// full name is still shown beneath it; the circle only has room for the
/// short form.
String classMonogram(String sectionName) {
  final short = sectionName.replaceFirst(
    RegExp(r'^(grade|class|std\.?|standard)\s+', caseSensitive: false),
    '',
  );
  return short.isEmpty ? sectionName : short;
}
