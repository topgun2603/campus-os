import 'dart:convert';
import 'dart:typed_data';

import 'package:campus_os_mobile_core/api.dart';
import 'package:campus_os_mobile/src/app.dart';
import 'package:campus_os_mobile_core/auth/auth_controller.dart';
import 'package:campus_os_mobile_core/auth/auth_gateway.dart';
import 'package:campus_os_mobile_core/auth/my_access.dart';
import 'package:campus_os_mobile_core/auth/session.dart';
import 'package:campus_os_mobile/src/chat/chat_gateway.dart';
import 'package:campus_os_mobile/src/chat/chat_media.dart';
import 'package:campus_os_mobile/src/chat/chat_socket.dart';
import 'package:campus_os_mobile_core/flavor.dart';
import 'package:campus_os_mobile_core/learn/checkout.dart';
import 'package:campus_os_mobile_core/learn/doubts/doubts_gateway.dart';
import 'package:campus_os_mobile_core/learn/learn_files.dart';
import 'package:campus_os_mobile_core/learn/learn_gateway.dart';
import 'package:campus_os_mobile_core/learn/lesson_video.dart';
import 'package:campus_os_mobile_core/learn/library/library_gateway.dart';
import 'package:campus_os_mobile_core/learn/library/library_mirror.dart';
import 'package:campus_os_mobile_core/learn_app/open_gateway.dart';
import 'package:campus_os_mobile_core/parent/children.dart';
import 'package:campus_os_mobile/src/exams/child_date_sheets.dart';
import 'package:campus_os_mobile/src/exams/date_sheet.dart';
import 'package:campus_os_mobile/src/parent/homework_due.dart';
import 'package:campus_os_mobile/src/parent/nps_card.dart';
import 'package:campus_os_mobile/src/parent/parent_gateway.dart';
import 'package:campus_os_mobile/src/parent/parent_mirror.dart';
import 'package:campus_os_mobile/src/parent/parent_models.dart';
import 'package:campus_os_mobile/src/parent/parent_providers.dart';
import 'package:campus_os_mobile_core/store.dart';
import 'package:campus_os_mobile/src/student/homework_due.dart'
    hide HomeworkDue;
import 'package:campus_os_mobile/src/student/student_gateway.dart';
import 'package:campus_os_mobile/src/student/student_mirror.dart';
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
import 'chat_fakes.dart';
import 'learn_fakes.dart';
import 'learn_open_fakes.dart';
import 'parent_fakes.dart';
import 'mirror_fakes.dart';
import 'student_fakes.dart';
import 'bus_fakes.dart';

import 'package:campus_os_mobile/src/parent/bus_live.dart';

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

/// One of the apps, with the API faked and nothing on the platform touched.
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
  int build = 0,
  Future<void> Function(Uri)? storeLauncher,
  FakeParentGateway? parent,
  AttendanceSource? attendance,
  FeedCondition feed = const FeedCondition(current: true),
  HomeworkSource? homework,
  // The learning screens bring their own homework gateway, and the homes read
  // through it; every other test gets a home with no homework to read.
  bool homeworkFromLearning = false,
  FakeStudentGateway? student,
  StudentSource? studentSource,
  FakeHomeworkDue? studentHomework,
  FakeAccessGateway? access,
  // The child's bus (S4-MOB-17): a child on no route unless a test says.
  FakeBusGateway? bus,
  // The quarter's recommend-us question (S4-PLT-41): not asked unless a test says.
  FakeNpsGateway? nps,
  // A child's published exam timetables (S4-MOB-42): none unless a test says.
  FakeDateSheetGateway? dateSheets,
  // Learning (S3-MOB-17): faked unless a test brings its own, so a screen
  // that is not about it never reaches for the network or the disk.
  FakeLibraryGateway? library,
  FakeDoubtsGateway? doubts,
  MemoryLearnFiles? learnFiles,
  List<Override> overrides = const [],
  ChatGateway? chat,
  FakeChatSocket? chatSocket,
  FakeRecorder? recorder,
  FakeChatPicker? picker,
  FakePlayer? player,
  FakeOpener? opener,
  bool reduceMotion = true,
  // The welcome slides (Campus OS): seen, unless a test is about them.
  bool onboarded = true,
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
  final studentGateway = student ?? FakeStudentGateway();
  final parentGateway = parent ?? quietParent();
  final libraryGateway = library ?? FakeLibraryGateway();
  final container = ProviderContainer(
    overrides: [
      // The build number is the platform's; 0 sends no X-App-Build, as the
      // console does, unless a test of the upgrade gate asks for one.
      appBuildProvider.overrideWith((ref) async => build),
      appFlavorProvider.overrideWithValue(flavor),
      if (storeLauncher != null)
        storeLauncherProvider.overrideWithValue(storeLauncher),
      keyValueStoreProvider.overrideWithValue(
        (store ?? MemoryKeyValueStore())
          ..values.putIfAbsent(StoreKeys.onboarded, () => onboarded ? '1' : '')
          ..values.removeWhere((k, v) => k == StoreKeys.onboarded && v.isEmpty),
      ),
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
      lessonVideoFactoryProvider.overrideWithValue(
        (videos ?? FakeVideos()).create,
      ),
      // The student app's sources (S3-MOB-07), and what the person may do:
      // faked unless a test asks otherwise, a guardian's cells by default.
      studentGatewayProvider.overrideWithValue(studentGateway),
      // The week and the results are read from the phone's own copy in the
      // app; here they come from the fake API unless a test brings a source.
      if (!mirrors)
        studentSourceProvider.overrideWithValue(
          studentSource ?? GatewayStudentSource(studentGateway),
        ),
      homeworkDueSourceProvider.overrideWithValue(
        studentHomework ?? FakeHomeworkDue(),
      ),
      // A home's tabs follow these (S4-MOB-13): each app's whole preset by
      // default, so every tab shows unless a test says what the school holds.
      busGatewayProvider.overrideWithValue(bus ?? FakeBusGateway()),
      npsGatewayProvider.overrideWithValue(nps ?? FakeNpsGateway()),
      dateSheetGatewayProvider.overrideWithValue(
        dateSheets ?? FakeDateSheetGateway(),
      ),
      accessGatewayProvider.overrideWithValue(
        access ??
            FakeAccessGateway(switch (flavor) {
              Flavor.student => pupilPreset,
              Flavor.teacher => teacherPreset,
              _ => parentPreset,
            }),
      ),
      purchasePollingProvider.overrideWithValue((
        interval: Duration.zero,
        attempts: 3,
      )),
      // The parent's own screens (S3-MOB-06): an API that answers with a
      // family that owes nothing, and a register with no marks yet - unless
      // a test asks otherwise.
      parentGatewayProvider.overrideWithValue(parentGateway),
      if (!mirrors)
        parentResultsSourceProvider.overrideWithValue(
          GatewayParentResultsSource(parentGateway),
        ),
      attendanceSourceProvider.overrideWithValue(
        attendance ?? FakeAttendanceSource(),
      ),
      attendanceFeedProvider.overrideWithValue(feed),
      if (homework != null)
        homeworkSourceProvider.overrideWithValue(homework)
      else if (!homeworkFromLearning)
        homeworkSourceProvider.overrideWithValue(const _NoHomework()),
      // Chat is faked too: nothing in a test reaches the socket or the
      // microphone.
      chatGatewayProvider.overrideWithValue(chat ?? FakeChatGateway()),
      chatSocketProvider.overrideWithValue(chatSocket ?? FakeChatSocket()),
      voiceRecorderProvider.overrideWithValue(recorder ?? FakeRecorder()),
      attachmentPickerProvider.overrideWithValue(picker ?? FakeChatPicker()),
      voicePlayerProvider.overrideWithValue(player ?? FakePlayer()),
      fileOpenerProvider.overrideWithValue(opener ?? FakeOpener()),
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
    UncontrolledProviderScope(
      container: container,
      child: CosApp(flavor: flavor),
    ),
  );
  await tester.pumpAndSettle();
  return container;
}

/// A parent API with nothing to say: nothing billed, no results, no notices.
FakeParentGateway quietParent() => FakeParentGateway(
  feesValue: const FeesOverview(
    dues: [],
    billed: Amount(0, '₹0'),
    collected: Amount(0, '₹0'),
    outstanding: Amount(0, '₹0'),
    collectedPercent: 0,
    invoiceCount: 0,
    academicYear: '2026-27',
  ),
);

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

/// A parent home with no homework to read: no request, no "0 due".
class _NoHomework implements HomeworkSource {
  const _NoHomework();

  @override
  Future<HomeworkDue?> due(String studentId) async => null;
}

/// A child's published exam timetables (S4-MOB-42), by child id.
class FakeDateSheetGateway implements DateSheetGateway {
  FakeDateSheetGateway({this.sheets = const {}, this.failure});

  final Map<String, List<ExamTimetable>> sheets;
  Object? failure;
  final asked = <String>[];

  @override
  Future<List<ExamTimetable>> childDateSheets(String studentId) async {
    asked.add(studentId);
    if (failure != null) throw failure!;
    return sheets[studentId] ?? const [];
  }
}
