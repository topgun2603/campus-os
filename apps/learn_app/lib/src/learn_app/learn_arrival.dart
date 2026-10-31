import 'package:flutter_riverpod/flutter_riverpod.dart';

/// Whether the learner has just signed in through the sign-up's last step,
/// and the home should greet them with a burst of confetti (S3-MOB-20).
///
/// Set by the code step when the server accepts the code; cleared by the
/// home once the burst has fallen. A relaunch with a stored session never
/// sets it: the celebration is for arriving, not for opening the app.
///
/// Part of the learning app's own flavor (S3-MOB-20); the other three apps
/// never read it.
final learnArrivalProvider = NotifierProvider<LearnArrival, bool>(
  LearnArrival.new,
);

class LearnArrival extends Notifier<bool> {
  @override
  bool build() => false;

  void celebrate() => state = true;

  void done() => state = false;
}
