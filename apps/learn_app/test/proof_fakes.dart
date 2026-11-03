import 'package:ai_school_mobile_core/auth/auth_gateway.dart';
import 'package:ai_school_mobile_core/auth/firebase_gateway.dart';
import 'package:ai_school_mobile_core/auth/firebase_prover.dart';

/// Firebase and the API's Google and email routes, faked (S4-MOB-24).
class FakeProver implements FirebaseProver {
  FakeProver({this.emailLink = true});

  @override
  bool get available => true;

  final bool emailLink;
  @override
  bool get emailLinkAvailable => emailLink;

  ProofOutcome googleOutcome = const Proved((
    idToken: 'a.b.c',
    email: 'priya@example.com',
    name: 'Priya Sharma',
    provider: 'google',
  ));
  ProofFailure? sendFailure;
  final sent = <String>[];
  final completed = <({String link, String email})>[];

  @override
  Future<ProofOutcome> google() async => googleOutcome;

  @override
  Future<ProofFailure?> sendEmailLink(String email) async {
    sent.add(email);
    return sendFailure;
  }

  @override
  Future<ProofOutcome> completeEmailLink(String link, String email) async {
    completed.add((link: link, email: email));
    if (!link.contains('oobCode')) return const NotProved(ProofFailure.notALink);
    if (link.contains('used')) return const NotProved(ProofFailure.expired);
    return Proved((idToken: 'e.m.l', email: email, name: '', provider: 'email'));
  }
}

class FakeFirebaseApi implements FirebaseSignInGateway {
  bool on = true;

  /// Emails that hold a learner account.
  final accounts = <String>{};
  ProofRefusal? refuse;
  String? linkedEmail = 'priya@example.com';
  final signIns = <String>[];
  final signUps = <({String fullName, bool adultConfirmed})>[];
  final links = <({String phone, String code})>[];

  static TokenPair _pair() =>
      (accessToken: 'fb-access', refreshToken: 'fb-refresh', expiresIn: 900);

  @override
  Future<bool> firebaseOn() async => on;

  @override
  Future<TokenPair> signIn(String idToken) async {
    signIns.add(idToken);
    if (refuse != null) throw ProofRefused(refuse!);
    if (!accounts.contains(idToken)) {
      throw const ProofRefused(ProofRefusal.noAccount);
    }
    return _pair();
  }

  @override
  Future<({TokenPair pair, bool created})> signUp({
    required String idToken,
    required String fullName,
    required bool adultConfirmed,
  }) async {
    signUps.add((fullName: fullName, adultConfirmed: adultConfirmed));
    if (!adultConfirmed) throw const AdultOnlyRefusal();
    return (pair: _pair(), created: true);
  }

  @override
  Future<({TokenPair pair, String? linkedEmail})> signInAddingEmail({
    required String phone,
    required String code,
    required String idToken,
  }) async {
    links.add((phone: phone, code: code));
    if (code != '123456') throw const AuthFailure(AuthFailureKind.rejected);
    return (pair: _pair(), linkedEmail: linkedEmail);
  }
}
