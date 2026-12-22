import '../chat/chat_routes.dart';
import 'package:campus_os_mobile_core/flavor.dart';
import '../parent/parent_routes.dart';
import '../student/student_routes.dart';

final _id = RegExp(r'^[0-9a-fA-F-]{8,64}$');

/// Where tapping a notification leads: by the event [data] names and the ids
/// it carries, in the app [flavor] that received it.
///
/// Null for anything this build does not recognise - a newer server's event,
/// a missing or garbled id - and the app then just opens at home. It never
/// throws: a push is untrusted input from the phone's point of view.
///
/// A route that does not exist in a flavour (a parent's fees in the teacher's
/// app) is null too, rather than a dead link.
String? routeForPush(Flavor flavor, Map<String, String> data) {
  String? id(String key) {
    final value = data[key];
    return value != null && _id.hasMatch(value) ? value : null;
  }

  // The learning app has no school behind it, so nothing a school sends
  // (messages, notices, homework, fees, absences) has a screen there: null,
  // and it opens at home rather than on a dead link (S3-MOB-20).
  if (flavor == Flavor.learn) return null;

  switch (data['kind']) {
    case 'chat_message':
      final channel = id('channelId');
      return channel == null ? null : '/messages/$channel';
    case 'notice':
      return switch (flavor) {
        Flavor.parent => ParentPaths.notices,
        Flavor.student => studentNoticesPath,
        Flavor.teacher => chatListPath,
        Flavor.learn => null,
      };
    case 'homework':
      final homework = id('homeworkId');
      return homework == null ? null : '/learning/homework/$homework';
    case 'fee_due' || 'payment_receipt':
      final student = id('studentId');
      return flavor == Flavor.parent && student != null
          ? ParentPaths.childFees(student)
          : null;
    case 'absence_alert':
      return flavor == Flavor.parent ? ParentPaths.attendance : null;
    case 'pupil_login':
      return '/';
    case 'stop_change_decided':
      return flavor == Flavor.parent ? '/' : null;
    case 'library':
      // A pupil's own books; a guardian's child's. Staff borrow too, but the
      // teacher app has no library screen yet, so it opens at home.
      final student = id('studentId');
      return switch (flavor) {
        Flavor.student => studentLibraryPath,
        Flavor.parent when student != null => ParentPaths.childLibrary(student),
        _ => null,
      };
    default:
      return null;
  }
}
