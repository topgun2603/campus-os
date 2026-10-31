import 'package:flutter/material.dart';
import 'package:flutter/services.dart';
import 'package:go_router/go_router.dart';

import 'package:ai_school_mobile_core/flavor.dart';
import 'package:ai_school_mobile_core/l10n/app_localizations.dart';
import 'package:ai_school_mobile_core/theme/ais_tokens.dart';
import 'package:ai_school_mobile_core/theme/learn_style.dart';
import 'package:ai_school_mobile_core/ui/kit.dart';
import 'language_menu.dart';
import 'package:ai_school_mobile_core/learn_app/learn_kit.dart';
import 'package:ai_school_mobile_core/learn_app/learn_motion.dart';

/// The learning app's first screen (S3-MOB-20): a green gradient, a drawn
/// scene that floats for a few breaths, a rounded sheet that rises into place
/// with one headline and one yellow button that swells twice to say "here".
/// Nothing is asked here; the next screen asks.
///
/// The arrival is one timeline: the scene grows in, the sheet rises after
/// it, the button pulses once both are still. Under reduced motion all of it
/// is simply there.
class WelcomeScreen extends StatefulWidget {
  const WelcomeScreen({super.key});

  /// The arrival, scene and sheet; the button's pulse starts after it.
  static const Duration arrival = Duration(milliseconds: 900);

  @override
  State<WelcomeScreen> createState() => _WelcomeScreenState();
}

class _WelcomeScreenState extends State<WelcomeScreen>
    with SingleTickerProviderStateMixin, LearnOneShot<WelcomeScreen> {
  @override
  Duration get oneShotDuration => WelcomeScreen.arrival;

  @override
  Widget build(BuildContext context) {
    final l = AppLocalizations.of(context);
    final t = context.tokens;
    final look = LearnStyle.of(context).look;
    final top = MediaQuery.paddingOf(context).top;
    final short = MediaQuery.sizeOf(context).height < 640;
    return AnnotatedRegion<SystemUiOverlayStyle>(
      value: SystemUiOverlayStyle.light,
      child: Scaffold(
        key: const Key('welcome'),
        body: DecoratedBox(
          decoration: learnHero(context),
          child: HeroRings(
            // Fills the screen, and scrolls only when large text makes the
            // sheet taller than the phone.
            child: CustomScrollView(
              slivers: [
                SliverFillRemaining(
                  hasScrollBody: false,
                  child: Column(
                    children: [
                      Padding(
                        padding: EdgeInsets.fromLTRB(
                          AisMobileLayout.gutter,
                          top + AisSpace.base,
                          AisSpace.base,
                          0,
                        ),
                        // The language menu is as wide as its words; past
                        // what it leaves, the name goes under the mark.
                        child: LearnFlexRow(
                          // The screen's width less the padding: the sliver
                          // above measures this, which a LayoutBuilder
                          // cannot be asked.
                          width:
                              MediaQuery.sizeOf(context).width -
                              AisMobileLayout.gutter -
                              AisSpace.base,
                          reserve:
                              40 +
                              AisSpace.base -
                              2 +
                              LanguageMenu.width(context),
                          gap: AisSpace.base - 2,
                          trailingGap: 0,
                          minEms: 5,
                          leading: Container(
                            width: 40,
                            height: 40,
                            decoration: BoxDecoration(
                              color: look.cta,
                              borderRadius: BorderRadius.circular(14),
                            ),
                            child: Icon(
                              Icons.eco_rounded,
                              color: look.onCta,
                              size: 24,
                            ),
                          ),
                          body: Text(
                            Flavor.learn.title,
                            style: context
                                .scripted(AisMobileType.headline)
                                .copyWith(
                                  color: look.onHero,
                                  fontWeight: FontWeight.w800,
                                ),
                          ),
                          trailing: const LanguageMenu(onInk: true),
                        ),
                      ),
                      Expanded(
                        child: Center(
                          child: GrowIn(
                            animation: motion,
                            interval: const Interval(0, 0.65),
                            child: LearnScene(size: short ? 170 : 250),
                          ),
                        ),
                      ),
                      RiseIn(
                        animation: motion,
                        interval: const Interval(0.25, 1),
                        distance: 80,
                        child: _Sheet(
                          title: l.welcomeTitle,
                          body: l.welcomeBody,
                          button: Pulse(
                            delay: WelcomeScreen.arrival,
                            child: AisButton(
                              key: const Key('welcome-start'),
                              label: l.welcomeStart,
                              size: AisButtonSize.large,
                              trailingIcon: Icons.arrow_forward_rounded,
                              expand: true,
                              onPressed: () => context.go('/sign-in'),
                            ),
                          ),
                          // The way back in, for a phone that was reset or a
                          // parent on a new phone (S4-MOB-11).
                          secondary: TextButton(
                            key: const Key('welcome-sign-in'),
                            onPressed: () => context.go('/sign-in?returning=1'),
                            child: Text(
                              l.welcomeHaveAccount,
                              style: AisMobileType.body.copyWith(
                                color: t.colorAccentIndigo,
                                fontWeight: FontWeight.w700,
                              ),
                            ),
                          ),
                          surface: t.colorSurfaceCard,
                        ),
                      ),
                    ],
                  ),
                ),
              ],
            ),
          ),
        ),
      ),
    );
  }
}

class _Sheet extends StatelessWidget {
  const _Sheet({
    required this.title,
    required this.body,
    required this.button,
    required this.secondary,
    required this.surface,
  });

  final String title;
  final String body;
  final Widget button;
  final Widget secondary;
  final Color surface;

  @override
  Widget build(BuildContext context) {
    final t = context.tokens;
    final shape = LearnStyle.of(context).shape;
    return Container(
      width: double.infinity,
      padding: EdgeInsets.fromLTRB(
        AisMobileLayout.gutter + 4,
        AisSpace.base,
        AisMobileLayout.gutter + 4,
        MediaQuery.paddingOf(context).bottom + AisSpace.section,
      ),
      decoration: BoxDecoration(
        color: surface,
        borderRadius: BorderRadius.vertical(top: Radius.circular(shape.sheet)),
      ),
      child: Column(
        mainAxisSize: MainAxisSize.min,
        crossAxisAlignment: CrossAxisAlignment.stretch,
        children: [
          Center(
            child: Container(
              width: 40,
              height: 5,
              decoration: BoxDecoration(
                color: t.colorBorderHairline,
                borderRadius: BorderRadius.circular(3),
              ),
            ),
          ),
          const SizedBox(height: AisSpace.loose),
          // The three languages, each in its own script: the first thing a
          // parent in Madurai or Patna checks.
          Center(
            child: LearnTag(
              icon: Icons.translate_rounded,
              tone: LearnTagTone.highlight,
              label: [for (final (_, name) in learnLanguages) name].join(' · '),
            ),
          ),
          const SizedBox(height: AisSpace.base + 4),
          Semantics(
            header: true,
            child: Text(
              title,
              textAlign: TextAlign.center,
              // Tamil words are long: at the display size the headline's
              // first word would not fit a line, and would break inside it.
              style: context
                  .scripted(
                    Localizations.localeOf(context).languageCode == 'ta'
                        ? AisMobileType.headline
                        : AisMobileType.display,
                  )
                  .copyWith(
                    color: t.colorTextPrimary,
                    fontWeight: FontWeight.w800,
                  ),
            ),
          ),
          const SizedBox(height: AisSpace.base),
          Text(
            body,
            textAlign: TextAlign.center,
            style: AisMobileType.body.copyWith(color: t.colorTextMuted),
          ),
          const SizedBox(height: AisSpace.loose + 8),
          button,
          const SizedBox(height: AisSpace.tight),
          Center(child: secondary),
        ],
      ),
    );
  }
}
