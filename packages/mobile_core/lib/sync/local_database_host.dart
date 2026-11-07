import 'dart:convert';
import 'dart:io';

import 'package:drift/drift.dart';
import 'package:drift/native.dart';
import 'package:path/path.dart' as p;
import 'package:path_provider/path_provider.dart';

import '../auth/session.dart';
import '../store.dart';
import 'encrypted_database.dart';
import 'local_database.dart';

/// Whose local database this is: one school, one person.
///
/// Read from the access token's claims (`tid`, `sub`). Not verified - the
/// phone is not the one deciding what anybody may see, the server is. This
/// only decides which file the server's answers are kept in, so that two
/// people never share one.
class LocalIdentity {
  const LocalIdentity({required this.tenant, required this.user});

  final String tenant;
  final String user;

  /// Safe as a file name: only what a uuid or a school code is made of.
  String get key => '${_safe(tenant)}_${_safe(user)}';

  static String _safe(String s) => s.replaceAll(RegExp(r'[^A-Za-z0-9-]'), '');

  /// The identity a [session] belongs to, or null when signed out.
  ///
  /// A token that is not a JWT (the tests' fakes) falls back to the school
  /// alone. Every person still gets an empty database, because sign-out
  /// deletes the file and opening one deletes every other.
  static LocalIdentity? of(Session? session) {
    if (session == null) return null;
    final claims = _claims(session.accessToken);
    final tid = claims?['tid'];
    final sub = claims?['sub'];
    if (tid is String && sub is String && tid.isNotEmpty && sub.isNotEmpty) {
      return LocalIdentity(tenant: tid, user: sub);
    }
    return LocalIdentity(tenant: session.tenantSlug, user: 'session');
  }

  static Map<String, Object?>? _claims(String token) {
    final parts = token.split('.');
    if (parts.length != 3) return null;
    try {
      final json = utf8.decode(base64Url.decode(base64Url.normalize(parts[1])));
      final body = jsonDecode(json);
      return body is Map<String, Object?> ? body : null;
    } on Object {
      return null;
    }
  }

  @override
  bool operator ==(Object other) =>
      other is LocalIdentity && other.tenant == tenant && other.user == user;

  @override
  int get hashCode => Object.hash(tenant, user);

  @override
  String toString() => 'LocalIdentity($key)';
}

/// Where the database files live.
abstract interface class LocalDatabaseFiles {
  /// The executor for [key]'s database. Opening it first deletes every other
  /// person's file: a phone holds one person's data at a time.
  QueryExecutor open(String key);

  /// Deletes every database file. Sign-out.
  Future<void> deleteAll();
}

/// Files in the app's private support directory, one per person:
/// `<support>/local/cos-<tenant>_<user>.sqlite`, encrypted at rest with the
/// phone's database key (S3-MOB-19, encrypted_database.dart).
///
/// The support directory is not the documents directory: it is not shown to
/// the person, and on iOS it is not offered to iCloud backup by default. What
/// is in it is children's data.
///
/// Opening never crashes the app over the file: an unencrypted file from an
/// older build is encrypted in place with every row kept; a corrupt one, or
/// one whose key the phone lost, is started over; and a phone whose secure
/// storage cannot hold a key at all keeps the database in memory for the
/// session rather than on disk in the clear.
class DeviceDatabaseFiles implements LocalDatabaseFiles {
  DeviceDatabaseFiles({
    required KeyValueStore keys,
    Future<Directory> Function()? root,
  }) : _keys = keys,
       _root = root ?? getApplicationSupportDirectory;

  final KeyValueStore _keys;
  final Future<Directory> Function() _root;

  static const _prefix = 'cos-';

  /// What the last open found. For the tests and the debug screen.
  DatabaseFileOutcome? lastOutcome;

  /// The last open could not get a key and is in memory only.
  bool inMemory = false;

  Future<Directory> _dir() async {
    final dir = Directory(p.join((await _root()).path, 'local'));
    await dir.create(recursive: true);
    return dir;
  }

  @override
  QueryExecutor open(String key) => LazyDatabase(() async {
    final dir = await _dir();
    await _delete(dir, except: key);
    final secret = await databaseKey(_keys);
    if (secret == null) {
      inMemory = true;
      lastOutcome = null;
      return NativeDatabase.memory();
    }
    inMemory = false;
    final file = File(p.join(dir.path, '$_prefix$key.sqlite'));
    final outcome = lastOutcome = await prepareDatabaseFile(file.path, secret);
    final encrypted = outcome != DatabaseFileOutcome.keptUnencrypted;
    return NativeDatabase.createInBackground(
      file,
      setup: (db) {
        if (encrypted) db.execute(keyPragma(secret));
        // The foreground and the background sync (S3-MOB-19) may both have
        // it open: wait for the other's write rather than fail.
        db.execute('PRAGMA busy_timeout = 10000');
      },
    );
  });

  @override
  Future<void> deleteAll() async => _delete(await _dir());

  /// The database and its -wal, -shm and -journal companions.
  Future<void> _delete(Directory dir, {String? except}) async {
    final keep = except == null ? null : '$_prefix$except.sqlite';
    await for (final entity in dir.list()) {
      if (entity is! File) continue;
      final name = p.basename(entity.path);
      if (!name.startsWith(_prefix)) continue;
      if (keep != null && name.startsWith(keep)) continue;
      try {
        await entity.delete();
      } on FileSystemException {
        // Still open somewhere (Windows only refuses that). The next open or
        // sign-out tries again; a stale file is never opened for anyone else
        // because its name is its owner's.
      }
    }
  }
}

/// For tests, and nothing else: each open is a fresh in-memory database, so
/// "deleted" is "never kept". Records what was asked of it.
class MemoryDatabaseFiles implements LocalDatabaseFiles {
  final opened = <String>[];
  int wipes = 0;

  @override
  QueryExecutor open(String key) {
    opened.add(key);
    return NativeDatabase.memory();
  }

  @override
  Future<void> deleteAll() async => wipes++;
}

/// Keeps the one open database, for the one signed-in person.
///
/// Owns the lifecycle rather than leaving it to a provider's dispose, because
/// sign-out must close the database before deleting its file, in that order,
/// and must be able to wait for both.
class LocalDatabaseHost {
  LocalDatabaseHost(this.files);

  final LocalDatabaseFiles files;

  LocalDatabase? _db;
  String? _key;

  /// [identity]'s database, opening it (and closing anybody else's) first.
  LocalDatabase open(LocalIdentity identity) {
    final db = _db;
    if (db != null && _key == identity.key) return db;
    if (db != null) {
      // Not awaited: open() is synchronous for the provider that calls it.
      // The old connection finishes its last statement and closes.
      db.close();
    }
    _key = identity.key;
    return _db = LocalDatabase(files.open(identity.key));
  }

  /// Closes the database and deletes every file. Sign-out.
  Future<void> wipe() async {
    final db = _db;
    _db = null;
    _key = null;
    if (db != null) await db.close();
    await files.deleteAll();
  }

  Future<void> close() async {
    final db = _db;
    _db = null;
    _key = null;
    await db?.close();
  }
}
