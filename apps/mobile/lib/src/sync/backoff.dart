import 'dart:math' as math;

/// Exponential backoff with jitter, for asking a server again.
///
/// The ceiling doubles from [base] to [cap] with each failure, and the wait
/// is drawn from the upper half of it ("equal jitter"). The jitter is the
/// point: a school's 1,200 phones that lost the network together when the
/// assembly hall's Wi-Fi went down must not all come back in the same second.
/// The lower bound keeps a phone from hammering a server that has just said
/// no.
class Backoff {
  Backoff({
    this.base = const Duration(seconds: 2),
    this.cap = const Duration(minutes: 5),
    math.Random? random,
  }) : _random = random ?? math.Random();

  final Duration base;
  final Duration cap;
  final math.Random _random;

  int _failures = 0;

  /// Failures in a row since the last [reset].
  int get failures => _failures;

  /// How long to wait after one more failure, at least [floor] (a 429's
  /// Retry-After).
  Duration next({Duration? floor}) {
    final exponent = math.min(_failures, 20);
    _failures++;
    final ceiling = math.min(
      cap.inMilliseconds,
      base.inMilliseconds * math.pow(2, exponent).toInt(),
    );
    final half = ceiling ~/ 2;
    final wait = Duration(
      milliseconds: half + (half > 0 ? _random.nextInt(half + 1) : 0),
    );
    return floor != null && floor > wait ? floor : wait;
  }

  void reset() => _failures = 0;
}
