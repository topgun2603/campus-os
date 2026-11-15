import 'dart:io';

import 'package:campus_os_api/campus_os_api.dart';
import 'package:dio/dio.dart';

/// Why an auth call did not succeed, in the only terms the screens need.
enum AuthFailureKind {
  /// No network, or it timed out. Nothing was decided.
  offline,

  /// The server said no: wrong or expired code, unknown school, a refresh
  /// token that is spent or revoked. The API deliberately does not say which.
  rejected,

  /// 429: too many codes for this number.
  throttled,

  /// 403 on a signed-in call.
  forbidden,

  /// Anything else, a 5xx or a body we could not read.
  server,
}

class AuthFailure implements Exception {
  const AuthFailure(this.kind, [this.cause]);

  final AuthFailureKind kind;
  final Object? cause;

  /// What [error] means for a person, whatever threw it.
  factory AuthFailure.of(Object error) {
    if (error is AuthFailure) return error;
    if (error is DioException) {
      if (error.error is AuthFailure) return error.error! as AuthFailure;
      switch (error.type) {
        case DioExceptionType.connectionTimeout:
        case DioExceptionType.sendTimeout:
        case DioExceptionType.receiveTimeout:
        case DioExceptionType.connectionError:
          return AuthFailure(AuthFailureKind.offline, error);
        case DioExceptionType.badResponse:
          return switch (error.response?.statusCode) {
            400 || 401 || 404 => AuthFailure(AuthFailureKind.rejected, error),
            403 => AuthFailure(AuthFailureKind.forbidden, error),
            429 => AuthFailure(AuthFailureKind.throttled, error),
            _ => AuthFailure(AuthFailureKind.server, error),
          };
        case DioExceptionType.unknown:
          if (error.error is SocketException) {
            return AuthFailure(AuthFailureKind.offline, error);
          }
          return AuthFailure(AuthFailureKind.server, error);
        default:
          return AuthFailure(AuthFailureKind.server, error);
      }
    }
    if (error is SocketException) {
      return AuthFailure(AuthFailureKind.offline, error);
    }
    return AuthFailure(AuthFailureKind.server, error);
  }

  @override
  String toString() => 'AuthFailure(${kind.name})';
}

/// The API refused an open sign-up because it was not confirmed as an
/// adult's (422 on POST /v1/open/signup, S4-API-23). Refused before the code
/// is spent, so it is no wrong code: the form says why, in the API's words.
class AdultOnlyRefusal extends AuthFailure {
  const AdultOnlyRefusal([Object? cause])
    : super(AuthFailureKind.rejected, cause);

  @override
  String toString() => 'AdultOnlyRefusal';
}

/// A token pair as the app keeps it. [expiresIn] is seconds.
typedef TokenPair = ({String accessToken, String refreshToken, num expiresIn});

/// The auth endpoints (S1-API-02), behind an interface a test can fake.
///
/// Every method throws [AuthFailure] and nothing else.
abstract interface class AuthGateway {
  /// Returns how many seconds the code lasts.
  Future<int> requestOtp({required String tenantSlug, required String phone});

  Future<TokenPair> verifyOtp({
    required String tenantSlug,
    required String phone,
    required String code,
  });

  /// The console's door (POST /v1/auth/password), for a person whose login
  /// has a password. A wrong address, a wrong password, no password and a
  /// locked account are one [AuthFailureKind.rejected], on purpose.
  Future<TokenPair> signInWithPassword({
    required String tenantSlug,
    required String email,
    required String password,
  });

  /// The learning app's sign-up code, for a number with or without an
  /// account (POST /v1/open/signup/otp). Returns how many seconds it lasts.
  Future<int> requestOpenCode({required String phone});

  /// Signs up, or signs back in, in the open learning tenant (POST
  /// /v1/open/signup). An adult only: a child is added by a parent, with
  /// consent. [adultConfirmed] is the form's 18+ confirmation, sent as it was
  /// ticked; the API refuses anything but true with [AdultOnlyRefusal].
  Future<TokenPair> signUpOpen({
    required String phone,
    required String code,
    required String fullName,
    required bool adultConfirmed,
  });

  Future<TokenPair> refresh(String refreshToken);

  /// Revokes the session on the server. Best effort: signing out on the phone
  /// does not wait for it.
  Future<void> signOut(String accessToken);
}

/// [AuthGateway] over the generated client.
///
/// [api] must be a client *without* the token interceptor: a refresh that
/// went through the interceptor would try to refresh itself.
class ApiAuthGateway implements AuthGateway {
  ApiAuthGateway(this.api);

  final CampusOsApi api;

  AuthApi get _auth => api.getAuthApi();

  Future<T> _guard<T>(Future<T> Function() call) async {
    try {
      return await call();
    } on Object catch (error) {
      throw AuthFailure.of(error);
    }
  }

  static TokenPair _pair(TokenPairDto? dto) {
    if (dto == null) throw const AuthFailure(AuthFailureKind.server);
    return (
      accessToken: dto.accessToken,
      refreshToken: dto.refreshToken,
      expiresIn: dto.expiresIn,
    );
  }

  @override
  Future<int> requestOtp({required String tenantSlug, required String phone}) =>
      _guard(() async {
        final response = await _auth.requestOtp(
          requestOtpDto: RequestOtpDto(
            (b) => b
              ..tenantSlug = tenantSlug
              ..phone = phone,
          ),
        );
        return response.data?.expiresInSeconds.round() ?? 300;
      });

  @override
  Future<TokenPair> verifyOtp({
    required String tenantSlug,
    required String phone,
    required String code,
  }) => _guard(() async {
    final response = await _auth.verifyOtp(
      verifyOtpDto: VerifyOtpDto(
        (b) => b
          ..tenantSlug = tenantSlug
          ..phone = phone
          ..code = code,
      ),
    );
    return _pair(response.data);
  });

  @override
  Future<TokenPair> signInWithPassword({
    required String tenantSlug,
    required String email,
    required String password,
  }) => _guard(() async {
    final response = await _auth.signInWithPassword(
      passwordLoginDto: PasswordLoginDto(
        (b) => b
          ..tenantSlug = tenantSlug
          ..email = email
          ..password = password,
      ),
    );
    return _pair(response.data);
  });

  @override
  Future<int> requestOpenCode({required String phone}) => _guard(() async {
    final response = await api.getOpenLearningApi().requestOpenSignupCode(
      openOtpRequestDto: OpenOtpRequestDto((b) => b..phone = phone),
    );
    return response.data?.expiresInSeconds.round() ?? 300;
  });

  @override
  Future<TokenPair> signUpOpen({
    required String phone,
    required String code,
    required String fullName,
    required bool adultConfirmed,
  }) => _guard(() async {
    final Response<OpenSignupResultDto> response;
    try {
      response = await api.getOpenLearningApi().signUpWithoutSchool(
        openSignupDto: OpenSignupDto(
          (b) => b
            ..phone = phone
            ..code = code
            ..fullName = fullName
            // Only adults sign up (ADR-0020 section 4, as amended): the
            // form's one required confirmation, as the person ticked it.
            ..adultConfirmed = adultConfirmed,
        ),
      );
    } on DioException catch (error) {
      if (error.response?.statusCode == 422) throw AdultOnlyRefusal(error);
      rethrow;
    }
    final dto = response.data;
    if (dto == null) throw const AuthFailure(AuthFailureKind.server);
    return (
      accessToken: dto.accessToken,
      refreshToken: dto.refreshToken,
      expiresIn: dto.expiresIn,
    );
  });

  @override
  Future<TokenPair> refresh(String refreshToken) => _guard(() async {
    final response = await _auth.refreshTokens(
      refreshDto: RefreshDto((b) => b..refreshToken = refreshToken),
    );
    return _pair(response.data);
  });

  @override
  Future<void> signOut(String accessToken) => _guard(() async {
    await _auth.signOut(headers: {'Authorization': 'Bearer $accessToken'});
  });
}
