import 'package:flutter/material.dart';

import 'package:campus_os_mobile_core/flavor.dart';
import 'package:campus_os_mobile_core/theme/cos_tokens.dart';
import 'package:campus_os_mobile_core/theme/theme.dart';
import 'package:campus_os_mobile_core/ui/kit.dart';
import 'gallery_samples.dart';
import 'gallery_sections.dart';

/// Every component of the kit in every state (S3-MOB-15), with the switches
/// that matter: light or dark, English or Hindi, which flavour's accent, how
/// large the text, and whether the phone asked for less motion.
///
/// Debug builds only: the route does not exist in a release build
/// (lib/src/router.dart). Open it with `--dart-define=COS_GALLERY=true`, or
/// from the account menu on any home.
class GalleryScreen extends StatefulWidget {
  const GalleryScreen({super.key, required this.flavor});

  final Flavor flavor;

  @override
  State<GalleryScreen> createState() => _GalleryScreenState();
}

class _GalleryScreenState extends State<GalleryScreen> {
  late Flavor _flavor = widget.flavor;
  Brightness? _brightness;
  String? _language;
  double _scale = 1;
  bool _still = false;
  String? _only;

  @override
  Widget build(BuildContext context) {
    final outer = MediaQuery.of(context);
    final brightness = _brightness ?? outer.platformBrightness;
    final language = _language ?? Localizations.localeOf(context).languageCode;
    final samples = GallerySamples.of(language);
    final sections = _only == null
        ? gallerySections
        : gallerySections.where((s) => s.id == _only).toList();

    return Theme(
      data: cosTheme(brightness, accent: _flavor.accent),
      child: Localizations.override(
        context: context,
        locale: Locale(language),
        child: MediaQuery(
          data: outer.copyWith(
            textScaler: TextScaler.linear(_scale),
            disableAnimations: _still || outer.disableAnimations,
          ),
          child: Builder(
            builder: (context) => Scaffold(
              appBar: CosAppBar(
                title: 'Design kit',
                subtitle: '${_flavor.name} · ${brightness.name} · $language',
              ),
              body: Column(
                children: [
                  // The look switches stay on screen while the sections
                  // scroll under them, so any section can be flipped to
                  // dark or Hindi where it is.
                  DecoratedBox(
                    decoration: BoxDecoration(
                      border: Border(
                        bottom: BorderSide(
                          color: context.tokens.colorBorderHairline,
                        ),
                      ),
                    ),
                    child: _looks(context, brightness, language),
                  ),
                  Expanded(child: _sections(context, sections, samples)),
                ],
              ),
            ),
          ),
        ),
      ),
    );
  }

  Widget _sections(
    BuildContext context,
    List<GallerySection> sections,
    GallerySamples samples,
  ) => ListView(
    // Edge to edge: the last section clears the system's
    // navigation bar.
    padding: EdgeInsets.only(bottom: MediaQuery.paddingOf(context).bottom),
    children: [
      _picker(),
      for (final section in sections)
        Center(
          child: ConstrainedBox(
            constraints: const BoxConstraints(
              maxWidth: CosMobileLayout.contentMax,
            ),
            child: KeyedSubtree(
              key: ValueKey('gallery-${section.id}'),
              child: section.builder(context, samples),
            ),
          ),
        ),
      const SizedBox(height: CosSpace.section),
    ],
  );

  static Widget _group(List<Widget> chips) => SingleChildScrollView(
    scrollDirection: Axis.horizontal,
    padding: const EdgeInsets.symmetric(horizontal: CosMobileLayout.gutter),
    child: Row(
      children: [
        for (final chip in chips) ...[
          chip,
          const SizedBox(width: CosSpace.tight),
        ],
      ],
    ),
  );

  Widget _picker() => _group([
    CosChoiceChip(
      label: 'all',
      selected: _only == null,
      onTap: () => setState(() => _only = null),
    ),
    for (final section in gallerySections)
      CosChoiceChip(
        label: section.title,
        selected: _only == section.id,
        onTap: () => setState(() => _only = section.id),
      ),
  ]);

  Widget _looks(BuildContext context, Brightness brightness, String lang) {
    final group = _group;
    return Padding(
      padding: const EdgeInsets.only(top: 2, bottom: 2),
      child: CosStack(
        gap: 0,
        children: [
          group([
            for (final f in Flavor.values)
              CosChoiceChip(
                label: f.name,
                selected: _flavor == f,
                onTap: () => setState(() => _flavor = f),
              ),
            CosChoiceChip(
              label: 'light',
              selected: brightness == Brightness.light,
              onTap: () => setState(() => _brightness = Brightness.light),
            ),
            CosChoiceChip(
              label: 'dark',
              selected: brightness == Brightness.dark,
              onTap: () => setState(() => _brightness = Brightness.dark),
            ),
          ]),
          group([
            CosChoiceChip(
              label: 'English',
              selected: lang == 'en',
              onTap: () => setState(() => _language = 'en'),
            ),
            CosChoiceChip(
              label: 'हिन्दी',
              selected: lang == 'hi',
              onTap: () => setState(() => _language = 'hi'),
            ),
            for (final scale in const [1.0, 1.3, 2.0])
              CosChoiceChip(
                label: '${scale}x',
                selected: _scale == scale,
                onTap: () => setState(() => _scale = scale),
              ),
            CosChoiceChip(
              label: 'still',
              selected: _still,
              onTap: () => setState(() => _still = !_still),
            ),
          ]),
        ],
      ),
    );
  }
}
