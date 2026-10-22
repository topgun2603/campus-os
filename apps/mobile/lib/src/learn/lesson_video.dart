import 'package:flutter/widgets.dart';
import 'package:flutter_riverpod/flutter_riverpod.dart';
import 'package:video_player/video_player.dart';

/// The one thing the lesson screen needs from a video player, so a test can
/// stand in for the platform's.
abstract class LessonVideo extends ChangeNotifier {
  Future<void> initialize();
  Future<void> play();
  Future<void> pause();
  Future<void> seekTo(Duration position);

  bool get isInitialized;
  bool get isPlaying;
  bool get hasError;
  Duration get position;
  Duration get duration;
  double get aspectRatio;

  /// The picture.
  Widget view();
}

typedef LessonVideoFactory = LessonVideo Function(Uri url);

final lessonVideoFactoryProvider = Provider<LessonVideoFactory>(
  (ref) => VideoPlayerLessonVideo.new,
);

/// [LessonVideo] over the video_player plugin.
class VideoPlayerLessonVideo extends LessonVideo {
  VideoPlayerLessonVideo(Uri url)
    : _controller = VideoPlayerController.networkUrl(url) {
    _controller.addListener(notifyListeners);
  }

  final VideoPlayerController _controller;

  @override
  Future<void> initialize() => _controller.initialize();
  @override
  Future<void> play() => _controller.play();
  @override
  Future<void> pause() => _controller.pause();
  @override
  Future<void> seekTo(Duration position) => _controller.seekTo(position);

  @override
  bool get isInitialized => _controller.value.isInitialized;
  @override
  bool get isPlaying => _controller.value.isPlaying;
  @override
  bool get hasError => _controller.value.hasError;
  @override
  Duration get position => _controller.value.position;
  @override
  Duration get duration => _controller.value.duration;
  @override
  double get aspectRatio =>
      isInitialized ? _controller.value.aspectRatio : 16 / 9;

  @override
  Widget view() => VideoPlayer(_controller);

  @override
  void dispose() {
    _controller
      ..removeListener(notifyListeners)
      ..dispose();
    super.dispose();
  }
}
