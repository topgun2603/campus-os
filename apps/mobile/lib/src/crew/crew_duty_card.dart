import 'package:flutter/material.dart';
import 'package:flutter_riverpod/flutter_riverpod.dart';
import 'package:go_router/go_router.dart';

import 'package:campus_os_mobile_core/l10n/app_localizations.dart';
import 'package:campus_os_mobile_core/theme/cos_tokens.dart';
import 'package:campus_os_mobile_core/ui/kit.dart';

import 'crew_controller.dart';
import 'crew_screen.dart';

/// "Bus duty" on the teacher app's Today (S4-MOB-14): the routes this person
/// drives or attends, and the trip running now. Nothing at all for somebody
/// with no route - a teacher's Today is not cluttered with a bus they do not
/// crew - and nothing while it is still being asked, so it never holds up the
/// registers below it.
class CrewDutyCard extends ConsumerWidget {
  const CrewDutyCard({super.key});

  @override
  Widget build(BuildContext context, WidgetRef ref) {
    final l = AppLocalizations.of(context);
    final t = context.tokens;
    final routes = ref.watch(crewRoutesProvider).value ?? const [];
    final trip = ref.watch(crewControllerProvider).trip;
    if (routes.isEmpty && trip == null) return const SizedBox.shrink();

    return CosCard(
      key: const Key('crew-duty'),
      padding: EdgeInsets.zero,
      child: CosListGroup(
        children: [
          Padding(
            padding: const EdgeInsets.fromLTRB(
              CosMobileLayout.cardPadding,
              CosMobileLayout.cardPadding,
              CosMobileLayout.cardPadding,
              CosSpace.tight,
            ),
            child: Row(
              children: [
                Icon(Icons.directions_bus_rounded, color: t.colorAccentIndigo),
                const SizedBox(width: CosSpace.tight),
                Expanded(
                  child: Text(
                    l.crewDutyTitle,
                    style: context.style(
                      CosMobileType.title,
                      t.colorTextPrimary,
                    ),
                  ),
                ),
                if (trip != null)
                  StatusPill(
                    key: const Key('crew-duty-running'),
                    tone: CosTone.positive,
                    icon: Icons.my_location_rounded,
                    label: l.crewDutyRunning(trip.routeCode),
                  )
                else
                  Text(
                    l.crewDutyRoutes(routes.length),
                    style: context.style(
                      CosMobileType.caption,
                      t.colorTextMuted,
                    ),
                  ),
              ],
            ),
          ),
          for (final r in routes)
            CosListRow(
              key: Key('crew-route-${r.id}'),
              title: '${r.code} · ${r.name}',
              subtitle: r.vehicle,
              onTap: () => context.push(crewPath(r.id)),
            ),
        ],
      ),
    );
  }
}
