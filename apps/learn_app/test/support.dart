import 'dart:async';
import 'dart:convert';
import 'dart:typed_data';

import 'package:campus_os_learn/src/app.dart';
import 'package:campus_os_learn/src/learn_app/shorts/shorts_gateway.dart';
import 'package:campus_os_mobile_core/api.dart';
import 'package:campus_os_mobile_core/auth/auth_controller.dart';
import 'package:campus_os_mobile_core/auth/auth_gateway.dart';
import 'package:campus_os_mobile_core/auth/my_access.dart';
import 'package:campus_os_mobile_core/auth/session.dart';
import 'package:campus_os_mobile_core/flavor.dart';
import 'package:campus_os_mobile_core/learn/checkout.dart';
import 'package:campus_os_mobile_core/learn/doubts/doubts_gateway.dart';
import 'package:campus_os_mobile_core/learn/learn_files.dart';
import 'package:campus_os_mobile_core/learn/learn_gateway.dart';
import 'package:campus_os_mobile_core/learn/lesson_video.dart';
import 'package:campus_os_mobile_core/learn/library/library_gateway.dart';
import 'package:campus_os_mobile_core/learn/library/library_mirror.dart';
import 'package:campus_os_mobile_core/learn/library/library_models.dart';
import 'package:campus_os_mobile_core/learn_app/open_gateway.dart';
import 'package:campus_os_mobile_core/parent/children.dart';
import 'package:campus_os_mobile_core/store.dart';
import 'package:campus_os_mobile_core/upgrade/upgrade_gate.dart';
import 'package:campus_os_mobile_core/sync/local_database_host.dart';
import 'package:campus_os_mobile_core/sync/sync_providers.dart';
import 'package:clock/clock.dart';
import 'package:dio/dio.dart';
import 'package:flutter/widgets.dart';
import 'package:flutter_riverpod/flutter_riverpod.dart';
import 'package:flutter_riverpod/misc.dart' show Override;
import 'package:flutter_test/flutter_test.dart';

import 'learn/fakes.dart';
import 'learn_fakes.dart';
import 'learn_open_fakes.dart';
import 'shorts_fakes.dart';

/// The auth API, faked. The code is [goodCode]; anything else is refused.
class FakeAuthGateway implements AuthGateway {
  String goodCode = '123456';
  int codeLifetimeSeconds = 300;

  /// How long a verification takes to come back.
  Duration verifyDelay = Duration.zero;

  /// When set, the next calls throw it instead.
  AuthFailure? requestFailure;
  AuthFailure? verifyFailure;
  AuthFailure? refreshFailure;

  final requests = <({String tenantSlug, String phone})>[];
  final verifications = <String>[];
  final refreshes = <String>[];
  final signOuts = <String>[];
  int _issued = 0;

  TokenPair issue() {
    _issued++;
    return (
      accessToken: 'access-$_issued',
      refreshToken: 'refresh-$_issued',
      expiresIn: 900,
    );
  }

  @override
  Future<int> requestOtp({
    required String tenantSlug,
    required String phone,
  }) async {
    requests.add((tenantSlug: tenantSlug, phone: phone));
    if (requestFailure != null) throw requestFailure!;
    return codeLifetimeSeconds;
  }

  final openRequests = <String>[];
  final openSignUps = <({String phone, String fullName})>[];

  /// The adultConfirmed of every open sign-up sent, refused ones included.
  final adultConfirmations = <bool>[];

  @override
  Future<int> requestOpenCode({required String phone}) async {
    openRequests.add(phone);
    if (requestFailure != null) throw requestFailure!;
    return codeLifetimeSeconds;
  }

  @override
  Future<TokenPair> signUpOpen({
    required String phone,
    required String code,
    required String fullName,
    required bool adultConfirmed,
  }) async {
    verifications.add(code);
    adultConfirmations.add(adultConfirmed);
    if (verifyFailure != null) throw verifyFailure!;
    // As the API does (S4-API-23): before the code is looked at.
    if (!adultConfirmed) throw const AdultOnlyRefusal();
    if (code != goodCode) throw const AuthFailure(AuthFailureKind.rejected);
    openSignUps.add((phone: phone, fullName: fullName));
    return issue();
  }

  @override
  Future<TokenPair> verifyOtp({
    required String tenantSlug,
    required String phone,
    required String code,
  }) async {
    verifications.add(code);
    if (verifyDelay > Duration.zero) await Future<void>.delayed(verifyDelay);
    if (verifyFailure != null) throw verifyFailure!;
    if (code != goodCode) throw const AuthFailure(AuthFailureKind.rejected);
    return issue();
  }

  /// The password [signInWithPassword] accepts, for [goodEmail].
  String goodEmail = 'teacher@greenwood.example';
  String goodPassword = 'correct horse battery';
  final passwordSignIns = <({String tenantSlug, String email})>[];

  @override
  Future<TokenPair> signInWithPassword({
    required String tenantSlug,
    required String email,
    required String password,
  }) async {
    passwordSignIns.add((tenantSlug: tenantSlug, email: email));
    if (verifyFailure != null) throw verifyFailure!;
    // One refusal for every reason, as the API gives (S1-API-02).
    if (email != goodEmail || password != goodPassword) {
      throw const AuthFailure(AuthFailureKind.rejected);
    }
    return issue();
  }

  @override
  Future<TokenPair> refresh(String refreshToken) async {
    refreshes.add(refreshToken);
    // A real network round trip, so concurrent callers overlap.
    await Future<void>.delayed(const Duration(milliseconds: 10));
    if (refreshFailure != null) throw refreshFailure!;
    return issue();
  }

  @override
  Future<void> signOut(String accessToken) async => signOuts.add(accessToken);
}

/// GET /v1/me/children, faked.
class FakeFamilyGateway implements FamilyGateway {
  FakeFamilyGateway([this.children = const []]);

  List<Child> children;
  AuthFailure? failure;
  int calls = 0;

  @override
  Future<List<Child>> myChildren() async {
    calls++;
    if (failure != null) throw failure!;
    return children;
  }
}

const kavya = Child(
  id: 'child-kavya',
  fullName: 'Kavya Iyer',
  className: 'Grade 8',
  sectionName: 'A',
  branchName: 'Anna Nagar Campus',
  isPrimary: true,
);

const arjun = Child(
  id: 'child-arjun',
  fullName: 'Arjun Iyer',
  className: 'Grade 3',
  sectionName: 'B',
  branchName: 'Mogappair Campus',
);

/// A session as the store keeps it, good for [validFor] from now.
String storedSession({Duration validFor = const Duration(minutes: 15)}) =>
    Session(
      tenantSlug: 'greenwood-public',
      accessToken: 'access-stored',
      refreshToken: 'refresh-stored',
      expiresAt: clock.now().add(validFor),
    ).encode();

/// The Learn app (S4-MOB-07), with the API faked and nothing on the platform
/// touched. [flavor] is always [Flavor.learn]; it stays a parameter so the
/// tests read as they did when this was one of four apps.
Future<ProviderContainer> pumpApp(
  WidgetTester tester,
  Flavor flavor, {
  MemoryKeyValueStore? store,
  FakeAuthGateway? auth,
  FakeFamilyGateway? family,
  HttpClientAdapter? http,
  Locale? locale,
  FakeLearnGateway? learn,
  // The learning app's family, purchases and school links (S3-MOB-21).
  FakeOpenGateway? open,
  FakeCheckoutLauncher? checkout,
  FakeVideos? videos,
  // The learning app's Shorts tab (S4-MOB-05): a feed with one short unless a test brings its own.
  FakeShortsGateway? shorts,
  int build = 0,
  Future<void> Function(Uri)? storeLauncher,
  FakeAccessGateway? access,
  // Learning (S3-MOB-17): faked unless a test brings its own, so a screen
  // that is not about it never reaches for the network or the disk.
  FakeLibraryGateway? library,
  FakeDoubtsGateway? doubts,
  MemoryLearnFiles? learnFiles,
  List<Override> overrides = const [],
  bool reduceMotion = true,
  // Read the phone's own copy of the feeds (S3-MOB-27) instead of the fakes
  // standing in for it: for the tests of that path (mirror_*_test.dart).
  bool mirrors = false,
}) async {
  // The phone's "remove animations", on by default here: the kit skips to
  // the end of every animation, and a skeleton's shimmer holds still, so a
  // test can pumpAndSettle on a loading screen. Motion is tested on its own
  // (test/ui/motion_test.dart).
  if (reduceMotion) {
    tester.platformDispatcher.accessibilityFeaturesTestValue =
        const FakeAccessibilityFeatures(disableAnimations: true);
    addTearDown(tester.platformDispatcher.clearAccessibilityFeaturesTestValue);
  }
  final libraryGateway = library ?? FakeLibraryGateway();
  final container = ProviderContainer(
    overrides: [
      // The build number is the platform's; 0 sends no X-App-Build, as the
      // console does, unless a test of the upgrade gate asks for one.
      appBuildProvider.overrideWith((ref) async => build),
      appFlavorProvider.overrideWithValue(flavor),
      if (storeLauncher != null)
        storeLauncherProvider.overrideWithValue(storeLauncher),
      keyValueStoreProvider.overrideWithValue(store ?? MemoryKeyValueStore()),
      authGatewayProvider.overrideWithValue(auth ?? FakeAuthGateway()),
      apiBaseUrlProvider.overrideWithValue('https://api.example.test'),
      if (family != null) familyGatewayProvider.overrideWithValue(family),
      if (http != null) httpClientAdapterProvider.overrideWithValue(http),
      // The course store is faked unless a test asks otherwise, so the homes
      // that show it never reach for the network.
      learnGatewayProvider.overrideWithValue(learn ?? FakeLearnGateway()),
      openGatewayProvider.overrideWithValue(open ?? FakeOpenGateway()),
      checkoutLauncherProvider.overrideWithValue(
        checkout ?? FakeCheckoutLauncher(),
      ),
      shortsGatewayProvider.overrideWithValue(shorts ?? FakeShortsGateway()),
      lessonVideoFactoryProvider.overrideWithValue(
        (videos ?? FakeVideos()).create,
      ),
      // What the person may do: a guardian's cells unless a test asks otherwise.
      accessGatewayProvider.overrideWithValue(access ?? FakeAccessGateway()),
      purchasePollingProvider.overrideWithValue((
        interval: Duration.zero,
        attempts: 3,
      )),
      // The local database in memory, and no sync by itself: a widget test
      // that is not about sync never reaches for the feed.
      localDatabaseFilesProvider.overrideWithValue(MemoryDatabaseFiles()),
      syncAutoStartProvider.overrideWithValue(false),
      learnFilesProvider.overrideWithValue(learnFiles ?? MemoryLearnFiles()),
      libraryGatewayProvider.overrideWithValue(libraryGateway),
      if (!mirrors)
        librarySourceProvider.overrideWithValue(
          GatewayLibrarySource(libraryGateway),
        ),
      doubtsGatewayProvider.overrideWithValue(doubts ?? FakeDoubtsGateway()),
      ...overrides,
    ],
  );
  addTearDown(container.dispose);
  // Tear-downs run last-first: the widgets go before the container, as they
  // do in the app, so a screen that writes as it closes (the lesson player
  // hands its tally to the progress queue) still has a container to write to.
  addTearDown(() => tester.pumpWidget(const SizedBox.shrink()));
  if (locale != null) {
    tester.platformDispatcher.localesTestValue = [locale];
    addTearDown(tester.platformDispatcher.clearLocalesTestValue);
  }
  await tester.pumpWidget(
    UncontrolledProviderScope(container: container, child: const LearnApp()),
  );
  await tester.pumpAndSettle();
  return container;
}

/// A fake API server for the real Dio: [handle] answers each request.
class FakeHttp implements HttpClientAdapter {
  FakeHttp(this.handle);

  final ({int status, Object? body}) Function(RequestOptions options) handle;
  final seen = <RequestOptions>[];

  /// The Authorization header of each request, as it was sent. (The options
  /// themselves are reused by a retry, so [seen] shows only the last.)
  final authorizations = <Object?>[];

  @override
  Future<ResponseBody> fetch(
    RequestOptions options,
    Stream<Uint8List>? requestStream,
    Future<void>? cancelFuture,
  ) async {
    seen.add(options);
    authorizations.add(options.headers['Authorization']);
    final answer = handle(options);
    return ResponseBody.fromString(
      answer.body == null ? '' : jsonEncode(answer.body),
      answer.status,
      headers: {
        Headers.contentTypeHeader: [Headers.jsonContentType],
      },
    );
  }

  @override
  void close({bool force = false}) {}
}

/// A phone's screen (360 x 780 logical pixels) rather than the test default
/// of 800 x 600, for screens whose layout is a phone's.
void phoneSized(WidgetTester tester) {
  tester.view
    ..physicalSize = const Size(1080, 2340)
    ..devicePixelRatio = 3;
  addTearDown(tester.view.reset);
}

/// GET /v1/me/context's modules, faked (as test/student_fakes.dart in the
/// school apps).
class FakeAccessGateway implements AccessGateway {
  FakeAccessGateway([this.modules = guardianModules]);

  Map<String, String> modules;
  Object? failure;
  bool hold = false;
  int calls = 0;

  @override
  Future<MyAccess> myAccess() {
    calls++;
    if (hold) return Completer<MyAccess>().future;
    if (failure != null) return Future.error(failure!);
    return Future.value(MyAccess(modules));
  }
}

/// The parent preset's learning cells: may buy a seat.
const guardianModules = {
  'smart_lms': 'R',
  'learning_progress': 'W',
  'course_purchases': 'W',
};

/// The library read straight from the fake API rather than the phone's copy
/// (as test/mirror_fakes.dart in the school apps).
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
