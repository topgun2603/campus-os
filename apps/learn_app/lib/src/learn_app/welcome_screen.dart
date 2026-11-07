import 'package:flutter/material.dart';
import 'package:flutter/services.dart';
import 'package:go_router/go_router.dart';

import 'package:campus_os_mobile_core/l10n/app_localizations.dart';
import 'package:campus_os_mobile_core/theme/cos_tokens.dart';
import 'package:campus_os_mobile_core/theme/learn_style.dart';
import 'package:campus_os_mobile_core/ui/kit.dart';
import 'language_menu.dart';
import '../white_label.dart';

/// The learning app's onboarding (S3-MOB-20; redrawn in S4-MOB-22 to the
/// owner's docs/design/learn-app-design-system.png): three slides on white,
/// each a drawing, a two-tone headline and a line under it, with Skip and a
/// yellow Next; then "Ready to start learning?" with the way in for a new
/// parent and for one who already has an account.
///
/// The slides say only what the app does: lessons, notes, quizzes, doubts
/// and progress. Nothing is asked here; the next screen asks.
class WelcomeScreen extends StatefulWidget {
  const WelcomeScreen({super.key});

  /// Kept for callers that wait on the first screen's arrival.
  static const Duration arrival = Duration(milliseconds: 900);

  @override
  State<WelcomeScreen> createState() => _WelcomeScreenState();
}

class _WelcomeScreenState extends State<WelcomeScreen> {
  final _pages = PageController();
  int _page = 0;

  static const int _slides = 3;

  @override
  void dispose() {
    _pages.dispose();
    super.dispose();
  }

  void _go(int page) {
    if (context.reduceMotion) {
      _pages.jumpToPage(page);
    } else {
      _pages.animateToPage(
        page,
        duration: CosMotion.slow,
        curve: CosMotion.ease,
      );
    }
  }

  @override
  Widget build(BuildContext context) {
    final l = AppLocalizations.of(context);
    final t = context.tokens;
    final top = MediaQuery.paddingOf(context).top;
    final slides = [
      (l.onb1Lead, l.onb1Accent, l.onb1Body, _Art.anywhere),
      (l.onb2Lead, l.onb2Accent, l.onb2Body, _Art.tools),
      (l.onb3Lead, l.onb3Accent, l.onb3Body, _Art.progress),
    ];
    return AnnotatedRegion<SystemUiOverlayStyle>(
      value: learnSystemBars(),
      child: Scaffold(
        key: const Key('welcome'),
        backgroundColor: t.colorSurfaceCard,
        body: Stack(
          children: [
            PageView(
              key: const Key('onboarding'),
              controller: _pages,
              onPageChanged: (p) => setState(() => _page = p),
              children: [
                for (var i = 0; i < slides.length; i++)
                  _Slide(
                    lead: slides[i].$1,
                    accent: slides[i].$2,
                    body: slides[i].$3,
                    art: slides[i].$4,
                    index: i,
                    count: _slides,
                    onSkip: () => _go(_slides),
                    onNext: () => _go(i + 1),
                  ),
                const _Ready(),
              ],
            ),
            Positioned(
              top: top + CosSpace.tight,
              right: CosSpace.base,
              child: const LanguageMenu(),
            ),
            if (_page < _slides)
              Positioned(
                top: top + CosSpace.tight,
                left: CosSpace.base,
                child: _Mark(size: 36),
              ),
          ],
        ),
      ),
    );
  }
}

/// The app's mark: its own icon, or for a white-label build its colours'
/// tile.
class _Mark extends StatelessWidget {
  const _Mark({required this.size});

  final double size;

  @override
  Widget build(BuildContext context) {
    final look = LearnStyle.of(context).look;
    if (AppIdentity.current.mark case final mark?) {
      return Image.asset(mark, width: size, height: size);
    }
    return Container(
      width: size,
      height: size,
      decoration: BoxDecoration(
        color: look.cta,
        borderRadius: BorderRadius.circular(size * 0.3),
      ),
      child: Icon(Icons.eco_rounded, color: look.onCta, size: size * 0.6),
    );
  }
}

/// A headline in two tones: the lead in ink, the accent in forest green.
class _TwoTone extends StatelessWidget {
  const _TwoTone({required this.lead, required this.accent});

  final String lead;
  final String accent;

  @override
  Widget build(BuildContext context) {
    final t = context.tokens;
    final style = context
        .scripted(CosMobileType.headline)
        .copyWith(fontWeight: FontWeight.w800, height: 1.2);
    return Semantics(
      header: true,
      child: Text.rich(
        TextSpan(
          children: [
            TextSpan(
              text: '$lead\n',
              style: style.copyWith(color: t.colorTextPrimary),
            ),
            TextSpan(
              text: accent,
              style: style.copyWith(color: t.colorAccentIndigo),
            ),
          ],
        ),
        textAlign: TextAlign.center,
      ),
    );
  }
}

class _Slide extends StatelessWidget {
  const _Slide({
    required this.lead,
    required this.accent,
    required this.body,
    required this.art,
    required this.index,
    required this.count,
    required this.onSkip,
    required this.onNext,
  });

  final String lead;
  final String accent;
  final String body;
  final _Art art;
  final int index;
  final int count;
  final VoidCallback onSkip;
  final VoidCallback onNext;

  @override
  Widget build(BuildContext context) {
    final l = AppLocalizations.of(context);
    final t = context.tokens;
    final media = MediaQuery.of(context);
    return Padding(
      padding: EdgeInsets.fromLTRB(
        CosMobileLayout.gutter,
        media.padding.top + 56,
        CosMobileLayout.gutter,
        learnBottomInset(context) + CosSpace.base,
      ),
      child: Column(
        children: [
          Expanded(
            child: Center(child: _Drawing(art: art)),
          ),
          const SizedBox(height: CosSpace.loose),
          _TwoTone(lead: lead, accent: accent),
          const SizedBox(height: CosSpace.base - 4),
          Text(
            body,
            textAlign: TextAlign.center,
            style: CosMobileType.body.copyWith(
              color: t.colorTextSecondary,
              height: 1.5,
            ),
          ),
          const SizedBox(height: CosSpace.loose),
          _Pager(index: index, count: count),
          const SizedBox(height: CosSpace.loose),
          // Skip and Next share the row: at large text in Tamil neither
          // pushes the other off the phone.
          Row(
            mainAxisAlignment: MainAxisAlignment.spaceBetween,
            children: [
              Flexible(
                child: TextButton(
                  key: Key('onboarding-skip-$index'),
                  onPressed: onSkip,
                  child: Text(
                    l.onbSkip,
                    textAlign: TextAlign.center,
                    style: CosMobileType.body.copyWith(
                      color: t.colorTextSecondary,
                      fontWeight: FontWeight.w600,
                    ),
                  ),
                ),
              ),
              const SizedBox(width: CosSpace.base),
              Flexible(
                child: CosButton(
                  key: Key('onboarding-next-$index'),
                  label: l.onbNext,
                  trailingIcon: Icons.arrow_forward_rounded,
                  onPressed: onNext,
                ),
              ),
            ],
          ),
        ],
      ),
    );
  }
}

/// Where the slides are: the current one a longer green bar.
class _Pager extends StatelessWidget {
  const _Pager({required this.index, required this.count});

  final int index;
  final int count;

  @override
  Widget build(BuildContext context) {
    final t = context.tokens;
    return ExcludeSemantics(
      child: Row(
        mainAxisAlignment: MainAxisAlignment.center,
        children: [
          for (var i = 0; i < count; i++)
            AnimatedContainer(
              duration: context.reduceMotion ? Duration.zero : CosMotion.slow,
              margin: const EdgeInsets.symmetric(horizontal: 3),
              width: i == index ? 24 : 8,
              height: 8,
              decoration: BoxDecoration(
                color: i == index ? t.colorAccentIndigo : t.colorBorderStrong,
                borderRadius: BorderRadius.circular(4),
              ),
            ),
        ],
      ),
    );
  }
}

enum _Art { anywhere, tools, progress }

/// A slide's picture: the owner's illustrations (docs/design/illustrations),
/// on the white page they were drawn for, as large as the slide allows.
class _Drawing extends StatelessWidget {
  const _Drawing({required this.art});

  final _Art art;

  @override
  Widget build(BuildContext context) => ExcludeSemantics(
    child: ConstrainedBox(
      constraints: const BoxConstraints(maxWidth: 340, maxHeight: 340),
      child: Image.asset(switch (art) {
        _Art.anywhere => 'assets/illustrations/01_student_learning.png',
        _Art.tools => 'assets/illustrations/05_video_lesson.png',
        _Art.progress => 'assets/illustrations/04_parent_student.png',
      }, fit: BoxFit.contain),
    ),
  );
}

/// "Ready to start learning?": the mark and the name, the two ways in, and
/// a green-and-yellow swell along the foot.
class _Ready extends StatelessWidget {
  const _Ready();

  @override
  Widget build(BuildContext context) {
    final l = AppLocalizations.of(context);
    final t = context.tokens;
    final media = MediaQuery.of(context);
    return Stack(
      children: [
        Positioned(
          left: 0,
          right: 0,
          bottom: 0,
          height: 120 + learnBottomInset(context),
          child: const CustomPaint(painter: _Swell()),
        ),
        SingleChildScrollView(
          padding: EdgeInsets.fromLTRB(
            CosMobileLayout.gutter + 4,
            media.padding.top + 72,
            CosMobileLayout.gutter + 4,
            learnBottomInset(context) + 140,
          ),
          child: Column(
            crossAxisAlignment: CrossAxisAlignment.stretch,
            children: [
              const Center(child: _Mark(size: 96)),
              const SizedBox(height: CosSpace.base - 4),
              Text(
                AppIdentity.current.title.toUpperCase(),
                textAlign: TextAlign.center,
                style: context
                    .scripted(CosMobileType.display)
                    .copyWith(
                      color: t.colorAccentIndigo,
                      fontWeight: FontWeight.w800,
                      letterSpacing: 2,
                    ),
              ),
              const SizedBox(height: CosSpace.section),
              _TwoTone(lead: l.onbReadyLead, accent: l.onbReadyAccent),
              const SizedBox(height: CosSpace.base - 4),
              Text(
                l.onbReadyBody,
                textAlign: TextAlign.center,
                style: CosMobileType.body.copyWith(
                  color: t.colorTextSecondary,
                  height: 1.5,
                ),
              ),
              const SizedBox(height: CosSpace.section),
              CosButton(
                key: const Key('welcome-start'),
                label: l.welcomeStart,
                size: CosButtonSize.large,
                trailingIcon: Icons.arrow_forward_rounded,
                expand: true,
                onPressed: () => context.go('/sign-in'),
              ),
              const SizedBox(height: CosSpace.base - 4),
              // The way back in, for a phone that was reset or a parent on a
              // new phone (S4-MOB-11).
              OutlinedButton.icon(
                key: const Key('welcome-sign-in'),
                onPressed: () => context.go('/sign-in?returning=1'),
                icon: const Icon(Icons.person_outline_rounded),
                label: Text(l.onbSignIn),
                style: OutlinedButton.styleFrom(
                  minimumSize: const Size.fromHeight(48),
                  foregroundColor: t.colorAccentIndigo,
                  side: BorderSide(color: t.colorAccentIndigo, width: 1.5),
                  shape: const StadiumBorder(),
                  textStyle: CosMobileType.body.copyWith(
                    fontWeight: FontWeight.w700,
                  ),
                ),
              ),
            ],
          ),
        ),
      ],
    );
  }
}

/// The foot's swell: a yellow wave under a green one.
class _Swell extends CustomPainter {
  const _Swell();

  @override
  void paint(Canvas canvas, Size size) {
    final w = size.width;
    final h = size.height;
    final yellow = Path()
      ..moveTo(0, h * 0.35)
      ..quadraticBezierTo(w * 0.35, h * 0.05, w, h * 0.3)
      ..lineTo(w, h)
      ..lineTo(0, h)
      ..close();
    canvas.drawPath(yellow, Paint()..color = const Color(0xFFFFC107));
    final green = Path()
      ..moveTo(0, h * 0.55)
      ..quadraticBezierTo(w * 0.55, h * 0.2, w, h * 0.5)
      ..lineTo(w, h)
      ..lineTo(0, h)
      ..close();
    canvas.drawPath(
      green,
      Paint()
        ..shader = const LinearGradient(
          colors: [Color(0xFF005B2A), Color(0xFF00A651)],
        ).createShader(Offset.zero & size),
    );
  }

  @override
  bool shouldRepaint(_Swell old) => false;
}
