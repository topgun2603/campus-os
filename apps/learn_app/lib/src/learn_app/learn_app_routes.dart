import 'package:go_router/go_router.dart';

import 'family_screens.dart';
import 'purchases_screen.dart';
import 'school_link_screens.dart';
import 'you_tab.dart';

/// The learning app's own pages behind the You tab (S3-MOB-21). Listed in
/// the learning app's route table only: a school app has no open family.
List<RouteBase> openLearnerAppRoutes() => [
  GoRoute(
    path: '/you/purchases',
    builder: (context, state) => const OpenPurchasesScreen(),
    routes: [
      GoRoute(
        path: ':purchaseId',
        builder: (context, state) =>
            OpenPurchaseScreen(purchaseId: state.pathParameters['purchaseId']!),
      ),
    ],
  ),
  GoRoute(
    path: '/you/family',
    builder: (context, state) => const FamilyScreen(),
    routes: [
      GoRoute(path: 'add', builder: (context, state) => const AddChildScreen()),
    ],
  ),
  GoRoute(
    path: '/you/schools',
    builder: (context, state) => const SchoolLinksScreen(),
    routes: [
      GoRoute(
        path: 'link',
        builder: (context, state) => const LinkSchoolScreen(),
      ),
    ],
  ),
  GoRoute(
    path: '/you/privacy',
    builder: (context, state) => const PrivacyScreen(),
  ),
];
