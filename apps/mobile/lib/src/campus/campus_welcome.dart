import 'package:flutter/material.dart';
import 'package:flutter/services.dart';
import 'package:flutter_riverpod/flutter_riverpod.dart';

import 'package:campus_os_mobile_core/flavor.dart';
import 'package:campus_os_mobile_core/l10n/app_localizations.dart';
import 'package:campus_os_mobile_core/store.dart';
import 'package:campus_os_mobile_core/campus/campus_brand.dart';

/// Whether this phone has seen the welcome slides (owner, 2026-11-01).
final onboardedProvider = AsyncNotifierProvider<OnboardedNotifier, bool>(
  OnboardedNotifier.new,
);

class OnboardedNotifier extends AsyncNotifier<bool> {
  @override
  Future<bool> build() async =>
      await ref.read(keyValueStoreProvider).read(StoreKeys.onboarded) != null;

  /// Seen: the next launch goes straight to sign-in.
  Future<void> done() async {
    await ref.read(keyValueStoreProvider).write(StoreKeys.onboarded, '1');
    state = const AsyncData(true);
  }
}

/// The school apps' welcome: three slides with the owner's illustrations, a
/// two-tone headline and a line under each, Skip and Next; then "Ready to
/// get started?" and the way to sign in. Each app says what it is for.
class CampusWelcome extends ConsumerStatefulWidget {
  const CampusWelcome({super.key, required this.flavor});

  final Flavor flavor;

  @override
  ConsumerState<CampusWelcome> createState() => _CampusWelcomeState();
}

class _CampusWelcomeState extends ConsumerState<CampusWelcome> {
  final _pages = PageController();
  int _page = 0;

  @override
  void dispose() {
    _pages.dispose();
    super.dispose();
  }

  void _go(int page) {
    final reduce = MediaQuery.of(context).disableAnimations;
    if (reduce) {
      _pages.jumpToPage(page);
    } else {
      _pages.animateToPage(
        page,
        duration: const Duration(milliseconds: 320),
        curve: Curves.easeOutCubic,
      );
    }
  }

  List<(String, String, String, String)> _slides(AppLocalizations l) =>
      switch (widget.flavor) {
        Flavor.student => [
          (
            l.campusStudent1Lead,
            l.campusStudent1Accent,
            l.campusStudent1Body,
            '01_student_learning',
          ),
          (
            l.campusStudent2Lead,
            l.campusStudent2Accent,
            l.campusStudent2Body,
            '05_video_lesson',
          ),
          (
            l.campusStudent3Lead,
            l.campusStudent3Accent,
            l.campusStudent3Body,
            '06_assessments_achievement',
          ),
        ],
        Flavor.teacher => [
          (
            l.campusTeacher1Lead,
            l.campusTeacher1Accent,
            l.campusTeacher1Body,
            '02_teacher_workspace',
          ),
          (
            l.campusTeacher2Lead,
            l.campusTeacher2Accent,
            l.campusTeacher2Body,
            '03_school_analytics',
          ),
          (
            l.campusTeacher3Lead,
            l.campusTeacher3Accent,
            l.campusTeacher3Body,
            '06_assessments_achievement',
          ),
        ],
        _ => [
          (
            l.campusParent1Lead,
            l.campusParent1Accent,
            l.campusParent1Body,
            '04_parent_student',
          ),
          (
            l.campusParent2Lead,
            l.campusParent2Accent,
            l.campusParent2Body,
            '06_assessments_achievement',
          ),
          (
            l.campusParent3Lead,
            l.campusParent3Accent,
            l.campusParent3Body,
            '03_school_analytics',
          ),
        ],
      };

  @override
  Widget build(BuildContext context) {
    final l = AppLocalizations.of(context);
    final brand = CampusBrand.of(widget.flavor);
    final slides = _slides(l);
    final top = MediaQuery.paddingOf(context).top;
    return AnnotatedRegion<SystemUiOverlayStyle>(
      value: SystemUiOverlayStyle.dark.copyWith(
        statusBarColor: Colors.transparent,
        systemNavigationBarColor: Colors.transparent,
        systemNavigationBarContrastEnforced: false,
      ),
      child: Scaffold(
        key: const Key('campus-welcome'),
        backgroundColor: Colors.white,
        body: Stack(
          children: [
            PageView(
              controller: _pages,
              onPageChanged: (p) => setState(() => _page = p),
              children: [
                for (var i = 0; i < slides.length; i++)
                  _Slide(
                    brand: brand,
                    lead: slides[i].$1,
                    accent: slides[i].$2,
                    body: slides[i].$3,
                    art: slides[i].$4,
                    index: i,
                    count: slides.length,
                    onSkip: () => _go(slides.length),
                    onNext: () => _go(i + 1),
                  ),
                _Ready(
                  brand: brand,
                  onStart: () => ref.read(onboardedProvider.notifier).done(),
                ),
              ],
            ),
            if (_page < slides.length)
              Positioned(
                top: top + 12,
                left: 20,
                child: CampusLogo(brand: brand, size: 36),
              ),
          ],
        ),
      ),
    );
  }
}

class _TwoTone extends StatelessWidget {
  const _TwoTone({
    required this.lead,
    required this.accent,
    required this.brand,
  });

  final String lead;
  final String accent;
  final CampusBrand brand;

  @override
  Widget build(BuildContext context) {
    const style = TextStyle(
      fontSize: 26,
      fontWeight: FontWeight.w800,
      height: 1.2,
    );
    return Text.rich(
      TextSpan(
        children: [
          TextSpan(
            text: '$lead\n',
            style: style.copyWith(color: CampusBrand.navy),
          ),
          TextSpan(
            text: accent,
            style: style.copyWith(color: brand.to),
          ),
        ],
      ),
      textAlign: TextAlign.center,
    );
  }
}

class _Slide extends StatelessWidget {
  const _Slide({
    required this.brand,
    required this.lead,
    required this.accent,
    required this.body,
    required this.art,
    required this.index,
    required this.count,
    required this.onSkip,
    required this.onNext,
  });

  final CampusBrand brand;
  final String lead;
  final String accent;
  final String body;
  final String art;
  final int index;
  final int count;
  final VoidCallback onSkip;
  final VoidCallback onNext;

  @override
  Widget build(BuildContext context) {
    final l = AppLocalizations.of(context);
    final media = MediaQuery.of(context);
    return Padding(
      padding: EdgeInsets.fromLTRB(
        24,
        media.padding.top + 64,
        24,
        media.viewPadding.bottom + 16,
      ),
      child: Column(
        children: [
          Expanded(
            child: Center(
              child: ConstrainedBox(
                constraints: const BoxConstraints(
                  maxWidth: 340,
                  maxHeight: 340,
                ),
                child: Image.asset(
                  'assets/illustrations/$art.png',
                  fit: BoxFit.contain,
                  excludeFromSemantics: true,
                ),
              ),
            ),
          ),
          const SizedBox(height: 20),
          _TwoTone(lead: lead, accent: accent, brand: brand),
          const SizedBox(height: 12),
          Text(
            body,
            textAlign: TextAlign.center,
            style: const TextStyle(
              fontSize: 14,
              height: 1.5,
              color: Color(0xFF475569),
            ),
          ),
          const SizedBox(height: 24),
          ExcludeSemantics(
            child: Row(
              mainAxisAlignment: MainAxisAlignment.center,
              children: [
                for (var i = 0; i < count; i++)
                  AnimatedContainer(
                    duration: const Duration(milliseconds: 240),
                    margin: const EdgeInsets.symmetric(horizontal: 3),
                    width: i == index ? 24 : 8,
                    height: 8,
                    decoration: BoxDecoration(
                      color: i == index ? brand.to : const Color(0xFFE2E8F0),
                      borderRadius: BorderRadius.circular(4),
                    ),
                  ),
              ],
            ),
          ),
          const SizedBox(height: 24),
          Row(
            mainAxisAlignment: MainAxisAlignment.spaceBetween,
            children: [
              Flexible(
                child: TextButton(
                  key: Key('welcome-skip-$index'),
                  onPressed: onSkip,
                  child: Text(
                    l.onbSkip,
                    style: const TextStyle(
                      fontSize: 15,
                      fontWeight: FontWeight.w600,
                      color: Color(0xFF475569),
                    ),
                  ),
                ),
              ),
              Flexible(
                child: _GradientButton(
                  key: Key('welcome-next-$index'),
                  brand: brand,
                  label: l.onbNext,
                  icon: Icons.arrow_forward_rounded,
                  onTap: onNext,
                ),
              ),
            ],
          ),
        ],
      ),
    );
  }
}

class _Ready extends StatelessWidget {
  const _Ready({required this.brand, required this.onStart});

  final CampusBrand brand;
  final VoidCallback onStart;

  @override
  Widget build(BuildContext context) {
    final l = AppLocalizations.of(context);
    final media = MediaQuery.of(context);
    return Stack(
      children: [
        Positioned(
          left: 0,
          right: 0,
          bottom: 0,
          height: 120 + media.viewPadding.bottom,
          child: CustomPaint(painter: CampusWave(brand: brand)),
        ),
        SingleChildScrollView(
          padding: EdgeInsets.fromLTRB(
            28,
            media.padding.top + 72,
            28,
            media.viewPadding.bottom + 140,
          ),
          child: Column(
            crossAxisAlignment: CrossAxisAlignment.stretch,
            children: [
              Center(
                child: ClipRRect(
                  borderRadius: BorderRadius.circular(26),
                  child: Image.asset(brand.icon, width: 104, height: 104),
                ),
              ),
              const SizedBox(height: 16),
              Center(child: CampusLogoText(brand: brand)),
              const SizedBox(height: 40),
              _TwoTone(
                lead: l.campusReadyLead,
                accent: l.campusReadyAccent,
                brand: brand,
              ),
              const SizedBox(height: 12),
              Text(
                l.campusReadyBody,
                textAlign: TextAlign.center,
                style: const TextStyle(
                  fontSize: 14,
                  height: 1.5,
                  color: Color(0xFF475569),
                ),
              ),
              const SizedBox(height: 36),
              _GradientButton(
                key: const Key('welcome-start'),
                brand: brand,
                label: l.onbSignIn,
                icon: Icons.login_rounded,
                onTap: onStart,
                expand: true,
              ),
            ],
          ),
        ),
      ],
    );
  }
}

/// The Realtime Schools logo over its line and the app's name, centred
/// (S4-MOB-49).
class CampusLogoText extends StatelessWidget {
  const CampusLogoText({super.key, required this.brand});

  final CampusBrand brand;

  @override
  Widget build(BuildContext context) {
    return Column(
      children: [
        Image.asset(
          CampusBrand.logo,
          height: 120,
          semanticLabel: 'Realtime Schools',
        ),
        const SizedBox(height: 8),
        const Text(
          CampusBrand.tagline,
          style: TextStyle(
            color: CampusBrand.brandNavy,
            fontSize: 13,
            fontWeight: FontWeight.w800,
            letterSpacing: 3.5,
          ),
        ),
        const SizedBox(height: 6),
        Text(
          brand.name.toUpperCase(),
          style: TextStyle(
            color: brand.to,
            fontSize: 14,
            fontWeight: FontWeight.w800,
            letterSpacing: 3.5,
          ),
        ),
      ],
    );
  }
}

class _GradientButton extends StatelessWidget {
  const _GradientButton({
    super.key,
    required this.brand,
    required this.label,
    required this.icon,
    required this.onTap,
    this.expand = false,
  });

  final CampusBrand brand;
  final String label;
  final IconData icon;
  final VoidCallback onTap;
  final bool expand;

  @override
  Widget build(BuildContext context) {
    return Semantics(
      button: true,
      label: label,
      excludeSemantics: true,
      child: DecoratedBox(
        decoration: BoxDecoration(
          gradient: brand.gradient,
          borderRadius: BorderRadius.circular(28),
          boxShadow: [
            BoxShadow(
              color: brand.to.withValues(alpha: 0.35),
              blurRadius: 16,
              offset: const Offset(0, 6),
            ),
          ],
        ),
        child: Material(
          type: MaterialType.transparency,
          borderRadius: BorderRadius.circular(28),
          clipBehavior: Clip.antiAlias,
          child: InkWell(
            borderRadius: BorderRadius.circular(28),
            onTap: onTap,
            child: ConstrainedBox(
              constraints: const BoxConstraints(minHeight: 52),
              child: Padding(
                padding: const EdgeInsets.symmetric(
                  horizontal: 26,
                  vertical: 12,
                ),
                child: Row(
                  mainAxisSize: expand ? MainAxisSize.max : MainAxisSize.min,
                  mainAxisAlignment: MainAxisAlignment.center,
                  children: [
                    Flexible(
                      child: Text(
                        label,
                        textAlign: TextAlign.center,
                        style: const TextStyle(
                          color: Colors.white,
                          fontSize: 16,
                          fontWeight: FontWeight.w700,
                        ),
                      ),
                    ),
                    const SizedBox(width: 8),
                    Icon(icon, color: Colors.white, size: 20),
                  ],
                ),
              ),
            ),
          ),
        ),
      ),
    );
  }
}
