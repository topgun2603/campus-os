import 'package:flutter/material.dart';

import '../l10n/app_localizations.dart';
import '../theme/cos_tokens.dart';
import 'foundation.dart';
import 'identity.dart';
import 'motion.dart';
import 'rows.dart';

/// One child, as the switcher draws them. Plain values: the kit does not know
/// where children come from (lib/src/parent/children.dart does).
@immutable
class ChildChoice {
  const ChildChoice({required this.id, required this.name, this.detail});

  final String id;
  final String name;

  /// "Grade 8 · A · Anna Nagar Campus".
  final String? detail;

  /// What a chip has room for: the first name.
  String get short => name.trim().split(RegExp(r'\s+')).first;
}

/// The parent app's first-class element: every child as a chip on the ink
/// header, the one showing in lime (on ink, lime says "this one"). One tap
/// switches every screen, because every parent screen follows the selected
/// child.
///
/// For one child it draws nothing - there is nothing to switch - and past
/// four it still scrolls rather than wrapping, so the header keeps its height.
class ChildSwitcherBar extends StatelessWidget {
  const ChildSwitcherBar({
    super.key,
    required this.children,
    required this.selectedId,
    required this.onSelect,
  });

  final List<ChildChoice> children;
  final String? selectedId;
  final ValueChanged<String> onSelect;

  @override
  Widget build(BuildContext context) {
    if (children.length < 2) return const SizedBox.shrink();
    return SingleChildScrollView(
      scrollDirection: Axis.horizontal,
      clipBehavior: Clip.none,
      child: Row(
        children: [
          for (final child in children) ...[
            _ChildChip(
              key: Key('child-chip-${child.id}'),
              child: child,
              selected: child.id == selectedId,
              onTap: () => onSelect(child.id),
            ),
            const SizedBox(width: CosSpace.tight),
          ],
        ],
      ),
    );
  }
}

class _ChildChip extends StatelessWidget {
  const _ChildChip({
    super.key,
    required this.child,
    required this.selected,
    required this.onTap,
  });

  final ChildChoice child;
  final bool selected;
  final VoidCallback onTap;

  @override
  Widget build(BuildContext context) {
    final t = context.tokens;
    final l = AppLocalizations.of(context);
    final fg = selected ? t.colorSurfaceInk : t.colorTextOnInkSoft;
    return Semantics(
      selected: selected,
      button: true,
      label: selected ? l.childChosen(child.name) : l.childChoose(child.name),
      excludeSemantics: true,
      onTap: onTap,
      child: Pressable(
        button: false,
        onTap: onTap,
        borderRadius: BorderRadius.circular(CosRadius.pill),
        child: AnimatedContainer(
          duration: context.reduceMotion ? Duration.zero : CosMotion.base,
          curve: CosMotion.ease,
          constraints: const BoxConstraints(
            minHeight: CosMobileLayout.touchTarget - 4,
          ),
          padding: const EdgeInsetsDirectional.fromSTEB(4, 4, 14, 4),
          decoration: BoxDecoration(
            color: selected ? t.colorAccentLime : t.colorBorderOnInk,
            borderRadius: BorderRadius.circular(CosRadius.pill),
          ),
          child: Row(
            mainAxisSize: MainAxisSize.min,
            children: [
              CosAvatar(name: child.name, size: 32, onInk: !selected),
              const SizedBox(width: CosSpace.tight),
              Text(child.short, style: CosMobileType.label.copyWith(color: fg)),
            ],
          ),
        ),
      ),
    );
  }
}

/// The children as a list, for the switcher's sheet: the full name, where
/// they study, and a tick on the one showing.
class ChildPickerList extends StatelessWidget {
  const ChildPickerList({
    super.key,
    required this.children,
    required this.selectedId,
    required this.onSelect,
  });

  final List<ChildChoice> children;
  final String? selectedId;
  final ValueChanged<String> onSelect;

  @override
  Widget build(BuildContext context) {
    final t = context.tokens;
    return Column(
      mainAxisSize: MainAxisSize.min,
      children: [
        for (final child in children)
          Padding(
            padding: const EdgeInsets.symmetric(horizontal: CosSpace.tight),
            child: CosListRow(
              key: Key('child-${child.id}'),
              title: child.name,
              subtitle: child.detail,
              leading: CosAvatar(
                name: child.name,
                ring: child.id == selectedId,
              ),
              chevron: false,
              trailing: child.id == selectedId
                  ? PopIn(
                      child: Icon(
                        Icons.check_circle_rounded,
                        color: t.colorAccentIndigo,
                      ),
                    )
                  : null,
              onTap: () => onSelect(child.id),
            ),
          ),
      ],
    );
  }
}
