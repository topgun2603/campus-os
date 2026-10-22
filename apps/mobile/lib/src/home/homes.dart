import 'package:flutter/material.dart';

import '../flavor.dart';
import '../l10n/app_localizations.dart';
import '../learn/my_courses_card.dart';
import '../parent/child_switcher.dart';
import '../theme/ais_tokens.dart';
import 'home_placeholder.dart';

/// The parent app's home: the selected child, a switcher between them, and
/// that child's courses (S3-MOB-12). The rest of the screen is S3-MOB-06.
class ParentHome extends StatelessWidget {
  const ParentHome({super.key});

  @override
  Widget build(BuildContext context) => HomePlaceholder(
    title: Flavor.parent.title,
    section: AppLocalizations.of(context).sectionParent,
    arrivesIn: 'S3-MOB-06',
    header: const Column(
      children: [
        SelectedChildCard(),
        SizedBox(height: AisSpace.loose),
        MyCoursesCard(flavor: Flavor.parent),
      ],
    ),
  );
}

/// The student app's home: their courses (S3-MOB-12). The real one is
/// S3-MOB-07.
class StudentHome extends StatelessWidget {
  const StudentHome({super.key});

  @override
  Widget build(BuildContext context) => HomePlaceholder(
    title: Flavor.student.title,
    section: AppLocalizations.of(context).sectionStudent,
    arrivesIn: 'S3-MOB-07',
    header: const MyCoursesCard(flavor: Flavor.student),
  );
}

/// The teacher app's home. The real one is S3-MOB-08.
class TeacherHome extends StatelessWidget {
  const TeacherHome({super.key});

  @override
  Widget build(BuildContext context) => HomePlaceholder(
    title: Flavor.teacher.title,
    section: AppLocalizations.of(context).sectionTeacher,
    arrivesIn: 'S3-MOB-08',
  );
}
