import 'dart:async';

import 'package:flutter/foundation.dart';
import 'package:flutter_riverpod/flutter_riverpod.dart';
import 'package:geolocator/geolocator.dart';

import 'package:campus_os_mobile_core/transport/crew.dart';

/// Whether the phone may say where it is, as crew mode needs to know it.
enum LocationAccess {
  /// May share, at least while the app is in use; the foreground service
  /// carries it with the screen off.
  granted,

  /// Not asked yet, or asked and refused once: our explainer, then the
  /// system prompt.
  askable,

  /// Refused for good, or blocked by the school's device policy: only the
  /// phone's settings can change it.
  blocked,

  /// The phone's location is switched off.
  serviceOff,
}

/// The phone's location, behind an interface a test can fake.
abstract interface class LocationSource {
  Future<LocationAccess> access();

  /// Shows the system prompt. Only after the explainer.
  Future<LocationAccess> request();

  /// Opens the phone's settings for this app.
  Future<void> openSettings();

  /// Positions while listened to. On Android a notification stays up for as
  /// long, which is what lets it carry on with the screen off.
  Stream<CrewFix> watch({
    required String notificationTitle,
    required String notificationText,
  });
}

class GeolocatorLocationSource implements LocationSource {
  const GeolocatorLocationSource();

  /// A fix every few seconds, or every 15 m, whichever comes first.
  static const interval = Duration(seconds: 5);
  static const distanceFilterM = 15;

  @override
  Future<LocationAccess> access() async {
    if (!await Geolocator.isLocationServiceEnabled()) {
      return LocationAccess.serviceOff;
    }
    return _of(await Geolocator.checkPermission());
  }

  @override
  Future<LocationAccess> request() async {
    if (!await Geolocator.isLocationServiceEnabled()) {
      return LocationAccess.serviceOff;
    }
    return _of(await Geolocator.requestPermission());
  }

  @override
  Future<void> openSettings() => Geolocator.openAppSettings();

  static LocationAccess _of(LocationPermission p) => switch (p) {
    LocationPermission.always ||
    LocationPermission.whileInUse => LocationAccess.granted,
    LocationPermission.denied => LocationAccess.askable,
    LocationPermission.deniedForever ||
    LocationPermission.unableToDetermine => LocationAccess.blocked,
  };

  @override
  Stream<CrewFix> watch({
    required String notificationTitle,
    required String notificationText,
  }) {
    final LocationSettings settings = switch (defaultTargetPlatform) {
      TargetPlatform.android => AndroidSettings(
        accuracy: LocationAccuracy.high,
        distanceFilter: distanceFilterM,
        intervalDuration: interval,
        foregroundNotificationConfig: ForegroundNotificationConfig(
          notificationTitle: notificationTitle,
          notificationText: notificationText,
          enableWakeLock: true,
          setOngoing: true,
        ),
      ),
      TargetPlatform.iOS => AppleSettings(
        accuracy: LocationAccuracy.high,
        distanceFilter: distanceFilterM,
        activityType: ActivityType.automotiveNavigation,
        pauseLocationUpdatesAutomatically: false,
        allowBackgroundLocationUpdates: true,
        showBackgroundLocationIndicator: true,
      ),
      _ => const LocationSettings(
        accuracy: LocationAccuracy.high,
        distanceFilter: distanceFilterM,
      ),
    };
    return Geolocator.getPositionStream(locationSettings: settings).map(
      (p) => CrewFix(
        recordedAt: p.timestamp.toUtc(),
        lat: p.latitude,
        lng: p.longitude,
        // m/s from the phone; negative when it does not know.
        speedKmh: p.speed >= 0 ? p.speed * 3.6 : null,
        heading: p.heading >= 0 ? p.heading.round() % 360 : null,
        accuracyM: p.accuracy >= 0 ? p.accuracy.round() : null,
      ),
    );
  }
}

final locationSourceProvider = Provider<LocationSource>(
  (ref) => const GeolocatorLocationSource(),
);
