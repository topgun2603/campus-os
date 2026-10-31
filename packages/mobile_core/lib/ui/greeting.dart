import 'package:clock/clock.dart';

import '../l10n/app_localizations.dart';

/// "Good morning" by the phone's clock. Here rather than in the school
/// home, so the Learn app greets without reaching for it (S4-MOB-07).
String greeting(AppLocalizations l) {
  final hour = clock.now().hour;
  if (hour < 12) return l.greetingMorning;
  if (hour < 17) return l.greetingAfternoon;
  return l.greetingEvening;
}
