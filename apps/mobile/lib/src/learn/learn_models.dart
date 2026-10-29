/// The course store as the screens see it: plain values, so a test builds
/// them without the generated client and a screen never reads a wire type.
library;

/// One course in the catalogue.
class Course {
  const Course({
    required this.id,
    required this.title,
    required this.lessonCount,
    this.summary,
    this.classId,
    this.subjectId,
    this.academicYear,
    this.slug,
    this.ratingAverage,
    this.ratingCount = 0,
  });

  final String id;
  final String title;

  /// The course page's public address, for its reviews (S4-MOB-10); open catalogue only.
  final String? slug;

  /// Learners' average stars and how many rated it (S4-API-34).
  final double? ratingAverage;
  final int ratingCount;
  final String? summary;
  final int lessonCount;
  final String? classId;
  final String? subjectId;
  final String? academicYear;
}

/// A class or a subject, by name, with every id that carries that name.
///
/// A school with two campuses has two classes called "Grade 8", each with its
/// own id. A parent browsing for "Grade 8" means both, so a filter is a name
/// and the ids behind it, never one id.
class NamedFilter {
  const NamedFilter({required this.name, required this.ids});

  final String name;
  final Set<String> ids;

  bool matches(String? id) => id != null && ids.contains(id);
}

/// What the store screen draws: the published courses, and the names of the
/// classes and subjects they belong to.
class Catalogue {
  const Catalogue({
    required this.courses,
    this.classes = const [],
    this.subjects = const [],
  });

  final List<Course> courses;

  /// In the school's own order. Empty when the names could not be read: the
  /// courses are still shown, without the chips.
  final List<NamedFilter> classes;
  final List<NamedFilter> subjects;

  String? className(String? id) =>
      classes.where((c) => c.matches(id)).firstOrNull?.name;

  String? subjectName(String? id) =>
      subjects.where((s) => s.matches(id)).firstOrNull?.name;
}

/// What a person typed and tapped on the store screen.
class StoreQuery {
  const StoreQuery({this.text = '', this.className, this.subjectName});

  final String text;
  final String? className;
  final String? subjectName;

  bool get isEmpty =>
      text.trim().isEmpty && className == null && subjectName == null;

  StoreQuery withText(String value) =>
      StoreQuery(text: value, className: className, subjectName: subjectName);

  /// Tapping the selected chip again clears it.
  StoreQuery toggleClass(String name) => StoreQuery(
    text: text,
    className: className == name ? null : name,
    subjectName: subjectName,
  );

  StoreQuery toggleSubject(String name) => StoreQuery(
    text: text,
    className: className,
    subjectName: subjectName == name ? null : name,
  );
}

/// The courses [query] leaves, in catalogue order.
///
/// Search is over the title and summary, and over the class and subject names,
/// so "physics" finds a course called "Motion" filed under Physics. It runs on
/// the phone over the page already fetched: the API has no text search yet
/// (S3-API-18), and a school's catalogue is a page long.
List<Course> filterCourses(Catalogue catalogue, StoreQuery query) {
  final words = query.text
      .toLowerCase()
      .split(RegExp(r'\s+'))
      .where((w) => w.isNotEmpty)
      .toList();
  final klass = catalogue.classes
      .where((c) => c.name == query.className)
      .firstOrNull;
  final subject = catalogue.subjects
      .where((s) => s.name == query.subjectName)
      .firstOrNull;

  return [
    for (final course in catalogue.courses)
      if ((klass == null || klass.matches(course.classId)) &&
          (subject == null || subject.matches(course.subjectId)) &&
          words.every(
            [
              course.title,
              course.summary ?? '',
              catalogue.className(course.classId) ?? '',
              catalogue.subjectName(course.subjectId) ?? '',
            ].join(' ').toLowerCase().contains,
          ))
        course,
  ];
}

enum LessonKind {
  video,
  notes,
  questionBank,
  pack,
  checkpoint,
  text,
  quiz,
  assignment,
}

/// One item in a course's playlist.
class Lesson {
  const Lesson({
    required this.contentItemId,
    required this.position,
    required this.title,
    required this.kind,
    this.durationSeconds,
    this.isRequired = true,
    this.lockedUntilPreviousComplete = false,
    this.done = false,
    this.vertical = false,
  });

  final String contentItemId;
  final int position;
  final String title;
  final LessonKind kind;
  final int? durationSeconds;
  final bool isRequired;
  final bool lockedUntilPreviousComplete;

  /// The server has it finished for this learner. Only the open catalogue
  /// says so lesson by lesson (S3-MOB-21); false where it is not known.
  final bool done;

  /// A tall video - taller than wide (S4-PUB-12). The player frames it 9:16
  /// and lets it fill the screen rather than letterboxing it (S4-MOB-06).
  final bool vertical;
}

/// A course and its playlist, in the order the player walks it.
class CourseDetail {
  const CourseDetail({
    required this.course,
    required this.lessons,
    this.ownerName,
    this.lessonsLocked = false,
    this.seatId,
  });

  final Course course;
  final List<Lesson> lessons;
  final String? ownerName;

  /// The playlist is not shown until the course is bought: the open
  /// catalogue gives a buyer's lessons only (S3-MOB-21). [lessons] is empty
  /// and [Course.lessonCount] says how many there are.
  final bool lessonsLocked;

  /// The open learner's purchase of this course, which is what their watch
  /// progress is recorded against - one learner, one course. Null in the
  /// school apps and for a course not bought.
  final String? seatId;
}

/// What one seat costs. Every number is the server's: the app shows the total
/// it is given and never adds the tax itself.
class Price {
  const Price({
    required this.pricePaise,
    required this.taxPaise,
    required this.totalPaise,
    required this.gstRateBp,
    required this.onSale,
    this.creatorName,
    this.refundPolicy,
  });

  final int pricePaise;
  final int taxPaise;
  final int totalPaise;
  final int gstRateBp;
  final bool onSale;
  final String? creatorName;

  /// The refund promise, shown before paying (the open catalogue's).
  final String? refundPolicy;
}

/// A paid course somebody holds: the signed-in person (studentId null) or one
/// of their children.
class Entitlement {
  const Entitlement({
    required this.courseId,
    required this.courseTitle,
    required this.active,
    this.studentId,
    this.studentName,
  });

  final String courseId;
  final String courseTitle;
  final bool active;
  final String? studentId;
  final String? studentName;
}

/// What the aggregator's checkout needs, as the API opened it.
class Checkout {
  const Checkout({
    required this.purchaseId,
    required this.orderId,
    required this.keyId,
    required this.amountPaise,
    required this.currency,
    this.upiFirst = false,
  });

  final String purchaseId;

  /// The aggregator's order id.
  final String orderId;

  /// The publishable key. The secret never leaves the server.
  final String keyId;
  final int amountPaise;
  final String currency;

  /// Lead with the phone's own UPI apps - GPay, PhonePe, Paytm and the rest -
  /// through the aggregator's intent flow (S2-PAY-12, owner answer D33).
  final bool upiFirst;
}

enum PurchaseStatus { pending, paid, failed, refunded }

class Purchase {
  const Purchase({
    required this.id,
    required this.courseId,
    required this.status,
    required this.total,
    this.invoiceNumber,
  });

  final String id;
  final String courseId;
  final PurchaseStatus status;

  /// Formatted by the server, e.g. "₹588.82".
  final String total;
  final String? invoiceNumber;
}

/// A short-lived link the player can load.
class PlaybackGrant {
  const PlaybackGrant({
    required this.url,
    required this.contentType,
    required this.expiresAt,
    this.durationSeconds,
  });

  /// Relative to the API's base URL, which is where it is resolved.
  final String url;
  final String contentType;
  final DateTime expiresAt;
  final int? durationSeconds;
}

/// How far one child is through one course.
class ChildProgress {
  const ChildProgress({
    required this.studentId,
    required this.studentName,
    required this.requiredComplete,
    required this.requiredTotal,
    required this.watchedMs,
    this.completedAt,
  });

  final String studentId;
  final String studentName;
  final int requiredComplete;
  final int requiredTotal;
  final int watchedMs;
  final DateTime? completedAt;

  bool get finished => completedAt != null;
}

/// One child, one lesson, as the server stored it after clamping.
class StoredProgress {
  const StoredProgress({
    required this.studentId,
    required this.contentItemId,
    required this.furthestPositionMs,
    required this.watchedMs,
    required this.completed,
  });

  final String studentId;
  final String contentItemId;
  final int furthestPositionMs;
  final int watchedMs;
  final bool completed;
}

/// One child, one lesson, as the progress queue sends it.
class ProgressPacket {
  const ProgressPacket({
    required this.studentId,
    required this.contentItemId,
    required this.furthestPositionMs,
    required this.watchedMs,
    required this.completed,
    required this.clientTs,
    required this.idempotencyKey,
  });

  final String studentId;
  final String contentItemId;
  final int furthestPositionMs;
  final int watchedMs;
  final bool completed;
  final DateTime clientTs;
  final String idempotencyKey;
}
