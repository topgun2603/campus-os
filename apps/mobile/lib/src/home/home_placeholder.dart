import 'package:flutter/material.dart';

import '../theme/ais_tokens.dart';

/// The shape every flavor's home shares until its real screen arrives.
///
/// Structure only. The screens themselves are S3-MOB-06 (parent), S3-MOB-07
/// (student) and S3-MOB-08 (teacher); this says which one is coming so a
/// build handed to somebody does not look finished when it is not.
class HomePlaceholder extends StatelessWidget {
  const HomePlaceholder({
    super.key,
    required this.title,
    required this.section,
    required this.arrivesIn,
  });

  final String title;

  /// The section label above the title, e.g. "PARENT".
  final String section;

  /// The backlog item that builds the real screen.
  final String arrivesIn;

  @override
  Widget build(BuildContext context) {
    final t = AisTokens.of(context);
    final text = Theme.of(context).textTheme;

    return Scaffold(
      appBar: AppBar(title: Text(title)),
      body: SafeArea(
        child: Padding(
          padding: const EdgeInsets.all(AisSpace.loose),
          child: Card(
            child: Padding(
              padding: const EdgeInsets.all(AisSpace.loose),
              child: Column(
                mainAxisSize: MainAxisSize.min,
                crossAxisAlignment: CrossAxisAlignment.start,
                children: [
                  Text(
                    section.toUpperCase(),
                    style: text.labelSmall?.copyWith(color: t.colorTextFaint),
                  ),
                  const SizedBox(height: AisSpace.tight),
                  Text(title, style: text.titleMedium),
                  const SizedBox(height: AisSpace.tight),
                  Text(
                    'The home screen arrives in $arrivesIn.',
                    style: text.bodyMedium?.copyWith(color: t.colorTextMuted),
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
