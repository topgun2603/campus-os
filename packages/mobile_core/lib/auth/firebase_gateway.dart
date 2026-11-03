import 'package:ai_school_api/ai_school_api.dart';
import 'package:dio/dio.dart';
import 'package:flutter_riverpod/flutter_riverpod.dart';

import '../api.dart';
import '../upgrade/upgrade_gate.dart';
import 'auth_gateway.dart';

/// Why the API would not take a Google or email proof (S4-PUB-26), in the
/// screen's terms. The API says which in a `reason` beside its words.
enum ProofRefusal {
  /// The server has no Firebase: the phone code still works.
  firebaseOff,

  /// The token did not verify, or ran out: start again.
  proof,

  /// The proved email holds no learner account: offer sign-up with it.
  noAccount,

  /// The account is closed.
  disabled,
}

class ProofRefused implements Exception {
  const ProofRefused(this.reason);
  final ProofRefusal reason;

  @override
  String toString() => 'ProofRefused(${reason.name})';
}

/// What the app asks the API with a Firebase proof (S4-MOB-24): the same
/// endpoints the LMS portal uses. Every method throws [ProofRefused] or
/// [AuthFailure] and nothing else.
abstract interface class FirebaseSignInGateway {
  /// Whether the server offers Google and the email link at all.
  Future<bool> firebaseOn();

  /// Signs a proved email in to its learner account (strict: this app is
  /// the learner's, so a teacher-only email is "no account" here).
  Future<TokenPair> signIn(String idToken);

  /// Signs an adult up in open learning with the proved email and no phone.
  Future<({TokenPair pair, bool created})> signUp({
    required String idToken,
    required String fullName,
    required bool adultConfirmed,
  });

  /// A phone code that signs in to the learner account and adds the proved
  /// email to it. Returns the pair and the email added, or null when it
  /// could not be (another account has it).
  Future<({TokenPair pair, String? linkedEmail})> signInAddingEmail({
    required String phone,
    required String code,
    required String idToken,
  });
}

class ApiFirebaseSignInGateway implements FirebaseSignInGateway {
  ApiFirebaseSignInGateway(this.dio);

  final Dio dio;

  static TokenPair _pair(Map<String, dynamic> data) {
    final access = data['accessToken'];
    final refresh = data['refreshToken'];
    if (access is! String || refresh is! String) {
      throw const AuthFailure(AuthFailureKind.server);
    }
    return (
      accessToken: access,
      refreshToken: refresh,
      expiresIn: (data['expiresIn'] as num?) ?? 900,
    );
  }

  /// The API's refusal, by its machine reason first.
  static Object _refusal(Object error) {
    if (error is DioException && error.type == DioExceptionType.badResponse) {
      final body = error.response?.data;
      final reason = body is Map ? body['reason'] : null;
      switch (reason) {
        case 'firebase_off':
          return const ProofRefused(ProofRefusal.firebaseOff);
        case 'firebase_token':
          return const ProofRefused(ProofRefusal.proof);
        case 'no_account':
          return const ProofRefused(ProofRefusal.noAccount);
        case 'disabled':
          return const ProofRefused(ProofRefusal.disabled);
      }
      if (error.response?.statusCode == 422) return AdultOnlyRefusal(error);
    }
    return AuthFailure.of(error);
  }

  Future<Map<String, dynamic>> _post(String path, Map<String, Object?> body) async {
    try {
      final response = await dio.post<Map<String, dynamic>>(path, data: body);
      return response.data ?? (throw const AuthFailure(AuthFailureKind.server));
    } on Object catch (error) {
      throw _refusal(error);
    }
  }

  @override
  Future<bool> firebaseOn() async {
    try {
      final response = await dio.get<Map<String, dynamic>>(
        '/v1/creator/sign-in-methods',
      );
      return response.data?['google'] == true;
    } on Object {
      // Not knowing is not "off": a press says what went wrong.
      return true;
    }
  }

  @override
  Future<TokenPair> signIn(String idToken) async {
    final data = await _post('/v1/creator/signin/firebase', {
      'idToken': idToken,
      'prefer': 'learner',
      'strict': true,
    });
    if (data['account'] != 'learner') {
      throw const ProofRefused(ProofRefusal.noAccount);
    }
    return _pair(data);
  }

  @override
  Future<({TokenPair pair, bool created})> signUp({
    required String idToken,
    required String fullName,
    required bool adultConfirmed,
  }) async {
    final data = await _post('/v1/open/signup/firebase', {
      'idToken': idToken,
      'fullName': fullName,
      'adultConfirmed': adultConfirmed,
    });
    return (pair: _pair(data), created: data['created'] != false);
  }

  @override
  Future<({TokenPair pair, String? linkedEmail})> signInAddingEmail({
    required String phone,
    required String code,
    required String idToken,
  }) async {
    final data = await _post('/v1/creator/signin', {
      'phone': phone,
      'code': code,
      'prefer': 'learner',
      'firebaseIdToken': idToken,
    });
    // This app is the learner's: a phone that holds only a teacher account
    // has nothing to sign in to here.
    if (data['account'] != 'learner') {
      throw const AuthFailure(AuthFailureKind.rejected);
    }
    final linked = data['linkedEmail'];
    return (pair: _pair(data), linkedEmail: linked is String ? linked : null);
  }
}

final firebaseSignInGatewayProvider = Provider<FirebaseSignInGateway>(
  (ref) => ApiFirebaseSignInGateway(
    AiSchoolApi(
      basePathOverride: ref.watch(apiBaseUrlProvider),
      interceptors: [AppBuildInterceptor(ref)],
    ).dio,
  ),
);
