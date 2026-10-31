import 'package:ai_school_mobile_core/config.dart';
import 'package:flutter_test/flutter_test.dart';

void main() {
  group('resolveApiBaseUrl', () {
    test('uses the define when one is given', () {
      expect(
        resolveApiBaseUrl(defined: 'https://api.example.test/', release: true),
        'https://api.example.test',
      );
    });

    test('a debug build with no define talks to the emulator host', () {
      expect(resolveApiBaseUrl(defined: '', release: false), devApiBaseUrl);
    });

    test('a release build with no define refuses to start', () {
      expect(
        () => resolveApiBaseUrl(defined: '', release: true),
        throwsStateError,
      );
    });

    test('a release build refuses plain http', () {
      expect(
        () => resolveApiBaseUrl(
          defined: 'http://api.example.test',
          release: true,
        ),
        throwsStateError,
      );
    });

    test('a define that is not an absolute URL is refused', () {
      expect(
        () => resolveApiBaseUrl(defined: 'api.example.test', release: false),
        throwsStateError,
      );
    });
  });
}
