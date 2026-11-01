@Tags(['golden'])
library;

import 'package:ai_school_mobile_core/flavor.dart';
import 'package:clock/clock.dart';
import 'package:flutter/material.dart';
import 'package:flutter_test/flutter_test.dart';
import 'package:go_router/go_router.dart';

import '../learn/fakes.dart';
import '../learn/learn_support.dart';
import '../learn_fakes.dart';
import '../support.dart';
import 'golden_support.dart';

/// Learning's key screens (S3-MOB-17) as a phone shows them: 360 x 780, in
/// light, dark and Hindi, on Thursday 22 October at nine in the morning.
/// Homework and practice run on the preview's sample data, which is what a
/// debug build shows and what the screens are designed against.
void main() {
  final asked = DateTime(2026, 10, 21, 19);

  FakeDoubtsGateway doubts({bool moderator = false}) => FakeDoubtsGateway(
    channels: [classChannel, boardGroup],
    threads: {
      classChannel.id: ChannelThreadFixture.classThread(asked),
      boardGroup.id: ChannelThreadFixture.groupThread(asked),
    },
  )..unanswered = 1; // what the server counts for the teacher (S3-API-37)

  FakeLearnGateway courses(String studentId) => FakeLearnGateway(
    catalogueValue: catalogue,
    progressValue: {
      motion.id: [ChildProgressFixture.of(studentId, 1, 2)],
      quadratics.id: [ChildProgressFixture.of(studentId, 3, 4)],
    },
  );

  FakeLibraryGateway library() => FakeLibraryGateway(
    self: asha,
    items: [heartVideo, quadraticNotes, aiNotes],
    subjectsValue: scienceSubjects,
  )..lessonsValue = lessonFixture;

  void screen(
    String name,
    Future<void> Function(WidgetTester tester, Look look) open,
  ) {
    for (final look in Look.values) {
      testWidgets('$name · ${look.name}', (tester) async {
        tester.view
          ..physicalSize = const Size(720, 1560)
          ..devicePixelRatio = 2;
        addTearDown(tester.view.reset);
        tester.platformDispatcher.platformBrightnessTestValue = look.brightness;
        addTearDown(tester.platformDispatcher.clearPlatformBrightnessTestValue);
        await withClock(Clock.fixed(at), () => open(tester, look));
        await expectLater(
          find.byType(MaterialApp),
          matchesGoldenFile('goldens/screens/learn-$name.${look.name}.png'),
        );
      });
    }
  }

  Locale locale(Look look) => Locale(look.language);

  Future<void> go(WidgetTester tester, String path) async {
    GoRouter.of(tester.element(find.byType(Scaffold).first)).push(path);
    await tester.pumpAndSettle();
  }

  screen('homework.student', (tester, look) async {
    await pumpLearn(
      tester,
      Flavor.student,
      locale: locale(look),
      phone: false,
      tab: 'homework',
    );
  });

  screen('homework.detail', (tester, look) async {
    await pumpLearn(
      tester,
      Flavor.student,
      locale: locale(look),
      phone: false,
      tab: 'homework',
    );
    await go(tester, '/learning/homework/hw-heart');
  });

  screen('homework.marked', (tester, look) async {
    await pumpLearn(
      tester,
      Flavor.student,
      locale: locale(look),
      phone: false,
      tab: 'homework',
    );
    await go(tester, '/learning/homework/hw-linear');
  });

  screen('practice', (tester, look) async {
    await pumpLearn(
      tester,
      Flavor.student,
      locale: locale(look),
      phone: false,
      tab: 'practice',
    );
  });

  screen('practice.answer', (tester, look) async {
    await pumpLearn(
      tester,
      Flavor.student,
      locale: locale(look),
      phone: false,
      tab: 'practice',
    );
    await go(tester, '/learning/practice/ps-heart');
    await tester.tap(find.text('Right ventricle'));
    await tester.pumpAndSettle();
  });

  screen('homework.teacher', (tester, look) async {
    await pumpLearn(
      tester,
      Flavor.teacher,
      locale: locale(look),
      phone: false,
      tab: 'homework',
    );
  });

  screen('marking', (tester, look) async {
    await pumpLearn(
      tester,
      Flavor.teacher,
      locale: locale(look),
      phone: false,
      tab: 'homework',
    );
    await go(tester, '/learning/homework/hw-quadratics/mark');
    await tester.tap(find.byKey(const Key('mark-9')));
    await tester.pumpAndSettle();
  });

  screen('learn.student', (tester, look) async {
    await pumpLearn(
      tester,
      Flavor.student,
      locale: locale(look),
      phone: false,
      library: library(),
      learn: courses(asha.id),
      doubts: doubts(),
      tab: 'learn',
    );
  });

  screen('doubts.student', (tester, look) async {
    await pumpLearn(
      tester,
      Flavor.student,
      locale: locale(look),
      phone: false,
      library: library(),
      doubts: doubts(),
      tab: 'learn',
    );
    await tester.tap(find.byKey(const Key('segment-doubts')));
    await tester.pumpAndSettle();
  });

  screen('group', (tester, look) async {
    await pumpLearn(
      tester,
      Flavor.student,
      locale: locale(look),
      phone: false,
      library: library(),
      doubts: doubts(),
      tab: 'learn',
    );
    await go(tester, '/learning/groups/${boardGroup.id}');
  });

  screen('library.teacher', (tester, look) async {
    await pumpLearn(
      tester,
      Flavor.teacher,
      locale: locale(look),
      phone: false,
      library: FakeLibraryGateway(
        items: [pendingUpload, heartVideo, quadraticNotes],
        subjectsValue: scienceSubjects,
      ),
      doubts: doubts(),
      tab: 'library',
    );
  });

  screen('learn.parent', (tester, look) async {
    await pumpLearn(
      tester,
      Flavor.parent,
      locale: locale(look),
      phone: false,
      family: FakeFamilyGateway([kavya, arjun]),
      learn: courses(kavya.id),
      tab: 'learn',
    );
  });

  screen('course.lessons', (tester, look) async {
    await pumpLearn(
      tester,
      Flavor.parent,
      locale: locale(look),
      phone: false,
      family: FakeFamilyGateway([kavya]),
      learn: courses(kavya.id),
      library: library(),
      tab: 'learn',
    );
    await go(tester, '/learning/progress/${motion.id}/${kavya.id}');
  });
}
