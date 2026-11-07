import 'package:campus_os_mobile_core/learn/library/library_gateway.dart';
import 'package:campus_os_mobile_core/learn/library/library_mirror.dart';
import 'package:campus_os_mobile_core/learn/library/library_models.dart';
import 'package:campus_os_mobile/src/parent/parent_gateway.dart';
import 'package:campus_os_mobile/src/parent/parent_mirror.dart';
import 'package:campus_os_mobile/src/parent/parent_models.dart' as parent;
import 'package:campus_os_mobile/src/student/student_mirror.dart';
import 'package:campus_os_mobile/src/student/student_gateway.dart';
import 'package:campus_os_mobile/src/student/student_models.dart';

/// The student app's sources answering from the (fake) gateway, as if the
/// phone's copy held whatever the API says. The widget tests that are about a
/// screen's states use this; the tests of reading the phone's own copy
/// (test/mirror_*_test.dart) use the real mirrors on an in-memory database.
class GatewayStudentSource implements StudentSource {
  GatewayStudentSource(this.gateway);

  final StudentGateway gateway;

  @override
  Stream<StudentWeek> week(StudentSelf me) =>
      Stream.fromFuture(gateway.week(me));

  @override
  Stream<StudentResults> results(StudentSelf me) =>
      Stream.fromFuture(gateway.results(me.id).then(StudentResults.new));
}

/// The parent's results answering from the (fake) gateway.
class GatewayParentResultsSource implements ParentResultsSource {
  GatewayParentResultsSource(this.gateway);

  final ParentGateway gateway;

  @override
  Stream<List<parent.ExamReport>> results(String studentId) =>
      Stream.fromFuture(gateway.results(studentId).then(parent.reportsOf));
}

/// The library and the lessons answering from the (fake) gateway.
class GatewayLibrarySource implements LibrarySource {
  GatewayLibrarySource(this.gateway);

  final LibraryGateway gateway;

  @override
  Stream<LibraryPage> page(LibraryRequest request) => Stream.fromFuture(
    gateway.library(text: request.text, kind: request.kind),
  );

  @override
  Stream<List<LessonStep>> lessons(String courseId, String studentId) =>
      Stream.fromFuture(gateway.lessons(courseId, studentId));
}
