import 'package:flutter_riverpod/flutter_riverpod.dart';
import 'package:flutter_secure_storage/flutter_secure_storage.dart';

/// The few strings the app keeps between launches.
///
/// One small interface rather than the plugin everywhere, so a test swaps in
/// [MemoryKeyValueStore] and never touches a platform channel.
abstract interface class KeyValueStore {
  Future<String?> read(String key);
  Future<void> write(String key, String value);
  Future<void> delete(String key);
}

/// Every key the app writes, in one place, so sign-out can name the ones that
/// belong to the person rather than to the phone.
abstract final class StoreKeys {
  /// The token pair and its expiry. Belongs to the person.
  static const session = 'auth.session';

  /// The parent app's chosen child. Belongs to the person: the next parent to
  /// sign in on this phone must not open on somebody else's child.
  static const selectedChild = 'parent.selected_child';

  /// Where S3-MOB-12 kept lesson watch progress. Read once by the progress
  /// queue, moved into the local database (S3-MOB-04) and deleted; still on
  /// the sign-out list so a phone that never opened a lesson since loses it
  /// with the session too.
  static const learnProgress = 'learn.progress';

  /// The school last signed in to. Belongs to the phone - a family shares one.
  static const lastSchool = 'auth.last_school';

  /// That the welcome slides were seen (Campus OS, 2026-11-01). Belongs to
  /// the phone: the next person to sign in on it has seen them too.
  static const onboarded = 'app.onboarded';

  /// The language picked on the sign-in screen. Belongs to the phone.
  static const locale = 'app.locale';

  /// The local database's encryption key (S3-MOB-19). Belongs to the phone:
  /// sign-out deletes the database it opens, so the key alone opens nothing.
  static const databaseKey = 'local.database_key';

  /// The campuses' weekly off days and closed dates, last fetched (S3-MOB-26),
  /// so the teacher's counts still follow the real calendar offline.
  static const schoolWeeks = 'teacher.school_weeks';

  /// This install's id for push (S3-MOB-10), made once. Belongs to the phone:
  /// the server keys the device on it, and the next person to sign in on this
  /// phone takes the row over.
  static const installationId = 'push.installation';

  /// That the person was asked about notifications (and what they said), so
  /// the explainer is shown once. Belongs to the person.
  static const pushAsked = 'push.asked';

  /// The notification choices as last fetched, so the settings screen can
  /// still show them offline. Belongs to the person.
  static const pushChoices = 'push.choices';

  /// The learning app's chosen learner: one of the family's children, or
  /// absent for the parent themselves (S3-MOB-21). Belongs to the person.
  static const learnLearner = 'learn.learner';

  /// The number the learning app's parent signed up or in with, for the You
  /// tab: the API does not say it back. Belongs to the person.
  static const learnPhone = 'learn.phone';

  /// Set when the learning app's sign-up succeeds, so the home shows the
  /// first-run "Add your child" card (S4-MOB-03); deleted by "Not now" or
  /// once a child is added. Belongs to the person.
  static const learnFirstRun = 'learn.first_run';

  /// The modules this person reached when last asked, so the school apps
  /// draw the right tabs before the server answers and offline (S4-MOB-13).
  /// Belongs to the person: the next to sign in may hold other modules.
  static const schoolTabs = 'home.modules';

  /// The bus trip this phone is running, if any (S4-MOB-14), so sharing the
  /// bus's position carries on after the app is closed and reopened. Belongs
  /// to the person: the next to sign in is not running it.
  static const crewTrip = 'crew.trip';

  /// The last pre-trip list this phone saw, for a morning with no signal.
  static const crewPreTripItems = 'crew.preTripItems';

  /// Removed on sign-out.
  static const personal = [
    crewTrip,
    crewPreTripItems,
    schoolTabs,
    session,
    selectedChild,
    learnProgress,
    schoolWeeks,
    pushAsked,
    pushChoices,
    learnLearner,
    learnPhone,
    learnFirstRun,
  ];
}

/// Keystore on Android, Keychain on iOS. Tokens never go anywhere else.
class SecureKeyValueStore implements KeyValueStore {
  SecureKeyValueStore([FlutterSecureStorage? storage])
    : _storage = storage ?? const FlutterSecureStorage();

  final FlutterSecureStorage _storage;

  @override
  Future<String?> read(String key) => _storage.read(key: key);

  @override
  Future<void> write(String key, String value) =>
      _storage.write(key: key, value: value);

  @override
  Future<void> delete(String key) => _storage.delete(key: key);
}

/// For tests, and nothing else.
class MemoryKeyValueStore implements KeyValueStore {
  MemoryKeyValueStore([Map<String, String>? values]) : values = values ?? {};

  final Map<String, String> values;

  @override
  Future<String?> read(String key) async => values[key];

  @override
  Future<void> write(String key, String value) async => values[key] = value;

  @override
  Future<void> delete(String key) async => values.remove(key);
}

final keyValueStoreProvider = Provider<KeyValueStore>(
  (ref) => SecureKeyValueStore(),
);
