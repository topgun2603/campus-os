import 'dart:async';
import 'dart:convert';
import 'dart:io';

import 'package:flutter/foundation.dart';
import 'package:flutter/services.dart';
import 'package:flutter_test/flutter_test.dart';

/// Golden tests draw with the real faces: Plus Jakarta Sans, Noto Sans
/// Devanagari for Hindi, JetBrains Mono, and the Material icons. Without
/// this flutter_test paints every glyph as a box, and a golden of boxes
/// pins nothing about type.
///
/// Applies to test/golden/ only (the nearest config wins), so the behaviour
/// tests elsewhere keep the test font's fixed metrics.
Future<void> testExecutable(FutureOr<void> Function() testMain) async {
  TestWidgetsFlutterBinding.ensureInitialized();
  await _loadFonts();
  if (goldenFileComparator is LocalFileComparator) {
    goldenFileComparator = TolerantComparator(
      (goldenFileComparator as LocalFileComparator).basedir,
    );
  }
  await testMain();
}

Future<void> _loadFonts() async {
  final manifest =
      json.decode(await rootBundle.loadString('FontManifest.json'))
          as List<dynamic>;
  for (final entry in manifest.cast<Map<String, dynamic>>()) {
    final family = entry['family'] as String;
    final loader = FontLoader(family);
    for (final font in (entry['fonts'] as List).cast<Map<String, dynamic>>()) {
      loader.addFont(rootBundle.load(font['asset'] as String));
    }
    await loader.load();
  }
}

/// Goldens kept per platform: `goldens/linux/...` and `goldens/windows/...`.
///
/// Windows and Linux rasterise text differently - not a hair at the edge of
/// a glyph but 1-11% of a picture's pixels (measured on these goldens), which
/// is more than any tolerance that would still catch a broken layout. So each
/// platform has its own set and is held to it exactly: Linux is what CI
/// checks, Windows is where the one developer works. A test names
/// `goldens/kit/x.png`; this reads and writes `goldens/<platform>/kit/x.png`.
///
/// Regenerate both after an intended change:
///
///     flutter test --update-goldens test/golden   # this machine's set
///     node scripts/mobile-goldens.mjs              # Linux's, in Docker
///
/// On a platform with no set (macOS) the comparison is skipped with a note,
/// rather than failing on rasterisation nobody can act on.
/// `GOLDEN_TOLERANCE` (a percentage, default 0) loosens a run.
class TolerantComparator extends LocalFileComparator {
  TolerantComparator(Uri basedir) : super(basedir.resolve('placeholder.dart'));

  static final double tolerance =
      double.tryParse(Platform.environment['GOLDEN_TOLERANCE'] ?? '') ?? 0;

  static String? get platform => Platform.isLinux
      ? 'linux'
      : Platform.isWindows
      ? 'windows'
      : null;

  /// `goldens/kit/x.png` -> `goldens/<platform>/kit/x.png`.
  static Uri place(Uri golden, String platform) {
    final parts = golden.pathSegments;
    if (parts.isEmpty || parts.first != 'goldens') return golden;
    return Uri(pathSegments: ['goldens', platform, ...parts.skip(1)]);
  }

  @override
  Future<void> update(Uri golden, Uint8List imageBytes) =>
      super.update(place(golden, platform ?? 'other'), imageBytes);

  @override
  Future<bool> compare(Uint8List imageBytes, Uri golden) async {
    final here = platform;
    if (here == null) {
      debugPrint('Golden $golden not compared: no set for this platform.');
      return true;
    }
    final placed = place(golden, here);
    final result = await GoldenFileComparator.compareLists(
      imageBytes,
      await getGoldenBytes(placed),
    );
    if (result.passed || result.diffPercent * 100 <= tolerance) {
      result.dispose();
      return true;
    }
    final error = await generateFailureOutput(result, placed, basedir);
    result.dispose();
    throw FlutterError(error);
  }
}
