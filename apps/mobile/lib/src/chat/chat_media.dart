import 'dart:async';
import 'dart:io';
import 'dart:math' as math;
import 'dart:typed_data';

import 'package:audioplayers/audioplayers.dart';
import 'package:file_picker/file_picker.dart';
import 'package:flutter_riverpod/flutter_riverpod.dart';
import 'package:image_picker/image_picker.dart';
import 'package:open_filex/open_filex.dart';
import 'package:path_provider/path_provider.dart';
import 'package:record/record.dart';

import 'chat_gateway.dart';

/// The phone's hardware, behind interfaces a test can fake: the microphone,
/// the speaker, the camera and the file chooser. Nothing here talks to the
/// server; `ChatGateway` does.

/// A file chosen to send.
class PickedFile {
  const PickedFile({
    required this.path,
    required this.name,
    required this.kind,
  });

  final String path;
  final String name;

  /// `image` or `document`.
  final String kind;
}

/// A voice note, recorded.
class RecordedVoice {
  const RecordedVoice({
    required this.path,
    required this.durationMs,
    required this.waveform,
  });

  final String path;
  final int durationMs;

  /// Loudness samples 0-1.
  final List<double> waveform;
}

/// The server takes up to five minutes of voice.
const maxVoiceMs = 300000;

abstract interface class AttachmentPicker {
  /// `camera` or `gallery`. Null when the person backs out.
  Future<PickedFile?> photo({required bool camera});

  /// A PDF, Word, Excel or PowerPoint file: what chat carries.
  Future<PickedFile?> document();
}

abstract interface class VoiceRecorder {
  /// Starts recording; false when the microphone is not allowed.
  Future<bool> start();

  /// Samples 0-1 as it goes, for the live meter.
  Stream<double> get level;

  Future<RecordedVoice?> stop();
  Future<void> cancel();
}

abstract interface class VoicePlayer {
  /// Plays [bytes] (m4a/AAC); [onProgress] fires 0-1 as it plays and
  /// [onDone] when it ends.
  Future<void> play(
    Uint8List bytes, {
    required void Function(double progress) onProgress,
    required void Function() onDone,
  });

  Future<void> stop();
}

/// Opens a received document with the phone's own viewer.
abstract interface class FileOpener {
  Future<void> open(Uint8List bytes, String fileName);
}

final attachmentPickerProvider = Provider<AttachmentPicker>(
  (ref) => DeviceAttachmentPicker(),
);
final voiceRecorderProvider = Provider<VoiceRecorder>((ref) {
  final recorder = DeviceVoiceRecorder();
  ref.onDispose(recorder.dispose);
  return recorder;
});
final voicePlayerProvider = Provider<VoicePlayer>((ref) {
  final player = DeviceVoicePlayer();
  ref.onDispose(player.dispose);
  return player;
});
final fileOpenerProvider = Provider<FileOpener>((ref) => DeviceFileOpener());

/// A file's bytes, fetched once and kept while anything is looking.
final attachmentBytesProvider = FutureProvider.autoDispose
    .family<Uint8List, String>((ref, id) async {
      final link = ref.keepAlive();
      // Private, no-store on the server: held in memory for this session
      // only, never written to a shared place.
      final timer = Timer(const Duration(minutes: 10), link.close);
      ref.onDispose(timer.cancel);
      try {
        return await ref.watch(chatGatewayProvider).attachment(id);
      } on Object {
        link.close();
        rethrow;
      }
    });

class DeviceAttachmentPicker implements AttachmentPicker {
  final _picker = ImagePicker();

  @override
  Future<PickedFile?> photo({required bool camera}) async {
    final f = await _picker.pickImage(
      source: camera ? ImageSource.camera : ImageSource.gallery,
      // The server re-encodes anyway; 2560 px is plenty.
      maxWidth: 2560,
      maxHeight: 2560,
      imageQuality: 85,
    );
    if (f == null) return null;
    return PickedFile(path: f.path, name: f.name, kind: 'image');
  }

  @override
  Future<PickedFile?> document() async {
    final f = await FilePicker.pickFile(
      type: FileType.custom,
      allowedExtensions: const [
        'pdf',
        'doc',
        'docx',
        'xls',
        'xlsx',
        'ppt',
        'pptx',
      ],
    );
    final path = f?.path;
    if (f == null || path == null) return null;
    return PickedFile(path: path, name: f.name, kind: 'document');
  }
}

class DeviceVoiceRecorder implements VoiceRecorder {
  final _recorder = AudioRecorder();
  final _level = StreamController<double>.broadcast();
  final _samples = <double>[];
  StreamSubscription<Amplitude>? _amp;
  DateTime? _startedAt;
  String? _path;

  @override
  Stream<double> get level => _level.stream;

  @override
  Future<bool> start() async {
    if (!await _recorder.hasPermission()) return false;
    final dir = await getTemporaryDirectory();
    _path = '${dir.path}/voice-${DateTime.now().millisecondsSinceEpoch}.m4a';
    await _recorder.start(
      const RecordConfig(encoder: AudioEncoder.aacLc, bitRate: 48000),
      path: _path!,
    );
    _startedAt = DateTime.now();
    _samples.clear();
    _amp = _recorder
        .onAmplitudeChanged(const Duration(milliseconds: 150))
        .listen((a) {
          // dBFS, about -60 (quiet) to 0 (loud).
          final v = ((a.current + 60) / 60).clamp(0.0, 1.0);
          _samples.add(v);
          _level.add(v);
        });
    return true;
  }

  @override
  Future<RecordedVoice?> stop() async {
    await _amp?.cancel();
    final path = await _recorder.stop();
    final started = _startedAt;
    if (path == null || started == null) return null;
    final ms = DateTime.now().difference(started).inMilliseconds;
    return RecordedVoice(
      path: path,
      durationMs: math.min(ms, maxVoiceMs),
      waveform: _bars(_samples, 36),
    );
  }

  @override
  Future<void> cancel() async {
    await _amp?.cancel();
    await _recorder.cancel();
  }

  Future<void> dispose() async {
    await _amp?.cancel();
    await _level.close();
    await _recorder.dispose();
  }
}

/// [n] bars from however many samples there are.
List<double> _bars(List<double> samples, int n) {
  if (samples.isEmpty) return List.filled(n, 0.2);
  return [
    for (var i = 0; i < n; i++)
      samples[(i * samples.length / n).floor().clamp(0, samples.length - 1)],
  ];
}

class DeviceVoicePlayer implements VoicePlayer {
  final _player = AudioPlayer();
  final _subs = <StreamSubscription<Object?>>[];

  @override
  Future<void> play(
    Uint8List bytes, {
    required void Function(double progress) onProgress,
    required void Function() onDone,
  }) async {
    await stop();
    Duration? total;
    _subs
      ..add(_player.onDurationChanged.listen((d) => total = d))
      ..add(
        _player.onPositionChanged.listen((p) {
          final t = total;
          if (t != null && t.inMilliseconds > 0) {
            onProgress((p.inMilliseconds / t.inMilliseconds).clamp(0.0, 1.0));
          }
        }),
      )
      ..add(_player.onPlayerComplete.listen((_) => onDone()));
    await _player.play(BytesSource(bytes, mimeType: 'audio/mp4'));
  }

  @override
  Future<void> stop() async {
    for (final s in _subs) {
      await s.cancel();
    }
    _subs.clear();
    await _player.stop();
  }

  Future<void> dispose() async {
    await stop();
    await _player.dispose();
  }
}

class DeviceFileOpener implements FileOpener {
  @override
  Future<void> open(Uint8List bytes, String fileName) async {
    final dir = await getTemporaryDirectory();
    final file = File('${dir.path}/$fileName');
    await file.writeAsBytes(bytes, flush: true);
    await OpenFilex.open(file.path);
  }
}
