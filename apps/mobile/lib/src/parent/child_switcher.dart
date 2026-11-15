import 'package:flutter/material.dart';
import 'package:flutter_riverpod/flutter_riverpod.dart';

import 'package:campus_os_mobile_core/auth/auth_gateway.dart';
import 'package:campus_os_mobile_core/flavor.dart';
import '../home/home_parts.dart';
import '../home/school_drawer.dart';
import 'package:campus_os_mobile_core/l10n/app_localizations.dart';
import 'package:campus_os_mobile_core/ui/kit.dart';
import 'package:campus_os_mobile_core/parent/children.dart';

/// The parent app's header: the child it is showing, and the way to switch
/// to another - chips on the ink for a quick tap, the name for the full list.
///
/// One login per family (docs/design/README.md, open questions): every parent
/// screen reads [selectedChildProvider], so switching here switches them all.
class ParentHeader extends ConsumerWidget {
  const ParentHeader({super.key});

  @override
  Widget build(BuildContext context, WidgetRef ref) {
    final l = AppLocalizations.of(context);
    final selected = ref.watch(selectedChildProvider);
    final children = ref.watch(childrenProvider).value ?? const <Child>[];
    final actions = [
      CosIconButton(
        icon: Icons.notifications_none_rounded,
        tooltip: l.notifications,
        onInk: true,
        onPressed: null,
      ),
      const AccountMenu(),
    ];

    if (selected case AsyncData(value: final child?)) {
      final canSwitch = children.length > 1;
      return KeyedSubtree(
        key: const Key('selected-child'),
        child: CosHomeHeader(
          brand: Flavor.parent.title,
          kicker: l.parentOf,
          title: child.fullName,
          titleKey: const Key('selected-child-name'),
          subtitle: describeChild(l, child),
          leading: CosAvatar(name: child.fullName, size: 48),
          menu: const DrawerMenuButton(),
          actions: actions,
          onTitleTap: canSwitch ? () => showChildPicker(context) : null,
          titleTapKey: const Key('switch-child'),
          titleSemantics: '${child.fullName}. ${l.switchChild}',
          bottom: canSwitch
              ? ChildSwitcherBar(
                  children: [for (final c in children) choiceOf(l, c)],
                  selectedId: child.id,
                  onSelect: (id) =>
                      ref.read(chosenChildIdProvider.notifier).choose(id),
                )
              : null,
        ),
      );
    }
    if (selected.isLoading) {
      return CosHomeHeader(
        key: const Key('state-loading'),
        brand: Flavor.parent.title,
        title: '',
        loading: true,
        leading: Container(
          width: 48,
          height: 48,
          decoration: BoxDecoration(
            color: context.tokens.colorBorderOnInk,
            shape: BoxShape.circle,
          ),
        ),
        menu: const DrawerMenuButton(),
        actions: actions,
      );
    }
    // No child to show: the header says whose app this is, and the body says
    // why (ParentChildState).
    return CosHomeHeader(
      brand: Flavor.parent.title,
      title: greeting(l),
      menu: const DrawerMenuButton(),
      actions: actions,
    );
  }
}

/// What the body says when there is no child to show: none linked, offline,
/// not allowed, or an error. Nothing while loading - the header's skeleton
/// says that - and nothing once a child is showing.
class ParentChildState extends ConsumerWidget {
  const ParentChildState({super.key});

  @override
  Widget build(BuildContext context, WidgetRef ref) {
    final l = AppLocalizations.of(context);
    final selected = ref.watch(selectedChildProvider);
    void retry() => ref.invalidate(childrenProvider);

    return switch (selected) {
      AsyncData(value: null) => StatePanel(
        state: ScreenState.empty,
        title: l.noChildrenTitle,
        message: l.noChildrenBody,
        illustration: CosIllustrationKind.family,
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
          message: '${l.errUnknown} ${l.nothingWritten}',
          action: l.retry,
          onAction: retry,
        ),
      },
      _ => const SizedBox.shrink(),
    };
  }
}

/// "Grade 8 · A · Anna Nagar Campus".
String describeChild(AppLocalizations l, Child child) =>
    '${child.classLabel ?? l.childUnplaced} · ${child.branchName}';

ChildChoice choiceOf(AppLocalizations l, Child child) => ChildChoice(
  id: child.id,
  name: child.fullName,
  detail: describeChild(l, child),
);

/// The full list of children in a sheet, the one showing ticked.
void showChildPicker(BuildContext context) {
  final l = AppLocalizations.of(context);
  showAisSheet<void>(
    context,
    title: l.childrenTitle,
    builder: (_) => const ChildSwitcherSheet(),
  );
}

/// The sheet's list, wired to the parent's children.
class ChildSwitcherSheet extends ConsumerWidget {
  const ChildSwitcherSheet({super.key});

  @override
  Widget build(BuildContext context, WidgetRef ref) {
    final l = AppLocalizations.of(context);
    final children = ref.watch(childrenProvider).value ?? const <Child>[];
    final selectedId = ref.watch(selectedChildProvider).value?.id;
    return ChildPickerList(
      children: [for (final c in children) choiceOf(l, c)],
      selectedId: selectedId,
      onSelect: (id) {
        ref.read(chosenChildIdProvider.notifier).choose(id);
        Navigator.of(context).pop();
      },
    );
  }
}
