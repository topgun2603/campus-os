import 'package:flutter/material.dart';

import '../flavor.dart';
import 'home_placeholder.dart';

/// The parent app's home. The real one is S3-MOB-06.
class ParentHome extends StatelessWidget {
  const ParentHome({super.key});

  @override
  Widget build(BuildContext context) => HomePlaceholder(
    title: Flavor.parent.title,
    section: 'Parent',
    arrivesIn: 'S3-MOB-06',
  );
}

/// The student app's home. The real one is S3-MOB-07.
class StudentHome extends StatelessWidget {
  const StudentHome({super.key});

  @override
  Widget build(BuildContext context) => HomePlaceholder(
    title: Flavor.student.title,
    section: 'Student',
    arrivesIn: 'S3-MOB-07',
  );
}

/// The teacher app's home. The real one is S3-MOB-08.
class TeacherHome extends StatelessWidget {
  const TeacherHome({super.key});

  @override
  Widget build(BuildContext context) => HomePlaceholder(
    title: Flavor.teacher.title,
    section: 'Teacher',
    arrivesIn: 'S3-MOB-08',
  );
}
