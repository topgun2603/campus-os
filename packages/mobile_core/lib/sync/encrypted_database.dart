import 'dart:io';
import 'dart:isolate';
import 'dart:math' as math;

import 'package:sqlite3/sqlite3.dart';

import '../store.dart';

// The local database, encrypted at rest (S3-MOB-19, owner question D10).
//
// package:sqlite3 is built with SQLite3MultipleCiphers (pubspec.yaml, hooks),
// so `PRAGMA key` as the first statement on a connection is all a database
// needs to be encrypted. The key is 32 random bytes, kept in the phone's
// secure storage (Keystore on Android, Keychain on iOS) and nowhere else. It
// belongs to the phone, not the person: sign-out deletes the database, not
// the key, and the next person's database is new either way.
//
// See apps/mobile/docs/sync.md, "Encryption at rest".

/// The database key: from secure storage, or made and kept there the first
/// time. Null when secure storage cannot be read or written at all - a broken
/// Keystore, which some Android phones have after an OS update. The caller
/// then keeps nothing on disk rather than keeping it unencrypted.
///
/// A key that cannot be read is treated as missing: a new one is made, and a
/// database encrypted with the old one fails to open and is started over.
Future<String?> databaseKey(KeyValueStore store) async {
  try {
    final existing = await store.read(StoreKeys.databaseKey);
    if (existing != null && _validKey.hasMatch(existing)) return existing;
  } on Object {
    // Unreadable: make a new one below.
  }
  final key = newDatabaseKey();
  try {
    await store.write(StoreKeys.databaseKey, key);
    return key;
  } on Object {
    return null;
  }
}

final _validKey = RegExp(r'^[0-9a-f]{64}$');
final _random = math.Random.secure();

/// 32 bytes from the platform's secure generator, as 64 hex digits - which
/// is also why it can go into a PRAGMA without quoting trouble.
String newDatabaseKey() => [
  for (var i = 0; i < 32; i++)
    _random.nextInt(256).toRadixString(16).padLeft(2, '0'),
].join();

/// The statement that unlocks a connection. First, before anything else.
String keyPragma(String key) {
  if (!_validKey.hasMatch(key)) throw ArgumentError('not a database key');
  return "PRAGMA key = '$key'";
}

/// What [prepareDatabaseFile] found and did.
enum DatabaseFileOutcome {
  /// No file yet: the first open creates it, encrypted.
  fresh,

  /// Encrypted with this key and readable.
  opened,

  /// An unencrypted file from a build before S3-MOB-19, now encrypted with
  /// every row kept.
  migrated,

  /// An unencrypted file that could not be encrypted this time (no space for
  /// the copy, say). Opened as it is, with every row, and tried again at the
  /// next launch.
  keptUnencrypted,

  /// Unreadable: corrupt, or encrypted with a key this phone no longer has.
  /// Deleted, and started over. The mirrors come back with the next pull;
  /// anything still in the outbox is lost, which is the cost of a key the
  /// phone itself lost.
  discarded,
}

/// Makes [path] ready to be opened with [key], in a background isolate (it is
/// synchronous file and cipher work).
Future<DatabaseFileOutcome> prepareDatabaseFile(String path, String key) =>
    Isolate.run(() => prepareDatabaseFileSync(path, key));

const _sqliteHeader = 'SQLite format 3\u0000';

/// [prepareDatabaseFile]'s work, on the calling isolate. For tests.
DatabaseFileOutcome prepareDatabaseFileSync(String path, String key) {
  final file = File(path);
  final scratch = File('$path.encrypting');
  if (scratch.existsSync()) scratch.deleteSync();
  if (!file.existsSync()) {
    // A stale -journal with no database is a leftover, never a recovery.
    _deleteWithCompanions(path);
    return DatabaseFileOutcome.fresh;
  }
  if (_isPlaintext(file)) return _encrypt(file, scratch, key);
  if (_readable(path, key)) return DatabaseFileOutcome.opened;
  _deleteWithCompanions(path);
  return DatabaseFileOutcome.discarded;
}

bool _isPlaintext(File file) {
  final raf = file.openSync();
  try {
    final head = raf.readSync(16);
    return head.length == 16 && String.fromCharCodes(head) == _sqliteHeader;
  } finally {
    raf.closeSync();
  }
}

/// Opens [path] with [key] and reads the schema. A wrong key and a corrupt
/// file both fail here, as SQLITE_NOTADB.
bool _readable(String path, String key) {
  Database? db;
  try {
    db = sqlite3.open(path);
    db.execute(keyPragma(key));
    db.select('SELECT count(*) FROM sqlite_master');
    return db.select('PRAGMA quick_check').first.values.first == 'ok';
  } on Object {
    return false;
  } finally {
    db?.close();
  }
}

/// Encrypts an unencrypted database without ever putting its only copy at
/// risk: checked first, encrypted as a copy, the copy checked, and only then
/// moved over the original in one rename. Killed at any point, the original
/// is still there, still unencrypted, and the next launch starts again.
DatabaseFileOutcome _encrypt(File file, File scratch, String key) {
  final path = file.path;
  int tables;
  // Opening the original first also rolls back a transaction a killed app
  // left in its -journal, so the copy is of committed rows only.
  Database? db;
  try {
    db = sqlite3.open(path);
    if (db.select('PRAGMA quick_check').first.values.first != 'ok') {
      throw const FormatException('quick_check');
    }
    tables =
        db.select('SELECT count(*) AS n FROM sqlite_master').first['n'] as int;
    // Any -wal back into the file, so the copy is complete.
    db.execute('PRAGMA journal_mode = DELETE');
  } on Object {
    db?.close();
    _deleteWithCompanions(path);
    return DatabaseFileOutcome.discarded;
  }
  db.close();

  try {
    file.copySync(scratch.path);
    final copy = sqlite3.open(scratch.path);
    try {
      copy.execute("PRAGMA rekey = '${_hex(key)}'");
    } finally {
      copy.close();
    }
    final check = sqlite3.open(scratch.path);
    try {
      check.execute(keyPragma(key));
      final n = check
          .select('SELECT count(*) AS n FROM sqlite_master')
          .first['n'];
      if (n != tables ||
          check.select('PRAGMA quick_check').first.values.first != 'ok') {
        throw StateError('the encrypted copy does not match');
      }
    } finally {
      check.close();
    }
    if (_isPlaintext(scratch)) throw StateError('the copy is not encrypted');
    _deleteCompanions(path);
    scratch.renameSync(path);
    return DatabaseFileOutcome.migrated;
  } on Object {
    if (scratch.existsSync()) {
      try {
        scratch.deleteSync();
      } on FileSystemException {
        // Deleted at the start of the next attempt.
      }
    }
    return DatabaseFileOutcome.keptUnencrypted;
  }
}

String _hex(String key) {
  keyPragma(key); // validates
  return key;
}

void _deleteCompanions(String path) {
  for (final suffix in const ['-journal', '-wal', '-shm']) {
    final f = File('$path$suffix');
    if (f.existsSync()) f.deleteSync();
  }
}

void _deleteWithCompanions(String path) {
  _deleteCompanions(path);
  final f = File(path);
  if (f.existsSync()) f.deleteSync();
}
