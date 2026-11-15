import 'package:campus_os_api/campus_os_api.dart' as api;
import 'package:flutter_riverpod/flutter_riverpod.dart';

import '../api.dart';

/// What the signed-in person may do, module by module, as the server resolved
/// it: the school's plan, the school's permission matrix and their grants
/// together (GET /v1/me/context).
///
/// A screen asks this - "may this person start a purchase?" - rather than
/// which role they hold. Roles are school-authored: a school can give a pupil
/// more or a parent less, and the phone must follow the rows, never a
/// `role == 'pupil'` it guessed (CLAUDE.md, "Roles are school-authored").
class MyAccess {
  const MyAccess(this.modules, {this.userName, this.schoolName});

  /// Who is signed in and which school they are in, as /v1/me/context names
  /// them: the side panel's head (S4-MOB-34). Null where not known.
  final String? userName;
  final String? schoolName;

  /// Module key -> the strongest level held: 'R', 'W' or 'A'. A module the
  /// person cannot reach is absent.
  final Map<String, String> modules;

  static const _rank = {'R': 1, 'W': 2, 'A': 3};

  /// Whether [module] is held at [level] or above.
  bool can(String module, String level) =>
      (_rank[modules[module]] ?? 0) >= (_rank[level] ?? 99);

  /// Opening an order for a course seat (S3-API-20): a guardian or staff,
  /// never a pupil under the presets.
  bool get canStartPurchase => can('course_purchases', 'W');
}

/// GET /v1/me/context, behind an interface a test can fake.
abstract interface class AccessGateway {
  Future<MyAccess> myAccess();
}

class ApiAccessGateway implements AccessGateway {
  ApiAccessGateway(this.client);

  final api.CampusOsApi client;

  @override
  Future<MyAccess> myAccess() async {
    final context = (await client.getMeApi().getMyContext()).data;
    return MyAccess(
      {
        for (final m in context?.modules ?? const <api.ContextModule>[])
          m.key: m.level.name,
      },
      userName: context?.user.name,
      schoolName: context?.school.name,
    );
  }
}

final accessGatewayProvider = Provider<AccessGateway>(
  (ref) => ApiAccessGateway(ref.watch(apiProvider)),
);

/// Asked once per screen that needs it and dropped with it, so the next
/// person to sign in on this phone is asked afresh. No automatic retry: the
/// screen says it could not check, and offers to try again.
final myAccessProvider = FutureProvider.autoDispose<MyAccess>(
  (ref) => ref.watch(accessGatewayProvider).myAccess(),
  retry: (_, _) => null,
);
