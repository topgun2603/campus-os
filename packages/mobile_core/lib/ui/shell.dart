import 'package:flutter/material.dart';
import 'package:flutter/services.dart';

import '../theme/cos_tokens.dart';
import 'buttons.dart';
import 'foundation.dart';
import 'motion.dart';
import 'pills.dart';

/// One place in an app's bottom navigation.
@immutable
class CosDestination {
  const CosDestination({
    required this.id,
    required this.label,
    required this.icon,
    required this.selectedIcon,
    this.badge = 0,
  });

  /// Stable across languages: what a deep link or a shortcut names.
  final String id;
  final String label;
  final IconData icon;
  final IconData selectedIcon;
  final int badge;

  CosDestination withBadge(int badge) => CosDestination(
    id: id,
    label: label,
    icon: icon,
    selectedIcon: selectedIcon,
    badge: badge,
  );
}

/// The system bars' style: status bar icons light over ink ([onInk]) and
/// dark over paper in the light theme, and a navigation bar in the colour of
/// the app's own bottom bar. Flutter's presets paint the navigation bar
/// black, which on the phone was a dark band under every white screen.
SystemUiOverlayStyle cosSystemBars(BuildContext context, {bool onInk = false}) {
  final t = context.tokens;
  final dark = Theme.of(context).brightness == Brightness.dark;
  final base = onInk || dark
      ? SystemUiOverlayStyle.light
      : SystemUiOverlayStyle.dark;
  return base.copyWith(
    systemNavigationBarColor: t.colorSurfaceCard,
    systemNavigationBarDividerColor: t.colorBorderHairline,
    systemNavigationBarIconBrightness: dark
        ? Brightness.light
        : Brightness.dark,
  );
}

/// The status bar over the paper: dark icons in the light theme, light in
/// the dark. An ink header lays its own light style over this while it is
/// at the top of the screen; once it scrolls away, this is what shows.
///
/// Once the page scrolls, a strip of paper sits under the status bar, so
/// cards do not slide beneath the clock and the battery and the icons stay
/// readable on whatever was scrolled there (seen on the phone, S3-MOB-18).
///
/// A tab whose header is pinned ([CosTabPage]) passes `strip: false`: the
/// header itself sits under the status bar, so a strip drawn over it would
/// paint paper across a pinned ink header (S3-MOB-23).
class PaperStatusBar extends StatefulWidget {
  const PaperStatusBar({super.key, required this.child, this.strip = true});

  final Widget child;

  /// Whether to draw the paper strip once the page scrolls.
  final bool strip;

  @override
  State<PaperStatusBar> createState() => _PaperStatusBarState();
}

class _PaperStatusBarState extends State<PaperStatusBar> {
  bool _scrolled = false;

  bool _onScroll(ScrollNotification n) {
    if (n.depth == 0 && n.metrics.axis == Axis.vertical) {
      final scrolled = n.metrics.pixels > 0;
      if (scrolled != _scrolled) setState(() => _scrolled = scrolled);
    }
    return false;
  }

  @override
  Widget build(BuildContext context) {
    final style = cosSystemBars(context);
    final top = MediaQuery.paddingOf(context).top;
    return AnnotatedRegion<SystemUiOverlayStyle>(
      value: style,
      child: NotificationListener<ScrollNotification>(
        onNotification: _onScroll,
        child: Stack(
          children: [
            widget.child,
            if (widget.strip && _scrolled && top > 0)
              Positioned(
                top: 0,
                left: 0,
                right: 0,
                height: top,
                // Drawn last, so the status bar reads this strip's style
                // rather than the ink header's under it.
                child: AnnotatedRegion<SystemUiOverlayStyle>(
                  value: style,
                  child: ColoredBox(
                    key: const Key('status-bar-paper'),
                    color: context.tokens.colorSurfacePaper,
                  ),
                ),
              ),
          ],
        ),
      ),
    );
  }
}

/// The shell of each app: a bottom navigation over lazily built tabs.
///
/// A tab is built the first time it is opened and kept after, so the home
/// does not fetch the store's catalogue nobody asked for, and coming back to
/// a tab finds it where it was left. Back from any tab but the first goes to
/// the first, as Android people expect; back from the first leaves the app.
///
/// Anything inside can switch tabs through [CosShellScope.of] - the home's
/// "Browse courses" opens the Learn tab rather than pushing a second store.
class CosTabScaffold extends StatefulWidget {
  const CosTabScaffold({
    super.key,
    required this.destinations,
    required this.builder,
    this.drawer,
  });

  final List<CosDestination> destinations;
  final Widget Function(BuildContext context, CosDestination destination)
  builder;

  /// The side panel (S4-MOB-34). Built inside [CosShellScope], so its rows
  /// switch tabs through the same scope the home's shortcuts use.
  final Widget? drawer;

  @override
  State<CosTabScaffold> createState() => _CosTabScaffoldState();
}

class _CosTabScaffoldState extends State<CosTabScaffold> {
  int _index = 0;
  late final Set<int> _built = {0};
  final _scaffold = GlobalKey<ScaffoldState>();

  void _select(int index) {
    if (index == _index) return;
    setState(() {
      _index = index;
      _built.add(index);
    });
  }

  @override
  Widget build(BuildContext context) {
    return CosShellScope(
      select: (id) {
        final i = widget.destinations.indexWhere((d) => d.id == id);
        if (i >= 0) _select(i);
      },
      current: widget.destinations[_index].id,
      openMenu: widget.drawer == null
          ? null
          : () => _scaffold.currentState?.openDrawer(),
      child: PopScope(
        canPop: _index == 0,
        onPopInvokedWithResult: (didPop, _) {
          if (!didPop) _select(0);
        },
        child: Scaffold(
          key: _scaffold,
          drawer: widget.drawer,
          // One status bar per tab: each remembers whether its own page is
          // scrolled, so switching to a tab at its top shows its header.
          body: IndexedStack(
            index: _index,
            children: [
              for (var i = 0; i < widget.destinations.length; i++)
                _built.contains(i)
                    ? TickerMode(
                        enabled: i == _index,
                        child: PaperStatusBar(
                          // Every tab pins its own header (CosTabPage).
                          strip: false,
                          child: widget.builder(
                            context,
                            widget.destinations[i],
                          ),
                        ),
                      )
                    : const SizedBox.shrink(),
            ],
          ),
          bottomNavigationBar: CosNavBar(
            destinations: widget.destinations,
            selected: _index,
            onSelect: _select,
          ),
        ),
      ),
    );
  }
}

/// Lets a widget inside a tab switch to another tab.
class CosShellScope extends InheritedWidget {
  const CosShellScope({
    super.key,
    required this.select,
    required this.current,
    this.openMenu,
    required super.child,
  });

  final void Function(String id) select;
  final String current;

  /// Opens the side panel, when the shell has one.
  final VoidCallback? openMenu;

  static CosShellScope? maybeOf(BuildContext context) =>
      context.dependOnInheritedWidgetOfExactType<CosShellScope>();

  @override
  bool updateShouldNotify(CosShellScope old) => old.current != current;
}

/// The bottom navigation: icons with labels always shown (a label-less icon
/// is a guess), the current one in a pill of the accent's tint.
class CosNavBar extends StatelessWidget {
  const CosNavBar({
    super.key,
    required this.destinations,
    required this.selected,
    required this.onSelect,
  });

  final List<CosDestination> destinations;
  final int selected;
  final ValueChanged<int> onSelect;

  @override
  Widget build(BuildContext context) {
    final t = context.tokens;
    final bottom = MediaQuery.paddingOf(context).bottom;
    // Floating and detached (docs/design/mobile-design-rules.md): a white
    // bar with round ends and a soft shadow, clear of the screen's sides and
    // of the phone's own buttons.
    return Padding(
      padding: EdgeInsets.fromLTRB(12, 6, 12, bottom + 10),
      child: DecoratedBox(
        decoration: BoxDecoration(
          color: t.colorSurfaceCard,
          borderRadius: BorderRadius.circular(24),
          border: Border.all(color: t.colorBorderHairline),
          boxShadow: [
            BoxShadow(
              color: Colors.black.withValues(alpha: 0.10),
              blurRadius: 24,
              offset: const Offset(0, 8),
            ),
          ],
        ),
        child: Padding(
          padding: const EdgeInsets.symmetric(horizontal: 4),
          // Labels stop growing at 1.3x: five of them must share a phone's
          // width, and TalkBack reads each one whole regardless.
          child: MediaQuery.withClampedTextScaling(
            maxScaleFactor: 1.3,
            child: ConstrainedBox(
              constraints: const BoxConstraints(
                minHeight: CosMobileLayout.navBar,
              ),
              child: Row(
                children: [
                  for (var i = 0; i < destinations.length; i++)
                    Expanded(
                      child: _NavItem(
                        key: Key('nav-${destinations[i].id}'),
                        destination: destinations[i],
                        selected: i == selected,
                        index: i,
                        count: destinations.length,
                        onTap: () => onSelect(i),
                      ),
                    ),
                ],
              ),
            ),
          ),
        ),
      ),
    );
  }
}

class _NavItem extends StatelessWidget {
  const _NavItem({
    super.key,
    required this.destination,
    required this.selected,
    required this.index,
    required this.count,
    required this.onTap,
  });

  final CosDestination destination;
  final bool selected;
  final int index;
  final int count;
  final VoidCallback onTap;

  @override
  Widget build(BuildContext context) {
    final duration = context.reduceMotion ? Duration.zero : CosMotion.base;
    final t = context.tokens;
    final ink = selected ? t.pillSelectedInk : t.colorTextMuted;
    return Semantics(
      selected: selected,
      button: true,
      label: destination.label,
      hint: MaterialLocalizations.of(context)
          .tabLabel(tabIndex: index + 1, tabCount: count),
      excludeSemantics: true,
      onTap: onTap,
      child: InkResponse(
        onTap: onTap,
        containedInkWell: true,
        highlightShape: BoxShape.rectangle,
        child: Padding(
          padding: const EdgeInsets.symmetric(vertical: CosSpace.tight),
          child: Column(
            mainAxisSize: MainAxisSize.min,
            children: [
              Stack(
                clipBehavior: Clip.none,
                children: [
                  AnimatedContainer(
                    duration: duration,
                    curve: CosMotion.ease,
                    width: selected ? 60 : 44,
                    height: 32,
                    decoration: BoxDecoration(
                      color: selected
                          ? t.pillSelectedBg
                          : t.pillSelectedBg.withValues(alpha: 0),
                      borderRadius: BorderRadius.circular(CosRadius.pill),
                    ),
                    child: Swap(
                      child: Icon(
                        selected ? destination.selectedIcon : destination.icon,
                        key: ValueKey(selected),
                        size: 24,
                        color: ink,
                      ),
                    ),
                  ),
                  if (destination.badge > 0)
                    PositionedDirectional(
                      top: -4,
                      end: selected ? 4 : -4,
                      child: CountBadge(count: destination.badge),
                    ),
                ],
              ),
              const SizedBox(height: 4),
              Text(
                destination.label,
                maxLines: 1,
                overflow: TextOverflow.ellipsis,
                style: CosMobileType.caption.copyWith(
                  fontSize: 12,
                  height: 1.25,
                  color: selected ? t.colorTextPrimary : t.colorTextMuted,
                  fontWeight: selected ? CosWeight.bold : CosWeight.semibold,
                ),
              ),
            ],
          ),
        ),
      ),
    );
  }
}

/// The top of a home: the ink surface, rounded at the foot, under a light
/// status bar. A brand line, who this is about, the actions, and an optional
/// [bottom] - the child switcher, a live strip.
///
/// The design system's mobile rule: "ink header, paper body, one ink card per
/// screen". The ink is the flavour's own (plum, indigo, teal).
class CosHomeHeader extends StatelessWidget {
  const CosHomeHeader({
    super.key,
    required this.brand,
    required this.title,
    this.kicker,
    this.subtitle,
    this.leading,
    this.actions = const [],
    this.bottom,
    this.onTitleTap,
    this.titleKey,
    this.titleTapKey,
    this.titleSemantics,
    this.loading = false,
    this.menu,
  });

  /// The side panel's button, first in the bar.
  final Widget? menu;

  /// The app's name, small, at the very top.
  final String brand;
  final String? kicker;
  final String title;
  final String? subtitle;
  final Widget? leading;
  final List<Widget> actions;
  final Widget? bottom;

  /// Tapping the name: the parent's child picker.
  final VoidCallback? onTitleTap;
  final Key? titleKey;
  final Key? titleTapKey;
  final String? titleSemantics;

  /// Bars in place of the words, the same height, while who this is about
  /// is still loading - the skeleton rule, on ink.
  final bool loading;

  @override
  Widget build(BuildContext context) {
    final t = context.tokens;
    final top = MediaQuery.paddingOf(context).top;

    Widget bar(double width, TextStyle style) {
      final h =
          MediaQuery.textScalerOf(context).scale(style.fontSize!) *
          style.height!;
      return SizedBox(
        height: h,
        child: Align(
          alignment: AlignmentDirectional.centerStart,
          child: Container(
            width: width,
            height: h * 0.6,
            decoration: BoxDecoration(
              color: t.colorBorderOnInk,
              borderRadius: BorderRadius.circular(CosRadius.chip),
            ),
          ),
        ),
      );
    }

    Widget who = loading
        ? Column(
            crossAxisAlignment: CrossAxisAlignment.start,
            mainAxisSize: MainAxisSize.min,
            children: [
              bar(64, CosMobileType.caption),
              bar(170, CosMobileType.title),
              bar(200, CosMobileType.caption),
            ],
          )
        : Column(
            crossAxisAlignment: CrossAxisAlignment.start,
            mainAxisSize: MainAxisSize.min,
            children: [
              if (kicker != null)
                Text(
                  kicker!,
                  style: CosMobileType.caption.copyWith(
                    color: t.colorTextOnInkMuted,
                  ),
                ),
              Row(
                children: [
                  Flexible(
                    child: Text(
                      title,
                      key: titleKey,
                      maxLines: 2,
                      overflow: TextOverflow.ellipsis,
                      style: context.style(
                        CosMobileType.title,
                        t.colorTextOnInk,
                      ),
                    ),
                  ),
                  if (onTitleTap != null)
                    Icon(
                      Icons.expand_more_rounded,
                      color: t.colorTextOnInkSoft,
                      size: 22,
                    ),
                ],
              ),
              if (subtitle != null)
                Text(
                  subtitle!,
                  style: CosMobileType.caption.copyWith(
                    color: t.colorTextOnInkSoft,
                  ),
                ),
            ],
          );
    if (onTitleTap != null && !loading) {
      who = Pressable(
        key: titleTapKey,
        onTap: onTitleTap,
        borderRadius: BorderRadius.circular(CosRadius.inner),
        semanticLabel: titleSemantics,
        child: ConstrainedBox(
          constraints: const BoxConstraints(
            minHeight: CosMobileLayout.touchTarget,
          ),
          child: Align(alignment: AlignmentDirectional.centerStart, child: who),
        ),
      );
    }

    final compact = CosHeaderCollapse.of(context);

    // What folds away on scroll: the greeting block and [bottom]. The bar
    // above it - mark, name, actions - never leaves.
    final extras = Column(
      crossAxisAlignment: CrossAxisAlignment.stretch,
      mainAxisSize: MainAxisSize.min,
      children: [
        const SizedBox(height: CosSpace.tight),
        Padding(
          padding: const EdgeInsetsDirectional.only(end: CosSpace.tight),
          child: Row(
            children: [
              if (leading != null) ...[
                leading!,
                const SizedBox(width: CosSpace.base),
              ],
              Expanded(child: who),
            ],
          ),
        ),
        if (bottom != null) ...[
          const SizedBox(height: CosSpace.base + 2),
          Padding(
            padding: const EdgeInsetsDirectional.only(end: CosSpace.tight),
            child: bottom!,
          ),
        ],
        const SizedBox(height: CosMobileLayout.gutter - CosSpace.tight),
      ],
    );

    return AnnotatedRegion<SystemUiOverlayStyle>(
      value: cosSystemBars(context, onInk: true),
      child: Container(
        key: const Key('home-header'),
        padding: EdgeInsets.fromLTRB(
          CosMobileLayout.gutter,
          top + CosSpace.tight,
          CosSpace.base,
          CosSpace.tight,
        ),
        decoration: BoxDecoration(
          color: t.colorSurfaceInk,
          gradient: switch (CosBrand.gradientOf(context)) {
            final colours? => LinearGradient(
              begin: Alignment.topLeft,
              end: Alignment.bottomRight,
              colors: colours,
            ),
            null => null,
          },
          borderRadius: const BorderRadius.vertical(
            bottom: Radius.circular(CosMobileRadius.sheet),
          ),
        ),
        child: DefaultTextStyle.merge(
          style: TextStyle(color: t.colorTextOnInk),
          child: Column(
            crossAxisAlignment: CrossAxisAlignment.stretch,
            mainAxisSize: MainAxisSize.min,
            children: [
              Row(
                children: [
                  if (menu != null) menu!,
                  _BrandMark(),
                  const SizedBox(width: CosSpace.tight),
                  Expanded(
                    // Folded, the bar says who this is about in place of
                    // the app's name.
                    child: Text(
                      compact && !loading ? title : brand,
                      key: compact ? const Key('home-header-compact') : null,
                      maxLines: 1,
                      overflow: TextOverflow.ellipsis,
                      style: CosMobileType.label.copyWith(
                        color: compact
                            ? t.colorTextOnInk
                            : t.colorTextOnInkSoft,
                        fontWeight: compact ? CosWeight.bold : null,
                      ),
                    ),
                  ),
                  ...actions,
                ],
              ),
              ExcludeFocus(
                excluding: compact,
                child: ExcludeSemantics(
                  excluding: compact,
                  // A zero-length AnimatedSize re-dirties itself in layout, so
                  // reduced motion swaps the block outright instead.
                  child: context.reduceMotion
                      ? (compact
                            ? const SizedBox(width: double.infinity)
                            : extras)
                      : AnimatedSize(
                          duration: CosMotion.base,
                          curve: Curves.easeOut,
                          alignment: Alignment.topCenter,
                          child: compact
                              ? const SizedBox(width: double.infinity)
                              : extras,
                        ),
                ),
              ),
            ],
          ),
        ),
      ),
    );
  }
}

/// Whether the header over this page has folded to its compact bar. Set by
/// [CosTabPage]; false anywhere else, so a header drawn alone is whole.
class CosHeaderCollapse extends InheritedWidget {
  const CosHeaderCollapse({
    super.key,
    required this.compact,
    required super.child,
  });

  final bool compact;

  static bool of(BuildContext context) =>
      context
          .dependOnInheritedWidgetOfExactType<CosHeaderCollapse>()
          ?.compact ??
      false;

  @override
  bool updateShouldNotify(CosHeaderCollapse old) => old.compact != compact;
}

/// A tab's page: [header] fixed at the top, [body] scrolling under it.
///
/// Every tab used to put its header inside the list, so it scrolled away
/// and the title, the actions and the account menu went with it
/// (S3-MOB-23). Here the header is outside the scroll view. [body] is the
/// scrollable, with its own pull-to-refresh, loading and error states
/// unchanged: it simply starts below the header.
///
/// A tall ink [CosHomeHeader] folds to its compact bar - mark, name, actions
/// - once the body has scrolled, and unfolds back at the top. The fold is
/// the header's own animation, instant under reduced motion. It folds only
/// when the body has room to keep scrolling after the viewport grows by the
/// height it gave up, so the fold cannot undo itself.
class CosTabPage extends StatefulWidget {
  const CosTabPage({super.key, required this.header, required this.body});

  final Widget header;
  final Widget body;

  /// Scrolled this far (dp), the header folds; back above [_unfoldAt], it
  /// unfolds. The gap keeps it from flickering at the edge.
  static const _foldAt = 48.0;
  static const _unfoldAt = 6.0;

  @override
  State<CosTabPage> createState() => _CosTabPageState();
}

class _CosTabPageState extends State<CosTabPage> {
  final _headerKey = GlobalKey();
  bool _compact = false;

  /// The header's height when whole, measured the last time it was.
  double _wholeHeight = 0;

  bool _onScroll(ScrollNotification n) {
    if (n.depth != 0 || n.metrics.axis != Axis.vertical) return false;
    final pixels = n.metrics.pixels;
    if (!_compact) {
      final box = _headerKey.currentContext?.findRenderObject();
      if (box is RenderBox && box.hasSize) _wholeHeight = box.size.height;
      // What the fold gives back to the viewport, at most: the whole header
      // less a bar's worth.
      final gives = (_wholeHeight - CosMobileLayout.appBar).clamp(
        0.0,
        double.infinity,
      );
      if (pixels > CosTabPage._foldAt &&
          n.metrics.maxScrollExtent - gives > CosTabPage._foldAt) {
        setState(() => _compact = true);
      }
    } else if (pixels < CosTabPage._unfoldAt) {
      setState(() => _compact = false);
    }
    return false;
  }

  @override
  Widget build(BuildContext context) {
    return CosHeaderCollapse(
      compact: _compact,
      child: Column(
        crossAxisAlignment: CrossAxisAlignment.stretch,
        children: [
          KeyedSubtree(key: _headerKey, child: widget.header),
          Expanded(
            child: NotificationListener<ScrollNotification>(
              onNotification: _onScroll,
              // The header ends at its own foot; the body has no status bar
              // left to pad under.
              child: MediaQuery.removePadding(
                context: context,
                removeTop: true,
                child: widget.body,
              ),
            ),
          ),
        ],
      ),
    );
  }
}

/// The app's mark in its header.
class _BrandMark extends StatelessWidget {
  @override
  Widget build(BuildContext context) => const AppMark(size: 28, onInk: true);
}

/// Which glyph this app's mark carries: the parent app's heart, the student
/// app's mortarboard, the teacher app's tick. Set once at the top of the app
/// (lib/src/app.dart, from the flavor) so the kit need not know the flavors.
class CosBrand extends InheritedWidget {
  const CosBrand({
    super.key,
    required this.glyph,
    this.icon,
    this.gradient,
    required super.child,
  });

  /// The app's own gradient, light to deep (Campus OS, 2026-11-01): the
  /// headers wear it, so the screens match the app's icon.
  final List<Color>? gradient;

  static List<Color>? gradientOf(BuildContext context) =>
      context.dependOnInheritedWidgetOfExactType<CosBrand>()?.gradient;

  final IconData glyph;

  /// The app's own icon as an asset (Campus OS, 2026-11-01): drawn in place
  /// of the glyph tile wherever the mark is shown.
  final String? icon;

  static String? iconOf(BuildContext context) =>
      context.dependOnInheritedWidgetOfExactType<CosBrand>()?.icon;

  /// The glyph, or the open book outside an app (the gallery, a test).
  static IconData glyphOf(BuildContext context) =>
      context.dependOnInheritedWidgetOfExactType<CosBrand>()?.glyph ??
      Icons.auto_stories_rounded;

  @override
  bool updateShouldNotify(CosBrand oldWidget) =>
      glyph != oldWidget.glyph ||
      icon != oldWidget.icon ||
      gradient != oldWidget.gradient;
}

/// The product mark: the design system's lime brand tile with the app's
/// glyph in its accent ink - the launcher icon and the splash drawn again in
/// Flutter (android/app/src/main/res/drawable/ic_launcher_foreground.xml),
/// so the hand-over from the system splash to the first screen, and from
/// the home screen's icon to the header, shows one picture (S3-MOB-18).
class AppMark extends StatelessWidget {
  const AppMark({super.key, this.size = 40, this.onInk = false});

  final double size;
  final bool onInk;

  @override
  Widget build(BuildContext context) {
    final t = context.tokens;
    final icon = CosBrand.iconOf(context);
    if (icon != null) {
      return ExcludeSemantics(
        child: ClipRRect(
          borderRadius: BorderRadius.circular(size * 0.24),
          child: Image.asset(icon, width: size, height: size),
        ),
      );
    }
    return ExcludeSemantics(
      child: Container(
        width: size,
        height: size,
        decoration: BoxDecoration(
          color: t.colorAccentLime,
          borderRadius: BorderRadius.circular(size * 0.3),
        ),
        child: Icon(
          CosBrand.glyphOf(context),
          size: size * 0.62,
          color: t.colorSurfaceInk,
        ),
      ),
    );
  }
}

/// The title of a tab that is not home: large, on the paper, with room for
/// an action. Fixed above the page's scroll ([CosTabPage]).
///
/// With [bar], it is a top app bar instead (S4-MOB-37, owner 2026-11-16: "it
/// should have an app top bar containing the class title", and of Messages,
/// "the title, search, archive and new message should come in the top bar"):
/// the very bar a pushed screen has ([CosAppBar]), pinned, with the title and
/// the actions in it. Shown as a tab it starts with [leading] - the side
/// panel's button; pushed over another screen it starts with the back arrow,
/// so one page serves both and never draws a second header. Actions on a bar
/// are drawn for ink (CosIconButton's onInk).
class CosPageHeader extends StatelessWidget {
  const CosPageHeader({
    super.key,
    required this.title,
    this.subtitle,
    this.actions = const [],
    this.bar = false,
    this.leading,
  });

  final String title;
  final String? subtitle;
  final List<Widget> actions;

  /// A pinned top app bar rather than a large title on the paper.
  final bool bar;

  /// First in the bar when there is nothing to go back to. Bar only.
  final Widget? leading;

  @override
  Widget build(BuildContext context) {
    final t = context.tokens;
    final top = MediaQuery.paddingOf(context).top;
    if (bar) {
      return SizedBox(
        key: const Key('page-bar'),
        height: top + CosMobileLayout.appBar,
        child: CosAppBar(
          title: title,
          subtitle: subtitle,
          actions: actions,
          leading: leading,
        ),
      );
    }
    // Paper under the status bar and behind the title: the page scrolls
    // beneath this and shows through nowhere.
    return ColoredBox(
      color: t.colorSurfacePaper,
      child: Padding(
        padding: EdgeInsets.fromLTRB(
          CosMobileLayout.gutter,
          top + CosSpace.loose,
          CosSpace.base,
          CosSpace.base,
        ),
        child: Row(
          crossAxisAlignment: CrossAxisAlignment.end,
          children: [
            Expanded(
              child: Column(
                crossAxisAlignment: CrossAxisAlignment.start,
                children: [
                  Semantics(
                    header: true,
                    child: Text(
                      title,
                      style: context.style(CosMobileType.headline),
                    ),
                  ),
                  if (subtitle != null) ...[
                    const SizedBox(height: 2),
                    Text(
                      subtitle!,
                      style: context.style(
                        CosMobileType.caption,
                        t.colorTextMuted,
                      ),
                    ),
                  ],
                ],
              ),
            ),
            ...actions,
          ],
        ),
      ),
    );
  }
}

/// The bar on a pushed screen: a back arrow, the title, actions.
///
/// In the app's own deep colour, as its home header is, so a pushed screen
/// reads as part of the same app (S4-MOB-20, owner 2026-10-31: "redesign the
/// app top bar, make the text a little smaller", then "give a different
/// colour" - the app's dark colour, chosen from three). The title is the
/// 16px subtitle step, white; the back arrow sits plain in its 48dp target;
/// the status bar's icons turn light over it. An action passed in must be
/// drawn for ink (CosIconButton's onInk).
class CosAppBar extends StatelessWidget implements PreferredSizeWidget {
  const CosAppBar({
    super.key,
    required this.title,
    this.actions = const [],
    this.subtitle,
    this.leading,
  });

  final String title;
  final String? subtitle;
  final List<Widget> actions;

  /// What starts the bar when there is nothing to go back to: a tab's menu
  /// button. A screen that can go back shows the back arrow instead.
  final Widget? leading;

  @override
  Size get preferredSize => const Size.fromHeight(CosMobileLayout.appBar);

  @override
  Widget build(BuildContext context) {
    final t = context.tokens;
    final canPop = ModalRoute.of(context)?.canPop ?? false;
    return AppBar(
      automaticallyImplyLeading: false,
      toolbarHeight: CosMobileLayout.appBar,
      titleSpacing: canPop || leading != null ? 0 : CosMobileLayout.gutter,
      backgroundColor: t.colorSurfaceInk,
      foregroundColor: t.colorTextOnInk,
      surfaceTintColor: t.colorSurfaceInk,
      // The app's primary colour, as the home header wears it (owner,
      // 2026-11-19: "always make top bar color match with primary color").
      // Filled, not merely decorated: a DecoratedBox with no child has no
      // size, so the gradient was laid out 0px tall and every pushed screen
      // showed the dark ink beneath it instead of the app's colour.
      flexibleSpace: switch (CosBrand.gradientOf(context)) {
        final colours? => DecoratedBox(
          key: const Key('app-bar-brand'),
          decoration: BoxDecoration(
            gradient: LinearGradient(
              begin: Alignment.topLeft,
              end: Alignment.bottomRight,
              colors: colours,
            ),
          ),
          child: const SizedBox.expand(),
        ),
        null => null,
      },
      systemOverlayStyle: cosSystemBars(context, onInk: true),
      leading: canPop
          ? CosIconButton(
              icon: Icons.arrow_back_rounded,
              tooltip: MaterialLocalizations.of(context).backButtonTooltip,
              onInk: true,
              color: t.colorTextOnInk,
              onPressed: () => Navigator.of(context).maybePop(),
            )
          : leading,
      leadingWidth: canPop || leading != null ? 56 : null,
      title: Column(
        crossAxisAlignment: CrossAxisAlignment.start,
        mainAxisSize: MainAxisSize.min,
        children: [
          Text(
            title,
            maxLines: 1,
            overflow: TextOverflow.ellipsis,
            style: context.style(CosMobileType.subtitle, t.colorTextOnInk),
          ),
          if (subtitle != null)
            Text(
              subtitle!,
              maxLines: 1,
              overflow: TextOverflow.ellipsis,
              style: context.style(CosMobileType.caption, t.colorTextOnInkSoft),
            ),
        ],
      ),
      actions: [...actions, const SizedBox(width: 4)],
    );
  }
}
