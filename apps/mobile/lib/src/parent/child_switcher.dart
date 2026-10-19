import 'package:flutter/material.dart';
import 'package:flutter_riverpod/flutter_riverpod.dart';

import '../auth/auth_gateway.dart';
import '../l10n/app_localizations.dart';
import '../theme/ais_tokens.dart';
import '../widgets/state_panel.dart';
import 'children.dart';

/// The child the parent app is showing, and the way to switch to another.
///
/// One login per family (docs/design/README.md, open questions): every parent
/// screen reads [selectedChildProvider], so switching here switches them all.
class SelectedChildCard extends ConsumerWidget {
  const SelectedChildCard({super.key});

  @override
  Widget build(BuildContext context, WidgetRef ref) {
    final l = AppLocalizations.of(context);
    final selected = ref.watch(selectedChildProvider);
    void retry() => ref.invalidate(childrenProvider);

    return switch (selected) {
      AsyncData(value: final child?) => _ChildCard(
        child: child,
        canSwitch: (ref.watch(childrenProvider).value?.length ?? 0) > 1,
      ),
      AsyncData() => StatePanel(
        state: ScreenState.empty,
        title: l.noChildrenTitle,
        message: l.noChildrenBody,
      ),
      AsyncError(:final error) => switch (AuthFailure.of(error).kind) {
        AuthFailureKind.offline => StatePanel(
          state: ScreenState.offline,
          title: l.offlineTitle,
          message: l.offlineBody,
          action: l.retry,
          onAction: retry,
        ),
        AuthFailureKind.forbidden => StatePanel(
          state: ScreenState.noPermission,
          title: l.noPermissionTitle,
          message: l.noPermissionBody,
        ),
        _ => StatePanel(
          state: ScreenState.error,
          title: l.childrenErrorTitle,
          message: l.errUnknown,
          action: l.retry,
          onAction: retry,
        ),
      },
      _ => const _ChildCardSkeleton(),
    };
  }
}

class _ChildCard extends StatelessWidget {
  const _ChildCard({required this.child, required this.canSwitch});

  final Child child;
  final bool canSwitch;

  @override
  Widget build(BuildContext context) {
    final l = AppLocalizations.of(context);
    final t = AisTokens.of(context);
    final text = Theme.of(context).textTheme;

    return Card(
      key: const Key('selected-child'),
      child: Padding(
        padding: const EdgeInsets.all(AisSpace.loose),
        child: Row(
          children: [
            Expanded(
              child: Column(
                crossAxisAlignment: CrossAxisAlignment.start,
                children: [
                  Text(
                    l.selectedChild.toUpperCase(),
                    style: text.labelSmall?.copyWith(color: t.colorTextFaint),
                  ),
                  const SizedBox(height: AisSpace.tight),
                  Text(
                    child.fullName,
                    key: const Key('selected-child-name'),
                    style: text.titleMedium,
                  ),
                  const SizedBox(height: AisSpace.tight / 2),
                  Text(
                    '${child.classLabel ?? l.childUnplaced} · ${child.branchName}',
                    style: text.bodySmall?.copyWith(color: t.colorTextMuted),
                  ),
                ],
              ),
            ),
            if (canSwitch)
              TextButton(
                key: const Key('switch-child'),
                onPressed: () => _showSwitcher(context),
                child: Text(l.switchChild),
              ),
          ],
        ),
      ),
    );
  }

  void _showSwitcher(BuildContext context) {
    showModalBottomSheet<void>(
      context: context,
      showDragHandle: true,
      builder: (_) => const ChildSwitcherSheet(),
    );
  }
}

/// The list of the parent's children, the selected one ticked.
class ChildSwitcherSheet extends ConsumerWidget {
  const ChildSwitcherSheet({super.key});

  @override
  Widget build(BuildContext context, WidgetRef ref) {
    final l = AppLocalizations.of(context);
    final t = AisTokens.of(context);
    final children = ref.watch(childrenProvider).value ?? const <Child>[];
    final selectedId = ref.watch(selectedChildProvider).value?.id;

    return SafeArea(
      child: Column(
        mainAxisSize: MainAxisSize.min,
        crossAxisAlignment: CrossAxisAlignment.stretch,
        children: [
          Padding(
            padding: const EdgeInsets.symmetric(horizontal: AisSpace.loose),
            child: Text(
              l.childrenTitle,
              style: Theme.of(context).textTheme.titleMedium,
            ),
          ),
          const SizedBox(height: AisSpace.tight),
          for (final child in children)
            ListTile(
              key: Key('child-${child.id}'),
              minTileHeight: AisLayout.touchTarget,
              title: Text(child.fullName),
              subtitle: Text(
                '${child.classLabel ?? l.childUnplaced} · ${child.branchName}',
              ),
              trailing: child.id == selectedId
                  ? Icon(Icons.check, color: t.colorAccentIndigo)
                  : null,
              selected: child.id == selectedId,
              onTap: () {
                ref.read(chosenChildIdProvider.notifier).choose(child.id);
                Navigator.of(context).pop();
              },
            ),
          const SizedBox(height: AisSpace.base),
        ],
      ),
    );
  }
}

/// The loading state, the same shape as the card it stands in for so nothing
/// moves when the children arrive.
class _ChildCardSkeleton extends StatelessWidget {
  const _ChildCardSkeleton();

  @override
  Widget build(BuildContext context) {
    final t = AisTokens.of(context);
    Widget bar(double width, double height) => Container(
      width: width,
      height: height,
      decoration: BoxDecoration(
        color: t.stateLoadingBg,
        borderRadius: BorderRadius.circular(AisRadius.chip),
      ),
    );

    return Card(
      key: const Key('state-loading'),
      child: Padding(
        padding: const EdgeInsets.all(AisSpace.loose),
        child: Column(
          crossAxisAlignment: CrossAxisAlignment.start,
          children: [
            bar(64, 10),
            const SizedBox(height: AisSpace.tight),
            bar(180, 20),
            const SizedBox(height: AisSpace.tight / 2),
            bar(140, 14),
          ],
        ),
      ),
    );
  }
}
