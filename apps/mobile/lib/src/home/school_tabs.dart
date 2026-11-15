import 'dart:convert';

import 'package:flutter_riverpod/flutter_riverpod.dart';

import 'package:campus_os_mobile_core/auth/my_access.dart';
import 'package:campus_os_mobile_core/flavor.dart';
import 'package:campus_os_mobile_core/store.dart';
import 'package:campus_os_mobile_core/ui/kit.dart';

/// Which tabs a school's app shows, from what the school holds (S4-MOB-13,
/// ADR-0026).
///
/// A school can buy Transport alone, or the LMS with Transport, and the apps
/// are the same three for every school. So a tab is shown for the modules
/// behind it, and /v1/me/context already says which modules this person
/// reaches: the school's products, its own switches and their grants
/// together. A Transport-only parent holds `transport` and nothing else, and
/// sees Home and Bus.
///
/// A tab needs any one of its modules, never a role: a school that lets
/// pupils read the fee screen gives them the cell, and the tab follows.
/// Home is every app's first tab and is always shown.
///
/// Three cases where the answer is not in yet:
///
///   - Known from last time: the last answer this person's phone was given,
///     kept on the phone, so the tabs do not jump on every launch and hold
///     still offline.
///   - Never known and still asking: every tab, as before this item. Each
///     tab reads its own data and shows its own refusal, so a tab shown too
///     early is a screen that says "not for you", never another school's
///     data.
///   - The question failed and nothing is kept: the same, for the same reason.
const Map<Flavor, Map<String, Set<String>>> tabModules = {
  Flavor.parent: {
    'bus': {'transport'},
    'fees': {'invoicing_payments', 'fee_payments'},
    'learn': {'smart_lms', 'learning_progress', 'course_purchases'},
    // Chat is its own cell, the School ERP's (ADR-0035): the class channel
    // and the parent thread, with or without the LMS.
    'messages': {'chat'},
  },
  Flavor.student: {
    'homework': {'homework_submissions', 'smart_lms'},
    'practice': {'learning_progress', 'smart_lms'},
    'learn': {'smart_lms', 'learning_progress', 'course_purchases'},
    // Messages, the timetable, results and notices: nothing of the LMS.
    'class': {'chat'},
  },
  Flavor.teacher: {
    'attendance': {'attendance'},
    'homework': {'homework_submissions', 'smart_lms'},
    'library': {'library'},
    // Messages first, then the teacher's sections: nothing of the LMS.
    'class': {'chat'},
  },
};

/// Whether a card or a row reading one of [modules] belongs on a home:
/// [held] reaches any of them, or what is held is not known yet. A
/// Transport-only parent's home has no fees card to fail at.
bool holds(Set<String>? held, Set<String> modules) =>
    held == null || modules.any(held.contains);

/// The modules behind the parent home's cards, as the API gates what each
/// reads: the register, the bills, the results, chat, the timetable and
/// homework.
abstract final class ParentCardModules {
  static const attendance = {'attendance'};
  static const bus = {'transport'};
  static const fees = {'invoicing_payments', 'fee_payments'};
  static const results = {'exams_grading'};
  static const messages = {'chat'};
  static const day = {'student_records'};
  static const homework = {'homework_submissions', 'smart_lms'};
  static const courses = {'smart_lms', 'learning_progress', 'course_purchases'};
}

/// The tabs of [all] this person reaches, in their order. [held] null is
/// "not known": every tab.
List<CosDestination> visibleTabs(
  Flavor flavor,
  List<CosDestination> all,
  Set<String>? held,
) {
  if (held == null) return all;
  final needs = tabModules[flavor] ?? const {};
  return [
    for (final d in all)
      if (d.id == 'home' ||
          !needs.containsKey(d.id) ||
          needs[d.id]!.any(held.contains))
        d,
  ];
}

/// The modules last seen for this person, kept so the tabs are known before
/// the server answers.
final _keptModulesProvider = FutureProvider.autoDispose<Set<String>?>((
  ref,
) async {
  final raw = await ref.watch(keyValueStoreProvider).read(StoreKeys.schoolTabs);
  if (raw == null) return null;
  try {
    return {for (final m in jsonDecode(raw) as List<dynamic>) m as String};
  } on Object {
    return null;
  }
});

/// The modules this person reaches, for the shell: the server's answer when
/// it has one, else the kept one, else null. Shares [myAccessProvider] with
/// the screens that ask it, so a home asks once.
final heldModulesProvider = Provider.autoDispose<Set<String>?>((ref) {
  ref.listen(myAccessProvider, (_, next) {
    final modules = next.value?.modules.keys;
    if (modules == null) return;
    final sorted = [...modules]..sort();
    ref
        .read(keyValueStoreProvider)
        .write(StoreKeys.schoolTabs, jsonEncode(sorted));
  });
  final fresh = ref.watch(myAccessProvider).value;
  if (fresh != null) return fresh.modules.keys.toSet();
  return ref.watch(_keptModulesProvider).value;
});
