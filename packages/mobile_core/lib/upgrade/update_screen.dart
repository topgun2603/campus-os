import 'package:flutter/material.dart';
import 'package:flutter_riverpod/flutter_riverpod.dart';

import '../theme/cos_tokens.dart';
import 'upgrade_gate.dart';

/// Shown in place of every screen once the API has said this build is too old.
///
/// Not dismissable, and there is no "later": the API refuses this build on
/// every route, so behind this screen there is nothing that works. The one
/// action is the store.
class UpdateScreen extends ConsumerWidget {
  const UpdateScreen({super.key, required this.required});

  final UpgradeRequired required;

  @override
  Widget build(BuildContext context, WidgetRef ref) {
    final t = CosTokens.of(context);
    final text = Theme.of(context).textTheme;

    return PopScope(
      canPop: false,
      child: Scaffold(
        body: SafeArea(
          child: Padding(
            padding: const EdgeInsets.all(CosSpace.loose),
            child: Column(
              mainAxisAlignment: MainAxisAlignment.center,
              crossAxisAlignment: CrossAxisAlignment.stretch,
              children: [
                Icon(
                  Icons.system_update_outlined,
                  size: CosSpace.section * 1.5,
                  color: t.colorAccentIndigo,
                ),
                const SizedBox(height: CosSpace.loose),
                Text(
                  'Update required',
                  textAlign: TextAlign.center,
                  style: text.titleLarge,
                ),
                const SizedBox(height: CosSpace.tight),
                Text(
                  'This version of the app is no longer supported. Update it '
                  'from the Play Store to carry on.',
                  textAlign: TextAlign.center,
                  style: text.bodyMedium?.copyWith(color: t.colorTextMuted),
                ),
                const SizedBox(height: CosSpace.tight),
                Text(
                  'Build ${required.build} · needs ${required.minimumBuild} or later',
                  textAlign: TextAlign.center,
                  style: text.labelSmall?.copyWith(color: t.colorTextFaint),
                ),
                const SizedBox(height: CosSpace.section),
                SizedBox(
                  height: CosLayout.touchTarget,
                  child: FilledButton(
                    key: const Key('update-now'),
                    onPressed: () =>
                        ref.read(storeLauncherProvider)(required.storeUrl),
                    child: const Text('Update now'),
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
