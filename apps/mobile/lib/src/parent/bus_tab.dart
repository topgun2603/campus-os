import 'package:flutter/material.dart';
import 'package:flutter_riverpod/flutter_riverpod.dart';

import 'package:ai_school_mobile_core/l10n/app_localizations.dart';
import 'package:ai_school_mobile_core/theme/ais_tokens.dart';
import 'package:ai_school_mobile_core/ui/kit.dart';
import 'parent_parts.dart';

/// The Bus tab, before there is a bus to show.
///
/// Live tracking needs the transport pipeline (S4-TRA-02: the buses'
/// positions in, a stream out to parents' phones), which is not built. Until
/// it is, the tab says calmly what it will do, rather than drawing a map with
/// a bus that is not there. The item is named in debug builds only.
class BusTab extends ConsumerWidget {
  const BusTab({super.key});

  @override
  Widget build(BuildContext context, WidgetRef ref) {
    final l = AppLocalizations.of(context);
    final t = context.tokens;
    final child = selectedChildOf(ref);
    final name = child == null ? null : firstName(child.fullName);
    final item = backlogItem('S4-TRA-02');

    return AisTabPage(
      header: AisPageHeader(title: l.navBus, subtitle: child?.fullName),
      body: ListView(
        key: const Key('bus-tab'),
        padding: EdgeInsets.zero,
        children: [
          AisContent(
            child: Padding(
              padding: const EdgeInsets.only(bottom: AisSpace.section),
              child: AisStack(
                gap: AisSpace.loose,
                children: [
                  AisCard(
                    key: const Key('bus-coming'),
                    padding: const EdgeInsets.all(AisMobileLayout.gutter),
                    child: Column(
                      mainAxisSize: MainAxisSize.min,
                      children: [
                        const _RoutePicture(),
                        const SizedBox(height: AisSpace.loose),
                        Text(
                          l.parentBusComingTitle,
                          textAlign: TextAlign.center,
                          style: context.style(AisMobileType.title),
                        ),
                        const SizedBox(height: 6),
                        Text(
                          name == null
                              ? l.parentBusComingBodyAny
                              : l.parentBusComingBody(name),
                          textAlign: TextAlign.center,
                          style: context.style(
                            AisMobileType.body,
                            t.colorTextMuted,
                          ),
                        ),
                        if (item != null) ...[
                          const SizedBox(height: AisSpace.base),
                          StatusPill(
                            label: l.parentArrivesWith(item),
                            tone: AisTone.info,
                          ),
                        ],
                      ],
                    ),
                  ),
                  AisSectionHeader(title: l.parentBusWhatYouSee),
                  AisCard(
                    padding: EdgeInsets.zero,
                    child: AisListGroup(
                      children: [
                        AisListRow(
                          leading: const ModuleMark(
                            icon: Icons.map_rounded,
                            hue: AisHue.operations,
                          ),
                          title: l.parentBusLive,
                          subtitle: l.parentBusLiveSub,
                          enabled: false,
                        ),
                        AisListRow(
                          leading: const ModuleMark(
                            icon: Icons.notifications_active_rounded,
                            hue: AisHue.academics,
                          ),
                          title: l.parentBusNear,
                          subtitle: l.parentBusNearSub,
                          enabled: false,
                        ),
                        AisListRow(
                          leading: const ModuleMark(
                            icon: Icons.how_to_reg_rounded,
                            hue: AisHue.finance,
                          ),
                          title: l.parentBusBoarded,
                          subtitle: l.parentBusBoardedSub,
                          enabled: false,
                        ),
                      ],
                    ),
                  ),
                  InlineNotice(
                    message: l.parentBusMeanwhile,
                    tone: AisTone.info,
                  ),
                ],
              ),
            ),
          ),
        ],
      ),
    );
  }
}

/// Home, the bus on its way, school: a route drawn from the kit's marks and
/// a bar, so it takes the flavour's colours in light and dark.
class _RoutePicture extends StatelessWidget {
  const _RoutePicture();

  @override
  Widget build(BuildContext context) {
    final l = AppLocalizations.of(context);
    return Semantics(
      label: l.parentBusPicture,
      excludeSemantics: true,
      child: Row(
        children: [
          const ModuleMark(
            icon: Icons.home_rounded,
            hue: AisHue.academics,
            size: 44,
          ),
          const SizedBox(width: AisSpace.tight),
          const Expanded(child: ProgressBar(value: 1, height: 6)),
          const SizedBox(width: AisSpace.tight),
          ModuleMark(
            icon: Icons.directions_bus_rounded,
            tone: AisTone.accent,
            size: 52,
          ),
          const SizedBox(width: AisSpace.tight),
          const Expanded(child: ProgressBar(value: 0, height: 6)),
          const SizedBox(width: AisSpace.tight),
          const ModuleMark(
            icon: Icons.school_rounded,
            hue: AisHue.exams,
            size: 44,
          ),
        ],
      ),
    );
  }
}
