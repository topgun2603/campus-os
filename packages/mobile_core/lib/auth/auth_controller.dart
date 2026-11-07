import 'dart:async';

import 'package:campus_os_api/campus_os_api.dart';
import 'package:clock/clock.dart';
import 'package:flutter_riverpod/flutter_riverpod.dart';

import '../api.dart';
import '../learn/learn_files.dart';
import '../push/push_service.dart';
import '../store.dart';
import '../upgrade/upgrade_gate.dart';
import '../sync/background_sync.dart';
import '../sync/sync_providers.dart';
import 'auth_gateway.dart';
import 'session.dart';
import 'session_lock.dart';

/// The auth endpoints, on a client of their own with no token interceptor.
/// Overridden in tests.
///
/// The forced-upgrade gate is on it all the same (S3-MOB-09): the API answers
/// sign-in and refresh with 426 too, because "sign in again" is a loop a
/// build too old for the contract cannot get out of.
final authGatewayProvider = Provider<AuthGateway>(
  (ref) => ApiAuthGateway(
    CampusOsApi(
      basePathOverride: ref.watch(apiBaseUrlProvider),
      interceptors: [AppBuildInterceptor(ref)],
    ),
  ),
);

/// Who is signed in: loading while the stored session is read at launch, then
/// a [Session] or null.
final authControllerProvider = AsyncNotifierProvider<AuthController, Session?>(
  AuthController.new,
);

class AuthController extends AsyncNotifier<Session?> {
  Future<Session?>? _refreshing;

  KeyValueStore get _store => ref.read(keyValueStoreProvider);
  AuthGateway get _gateway => ref.read(authGatewayProvider);

  @override
  Future<Session?> build() async =>
      Session.decode(await _store.read(StoreKeys.session));

  /// The session right now, without waiting for launch to finish reading it.
  Session? get current => state.value;

  /// Keeps a token pair that was just issued for [tenantSlug].
  Future<Session> signedIn(String tenantSlug, TokenPair pair) async {
    final session = Session.issued(
      tenantSlug: tenantSlug,
      accessToken: pair.accessToken,
      refreshToken: pair.refreshToken,
      expiresInSeconds: pair.expiresIn,
      now: clock.now(),
    );
    await _store.write(StoreKeys.session, session.encode());
    state = AsyncData(session);
    return session;
  }

  /// A fresh pair for the current session, or null when there is no longer a
  /// session.
  ///
  /// One refresh at a time. Refresh tokens are single use and presenting a
  /// spent one revokes every session the person has, so two requests that
  /// both find the token expired must share one refresh, not race two.
  ///
  /// A refresh the server refuses signs the person out. One that never reached
  /// the server (offline) throws [AuthFailure] and keeps the session: the phone
  /// lost its signal, not its sign-in, and the app is meant to work offline.
  Future<Session?> refresh() =>
      _refreshing ??= _refresh().whenComplete(() => _refreshing = null);

  Future<Session?> _refresh() async {
    final held = current ?? await future;
    if (held == null) return null;
    return ref.read(sessionLockProvider).run(() async {
      // Inside the lock, the stored session is the truth: another isolate
      // (the background sync, S3-MOB-19) may have refreshed since this one
      // read it, which spent the refresh token held here.
      var session = held;
      final stored = await _readStored();
      if (stored == null) {
        // Signed out meanwhile. Only the app ever signs out, so this is the
        // app's own sign-out racing a request.
        if (ref.read(backgroundIsolateProvider)) return null;
      } else if (stored.refreshToken != held.refreshToken) {
        state = AsyncData(stored);
        if (!stored.expiresSoon(clock.now())) return stored;
        session = stored;
      }
      final TokenPair pair;
      try {
        pair = await _gateway.refresh(session.refreshToken);
      } on AuthFailure catch (failure) {
        if (failure.kind == AuthFailureKind.rejected) {
          if (ref.read(backgroundIsolateProvider)) return null;
          await _forget();
          return null;
        }
        rethrow;
      }
      return signedIn(session.tenantSlug, pair);
    });
  }

  Future<Session?> _readStored() async {
    try {
      return Session.decode(await _store.read(StoreKeys.session));
    } on Object {
      return null;
    }
  }

  /// Signs out on the phone at once, then tells the server if it can.
  Future<void> signOut() async {
    final session = current;
    // Stop push to this phone while the session can still say so (S3-MOB-10).
    // Best effort and short; an offline sign-out is not held up by it.
    if (session != null) await ref.read(pushServiceProvider).unregister();
    await _forget();
    if (session != null) {
      // Not awaited by the person: the phone is signed out whether or not the
      // server hears about it, and an offline sign-out must not hang.
      unawaited(
        _gateway.signOut(session.accessToken).catchError((Object _) {}),
      );
    }
  }

  Future<void> _forget() async {
    for (final key in StoreKeys.personal) {
      await _store.delete(key);
    }
    state = const AsyncData(null);
    // Nothing of theirs is left to send in the background.
    try {
      await ref.read(backgroundSyncProvider).cancel();
    } on Object {
      // A task that runs anyway finds nobody signed in and does nothing.
    }
    // The person's local database goes with them: the mirrors and anything
    // still waiting to be sent. After the state change, not before, so
    // nothing reopens it for the person who just left.
    try {
      await ref.read(localDatabaseHostProvider).wipe();
    } on Object {
      // A file that would not delete is deleted on the next open, which
      // removes every file but the new person's. Sign-out does not wait on it.
    }
    // Downloaded reading, homework drafts and the practice log (S3-MOB-17),
    // on the same terms.
    try {
      await ref.read(learnFilesProvider).deleteAll();
    } on Object {
      // Deleted on the next person's first use, like the database.
    }
  }
}
