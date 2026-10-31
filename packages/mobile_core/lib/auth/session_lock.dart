import 'dart:io';

import 'package:flutter_riverpod/flutter_riverpod.dart';
import 'package:path/path.dart' as p;
import 'package:path_provider/path_provider.dart';
import 'package:sqlite3/sqlite3.dart';

/// One token refresh at a time across the whole phone, not just one isolate.
///
/// Refresh tokens are single use, and presenting a spent one revokes every
/// session the person has. Since S3-MOB-19 two isolates can hold the session:
/// the app, and the background sync running while it is closed (or beside
/// it). Each refreshes under this lock and re-reads the stored session inside
/// it, so the second one adopts the pair the first one got instead of
/// presenting the token the first one just spent.
abstract interface class SessionLock {
  Future<T> run<T>(Future<T> Function() body);
}

/// No lock: one isolate, as in tests. The app overrides it (main.dart).
class NoSessionLock implements SessionLock {
  const NoSessionLock();

  @override
  Future<T> run<T>(Future<T> Function() body) => body();
}

/// An exclusive SQLite transaction on a small file of its own, which every
/// connection in the process respects whichever isolate opened it. Polled
/// rather than waited on, so the isolate's event loop keeps going.
class FileSessionLock implements SessionLock {
  FileSessionLock({
    Future<Directory> Function()? root,
    this.timeout = const Duration(seconds: 30),
  }) : _root = root ?? getApplicationSupportDirectory;

  final Future<Directory> Function() _root;

  /// After this the body runs anyway: a lock held by an isolate that died
  /// is released by SQLite, so a wait this long is a bug, not a holder.
  final Duration timeout;

  @override
  Future<T> run<T>(Future<T> Function() body) async {
    final dir = Directory(p.join((await _root()).path, 'local'));
    await dir.create(recursive: true);
    final db = sqlite3.open(p.join(dir.path, 'session.lock'));
    var held = false;
    try {
      db.execute('PRAGMA busy_timeout = 0');
      final deadline = DateTime.now().add(timeout);
      while (!held) {
        try {
          db.execute('BEGIN EXCLUSIVE');
          held = true;
        } on SqliteException {
          if (DateTime.now().isAfter(deadline)) break;
          await Future<void>.delayed(const Duration(milliseconds: 50));
        }
      }
      return await body();
    } finally {
      if (held) db.execute('COMMIT');
      db.close();
    }
  }
}

final sessionLockProvider = Provider<SessionLock>(
  (ref) => const NoSessionLock(),
);

/// True in the background sync's isolate. There the person is not looking:
/// a refused refresh stops the work but does not sign them out - the app
/// does that, with the person in front of it, the next time it opens.
final backgroundIsolateProvider = Provider<bool>((ref) => false);
