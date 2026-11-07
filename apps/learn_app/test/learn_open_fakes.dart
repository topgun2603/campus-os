import 'package:campus_os_mobile_core/learn/learn_failure.dart';
import 'package:campus_os_mobile_core/learn_app/open_gateway.dart';
import 'package:campus_os_mobile_core/learn_app/open_models.dart';

// The learning app's family endpoints, faked (S3-MOB-21).

final aarav = OpenChild(
  id: 'child-aarav',
  fullName: 'Aarav Sharma',
  gradeLabel: 'Grade 6',
  consentVersion: '2026-10-v1',
  consentGivenAt: DateTime.utc(2026, 10, 20),
);

const childConsent = ConsentText(
  purpose: ConsentPurpose.childAccount,
  version: '2026-10-v1',
  body: 'We keep your child\'s name and progress so they can learn here.',
);

const childConsentV2 = ConsentText(
  purpose: ConsentPurpose.childAccount,
  version: '2026-11-v2',
  body: 'Updated: we keep your child\'s name, class and progress.',
);

const linkConsent = ConsentText(
  purpose: ConsentPurpose.schoolLink,
  version: '2026-10-v1',
  body: 'Linking lets you see your child at their school.',
);

final greenwood = SchoolLink(
  id: 'link-1',
  schoolName: 'Greenwood Public School',
  schoolSlug: 'greenwood-public',
  studentName: 'Aarav Sharma',
  linkedAt: DateTime.utc(2026, 10, 21),
);

OpenPurchase openPurchase({
  String id = 'purchase-1',
  OpenPurchaseStatus status = OpenPurchaseStatus.paid,
  bool refundable = true,
  RefundRefusal? refusal,
  RefundStatus? refund,
  String? learnerId,
}) => OpenPurchase(
  id: id,
  courseId: 'course-motion',
  courseTitle: 'Motion and measurement',
  sellerName: 'Meera Pillai',
  pricePaise: 49900,
  taxPaise: 8982,
  totalPaise: 58882,
  status: status,
  access: status == OpenPurchaseStatus.paid,
  refundable: refundable,
  watchedBp: 1250,
  createdAt: DateTime.utc(2026, 10, 22),
  paidAt: DateTime.utc(2026, 10, 22),
  refundableUntil: DateTime.utc(2026, 10, 29),
  invoiceNumber: 'MP/2627/0007',
  learnerId: learnerId,
  refundRefusal: refusal,
  refundStatus: refund,
);

class FakeOpenGateway implements OpenGateway {
  FakeOpenGateway({
    List<OpenChild>? children,
    List<SchoolLink>? linksValue,
    List<OpenPurchase>? purchasesValue,
  }) : children = children ?? [],
       linksValue = linksValue ?? [],
       purchasesValue = purchasesValue ?? [];

  String displayName = 'Priya Sharma';
  List<OpenChild> children;
  List<SchoolLink> linksValue;
  List<OpenPurchase> purchasesValue;
  Map<ConsentPurpose, ConsentText> texts = {
    ConsentPurpose.childAccount: childConsent,
    ConsentPurpose.schoolLink: linkConsent,
  };

  LearnFailure? familyFailure;
  LearnFailure? consentFailure;
  LearnFailure? purchasesFailure;
  LearnFailure? linksFailure;

  /// Thrown by the next add/link/refund/withdraw, then cleared.
  LearnFailure? nextFailure;

  /// Runs when a failure is thrown, to change the server's state with it
  /// (a consent text published meanwhile).
  void Function()? onFailure;

  final added = <({String name, String version, String key})>[];
  final withdrawn = <String>[];
  final linked =
      <({String slug, String code, String version, String? learner})>[];
  final unlinked = <String>[];
  final refundsAsked = <({String id, String reason})>[];
  int consentReads = 0;

  void _maybeFail() {
    final failure = nextFailure;
    if (failure != null) {
      nextFailure = null;
      onFailure?.call();
      throw failure;
    }
  }

  @override
  Future<OpenFamily> family() async {
    if (familyFailure != null) throw familyFailure!;
    return OpenFamily(
      id: 'family-1',
      displayName: displayName,
      children: List.of(children),
    );
  }

  @override
  Future<ConsentText> consentText(ConsentPurpose purpose) async {
    consentReads++;
    if (consentFailure != null) throw consentFailure!;
    return texts[purpose]!;
  }

  @override
  Future<OpenChild> addChild({
    required String fullName,
    required String consentVersion,
    required String idempotencyKey,
    String? gradeLabel,
    String? dateOfBirth,
  }) async {
    added.add((name: fullName, version: consentVersion, key: idempotencyKey));
    _maybeFail();
    if (consentVersion != texts[ConsentPurpose.childAccount]!.version) {
      throw const LearnFailure(LearnFailureKind.consentChanged);
    }
    final child = OpenChild(
      id: 'child-${children.length + 1}',
      fullName: fullName,
      gradeLabel: gradeLabel,
      dateOfBirth: dateOfBirth,
      consentVersion: consentVersion,
      consentGivenAt: DateTime.utc(2026, 10, 28),
    );
    children.add(child);
    return child;
  }

  @override
  Future<void> withdrawConsent(String childId, {String? reason}) async {
    withdrawn.add(childId);
    _maybeFail();
    children.removeWhere((c) => c.id == childId);
  }

  @override
  Future<List<SchoolLink>> links() async {
    if (linksFailure != null) throw linksFailure!;
    return List.of(linksValue);
  }

  @override
  Future<SchoolLink> link({
    required String schoolSlug,
    required String code,
    required String relationship,
    required String consentVersion,
    String? learnerId,
  }) async {
    linked.add((
      slug: schoolSlug,
      code: code,
      version: consentVersion,
      learner: learnerId,
    ));
    _maybeFail();
    final link = SchoolLink(
      id: 'link-${linksValue.length + 1}',
      schoolName: 'Greenwood Public School',
      schoolSlug: schoolSlug,
      studentName: 'Aarav Sharma',
      linkedAt: DateTime.utc(2026, 10, 28),
      learnerId: learnerId,
    );
    linksValue.add(link);
    return link;
  }

  @override
  Future<void> unlink(String linkId, {String? reason}) async {
    unlinked.add(linkId);
    _maybeFail();
    linksValue = [
      for (final l in linksValue)
        if (l.id == linkId)
          SchoolLink(
            id: l.id,
            schoolName: l.schoolName,
            schoolSlug: l.schoolSlug,
            studentName: l.studentName,
            linkedAt: l.linkedAt,
            unlinkedAt: DateTime.utc(2026, 10, 28),
          )
        else
          l,
    ];
  }

  @override
  Future<List<OpenPurchase>> purchases() async {
    if (purchasesFailure != null) throw purchasesFailure!;
    return List.of(purchasesValue);
  }

  @override
  Future<RefundRequest?> refund(String purchaseId) async => null;

  @override
  Future<RefundRequest> askRefund(
    String purchaseId, {
    required String reason,
  }) async {
    refundsAsked.add((id: purchaseId, reason: reason));
    _maybeFail();
    purchasesValue = [
      for (final p in purchasesValue)
        p.id == purchaseId
            ? openPurchase(
                id: p.id,
                status: OpenPurchaseStatus.refunded,
                refundable: false,
                refund: RefundStatus.refunded,
                learnerId: p.learnerId,
              )
            : p,
    ];
    return RefundRequest(
      id: 'refund-1',
      purchaseId: purchaseId,
      status: RefundStatus.refunding,
      policy: true,
      totalPaise: 58882,
      createdAt: DateTime.utc(2026, 10, 28),
    );
  }
}
