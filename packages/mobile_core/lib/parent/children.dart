import 'package:campus_os_api/campus_os_api.dart';
import 'package:flutter_riverpod/flutter_riverpod.dart';

import '../api.dart';
import '../auth/auth_gateway.dart';
import '../store.dart';

/// One of the parent's children, as the switcher draws them.
class Child {
  const Child({
    required this.id,
    required this.fullName,
    required this.branchName,
    this.className,
    this.sectionName,
    this.isPrimary = false,
  });

  final String id;
  final String fullName;
  final String branchName;
  final String? className;
  final String? sectionName;

  /// Whether the parent is this child's primary guardian. The first choice
  /// when nothing has been picked yet.
  final bool isPrimary;

  /// "Grade 8 · A", or null for a child not placed in a class yet.
  String? get classLabel => className == null
      ? null
      : sectionName == null
      ? className
      : '$className · $sectionName';
}

/// The parent's children (GET /v1/me/children). Overridden in tests.
abstract interface class FamilyGateway {
  /// Throws [AuthFailure].
  Future<List<Child>> myChildren();
}

class ApiFamilyGateway implements FamilyGateway {
  ApiFamilyGateway(this.api);

  final CampusOsApi api;

  @override
  Future<List<Child>> myChildren() async {
    try {
      final response = await api.getMeApi().listMyChildren();
      return [
        for (final c in response.data ?? <MyChild>[])
          Child(
            id: c.id,
            fullName: c.fullName,
            branchName: c.branchName,
            className: c.className,
            sectionName: c.sectionName,
            isPrimary: c.isPrimary,
          ),
      ];
    } on Object catch (error) {
      throw AuthFailure.of(error);
    }
  }
}

final familyGatewayProvider = Provider<FamilyGateway>(
  (ref) => ApiFamilyGateway(ref.watch(apiProvider)),
);

/// Disposed with the parent home, so the next person to sign in on this phone
/// fetches their own family rather than seeing the last one's. No automatic
/// retry: the screen says what went wrong and offers "Try again".
final childrenProvider = FutureProvider.autoDispose<List<Child>>(
  (ref) => ref.watch(familyGatewayProvider).myChildren(),
  retry: (_, _) => null,
);

/// The id of the child the parent chose, kept across launches in the store
/// (and removed from it on sign-out, with the session).
final chosenChildIdProvider =
    AsyncNotifierProvider.autoDispose<ChosenChildId, String?>(
      ChosenChildId.new,
    );

class ChosenChildId extends AsyncNotifier<String?> {
  KeyValueStore get _store => ref.read(keyValueStoreProvider);

  @override
  Future<String?> build() => _store.read(StoreKeys.selectedChild);

  Future<void> choose(String id) async {
    state = AsyncData(id);
    await _store.write(StoreKeys.selectedChild, id);
  }
}

/// The child the parent app is showing.
///
/// The one they chose, if it is still one of theirs; otherwise the child they
/// are primary guardian of; otherwise the first. Null only for a parent with
/// no children linked, which the home says in words.
final selectedChildProvider = Provider.autoDispose<AsyncValue<Child?>>((ref) {
  final children = ref.watch(childrenProvider);
  final chosen = ref.watch(chosenChildIdProvider);

  if (children.hasError) {
    return AsyncError(children.error!, children.stackTrace!);
  }
  final list = children.value;
  if (list == null || chosen.isLoading) return const AsyncLoading();
  if (list.isEmpty) return const AsyncData(null);

  final id = chosen.value;
  return AsyncData(
    list.where((c) => c.id == id).firstOrNull ??
        list.where((c) => c.isPrimary).firstOrNull ??
        list.first,
  );
});
