import 'dart:convert';
import 'dart:io';
import 'dart:typed_data';

import 'package:flutter_riverpod/flutter_riverpod.dart';
import 'package:path/path.dart' as p;
import 'package:path_provider/path_provider.dart';

import '../sync/sync_providers.dart';

/// What learning keeps on the phone for one person: downloaded reading,
/// homework drafts and their photos, and the practice log.
///
/// Files, not the local database: a PDF is bytes, and the database is the
/// sync's (its schema is S3-MOB-02's). The same promise as the database
/// holds - one person's at a time, gone at sign-out:
///
/// * `<support>/learn/<person>/`, named from the same identity the database
///   file is (`LocalIdentity.key`);
/// * the first use for a person deletes every other person's folder;
/// * sign-out deletes the lot (`AuthController._forget`).
///
/// Names are relative paths inside the person's folder: `downloads.json`,
/// `downloads/<id>.pdf`, `drafts/<student>_<homework>.json`.
abstract interface class LearnFiles {
  Future<String?> readText(String name);
  Future<void> writeText(String name, String value);

  Future<Uint8List?> readBytes(String name);

  /// Writes [bytes] and returns the file's absolute path (for a reader that
  /// opens a file) - or the name itself where there is no disk (tests).
  Future<String> writeBytes(String name, List<int> bytes);

  /// The absolute path of [name], or null when it does not exist.
  Future<String?> pathOf(String name);

  Future<void> delete(String name);

  /// Every person's learning files. Sign-out.
  Future<void> deleteAll();
}

/// JSON helpers over [LearnFiles]: a file that is missing or unreadable is
/// null, never an exception - a draft that cannot be read is a draft that is
/// not there, and the screen still opens.
extension LearnFilesJson on LearnFiles {
  Future<Object?> readJson(String name) async {
    try {
      final text = await readText(name);
      return text == null ? null : jsonDecode(text);
    } on Object {
      return null;
    }
  }

  Future<void> writeJson(String name, Object? value) =>
      writeText(name, jsonEncode(value));
}

/// The app's private support directory, which Android and iOS sandbox and
/// which is not offered to backup: what is in it is a child's work.
class DeviceLearnFiles implements LearnFiles {
  DeviceLearnFiles(this.person, {Future<Directory> Function()? root})
    : _root = root ?? getApplicationSupportDirectory;

  /// The signed-in person's key, or null when nobody is signed in - when
  /// every read is empty and only [deleteAll] does anything.
  final String? person;
  final Future<Directory> Function() _root;

  Future<Directory>? _dir;

  Future<Directory> _base() async =>
      Directory(p.join((await _root()).path, 'learn'));

  /// The person's folder, created on first use, after every other person's
  /// is deleted.
  Future<Directory?> _mine() {
    final person = this.person;
    if (person == null) return Future.value(null);
    return _dir ??= () async {
      final base = await _base();
      await base.create(recursive: true);
      await for (final entity in base.list()) {
        if (entity is Directory && p.basename(entity.path) != person) {
          try {
            await entity.delete(recursive: true);
          } on FileSystemException {
            // Tried again on the next first use.
          }
        }
      }
      final dir = Directory(p.join(base.path, person));
      await dir.create(recursive: true);
      return dir;
    }();
  }

  Future<File?> _file(String name) async {
    final dir = await _mine();
    if (dir == null) return null;
    final path = p.normalize(p.join(dir.path, name));
    // A name is ours, never a way out of the folder.
    if (!p.isWithin(dir.path, path)) {
      throw ArgumentError.value(name, 'name', 'outside the learning folder');
    }
    return File(path);
  }

  @override
  Future<String?> readText(String name) async {
    final file = await _file(name);
    if (file == null || !await file.exists()) return null;
    return file.readAsString();
  }

  @override
  Future<void> writeText(String name, String value) async {
    final file = await _file(name);
    if (file == null) return;
    await file.parent.create(recursive: true);
    // Written beside and renamed over, so a phone that dies mid-write keeps
    // the old draft rather than half of the new one.
    final temp = File('${file.path}.tmp');
    await temp.writeAsString(value, flush: true);
    await temp.rename(file.path);
  }

  @override
  Future<Uint8List?> readBytes(String name) async {
    final file = await _file(name);
    if (file == null || !await file.exists()) return null;
    return file.readAsBytes();
  }

  @override
  Future<String> writeBytes(String name, List<int> bytes) async {
    final file = await _file(name);
    if (file == null) throw StateError('Nobody is signed in.');
    await file.parent.create(recursive: true);
    await file.writeAsBytes(bytes, flush: true);
    return file.path;
  }

  @override
  Future<String?> pathOf(String name) async {
    final file = await _file(name);
    if (file == null || !await file.exists()) return null;
    return file.path;
  }

  @override
  Future<void> delete(String name) async {
    final file = await _file(name);
    if (file != null && await file.exists()) await file.delete();
  }

  @override
  Future<void> deleteAll() async {
    final base = await _base();
    if (await base.exists()) await base.delete(recursive: true);
    _dir = null;
  }
}

/// For tests, and nothing else.
class MemoryLearnFiles implements LearnFiles {
  final files = <String, Uint8List>{};
  int wipes = 0;

  @override
  Future<String?> readText(String name) async {
    final bytes = files[name];
    return bytes == null ? null : utf8.decode(bytes);
  }

  @override
  Future<void> writeText(String name, String value) async =>
      files[name] = Uint8List.fromList(utf8.encode(value));

  @override
  Future<Uint8List?> readBytes(String name) async => files[name];

  @override
  Future<String> writeBytes(String name, List<int> bytes) async {
    files[name] = Uint8List.fromList(bytes);
    return name;
  }

  @override
  Future<String?> pathOf(String name) async =>
      files.containsKey(name) ? name : null;

  @override
  Future<void> delete(String name) async => files.remove(name);

  @override
  Future<void> deleteAll() async {
    files.clear();
    wipes++;
  }
}

/// The signed-in person's learning files. Signed out, a store with nothing
/// in it whose [LearnFiles.deleteAll] still clears the phone.
final learnFilesProvider = Provider<LearnFiles>(
  (ref) => DeviceLearnFiles(ref.watch(localIdentityProvider)?.key),
);
