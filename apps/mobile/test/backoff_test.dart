import 'dart:math';

import 'package:ai_school_mobile_core/sync/backoff.dart';
import 'package:flutter_test/flutter_test.dart';

void main() {
  test('doubles to the cap, each wait in the upper half of its ceiling', () {
    final backoff = Backoff(
      base: const Duration(seconds: 2),
      cap: const Duration(seconds: 30),
      random: Random(7),
    );
    final ceilings = [2, 4, 8, 16, 30, 30, 30];
    for (final ceiling in ceilings) {
      final wait = backoff.next().inMilliseconds;
      expect(wait, inInclusiveRange(ceiling * 500, ceiling * 1000));
    }
    expect(backoff.failures, ceilings.length);
  });

  test('jitter spreads phones that failed together', () {
    final waits = {
      for (var seed = 0; seed < 50; seed++)
        (Backoff(random: Random(seed))
              ..next()
              ..next())
            .next(),
    };
    expect(waits.length, greaterThan(40));
  });

  test('a Retry-After longer than the backoff wins', () {
    final backoff = Backoff(random: Random(1));
    expect(
      backoff.next(floor: const Duration(minutes: 2)),
      const Duration(minutes: 2),
    );
  });

  test('reset starts again from the base', () {
    final backoff = Backoff(
      base: const Duration(seconds: 2),
      random: Random(3),
    );
    for (var i = 0; i < 6; i++) {
      backoff.next();
    }
    backoff.reset();
    expect(backoff.next().inMilliseconds, lessThanOrEqualTo(2000));
  });

  test('never overflows after a very long outage', () {
    final backoff = Backoff(cap: const Duration(minutes: 5), random: Random(1));
    for (var i = 0; i < 200; i++) {
      expect(backoff.next(), lessThanOrEqualTo(const Duration(minutes: 5)));
    }
  });
}
