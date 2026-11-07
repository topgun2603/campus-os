/// The open learner's own things (S3-MOB-21): their family, the consent a
/// child profile or a school link needs, the schools they are linked to, and
/// what they bought from the network. Plain values, like learn_models.dart,
/// so a test builds them without the generated client.
library;

/// One child profile in the family, made with the parent's consent.
class OpenChild {
  const OpenChild({
    required this.id,
    required this.fullName,
    required this.consentVersion,
    required this.consentGivenAt,
    this.gradeLabel,
    this.dateOfBirth,
  });

  final String id;
  final String fullName;
  final String? gradeLabel;
  final String? dateOfBirth;

  /// The text version the parent agreed to, and when.
  final String consentVersion;
  final DateTime consentGivenAt;

  String get firstName => fullName.trim().split(RegExp(r'\s+')).first;
}

/// The signed-in parent's household.
class OpenFamily {
  const OpenFamily({
    required this.id,
    required this.displayName,
    this.children = const [],
  });

  final String id;
  final String displayName;
  final List<OpenChild> children;

  OpenChild? child(String? id) =>
      id == null ? null : children.where((c) => c.id == id).firstOrNull;
}

/// Why a consent is being asked for.
enum ConsentPurpose { childAccount, schoolLink }

/// The text the parent agrees to. The version is echoed back with the
/// consent; a consent to any other version is refused (409).
class ConsentText {
  const ConsentText({
    required this.purpose,
    required this.version,
    required this.body,
  });

  final ConsentPurpose purpose;
  final String version;
  final String body;
}

/// A school this family is linked to with a one-time code.
class SchoolLink {
  const SchoolLink({
    required this.id,
    required this.schoolName,
    required this.schoolSlug,
    required this.studentName,
    required this.linkedAt,
    this.learnerId,
    this.unlinkedAt,
  });

  final String id;
  final String schoolName;
  final String schoolSlug;
  final String studentName;
  final DateTime linkedAt;
  final String? learnerId;
  final DateTime? unlinkedAt;

  bool get active => unlinkedAt == null;
}

enum OpenPurchaseStatus { pending, paid, failed, refunded }

/// Why the refund promise alone does not cover a purchase now.
enum RefundRefusal { notPaid, windowClosed, watchedTooMuch }

/// Where a refund request stands.
enum RefundStatus { refunding, open, refunded, declined, failed }

/// One course bought from the network, for the parent or one of their
/// children.
class OpenPurchase {
  const OpenPurchase({
    required this.id,
    required this.courseId,
    required this.courseTitle,
    required this.sellerName,
    required this.pricePaise,
    required this.taxPaise,
    required this.totalPaise,
    required this.status,
    required this.access,
    required this.refundable,
    required this.watchedBp,
    required this.createdAt,
    this.learnerId,
    this.invoiceNumber,
    this.creditNoteNumber,
    this.paidAt,
    this.refundableUntil,
    this.refundRefusal,
    this.refundStatus,
  });

  final String id;
  final String courseId;
  final String courseTitle;
  final String sellerName;
  final int pricePaise;
  final int taxPaise;
  final int totalPaise;
  final OpenPurchaseStatus status;

  /// The course is theirs to learn from now.
  final bool access;

  /// The refund promise alone would refund it now: inside the window, under
  /// the watch limit. The server's word; the phone never works it out.
  final bool refundable;

  /// How much has been watched, in basis points (1250 is 12.5%).
  final int watchedBp;
  final DateTime createdAt;

  /// The child it was bought for; null for the parent's own.
  final String? learnerId;
  final String? invoiceNumber;
  final String? creditNoteNumber;
  final DateTime? paidAt;
  final DateTime? refundableUntil;
  final RefundRefusal? refundRefusal;
  final RefundStatus? refundStatus;

  /// Whether the parent may ask for the money back from this phone: paid,
  /// covered by the promise, and not asked already.
  bool get canAskRefund =>
      status == OpenPurchaseStatus.paid && refundable && refundStatus == null;
}

/// A refund asked for, as Campus OS has it.
class RefundRequest {
  const RefundRequest({
    required this.id,
    required this.purchaseId,
    required this.status,
    required this.policy,
    required this.totalPaise,
    required this.createdAt,
    this.creditNoteNumber,
    this.decisionNote,
  });

  final String id;
  final String purchaseId;
  final RefundStatus status;

  /// Inside the promise, refunded at once; otherwise decided by Campus OS.
  final bool policy;
  final int totalPaise;
  final DateTime createdAt;
  final String? creditNoteNumber;
  final String? decisionNote;
}

/// DateTime.tryParse for a field that may be absent.
DateTime? parseWhen(String? raw) => raw == null ? null : DateTime.tryParse(raw);
