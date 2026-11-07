import 'package:flutter/material.dart';
import 'package:flutter_riverpod/flutter_riverpod.dart';

import '../l10n/app_localizations.dart';
import '../learn/learn_providers.dart';
import '../store.dart';
import '../sync/sync_providers.dart';
import '../theme/cos_tokens.dart';
import '../ui/child_switcher.dart';
import 'learn_kit.dart';
import 'open_gateway.dart';
import 'open_models.dart';

/// The signed-in parent's family: their name and their children's profiles
/// (GET /v1/open/family). Kept for the session and refreshed after a child is
/// added or removed; a different person is a different family.
final openFamilyProvider = FutureProvider<OpenFamily>((ref) {
  ref.watch(localIdentityProvider);
  return ref.watch(openGatewayProvider).family();
}, retry: (_, _) => null);

/// Who the learning app is learning for, as chosen: a child profile's id, or
/// null for the parent themselves. Kept on the phone, so the app opens on
/// the same learner, and removed with the session. Part of the open learners'
/// family flow (S3-MOB-21).
final chosenLearnerProvider = NotifierProvider<ChosenLearner, String?>(
  ChosenLearner.new,
);

class ChosenLearner extends Notifier<String?> {
  @override
  String? build() {
    // A different person starts as themselves.
    ref.watch(localIdentityProvider);
    _restore();
    return null;
  }

  Future<void> _restore() async {
    final kept = await ref
        .read(keyValueStoreProvider)
        .read(StoreKeys.learnLearner);
    if (ref.mounted && kept != null && kept.isNotEmpty) state = kept;
  }

  /// Learn as [childId], or as the parent when null.
  Future<void> choose(String? childId) async {
    state = childId;
    final store = ref.read(keyValueStoreProvider);
    if (childId == null) {
      await store.delete(StoreKeys.learnLearner);
    } else {
      await store.write(StoreKeys.learnLearner, childId);
    }
  }
}

/// The learner the store acts for: the chosen child while the family still
/// has them, and the parent otherwise - before the family has loaded, after a
/// child's profile was removed, or when nobody was chosen. Never a child the
/// server does not know.
final activeLearnerIdProvider = Provider<String?>((ref) {
  final chosen = ref.watch(chosenLearnerProvider);
  if (chosen == null) return null;
  final family = ref.watch(openFamilyProvider).value;
  return family?.child(chosen)?.id;
});

/// The learning app's [Learner]: the parent, or the chosen child by name.
Learner openLearner(WidgetRef ref) {
  final id = ref.watch(activeLearnerIdProvider);
  final child = ref.watch(openFamilyProvider).value?.child(id);
  return child == null
      ? const Learner.self()
      : Learner.child(
          studentId: child.id,
          name: child.fullName,
          className: child.gradeLabel,
        );
}

/// Me and each child, as chips: one tap and every screen learns for that
/// person - the store buys for them and the courses show their progress.
/// Drawn only when the family has a child; with nobody to switch to it is
/// nothing. The choices are the kit's [ChildChoice], as in the parent app's
/// switcher, in the learning app's chips.
class LearnerSwitcher extends ConsumerWidget {
  const LearnerSwitcher({super.key, this.top = 0});

  /// Room above the chips, taken only when they are drawn.
  final double top;

  @override
  Widget build(BuildContext context, WidgetRef ref) {
    final l = AppLocalizations.of(context);
    final family = ref.watch(openFamilyProvider).value;
    if (family == null || family.children.isEmpty) {
      return const SizedBox.shrink();
    }
    final active = ref.watch(activeLearnerIdProvider);
    final choices = [
      ChildChoice(id: '', name: l.learnLearnerMe),
      for (final c in family.children)
        ChildChoice(id: c.id, name: c.fullName, detail: c.gradeLabel),
    ];
    return Padding(
      padding: EdgeInsets.only(top: top),
      child: Semantics(
        container: true,
        label: l.learnLearnerSwitch,
        child: SingleChildScrollView(
          key: const Key('learner-switcher'),
          scrollDirection: Axis.horizontal,
          clipBehavior: Clip.none,
          child: Row(
            children: [
              for (final c in choices) ...[
                LearnChip(
                  key: Key('learner-${c.id.isEmpty ? 'me' : c.id}'),
                  label: c.short,
                  icon: c.id.isEmpty
                      ? Icons.person_rounded
                      : Icons.child_care_rounded,
                  selected: (active ?? '') == c.id,
                  onTap: () => ref
                      .read(chosenLearnerProvider.notifier)
                      .choose(c.id.isEmpty ? null : c.id),
                ),
                const SizedBox(width: CosSpace.tight),
              ],
            ],
          ),
        ),
      ),
    );
  }
}
