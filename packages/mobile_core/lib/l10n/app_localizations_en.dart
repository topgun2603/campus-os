// ignore: unused_import
import 'package:intl/intl.dart' as intl;
import 'app_localizations.dart';

// ignore_for_file: type=lint

/// The translations for English (`en`).
class AppLocalizationsEn extends AppLocalizations {
  AppLocalizationsEn([String locale = 'en']) : super(locale);

  @override
  String get signInTitle => 'Sign in';

  @override
  String get syncDebugTitle => 'Sync';

  @override
  String get syncDebugRunning => 'Syncing…';

  @override
  String get syncDebugIdle => 'Not syncing right now';

  @override
  String get syncDebugNow => 'Sync now';

  @override
  String get syncDebugNever => 'not yet';

  @override
  String syncDebugLastComplete(String time) {
    return 'Last complete sync: $time';
  }

  @override
  String syncDebugNextAttempt(String time) {
    return 'Next try: $time';
  }

  @override
  String syncDebugLastError(String error) {
    return 'Last error: $error';
  }

  @override
  String syncDebugRows(int count) {
    String _temp0 = intl.Intl.pluralLogic(
      count,
      locale: localeName,
      other: '$count rows on this phone',
      one: '1 row on this phone',
    );
    return '$_temp0';
  }

  @override
  String syncDebugCursor(String cursor) {
    return 'Cursor $cursor';
  }

  @override
  String get syncDebugNoCursor => 'No cursor yet';

  @override
  String syncDebugPulledAt(String time) {
    return 'Last page: $time';
  }

  @override
  String get syncDebugRestarting => 'Starting over';

  @override
  String get syncDebugDenied =>
      'Not allowed for this account, so nothing is kept';

  @override
  String get syncDebugOutbox => 'Waiting to send';

  @override
  String syncDebugQueued(int count) {
    String _temp0 = intl.Intl.pluralLogic(
      count,
      locale: localeName,
      other: '$count changes waiting',
      one: '1 change waiting',
      zero: 'Nothing waiting',
    );
    return '$_temp0';
  }

  @override
  String syncDebugNeedsAttention(int count) {
    String _temp0 = intl.Intl.pluralLogic(
      count,
      locale: localeName,
      other: '$count need attention',
      one: '1 needs attention',
    );
    return '$_temp0';
  }

  @override
  String get outboxWillSend => 'Will send when online';

  @override
  String get outboxSending => 'Sending…';

  @override
  String get outboxFailed => 'Not sent. Tap to try again or discard.';

  @override
  String get outboxConflict =>
      'The school\'s record shows something else, and that is what stands.';

  @override
  String get outboxTryAgain => 'Try again';

  @override
  String get outboxDiscard => 'Discard';

  @override
  String get attentionTitle => 'Needs attention';

  @override
  String attentionHeadline(int count) {
    String _temp0 = intl.Intl.pluralLogic(
      count,
      locale: localeName,
      other: '$count changes didn\'t reach the school',
      one: '1 change didn\'t reach the school',
    );
    return '$_temp0';
  }

  @override
  String get attentionHeadlineSub =>
      'Nothing is lost until you discard it. Try again, or let it go.';

  @override
  String get attentionEmptyTitle => 'Everything has been sent';

  @override
  String get attentionEmptyBody =>
      'A change that cannot be sent waits here for you.';

  @override
  String get attentionErrorTitle => 'The list didn\'t load';

  @override
  String get attentionErrorBody =>
      'Your changes are still on this phone. Try again.';

  @override
  String get attentionNoPermissionBody =>
      'Sign in again to see the changes waiting on this phone.';

  @override
  String get attentionOffline =>
      'You are offline. Trying again sends the change once you are back online.';

  @override
  String get attentionDismiss => 'Got it';

  @override
  String get attentionDiscardTitle => 'Discard this change?';

  @override
  String get attentionDiscardBody =>
      'It is deleted from this phone, and the school never receives it.';

  @override
  String get attentionKeep => 'Keep it';

  @override
  String get attentionWhyForbidden =>
      'The school does not let this login make that change.';

  @override
  String get attentionWhyRejected => 'The school refused this change.';

  @override
  String get attentionWhyServer =>
      'The school\'s server kept failing. Try again later.';

  @override
  String get attentionWhyOutranked =>
      'The school\'s record shows something else, and that is what stands.';

  @override
  String get attentionWhyOther => 'It could not be sent.';

  @override
  String attentionKindAttendance(String name) {
    return 'Attendance for $name';
  }

  @override
  String attentionKindRemark(String name) {
    return 'Remark removed for $name';
  }

  @override
  String get attentionKindChat => 'A message';

  @override
  String get attentionKindProgress => 'Lesson progress';

  @override
  String get attentionKindHomeworkSubmit => 'A homework hand-in';

  @override
  String get attentionKindHomeworkMark => 'Homework marks';

  @override
  String get attentionKindHomeworkCreate => 'New homework';

  @override
  String get attentionKindPractice => 'Practice answers';

  @override
  String get attentionKindCheckpoint => 'A lesson checkpoint';

  @override
  String get attentionKindOther => 'A change made on this phone';

  @override
  String attentionAttendanceDetail(String state, String date) {
    return '$state on $date';
  }

  @override
  String attentionOnDate(String date) {
    return 'For $date';
  }

  @override
  String attentionBanner(int count) {
    String _temp0 = intl.Intl.pluralLogic(
      count,
      locale: localeName,
      other: '$count changes need you',
      one: '1 change needs you',
    );
    return '$_temp0';
  }

  @override
  String get attentionBannerAction => 'Review';

  @override
  String get attentionMenu => 'Changes that need you';

  @override
  String outboxSignOutWarning(int count) {
    String _temp0 = intl.Intl.pluralLogic(
      count,
      locale: localeName,
      other:
          '$count changes on this phone have not been sent. Signing out deletes them.',
      one: '1 change on this phone has not been sent. Signing out deletes it.',
    );
    return '$_temp0';
  }

  @override
  String get schoolStepTitle => 'Your school';

  @override
  String get schoolLabel => 'School code';

  @override
  String get schoolHint => 'e.g. greenwood-public';

  @override
  String get schoolHelp =>
      'The school code is in the school\'s welcome SMS and its website address.';

  @override
  String get continueAction => 'Continue';

  @override
  String get phoneStepTitle => 'Your mobile number';

  @override
  String get phoneLabel => 'Mobile number';

  @override
  String get phoneHelp => 'The number the school has on record for you.';

  @override
  String get sendCode => 'Send code';

  @override
  String get changeSchool => 'Change school';

  @override
  String get codeStepTitle => 'Enter the code';

  @override
  String codeSentTo(String phone) {
    return 'We sent a 6-digit code to $phone.';
  }

  @override
  String get codeLabel => '6-digit code';

  @override
  String get verifyAction => 'Sign in';

  @override
  String resendIn(int seconds) {
    return 'Resend code in ${seconds}s';
  }

  @override
  String get resendNow => 'Resend code';

  @override
  String get changeNumber => 'Change number';

  @override
  String attemptsLeft(int count) {
    String _temp0 = intl.Intl.pluralLogic(
      count,
      locale: localeName,
      other: '$count tries left',
      one: '1 try left',
    );
    return '$_temp0';
  }

  @override
  String get errSchoolInvalid =>
      'A school code is lowercase letters, numbers and dashes.';

  @override
  String get errSchoolUnknown =>
      'We could not find that school. Check the school code.';

  @override
  String get errPhoneInvalid => 'Enter a 10-digit mobile number.';

  @override
  String get errCodeIncomplete => 'Enter all 6 digits of the code.';

  @override
  String get errWrongCode =>
      'That code is not right. Check the SMS and try again.';

  @override
  String get errExpired => 'That code has expired. Ask for a new one.';

  @override
  String get errTooManyAttempts => 'Too many wrong tries. Ask for a new code.';

  @override
  String get errTooManyRequests =>
      'Too many codes asked for. Wait 15 minutes and try again.';

  @override
  String get errOffline =>
      'You are offline. Check your internet connection and try again.';

  @override
  String get errUnknown =>
      'Something went wrong on our side. Try again in a moment.';

  @override
  String get passwordStepTitle => 'Your email and password';

  @override
  String get usePasswordInstead => 'Sign in with email and password';

  @override
  String get usePhoneInstead => 'Sign in with a mobile code';

  @override
  String get emailLabel => 'Email';

  @override
  String get passwordLabel => 'Password';

  @override
  String get passwordHelp =>
      'The password the school gave you, or the one you set. Forgotten it? The school office can reset it.';

  @override
  String get showPassword => 'Show password';

  @override
  String get hidePassword => 'Hide password';

  @override
  String get errEmailInvalid => 'Enter an email address, like name@school.in.';

  @override
  String get errPasswordMissing => 'Enter your password.';

  @override
  String get errWrongPassword =>
      'That email or password is not right. After 10 wrong tries the login locks for 15 minutes.';

  @override
  String get loading => 'Loading…';

  @override
  String get signOut => 'Sign out';

  @override
  String get retry => 'Try again';

  @override
  String get signOutUnsentTitle => 'Some changes haven\'t reached the school';

  @override
  String signOutUnsentBody(int count) {
    String _temp0 = intl.Intl.pluralLogic(
      count,
      locale: localeName,
      other:
          '$count changes made on this phone have not been sent yet. Signing out deletes them.',
      one:
          '1 change made on this phone has not been sent yet. Signing out deletes it.',
    );
    return '$_temp0';
  }

  @override
  String get signOutStay => 'Stay signed in';

  @override
  String get signOutAnyway => 'Sign out anyway';

  @override
  String get sectionParent => 'Parent';

  @override
  String get sectionStudent => 'Student';

  @override
  String get sectionTeacher => 'Teacher';

  @override
  String homeArrivesIn(String item) {
    return 'The home screen arrives in $item.';
  }

  @override
  String get selectedChild => 'Showing';

  @override
  String get switchChild => 'Switch child';

  @override
  String get childrenTitle => 'Your children';

  @override
  String get childUnplaced => 'Not placed in a class yet';

  @override
  String get noChildrenTitle => 'No children linked yet';

  @override
  String get noChildrenBody =>
      'This number is not linked to any pupil. Ask the school office to add you as a guardian.';

  @override
  String get childrenErrorTitle => 'Could not load your children';

  @override
  String get offlineTitle => 'You are offline';

  @override
  String get offlineBody =>
      'Your children will show here when the connection is back.';

  @override
  String get noPermissionTitle => 'Not available to you';

  @override
  String get noPermissionBody =>
      'Your school has not given this account access here. Ask the school office.';

  @override
  String get learnTitle => 'Courses';

  @override
  String learnFor(String name) {
    return 'For $name';
  }

  @override
  String get learnSearchHint => 'Search courses';

  @override
  String get learnClassLabel => 'Class';

  @override
  String get learnSubjectLabel => 'Subject';

  @override
  String learnLessons(int count) {
    String _temp0 = intl.Intl.pluralLogic(
      count,
      locale: localeName,
      other: '$count lessons',
      one: '1 lesson',
      zero: 'No lessons',
    );
    return '$_temp0';
  }

  @override
  String get learnOwned => 'Bought';

  @override
  String get learnBrowse => 'Browse courses';

  @override
  String get learnEmptyTitle => 'No courses yet';

  @override
  String get learnEmptyBody =>
      'The school has not published any courses. New ones appear here.';

  @override
  String get learnNoMatchTitle => 'Nothing matches';

  @override
  String get learnNoMatchBody =>
      'Try fewer words, or another class or subject.';

  @override
  String get learnClearFilters => 'Clear search and filters';

  @override
  String get learnErrorTitle => 'Could not load the courses';

  @override
  String get learnOfflineBody =>
      'Courses will show here when the connection is back.';

  @override
  String get learnNoPermissionBody =>
      'Courses are not open to this account yet. Ask the school office.';

  @override
  String get myCoursesTitle => 'Your courses';

  @override
  String get myCoursesEmpty => 'No courses bought yet.';

  @override
  String get myCoursesErrorTitle => 'Could not load courses';

  @override
  String childCoursesTitle(String name) {
    return '$name\'s courses';
  }

  @override
  String childCoursesEmpty(String name) {
    return 'No courses bought for $name yet.';
  }

  @override
  String get courseErrorTitle => 'Could not load this course';

  @override
  String get courseNotFoundTitle => 'This course is not available';

  @override
  String get courseNotFoundBody =>
      'It may have been taken down, or it is not offered at your school.';

  @override
  String courseBy(String name) {
    return 'By $name';
  }

  @override
  String get coursePrice => 'Price';

  @override
  String courseGst(String rate) {
    return 'GST $rate%';
  }

  @override
  String get courseTotal => 'Total';

  @override
  String get coursePriceErrorTitle => 'Could not load the price';

  @override
  String get courseBuy => 'Enroll now';

  @override
  String courseBuyFor(String name) {
    return 'Buy for $name';
  }

  @override
  String get courseTotalInclGst => 'Total incl. GST';

  @override
  String get learnExploreCourses => 'Explore courses';

  @override
  String learnCourseCount(int count) {
    String _temp0 = intl.Intl.pluralLogic(
      count,
      locale: localeName,
      other: '$count courses',
      one: '1 course',
    );
    return '$_temp0';
  }

  @override
  String get learnRecommended => 'Recommended for you';

  @override
  String get learnTagline => 'Your complete learning platform';

  @override
  String get lessonTabDoubts => 'Doubts';

  @override
  String get courseSeatUnavailable =>
      'You bought this course, but its lessons can\'t be opened right now. Please contact support and we\'ll put it right.';

  @override
  String get youStatCourses => 'Courses';

  @override
  String get youStatOngoing => 'Ongoing';

  @override
  String get youStatCompleted => 'Completed';

  @override
  String get youParentBadge => 'Parent';

  @override
  String get courseTabAbout => 'About';

  @override
  String get courseTabCurriculum => 'Curriculum';

  @override
  String get courseTabReviews => 'Reviews';

  @override
  String get onbSkip => 'Skip';

  @override
  String get campusTagline => 'Learn. Grow. Lead.';

  @override
  String get campusStudent1Lead => 'Learn anytime,';

  @override
  String get campusStudent1Accent => 'anywhere';

  @override
  String get campusStudent1Body =>
      'Your classes, homework and lessons from your school, right on your phone.';

  @override
  String get campusStudent2Lead => 'Lessons that';

  @override
  String get campusStudent2Accent => 'come alive';

  @override
  String get campusStudent2Body =>
      'Watch video lessons, read notes and ask your teacher when you are stuck.';

  @override
  String get campusStudent3Lead => 'Tests, results';

  @override
  String get campusStudent3Accent => 'and rewards';

  @override
  String get campusStudent3Body =>
      'See your marks, your progress and every achievement in one place.';

  @override
  String get campusTeacher1Lead => 'Your classroom';

  @override
  String get campusTeacher1Accent => 'in your pocket';

  @override
  String get campusTeacher1Body =>
      'Timetable, classes and messages from your school, wherever you are.';

  @override
  String get campusTeacher2Lead => 'Attendance and marks';

  @override
  String get campusTeacher2Accent => 'in seconds';

  @override
  String get campusTeacher2Body =>
      'Take the register even without signal - it sends itself when the phone finds a network.';

  @override
  String get campusTeacher3Lead => 'Every child\'s';

  @override
  String get campusTeacher3Accent => 'progress, clearly';

  @override
  String get campusTeacher3Body =>
      'Homework, tests and results for each class, at a glance.';

  @override
  String get campusParent1Lead => 'Stay close to';

  @override
  String get campusParent1Accent => 'your child\'s school day';

  @override
  String get campusParent1Body =>
      'Attendance, homework and messages from the school, the moment they happen.';

  @override
  String get campusParent2Lead => 'Results, fees';

  @override
  String get campusParent2Accent => 'and reports';

  @override
  String get campusParent2Body =>
      'Marks, fees and report cards for every child, in one place.';

  @override
  String get campusParent3Lead => 'Know how your';

  @override
  String get campusParent3Accent => 'child is doing';

  @override
  String get campusParent3Body =>
      'Progress across subjects and terms, explained simply.';

  @override
  String get campusReadyLead => 'Ready to';

  @override
  String get campusReadyAccent => 'get started?';

  @override
  String get campusReadyBody =>
      'Sign in with the details your school gave you.';

  @override
  String get onbNext => 'Next';

  @override
  String get onb1Lead => 'Learn anytime,';

  @override
  String get onb1Accent => 'anywhere';

  @override
  String get onb1Body =>
      'Lessons, videos and notes from real teachers, right on your phone.';

  @override
  String get onb2Lead => 'Powerful';

  @override
  String get onb2Accent => 'learning tools';

  @override
  String get onb2Body =>
      'Video lessons, notes, quizzes and doubts answered by teachers, all in one place.';

  @override
  String get onbToolVideo => 'Video lessons';

  @override
  String get onbToolNotes => 'Notes';

  @override
  String get onbToolQuiz => 'Quizzes';

  @override
  String get onbToolDoubts => 'Doubts';

  @override
  String get onb3Lead => 'Track, practise';

  @override
  String get onb3Accent => 'and succeed';

  @override
  String get onb3Body =>
      'Follow your child\'s progress and keep learning a little every day.';

  @override
  String get onbReadyLead => 'Ready to';

  @override
  String get onbReadyAccent => 'start learning?';

  @override
  String get onbReadyBody =>
      'Join learners across India and take the next step towards your goals.';

  @override
  String get onbSignIn => 'Sign in';

  @override
  String get authLogin => 'Login';

  @override
  String get authSignUp => 'Sign up';

  @override
  String get authWelcomeBack => 'Welcome back 👋';

  @override
  String get authCreateLead => 'Create your account to start learning.';

  @override
  String learnPercentDone(int percent) {
    return '$percent% completed';
  }

  @override
  String get courseNotForSale =>
      'Not sold separately. The school puts children on this course.';

  @override
  String get courseHeld => 'You have this course';

  @override
  String courseHeldBy(String name) {
    return '$name has this course';
  }

  @override
  String get courseLessonsTitle => 'Lessons';

  @override
  String get courseNoLessons => 'This course has no lessons yet';

  @override
  String get courseLessonOptional => 'Optional';

  @override
  String get courseLessonLocked => 'Best after the lesson before';

  @override
  String courseProgress(int done, int total) {
    return '$done of $total lessons done';
  }

  @override
  String get courseProgressUnknown => 'Progress not available yet';

  @override
  String courseWatched(int minutes) {
    return '$minutes min watched';
  }

  @override
  String get courseFinished => 'Finished';

  @override
  String get courseDiscussion => 'Discussion';

  @override
  String courseDiscussionArrives(String item) {
    return 'The course\'s moderated discussion arrives with $item.';
  }

  @override
  String get courseDiscussionLater =>
      'The course\'s moderated discussion is on its way.';

  @override
  String get buyOpening => 'Opening the payment…';

  @override
  String get buyConfirming => 'Checking the payment…';

  @override
  String buyPaid(String name) {
    return 'Paid. $name has the course.';
  }

  @override
  String get buyPaidSelf => 'Paid. The course is yours.';

  @override
  String buyInvoice(String number) {
    return 'Invoice $number';
  }

  @override
  String get buyAwaitingBank =>
      'The bank has not confirmed the payment yet. The course opens as soon as it does, and you will not be charged twice.';

  @override
  String get buyCheckAgain => 'Check again';

  @override
  String get buyNotPaid => 'The payment was not completed. No money was taken.';

  @override
  String get buyFailed =>
      'The payment failed. If money left your account, the bank returns it.';

  @override
  String get buyOffline =>
      'You are offline. Buying needs a connection, and nothing was charged.';

  @override
  String get buyNotForSale => 'This course is not for sale any more.';

  @override
  String get buyAlreadyHeld => 'This course has already been bought.';

  @override
  String get buyForbidden =>
      'This account cannot buy courses. Ask the school office.';

  @override
  String get buyNeedsChild =>
      'Link a child to this account to buy a course for them.';

  @override
  String get lessonTitle => 'Lesson';

  @override
  String lessonOf(int number, int total) {
    return 'Lesson $number of $total';
  }

  @override
  String lessonMinutes(int minutes) {
    return '$minutes min';
  }

  @override
  String lessonNext(String title) {
    return 'Next: $title';
  }

  @override
  String get lessonPlay => 'Play';

  @override
  String get lessonPause => 'Pause';

  @override
  String get lessonNotEntitledTitle => 'This lesson is part of a paid course';

  @override
  String get lessonNotEntitledBody => 'Buy the course to watch it.';

  @override
  String get lessonBackToCourse => 'Back to the course';

  @override
  String get lessonErrorTitle => 'Could not play this lesson';

  @override
  String get lessonOfflineBody =>
      'The lesson will play when the connection is back.';

  @override
  String get lessonNoMediaTitle => 'No video for this lesson yet';

  @override
  String get lessonNoMediaBody =>
      'The teacher has not uploaded it. It will play here once they do.';

  @override
  String get lessonNotVideoTitle => 'Not playable in the app yet';

  @override
  String lessonNotVideoBody(String type) {
    return 'The app plays video lessons. This one is $type.';
  }

  @override
  String get lessonProgressKept =>
      'Progress is saved on this phone and sent when you are back online.';

  @override
  String lessonProgressRefused(String name) {
    return '$name\'s progress is saved on this phone. The school has not let this account record it yet.';
  }

  @override
  String get lessonComplete => 'Lesson complete';

  @override
  String get taglineParent => 'Your child\'s school day, at a glance.';

  @override
  String get taglineStudent => 'Learn, practise, and see how far you\'ve come.';

  @override
  String get taglineTeacher => 'Your classes, in half a minute.';

  @override
  String signInStep(int number, int total) {
    return 'Step $number of $total';
  }

  @override
  String get greetingMorning => 'Good morning';

  @override
  String get greetingAfternoon => 'Good afternoon';

  @override
  String get greetingEvening => 'Good evening';

  @override
  String get parentOf => 'Parent of';

  @override
  String get notifications => 'Notifications';

  @override
  String get account => 'Account';

  @override
  String get designKit => 'Design kit';

  @override
  String childChosen(String name) {
    return '$name, showing now';
  }

  @override
  String childChoose(String name) {
    return 'Show $name';
  }

  @override
  String get navHome => 'Home';

  @override
  String get navToday => 'Today';

  @override
  String get navBus => 'Bus';

  @override
  String get navFees => 'Fees';

  @override
  String get navLearn => 'Learn';

  @override
  String get navMessages => 'Messages';

  @override
  String get navHomework => 'Homework';

  @override
  String get navPractice => 'Practice';

  @override
  String get navClass => 'Class';

  @override
  String get navAttendance => 'Attend';

  @override
  String get navLibrary => 'Library';

  @override
  String comingSoonTitle(String feature) {
    return '$feature is on its way';
  }

  @override
  String comingSoonBody(String item) {
    return 'This part of the app is being built, and arrives with $item. It will work offline like the rest.';
  }

  @override
  String get comingSoonBodyLater =>
      'This part of the app is being built. It will work offline like the rest.';

  @override
  String get homeLearningTitle => 'Learning';

  @override
  String get homeShortcutsTitle => 'Shortcuts';

  @override
  String get homeTodayTitle => 'Your day';

  @override
  String insightCourseFinished(String name, String course) {
    return '$name finished $course';
  }

  @override
  String insightCourseNotStarted(String name, String course) {
    return '$name has not started $course yet';
  }

  @override
  String insightCourseProgress(String name, int percent, String course) {
    return '$name is $percent% through $course';
  }

  @override
  String insightCourseFinishedSelf(String course) {
    return 'You finished $course';
  }

  @override
  String insightCourseNotStartedSelf(String course) {
    return 'You have not started $course yet';
  }

  @override
  String insightCourseProgressSelf(int percent, String course) {
    return 'You are $percent% through $course';
  }

  @override
  String mirrorStale(String time) {
    return 'Could not refresh. Last updated $time';
  }

  @override
  String offlineSince(String time) {
    return 'Offline · showing what was saved at $time';
  }

  @override
  String queuedCount(int count) {
    String _temp0 = intl.Intl.pluralLogic(
      count,
      locale: localeName,
      other: '$count waiting to send',
      one: '1 waiting to send',
    );
    return '$_temp0';
  }

  @override
  String get willSendOnline => 'Will send when online';

  @override
  String errorReference(String id) {
    return 'Reference $id';
  }

  @override
  String get copyReference => 'Copy reference';

  @override
  String get copied => 'Copied';

  @override
  String get nothingWritten => 'Nothing was saved, so it is safe to try again.';

  @override
  String get done => 'Done';

  @override
  String percentValue(int value) {
    return '$value percent';
  }

  @override
  String deltaUp(String value) {
    return 'up $value';
  }

  @override
  String deltaDown(String value) {
    return 'down $value';
  }

  @override
  String get deltaSame => 'no change';

  @override
  String get dayPresent => 'Present';

  @override
  String get dayAbsent => 'Absent';

  @override
  String get dayLate => 'Late';

  @override
  String get dayHoliday => 'Holiday';

  @override
  String get dayUpcoming => 'Not yet';

  @override
  String get celebrateSkip => 'Tap anywhere to continue';

  @override
  String streakDays(int count) {
    String _temp0 = intl.Intl.pluralLogic(
      count,
      locale: localeName,
      other: '$count-day streak',
      one: '1-day streak',
    );
    return '$_temp0';
  }

  @override
  String get badgeEarned => 'Earned';

  @override
  String get badgeLocked => 'Not earned yet';

  @override
  String get chatYou => 'You';

  @override
  String get chatToday => 'Today';

  @override
  String get chatYesterday => 'Yesterday';

  @override
  String get chatTyping => 'typing…';

  @override
  String chatTypingName(String name) {
    return '$name is typing…';
  }

  @override
  String get chatStatusQueued => 'Waiting to send';

  @override
  String get chatStatusSent => 'Sent';

  @override
  String get chatStatusDelivered => 'Delivered';

  @override
  String get chatStatusRead => 'Read';

  @override
  String get chatStatusFailed => 'Not sent. Tap to try again.';

  @override
  String get chatEdited => 'edited';

  @override
  String get chatWithdrawn => 'This message was withdrawn';

  @override
  String chatVoiceNote(String duration) {
    return 'Voice message, $duration';
  }

  @override
  String get chatPhoto => 'Photo';

  @override
  String get chatDocument => 'Document';

  @override
  String chatReplyingTo(String name) {
    return 'Replying to $name';
  }

  @override
  String get chatComposerHint => 'Message';

  @override
  String get chatAttach => 'Attach';

  @override
  String get chatRecordVoice => 'Record a voice message';

  @override
  String get chatSend => 'Send';

  @override
  String get chatCancelReply => 'Cancel reply';

  @override
  String get chatModerated => 'Moderated by the school';

  @override
  String get chatModeratedBody =>
      'Teachers and the school office can read this chat.';

  @override
  String get chatAnnouncementTitle => 'Announcements only';

  @override
  String get chatAnnouncementBody =>
      'Only teachers post here. You can read and react.';

  @override
  String chatMembers(int count) {
    String _temp0 = intl.Intl.pluralLogic(
      count,
      locale: localeName,
      other: '$count members',
      one: '1 member',
    );
    return '$_temp0';
  }

  @override
  String get chatModerator => 'Moderator';

  @override
  String get chatPinned => 'Pinned';

  @override
  String get chatMuted => 'Muted';

  @override
  String chatUnread(int count) {
    String _temp0 = intl.Intl.pluralLogic(
      count,
      locale: localeName,
      other: '$count unread messages',
      one: '1 unread message',
    );
    return '$_temp0';
  }

  @override
  String get chatDraft => 'Draft';

  @override
  String get chatOpen => 'Open';

  @override
  String chatReactions(int count, String emoji) {
    return '$count reacted with $emoji';
  }

  @override
  String get dayPartial => 'Part of the day';

  @override
  String get dayUnmarked => 'Not marked';

  @override
  String get dayNoSchool => 'No school';

  @override
  String get parentOfflineNothingSaved =>
      'You\'re offline, and nothing from here was saved on this phone yet. Try again when you have a signal.';

  @override
  String get parentComingTitle => 'Coming to the app soon';

  @override
  String get parentComingBody =>
      'Your school\'s system does not share this with the app yet. The school office can help meanwhile.';

  @override
  String get parentErrorTitle => 'This could not be loaded';

  @override
  String parentArrivesWith(String item) {
    return 'Arrives with $item';
  }

  @override
  String parentForChild(String name) {
    return 'For $name';
  }

  @override
  String parentVsExam(String change, String exam) {
    return '$change since $exam';
  }

  @override
  String get parentVsLastMonth => 'Change since last month';

  @override
  String parentResultsWas(String exam, String percent) {
    return '$exam was $percent';
  }

  @override
  String parentSinceExam(String exam) {
    return 'Change since $exam';
  }

  @override
  String get parentThisMonth => 'This month';

  @override
  String get parentThisWeek => 'This week';

  @override
  String parentLastMonthWas(String percent) {
    return 'last month $percent';
  }

  @override
  String get parentPreviousMonth => 'Previous month';

  @override
  String get parentNextMonth => 'Next month';

  @override
  String get parentAttendanceLabel => 'Attendance · this week';

  @override
  String get parentAttendanceTitle => 'Attendance';

  @override
  String get parentAttendanceRowSub => 'Every day, with the teacher\'s notes';

  @override
  String parentAttendanceWeekAll(String name) {
    return '$name was at school every day this week';
  }

  @override
  String parentAttendanceWeekMissed(String name, int count) {
    String _temp0 = intl.Intl.pluralLogic(
      count,
      locale: localeName,
      other: '$name missed $count days this week',
      one: '$name missed 1 day this week',
    );
    return '$_temp0';
  }

  @override
  String parentAttendanceWeekPartial(String name, int count) {
    String _temp0 = intl.Intl.pluralLogic(
      count,
      locale: localeName,
      other: '$name missed part of $count days this week',
      one: '$name missed part of a day this week',
    );
    return '$_temp0';
  }

  @override
  String parentAttendanceWeekLate(String name, int count) {
    String _temp0 = intl.Intl.pluralLogic(
      count,
      locale: localeName,
      other: '$name was late $count times this week',
      one: '$name was late once this week',
    );
    return '$_temp0';
  }

  @override
  String get parentAttendanceWeekNone => 'No register taken yet this week';

  @override
  String parentAttendanceDaysMarked(int attended, int marked) {
    return '$attended of $marked days at school';
  }

  @override
  String parentAttendanceLastWeek(int attended, int marked) {
    return 'Last week $attended of $marked days';
  }

  @override
  String parentAttendanceClass(String percent) {
    return 'Class: $percent';
  }

  @override
  String parentResultsClass(String percent) {
    return 'Class average $percent';
  }

  @override
  String parentAttendanceMonth(String percent) {
    return '$percent this month';
  }

  @override
  String parentAttendanceMonthVs(String percent, String previous) {
    return '$percent this month (last month $previous)';
  }

  @override
  String parentAttendanceNone(String name) {
    return 'No attendance for $name yet';
  }

  @override
  String get parentAttendanceNoneSupport =>
      'Each day appears here once the class teacher takes the register.';

  @override
  String get parentAttendanceNotShared =>
      'Attendance is not shared with this login. The school office can change that.';

  @override
  String get parentAttendanceOffline =>
      'You\'re offline and the register has not reached this phone yet. It arrives the next time you have a signal.';

  @override
  String get parentSeeAttendance => 'See attendance';

  @override
  String get parentDaysAtSchool => 'days at school';

  @override
  String parentAttendanceToNote(String month) {
    return 'To note in $month';
  }

  @override
  String parentAttendanceAllPresent(String name) {
    return '$name was present every day marked this month.';
  }

  @override
  String get parentAttendanceMonthEmpty => 'No register was taken this month.';

  @override
  String get parentNoNote => 'No note from the teacher';

  @override
  String get parentAttendanceComparedNote =>
      'Compared with your child\'s own earlier weeks and months. The class\'s figure is not shared with the app yet.';

  @override
  String parentAttendanceComparedClass(String percent) {
    return 'Compared with your child\'s own earlier weeks and months. This month the class as a whole was at school $percent of the time.';
  }

  @override
  String get parentFeesLabel => 'Fees';

  @override
  String get parentSeeFees => 'See fees';

  @override
  String parentFeesDue(String amount, String name) {
    return '$amount to pay for $name';
  }

  @override
  String parentFeesOverdue(String amount, String name) {
    return '$amount overdue for $name';
  }

  @override
  String parentFeesClear(String name) {
    return '$name\'s fees are paid up';
  }

  @override
  String parentFeesOverdueDays(int count) {
    String _temp0 = intl.Intl.pluralLogic(
      count,
      locale: localeName,
      other: 'Oldest bill $count days late',
      one: 'Oldest bill 1 day late',
    );
    return '$_temp0';
  }

  @override
  String parentFeesDueBy(String date) {
    return 'Next due $date';
  }

  @override
  String get parentFeesNothingOverdue => 'Nothing overdue yet';

  @override
  String parentFeesBills(int count) {
    String _temp0 = intl.Intl.pluralLogic(
      count,
      locale: localeName,
      other: '$count bills',
      one: '1 bill',
    );
    return '$_temp0';
  }

  @override
  String parentFeesOwedInAll(String amount) {
    return '$amount in all';
  }

  @override
  String parentFeesYear(String collected, String billed, String year) {
    return 'Family has paid $collected of $billed for $year';
  }

  @override
  String get parentFeesNoneBilled => 'Nothing has been billed this year yet.';

  @override
  String get parentFeesNotShared =>
      'Fees are not shared with this login. The school office can change that.';

  @override
  String parentFeesYearLabel(String year) {
    return 'Academic year $year';
  }

  @override
  String get parentFeesFamilyLabel => 'Your family · to pay';

  @override
  String parentFeesToPay(String amount) {
    return '$amount to pay';
  }

  @override
  String get parentFeesAllPaid => 'All paid up';

  @override
  String get parentFeesNothingToPay => 'Nothing to pay right now';

  @override
  String parentFeesPaidShare(String collected, String billed, String percent) {
    return 'Paid $collected of $billed this year · $percent';
  }

  @override
  String get parentFeesByChild => 'By child';

  @override
  String get parentFeesChildClear => 'Paid up';

  @override
  String get parentFeesHowPaid =>
      'Payments go through the school\'s payment partner, straight to the school. The app never holds your money.';

  @override
  String parentFeesFor(String name) {
    return '$name\'s fees';
  }

  @override
  String get parentFeesNotYourChild =>
      'This child is not linked to your login. Ask the school office if that is wrong.';

  @override
  String get parentToPay => 'To pay';

  @override
  String get parentPaid => 'Paid';

  @override
  String get parentDue => 'Due';

  @override
  String get parentOverdue => 'Overdue';

  @override
  String get parentPartPaid => 'Part paid';

  @override
  String get parentVoided => 'Cancelled';

  @override
  String get parentPending => 'Pending';

  @override
  String get parentFailed => 'Failed';

  @override
  String get parentRefunded => 'Refunded';

  @override
  String get parentBillsTitle => 'Bills';

  @override
  String get parentBillsNone => 'No bills this year';

  @override
  String get parentBillsNoneBody =>
      'When the school bills a term\'s fees, the bill appears here.';

  @override
  String get parentBillsComingTitle => 'Each bill will be listed here';

  @override
  String get parentBillsComingBody =>
      'Your school\'s system does not share each bill with the app yet. The total above is up to date; the school office can give you a copy of any bill.';

  @override
  String parentBillOwed(String amount, String date) {
    return '$amount due $date';
  }

  @override
  String parentBillPaidOf(String amount) {
    return '$amount paid';
  }

  @override
  String get parentReceiptsTitle => 'Receipts';

  @override
  String get parentReceiptsNone => 'No payments yet';

  @override
  String get parentReceiptsNoneBody =>
      'Every payment you make appears here with its receipt.';

  @override
  String get parentReceiptsComingTitle => 'Receipts will be listed here';

  @override
  String get parentReceiptsComingBody =>
      'Your school\'s system does not share payment history with the app yet. Every receipt is also sent to you by the school.';

  @override
  String parentReceiptRef(String reference) {
    return 'Ref $reference';
  }

  @override
  String get parentMethodUpi => 'UPI';

  @override
  String get parentMethodCard => 'Card';

  @override
  String get parentMethodNetbanking => 'Net banking';

  @override
  String get parentMethodCash => 'Cash at the office';

  @override
  String parentPayAmount(String amount) {
    return 'Pay $amount';
  }

  @override
  String parentPayDescription(String what, String name) {
    return '$what · $name';
  }

  @override
  String get parentPayInSheet => 'Finish paying in the payment window.';

  @override
  String get parentPayConfirming =>
      'Checking with the school that the payment arrived…';

  @override
  String parentPayDone(String amount) {
    return '$amount paid. The receipt is on its way.';
  }

  @override
  String get parentPayAwaiting =>
      'Your bank is still confirming. It shows here as soon as the school receives it - no need to pay again.';

  @override
  String get parentPayCheckAgain => 'Check again';

  @override
  String get parentPayFailed =>
      'The payment did not go through. No money was taken.';

  @override
  String get parentPayClosed =>
      'Payment closed before paying. No money was taken.';

  @override
  String get parentPayNothingDue => 'Nothing is due for this child right now.';

  @override
  String get parentPayNotAllowedTitle =>
      'Paying in the app is not switched on yet';

  @override
  String get parentPayNotAllowedBody =>
      'Your school has not turned on fee payments for parents in the app. Pay at the school office, or with the link the school sends, and it shows here.';

  @override
  String get parentPayUnavailableTitle => 'Paying in the app is coming soon';

  @override
  String get parentPayUnavailableBody =>
      'The amount above is up to date. Until you can pay here, pay at the school office or with the link the school sends.';

  @override
  String get parentPayOffline =>
      'You\'re offline. Payments never wait on the phone, so nothing was charged. Try again with a signal.';

  @override
  String get parentPayAlreadyPaid =>
      'This bill is already paid in full, or the rest of it is in a payment still in progress.';

  @override
  String get parentPayNotPayable =>
      'This bill cannot be paid right now. The school office can tell you why.';

  @override
  String get parentPayNothingCharged => 'Nothing was charged.';

  @override
  String get parentPaySheetTitle => 'How much to pay';

  @override
  String parentPayLeft(String amount) {
    return 'Left to pay: $amount';
  }

  @override
  String parentPayHeldInProgress(String amount) {
    return '$amount is already in a payment still in progress, so it is not counted here.';
  }

  @override
  String get parentPayAmountLabel => 'Amount';

  @override
  String parentPayAmountHelp(String amount) {
    return 'Any amount from ₹1 to $amount';
  }

  @override
  String get parentPayAmountEmpty => 'Enter an amount.';

  @override
  String get parentPayAmountMalformed => 'Enter rupees, like 1500 or 1500.50.';

  @override
  String get parentPayAmountTooSmall => 'The smallest payment is ₹1.';

  @override
  String parentPayAmountTooBig(String amount) {
    return 'That is more than the $amount left to pay.';
  }

  @override
  String parentPayAll(String amount) {
    return 'Pay all $amount';
  }

  @override
  String get parentPayWithUpi => 'Pay with UPI';

  @override
  String parentPayAmountWithUpi(String amount) {
    return 'Pay $amount with UPI';
  }

  @override
  String get parentPayUpiApps =>
      'Opens GPay, PhonePe, Paytm or any UPI app on this phone. You approve the payment there with your UPI PIN.';

  @override
  String get parentPayAllInProgress =>
      'The rest of this bill is in a payment still in progress. If it does not go through, you can pay here again in about half an hour.';

  @override
  String get parentInProgressTitle => 'In progress';

  @override
  String parentInProgressStarted(String time) {
    return 'Started $time';
  }

  @override
  String get parentInProgressNote =>
      'Your bank has not confirmed these yet, so there is no need to pay again. Each moves to Receipts when the school receives it; one that does not go through takes no money and leaves this list.';

  @override
  String get parentResultsLabel => 'Results';

  @override
  String parentResultsLabelExam(String exam) {
    return 'Results · $exam';
  }

  @override
  String get parentResultsTitle => 'Results and report cards';

  @override
  String get parentResultsRowSub => 'Every exam, subject by subject';

  @override
  String parentResultsScored(String name, String percent, String exam) {
    return '$name scored $percent in $exam';
  }

  @override
  String parentResultsOut(String name, String exam) {
    return '$name\'s $exam results are out';
  }

  @override
  String parentResultsNone(String name) {
    return 'No results for $name yet';
  }

  @override
  String get parentResultsNoneSupport =>
      'Marks appear once the school publishes them.';

  @override
  String get parentResultsEmptyBody =>
      'When the school publishes an exam\'s marks, it appears here with a report card for each subject.';

  @override
  String parentResultsBest(String subject, String mark) {
    return 'Strongest in $subject ($mark)';
  }

  @override
  String parentResultsNeedsSupport(int count) {
    String _temp0 = intl.Intl.pluralLogic(
      count,
      locale: localeName,
      other: 'Needs support in $count subjects',
      one: 'Needs support in 1 subject',
    );
    return '$_temp0';
  }

  @override
  String parentResultsSubjects(int count) {
    String _temp0 = intl.Intl.pluralLogic(
      count,
      locale: localeName,
      other: '$count subjects',
      one: '1 subject',
    );
    return '$_temp0';
  }

  @override
  String parentResultsTrend(String values) {
    return 'Scores across exams: $values';
  }

  @override
  String get parentSeeResults => 'See report card';

  @override
  String get parentResultsNotShared =>
      'Results are not shared with this login. The school office can change that.';

  @override
  String get parentResultsExams => 'Exams';

  @override
  String parentResultsExamSub(int count, String date) {
    String _temp0 = intl.Intl.pluralLogic(
      count,
      locale: localeName,
      other: '$count subjects · published $date',
      one: '1 subject · published $date',
    );
    return '$_temp0';
  }

  @override
  String get parentResultsAcross => 'Across exams';

  @override
  String parentResultsUp(String name, String change, String exam) {
    return '$name is up $change since $exam';
  }

  @override
  String parentResultsDown(String name, String change, String exam) {
    return '$name is down $change since $exam';
  }

  @override
  String parentResultsSteady(String name) {
    return '$name is holding steady';
  }

  @override
  String parentResultsRange(String low, String high, int count) {
    return 'Between $low and $high over $count exams';
  }

  @override
  String get parentReportTitle => 'Report card';

  @override
  String get parentReportOverall => 'Overall';

  @override
  String parentReportTotal(String marks, String total) {
    return '$marks of $total marks';
  }

  @override
  String get parentReportTotalLabel => 'Total marks';

  @override
  String parentReportAbsences(int count) {
    String _temp0 = intl.Intl.pluralLogic(
      count,
      locale: localeName,
      other: 'absent for $count papers',
      one: 'absent for 1 paper',
    );
    return '$_temp0';
  }

  @override
  String get parentReportSubjects => 'Subjects';

  @override
  String parentReportSignedOff(String names) {
    return 'Signed off by $names';
  }

  @override
  String parentReportScale(String scale) {
    return 'Graded on $scale';
  }

  @override
  String parentReportPublished(String date) {
    return 'Published $date';
  }

  @override
  String get parentReportGoneTitle => 'This report card is not available';

  @override
  String get parentReportGoneBody =>
      'It may be for another child, or the school is correcting it. It comes back once it is published again.';

  @override
  String parentMarksOf(String marks, String total) {
    return '$marks / $total';
  }

  @override
  String get parentNotPassed => 'Below the pass mark';

  @override
  String parentTeacherRemark(String remark) {
    return '“$remark”';
  }

  @override
  String get parentMessagesLabel => 'Messages';

  @override
  String get parentMessagesNone => 'You\'re all caught up';

  @override
  String get parentMessagesNoneSupport =>
      'New messages from teachers and the school appear here.';

  @override
  String get parentMessagesSupport =>
      'From your children\'s teachers and the school';

  @override
  String get parentDayLabel => 'Today\'s timetable';

  @override
  String parentDayLessons(String name, int count) {
    String _temp0 = intl.Intl.pluralLogic(
      count,
      locale: localeName,
      other: '$count lessons',
      one: '1 lesson',
    );
    return '$name has $_temp0 today';
  }

  @override
  String parentDayHours(String from, String to) {
    return '$from to $to';
  }

  @override
  String parentDayStarts(String from, String to, String subject) {
    return '$from to $to · starts with $subject';
  }

  @override
  String parentDayAlso(String title) {
    return 'Also today: $title';
  }

  @override
  String parentDayClosed(String title) {
    return 'No school today: $title';
  }

  @override
  String parentDayClosedSupport(String name) {
    return '$name has no lessons today.';
  }

  @override
  String parentDayNone(String name) {
    return 'No lessons for $name today';
  }

  @override
  String get parentDayNoneSupport =>
      'Nothing is on the timetable for today. The school may not have published it yet.';

  @override
  String get parentDayNotShared =>
      'The timetable is not shared with this login. The school office can change that.';

  @override
  String get parentDayOffline =>
      'Today\'s timetable needs a connection. It will show here once you are back online.';

  @override
  String get parentOpenMessages => 'Open messages';

  @override
  String get parentHomeworkLabel => 'Homework';

  @override
  String parentHomeworkDue(String name, int count) {
    String _temp0 = intl.Intl.pluralLogic(
      count,
      locale: localeName,
      other: '$name has $count pieces of homework due',
      one: '$name has 1 piece of homework due',
    );
    return '$_temp0';
  }

  @override
  String parentHomeworkNone(String name) {
    return '$name has no homework due';
  }

  @override
  String parentHomeworkOverdue(int count) {
    String _temp0 = intl.Intl.pluralLogic(
      count,
      locale: localeName,
      other: '$count past their date',
      one: '1 past its date',
    );
    return '$_temp0';
  }

  @override
  String parentHomeworkNext(String title, String date) {
    return 'Next: $title, $date';
  }

  @override
  String get parentHomeworkComing => 'Arrives with the learning update';

  @override
  String get parentNoticesTitle => 'Notices';

  @override
  String get parentNoticesRowSub => 'Announcements from the school';

  @override
  String get parentNoticesNone => 'No notices yet';

  @override
  String get parentNoticesNoneBody =>
      'When the school posts an announcement - a holiday, a meeting, a change of timing - it appears here.';

  @override
  String get parentNoticesNotShared =>
      'Notices are not shared with this login. The school office can change that.';

  @override
  String parentNoticeBy(String author, String time) {
    return '$author · $time';
  }

  @override
  String get parentBusComingTitle => 'Live bus tracking is on its way';

  @override
  String parentBusComingBody(String name) {
    return 'Soon you will see where $name\'s bus is, how far it is from your stop, and when $name gets on and off - right here.';
  }

  @override
  String get parentBusComingBodyAny =>
      'Soon you will see where your child\'s bus is, how far it is from your stop, and when they get on and off - right here.';

  @override
  String get parentBusWhatYouSee => 'What you will see';

  @override
  String get parentBusLive => 'The bus on a map, live';

  @override
  String get parentBusLiveSub => 'Updated every few seconds while it runs';

  @override
  String get parentBusNear => 'A nudge before your stop';

  @override
  String get parentBusNearSub => '\"2 stops away\", so nobody waits in the sun';

  @override
  String get parentBusBoarded => 'Boarded and dropped';

  @override
  String get parentBusBoardedSub =>
      'When your child\'s card is read on the bus';

  @override
  String get parentBusMeanwhile =>
      'Until then, the school office has the route, the stops and the timings.';

  @override
  String get parentBusPicture => 'A bus on its way from home to school';

  @override
  String studentTodayGreeting(String greeting, String name) {
    return '$greeting, $name';
  }

  @override
  String get studentTodayError => 'Today didn\'t load';

  @override
  String get studentOfflineBody =>
      'This needs the internet. It loads as soon as you\'re back online.';

  @override
  String get studentNoPermissionBody =>
      'Your school decides what a pupil\'s login can show. Ask your class teacher about it.';

  @override
  String get studentNotPupilTitle => 'This login isn\'t linked to a pupil yet';

  @override
  String get studentNotPupilBody =>
      'Your timetable and results appear here once your school links this login to your record. Your courses already work.';

  @override
  String get studentReadError =>
      'We couldn\'t load this. Nothing was changed - try again in a moment.';

  @override
  String get studentComingSoonBody =>
      'This part of the app is coming soon. It will work offline like the rest.';

  @override
  String get studentYourDay => 'Your day';

  @override
  String get studentFullWeek => 'Full week';

  @override
  String studentDayLabel(String day) {
    return 'Today · $day';
  }

  @override
  String studentNowOn(String subject, String time) {
    return '$subject is on now, until $time';
  }

  @override
  String studentNextUp(String subject, String time) {
    return '$subject is next, at $time';
  }

  @override
  String studentThenNext(String subject, String time) {
    return 'then $subject at $time';
  }

  @override
  String studentLessonsLeft(int left, int total) {
    return '$left of $total lessons to go';
  }

  @override
  String get studentDayDone => 'That\'s all your lessons for today';

  @override
  String get studentNoLessonsToday => 'No lessons today';

  @override
  String studentNextSchoolDay(String subject, String day, String time) {
    return 'Next: $subject, $day at $time';
  }

  @override
  String studentDayRing(int done, int total) {
    return '$done of $total lessons done today';
  }

  @override
  String get studentLessonUnnamed => 'Lesson';

  @override
  String get studentNow => 'Now';

  @override
  String get studentBreak => 'Break';

  @override
  String get studentFreePeriod => 'Free period';

  @override
  String get studentTimetableTitle => 'Timetable';

  @override
  String get studentTimetableError => 'Your timetable didn\'t load';

  @override
  String get studentTimetableEmptyTitle => 'No timetable yet';

  @override
  String get studentTimetableEmptyBody =>
      'Your timetable appears here once your school publishes it.';

  @override
  String studentTimetableNoDay(String day) {
    return 'No lessons on $day';
  }

  @override
  String studentTimetableDay(String day, int count, String from, String to) {
    String _temp0 = intl.Intl.pluralLogic(
      count,
      locale: localeName,
      other: '$count lessons',
      one: '1 lesson',
    );
    return '$day · $_temp0, $from to $to';
  }

  @override
  String get studentHomeworkLabel => 'Homework · this week';

  @override
  String studentHomeworkDue(int count) {
    String _temp0 = intl.Intl.pluralLogic(
      count,
      locale: localeName,
      other: '$count pieces of homework to hand in',
      one: '1 piece of homework to hand in',
    );
    return '$_temp0';
  }

  @override
  String studentHomeworkNext(String subject, String title, String due) {
    return 'Next: $subject · $title, $due';
  }

  @override
  String get studentHomeworkAllDone => 'You\'re all caught up on homework';

  @override
  String get studentHomeworkNothingDue => 'Nothing due in the next 7 days';

  @override
  String studentHomeworkHandedIn(int done, int total) {
    return '$done of $total handed in';
  }

  @override
  String get studentHomeworkOpen => 'Open homework';

  @override
  String get studentHomeworkError => 'Homework didn\'t load';

  @override
  String get studentAllDone => 'All done';

  @override
  String get studentDueToday => 'due today';

  @override
  String get studentDueTomorrow => 'due tomorrow';

  @override
  String studentDueOn(String day) {
    return 'due $day';
  }

  @override
  String get studentOverdue => 'overdue';

  @override
  String studentDueTodayCount(int count) {
    return '$count due today';
  }

  @override
  String studentOverdueCount(int count) {
    return '$count overdue';
  }

  @override
  String get studentStreakLabel => 'Learning streak';

  @override
  String studentStreakSentence(int count) {
    String _temp0 = intl.Intl.pluralLogic(
      count,
      locale: localeName,
      other: '$count days of learning in a row',
      one: '1 day of learning in a row',
      zero: 'Start a streak today',
    );
    return '$_temp0';
  }

  @override
  String get studentStreakTodayDone => 'Today counts - see you tomorrow';

  @override
  String get studentStreakKeepGoing => 'Learn something today to keep it going';

  @override
  String studentStreakBest(int count) {
    return 'your best: $count days';
  }

  @override
  String get studentStreakPersonalBest => 'Your best yet';

  @override
  String studentStreakWeek(int count) {
    return 'Learned on $count of the last 7 days';
  }

  @override
  String studentStreakCelebrateTitle(int count) {
    return '$count-day streak!';
  }

  @override
  String studentStreakCelebrateBody(int count) {
    return 'You\'ve learned something every day for $count days. Keep it up!';
  }

  @override
  String get studentResultsTitle => 'Results';

  @override
  String studentResultsLabel(String exam) {
    return 'Results · $exam';
  }

  @override
  String studentResultsOut(String exam) {
    return 'Your $exam results are out';
  }

  @override
  String studentStrongest(String subject, String exam) {
    return '$subject is your strongest subject in $exam';
  }

  @override
  String studentOverallWas(String overall, String previous, String before) {
    return 'Overall $overall · $previous was $before';
  }

  @override
  String studentOverallOnly(String overall, int count) {
    String _temp0 = intl.Intl.pluralLogic(
      count,
      locale: localeName,
      other: 'Overall $overall across $count subjects',
      one: 'Overall $overall in 1 subject',
    );
    return '$_temp0';
  }

  @override
  String get studentSeeResults => 'See all results';

  @override
  String get studentResultsEmptyTitle => 'No results yet';

  @override
  String get studentResultsEmptyBody =>
      'Results appear here once your teachers publish them, after the head of department signs them off.';

  @override
  String get studentResultsNoPermissionTitle =>
      'Results aren\'t open to your login yet';

  @override
  String get studentResultsNoPermissionBody =>
      'Your school decides what a pupil\'s login can show. Ask your class teacher about it.';

  @override
  String get studentResultsError => 'Results didn\'t load';

  @override
  String studentExamOverall(String exam) {
    return '$exam · overall';
  }

  @override
  String studentScored(String overall, String exam) {
    return 'You scored $overall overall in $exam';
  }

  @override
  String studentVsPrevious(String previous, String before) {
    return '$previous: $before';
  }

  @override
  String studentStrongestLine(String subject) {
    return 'strongest: $subject';
  }

  @override
  String studentOverallTrend(String values) {
    return 'Overall across exams: $values';
  }

  @override
  String get studentBySubject => 'Subject by subject';

  @override
  String studentSubjectTrend(String subject, String values) {
    return '$subject across exams: $values';
  }

  @override
  String studentNextBand(String points, String grade) {
    return '$points more reaches $grade';
  }

  @override
  String get studentTopBand => 'Top grade - keep it up';

  @override
  String get studentAbsent => 'Absent';

  @override
  String get studentAbsentBody => 'No marks for this paper';

  @override
  String get studentNoGrade => 'No grade';

  @override
  String studentTeacherSays(String remark) {
    return '“$remark”';
  }

  @override
  String get studentGradeMeaningTitle => 'What your grade means';

  @override
  String get studentGradeMeaningBody =>
      'Your grade comes from your percentage, on the scale your school used when these results were published.';

  @override
  String get studentGradeMeaningError => 'The grade scale didn\'t load';

  @override
  String studentScaleName(String name, int revision) {
    return '$name · revision $revision';
  }

  @override
  String studentGradeRange(String from, String to) {
    return '$from–$to%';
  }

  @override
  String studentGradePoint(String point) {
    return 'grade point $point';
  }

  @override
  String get studentBelowPass => 'below the pass mark';

  @override
  String get studentNoticesTitle => 'From school';

  @override
  String get studentSeeAll => 'See all';

  @override
  String get studentNoticesEmptyTitle => 'No notices right now';

  @override
  String get studentNoticesEmptyBody =>
      'Notices from your school and class teacher appear here.';

  @override
  String get studentNoticesError => 'Notices didn\'t load';

  @override
  String studentNoticeFrom(String from, String when) {
    return '$from · $when';
  }

  @override
  String get studentPinned => 'Pinned';

  @override
  String studentPostedToday(String time) {
    return 'Today, $time';
  }

  @override
  String get studentPostedYesterday => 'Yesterday';

  @override
  String get studentClassError => 'Your class didn\'t load';

  @override
  String get studentClassUnplaced => 'Not placed in a class yet';

  @override
  String studentClassAdmission(String number) {
    return 'Admission no. $number';
  }

  @override
  String get studentClassInsightLabel => 'Your class · each week';

  @override
  String studentClassWeek(String subjects, String teachers) {
    return '$subjects with $teachers';
  }

  @override
  String studentSubjectsCount(int count) {
    String _temp0 = intl.Intl.pluralLogic(
      count,
      locale: localeName,
      other: '$count subjects',
      one: '1 subject',
    );
    return '$_temp0';
  }

  @override
  String studentTeachersCount(int count) {
    String _temp0 = intl.Intl.pluralLogic(
      count,
      locale: localeName,
      other: '$count teachers',
      one: '1 teacher',
    );
    return '$_temp0';
  }

  @override
  String studentLessonsAWeek(int count) {
    String _temp0 = intl.Intl.pluralLogic(
      count,
      locale: localeName,
      other: '$count lessons a week',
      one: '1 lesson a week',
    );
    return '$_temp0';
  }

  @override
  String studentMostOften(String subject, int count) {
    return 'most often $subject ($count)';
  }

  @override
  String studentSubjectLoad(String subject, int count) {
    return '$subject: $count a week';
  }

  @override
  String get studentTeachersTitle => 'Your teachers';

  @override
  String get studentTeachersEmpty =>
      'Your teachers appear here once the timetable names them.';

  @override
  String get studentClassAndSchool => 'Class and school';

  @override
  String get studentRowTimetable => 'The whole week, period by period';

  @override
  String get studentRowResults => 'Every exam, subject by subject';

  @override
  String get studentRowNotices => 'From your school and class teacher';

  @override
  String get studentClassmatesNote =>
      'Classmates aren\'t listed here: each pupil\'s record is private to them and their family.';

  @override
  String get studentAskParentTitle => 'Ask a parent to get this course';

  @override
  String get studentAskParentBody =>
      'Courses are bought by a parent or your school. Show them this course in their app.';

  @override
  String get studentBuyCheckFailed =>
      'We couldn\'t check who can buy this course. Nothing was bought - try again.';

  @override
  String get teacherOfflineBody =>
      'Your classes show here once the phone has connected once. After that they work without a signal.';

  @override
  String get teacherErrorTitle => 'Could not load your classes';

  @override
  String get teacherErrorBody =>
      'The school\'s server did not answer properly. Nothing on this phone was changed, so it is safe to try again.';

  @override
  String get teacherNoPermissionBody =>
      'Your role does not include attendance or student records. The school\'s admin can add them to your role.';

  @override
  String get teacherNoSectionsTitle => 'No classes yet';

  @override
  String get teacherNoSectionsBody =>
      'Your sections appear here once the school office places children in a class you teach.';

  @override
  String get teacherNoStudentsYet => 'Your sections have no children yet';

  @override
  String get teacherRegistersLabel => 'Registers · today';

  @override
  String get teacherRegistersAllTaken => 'Every register is taken for today';

  @override
  String teacherRegistersNone(int total) {
    String _temp0 = intl.Intl.pluralLogic(
      total,
      locale: localeName,
      other: 'None of your $total registers is taken yet',
      one: 'Today\'s register is not taken yet',
    );
    return '$_temp0';
  }

  @override
  String teacherRegistersSome(int taken, int total) {
    return '$taken of $total registers taken';
  }

  @override
  String teacherRegistersLeft(String sections) {
    return 'Still to take: $sections';
  }

  @override
  String teacherChildrenMarked(int marked, int children) {
    return '$marked of $children children marked';
  }

  @override
  String teacherTakeRegister(String section) {
    return 'Take $section\'s register';
  }

  @override
  String get teacherAttendanceLabel => 'Attendance · today';

  @override
  String teacherAttendanceToday(int percent) {
    return '$percent% of your children are in today';
  }

  @override
  String teacherAttendanceSoFar(int percent) {
    return '$percent% in so far today';
  }

  @override
  String teacherAttendanceLastDay(int percent) {
    return '$percent% were in on the last school day';
  }

  @override
  String teacherAttendanceAverage(int days, int percent) {
    String _temp0 = intl.Intl.pluralLogic(
      days,
      locale: localeName,
      other: 'Last $days school days: $percent% on average',
      one: 'The school day before: $percent%',
    );
    return '$_temp0';
  }

  @override
  String teacherAttendanceTrend(int days, int from, int to) {
    return 'In the room over the last $days school days, from $from% to $to%';
  }

  @override
  String get teacherMarkingLabel => 'Homework · to mark';

  @override
  String teacherMarkingCount(int count) {
    String _temp0 = intl.Intl.pluralLogic(
      count,
      locale: localeName,
      other: '$count submissions to mark',
      one: '1 submission to mark',
    );
    return '$_temp0';
  }

  @override
  String teacherMarkingAcross(int count) {
    String _temp0 = intl.Intl.pluralLogic(
      count,
      locale: localeName,
      other: '$count pieces of homework',
      one: '1 piece of homework',
    );
    return '$_temp0';
  }

  @override
  String teacherMarkingOldest(String day) {
    return 'oldest from $day';
  }

  @override
  String get teacherMarkingNone => 'Nothing waiting to be marked';

  @override
  String get teacherMarkingOpen => 'Start marking';

  @override
  String get teacherAlertsTitle => 'Needs a look';

  @override
  String teacherAlertAbsent(String name, int days) {
    return '$name has been absent $days days running';
  }

  @override
  String teacherAlertSince(String day) {
    return 'since $day';
  }

  @override
  String teacherAlertLastIn(String day) {
    return 'last in on $day';
  }

  @override
  String teacherAlertFailed(int count) {
    String _temp0 = intl.Intl.pluralLogic(
      count,
      locale: localeName,
      other: '$count marks were not sent',
      one: '1 mark was not sent',
    );
    return '$_temp0';
  }

  @override
  String teacherAlertConflict(int count) {
    String _temp0 = intl.Intl.pluralLogic(
      count,
      locale: localeName,
      other: 'The school kept different marks for $count children',
      one: 'The school kept a different mark for 1 child',
    );
    return '$_temp0';
  }

  @override
  String get teacherAlertOpenRegister => 'Open the register to see it';

  @override
  String get teacherPeriodsTitle => 'Your periods today';

  @override
  String get teacherNoPeriods => 'No lessons on your timetable today';

  @override
  String get teacherPeriodNow => 'Now';

  @override
  String get teacherPeriodCover => 'Cover';

  @override
  String get teacherTimetablePending =>
      'Your periods will show here once the school\'s timetable reaches the app.';

  @override
  String get teacherSectionsTitle => 'Your sections';

  @override
  String get teacherClassTeacher => 'Class teacher';

  @override
  String teacherStudents(int count) {
    String _temp0 = intl.Intl.pluralLogic(
      count,
      locale: localeName,
      other: '$count children',
      one: '1 child',
      zero: 'No children',
    );
    return '$_temp0';
  }

  @override
  String teacherRoom(String room) {
    return 'Room $room';
  }

  @override
  String get teacherRegisterTaken => 'Register taken';

  @override
  String teacherRegisterTakenAt(String time) {
    return 'Taken · last saved at $time';
  }

  @override
  String get teacherRegisterNotTaken => 'Not taken';

  @override
  String teacherRegisterPartial(int marked, int total) {
    return '$marked of $total marked';
  }

  @override
  String get teacherPillTaken => 'Taken';

  @override
  String get teacherPillWaiting => 'To send';

  @override
  String teacherPillPartial(int marked, int total) {
    return '$marked/$total';
  }

  @override
  String get teacherRegisterNew =>
      'Not taken yet. Everyone starts present: tap anyone who is not here.';

  @override
  String get teacherAttendanceTitle => 'Attendance';

  @override
  String get teacherChooseSection => 'Section';

  @override
  String get teacherDateToday => 'Today';

  @override
  String get teacherDateYesterday => 'Yesterday';

  @override
  String get teacherPreviousDay => 'Previous day';

  @override
  String get teacherNextDay => 'Next day';

  @override
  String teacherPastDayNotice(String day) {
    return 'You are looking at the register for $day. A change here corrects that day.';
  }

  @override
  String teacherEmptySectionTitle(String section) {
    return 'No children in $section yet';
  }

  @override
  String get teacherEmptySectionBody =>
      'Children appear here once the school office places them in this section.';

  @override
  String teacherOfTotal(int total) {
    return 'of $total';
  }

  @override
  String teacherSummarySemantics(int present, int absent, int late, int total) {
    return '$present present, $absent absent, $late late, of $total';
  }

  @override
  String teacherMarksWaiting(int count) {
    String _temp0 = intl.Intl.pluralLogic(
      count,
      locale: localeName,
      other: '$count marks will send when online',
      one: '1 mark will send when online',
    );
    return '$_temp0';
  }

  @override
  String get teacherAllPresent => 'All present';

  @override
  String get teacherAllAbsent => 'All absent';

  @override
  String get teacherUndoChanges => 'Undo changes';

  @override
  String teacherSubmitRegister(int count) {
    return 'Submit register · $count';
  }

  @override
  String teacherSaveChanges(int count) {
    String _temp0 = intl.Intl.pluralLogic(
      count,
      locale: localeName,
      other: 'Save $count changes',
      one: 'Save 1 change',
    );
    return '$_temp0';
  }

  @override
  String teacherConfirmTitle(String section) {
    return 'Register taken for $section';
  }

  @override
  String teacherConfirmBody(int present, int absent, int late) {
    return '$present present · $absent absent · $late late';
  }

  @override
  String get teacherConfirmSent => 'Sent to the school';

  @override
  String get teacherRowChanged => 'Changed · not submitted yet';

  @override
  String get teacherRowNotSent => 'Not sent. Try again, or discard the change.';

  @override
  String get teacherConflictOk => 'Got it';

  @override
  String get teacherMarkedByBus => 'From the bus · the register confirms it';

  @override
  String get teacherMarkedByGate =>
      'From the gate reader · the register confirms it';

  @override
  String get teacherHintMarkAbsent => 'Double tap to mark absent';

  @override
  String get teacherHintMarkPresent => 'Double tap to mark present';

  @override
  String get teacherActionPresent => 'Mark present';

  @override
  String get teacherActionAbsent => 'Mark absent';

  @override
  String get teacherActionLate => 'Mark late';

  @override
  String get teacherActionRemark => 'Add a remark';

  @override
  String get teacherSwipeRemark => 'Remark';

  @override
  String teacherRemarkFor(String day) {
    return 'Remark for $day';
  }

  @override
  String get teacherRemarkLabel => 'Remark';

  @override
  String get teacherRemarkHint => 'e.g. Left at noon, dentist';

  @override
  String get teacherRemarkHelp =>
      'Goes with the register when you submit. Parents may ask about it, so keep it to the facts.';

  @override
  String get teacherRemarkKept =>
      'A remark already saved stays unless you remove it.';

  @override
  String get teacherRemarkRemove => 'Remove the saved remark';

  @override
  String get teacherClassTitle => 'Class';

  @override
  String get teacherSearchHint => 'Search your students';

  @override
  String teacherSearchEmpty(String query) {
    return 'No child in your classes matches “$query”';
  }

  @override
  String get teacherSectionGoneTitle => 'This section is not one of yours';

  @override
  String get teacherGoneBody =>
      'They may have moved, or your access changed. The school office can tell you more.';

  @override
  String get teacherRosterTitle => 'Children';

  @override
  String get teacherEnrolled => 'Enrolled in this section';

  @override
  String teacherCapacity(int capacity) {
    return 'Room for $capacity';
  }

  @override
  String get teacherThisWeek => 'This week';

  @override
  String teacherLastWeek(int percent) {
    return 'Last week $percent%';
  }

  @override
  String get teacherNoMarksLastWeek => 'No marks last week';

  @override
  String get teacherNoMarksYet => 'No attendance marked yet';

  @override
  String teacherAttendedShare(int percent, int weeks) {
    return 'in the room $percent% of the time over the last $weeks weeks';
  }

  @override
  String get teacherStudentTitle => 'Student';

  @override
  String get teacherStudentGoneTitle => 'This child is not in your classes';

  @override
  String teacherAdmissionNo(String number) {
    return 'Adm. $number';
  }

  @override
  String teacherStudentAttendanceLabel(int weeks) {
    return 'Attendance · last $weeks weeks';
  }

  @override
  String teacherStudentInRoom(int attended, int days) {
    return 'In the room $attended of $days school days';
  }

  @override
  String teacherPercentOfDays(int percent) {
    return '$percent% of the days marked · this week below';
  }

  @override
  String get teacherRecentAbsences => 'Recent absences and late days';

  @override
  String get teacherNoAbsences => 'Not absent or late in the last six weeks';

  @override
  String get teacherMedicalNote => 'Medical note';

  @override
  String get teacherCounsellorNote => 'Counsellor\'s note';

  @override
  String get teacherDetails => 'Details';

  @override
  String teacherBorn(int age) {
    return 'Date of birth · $age years old';
  }

  @override
  String get teacherGender => 'Gender';

  @override
  String get teacherStatus => 'Status';

  @override
  String get teacherStatusEnrolled => 'Enrolled';

  @override
  String get teacherStatusSuspended => 'Suspended';

  @override
  String get teacherStatusWithdrawn => 'Withdrawn';

  @override
  String get teacherStatusAlumni => 'Alumni';

  @override
  String get teacherMaskNote =>
      'You see what your role allows. Some details are kept for the school office.';

  @override
  String get learnPreviewLabel => 'Preview:';

  @override
  String get learnComingTitle => 'Coming soon';

  @override
  String get learnComingBody =>
      'The school\'s system does not offer this yet. It will appear here on its own when it does.';

  @override
  String get learnOfflineGeneric =>
      'This will show here when the connection is back.';

  @override
  String learnDueLate(int days) {
    String _temp0 = intl.Intl.pluralLogic(
      days,
      locale: localeName,
      other: '$days days late',
      one: '1 day late',
    );
    return '$_temp0';
  }

  @override
  String learnDueToday(String time) {
    return 'Due today, $time';
  }

  @override
  String learnDueTomorrow(String time) {
    return 'Due tomorrow, $time';
  }

  @override
  String learnDueOn(String day) {
    return 'Due $day';
  }

  @override
  String learnDueWas(String day) {
    return 'Was due $day';
  }

  @override
  String get learnHwQueued => 'Handed in · will send';

  @override
  String get learnHwChecked => 'Checked';

  @override
  String learnHwMarks(String marks, int max) {
    return '$marks / $max';
  }

  @override
  String get learnHwSubmitted => 'Handed in';

  @override
  String get learnHwSubmittedLate => 'Handed in late';

  @override
  String get learnHwReturned => 'Redo';

  @override
  String get learnHwOverdue => 'Overdue';

  @override
  String get learnHwDueToday => 'Due today';

  @override
  String get learnHwToDo => 'To do';

  @override
  String learnWhenToday(String time) {
    return 'today, $time';
  }

  @override
  String learnWhenTomorrow(String time) {
    return 'tomorrow, $time';
  }

  @override
  String learnHwAssignmentOf(String subject) {
    return 'Assignment · $subject';
  }

  @override
  String learnHwSetBy(String name) {
    return 'Set by $name';
  }

  @override
  String get learnHwTabSubtitle => 'Due, handed in and marked';

  @override
  String get learnHwErrorTitle => 'Could not load the homework';

  @override
  String get learnNoStudentTitle => 'No student record on this login';

  @override
  String get learnNoStudentBody =>
      'This account is not linked to a student yet. The school office can link it.';

  @override
  String get learnHwPreview =>
      'sample homework, so you can try this screen. Nothing here reaches the school.';

  @override
  String get learnHwComingTitle => 'Homework is coming to the app';

  @override
  String get learnHwComingBody =>
      'Homework from your teachers will appear here as soon as the school\'s system offers it. Until then it is shared in class.';

  @override
  String learnHwFilterTodo(int count) {
    return 'To do · $count';
  }

  @override
  String learnHwFilterHandedIn(int count) {
    return 'Handed in · $count';
  }

  @override
  String learnHwFilterMarked(int count) {
    return 'Marked · $count';
  }

  @override
  String get learnHwAllDoneTitle => 'All caught up!';

  @override
  String get learnHwAllDoneBody =>
      'Nothing left to do. New homework from your teachers will appear here.';

  @override
  String get learnHwNoneWaitingTitle => 'Nothing waiting for a teacher';

  @override
  String get learnHwNoneWaitingBody =>
      'Work you hand in waits here until it is marked.';

  @override
  String get learnHwNoneMarkedTitle => 'Nothing marked yet';

  @override
  String get learnHwNoneMarkedBody =>
      'Marks and your teachers\' notes will show here.';

  @override
  String get learnHwWeekLabel => 'Homework · this week';

  @override
  String get learnHwWeekClear => 'You are all caught up this week.';

  @override
  String learnHwWeekOnlyLate(int count) {
    String _temp0 = intl.Intl.pluralLogic(
      count,
      locale: localeName,
      other: '$count pieces are late. Hand them in today.',
      one: '1 piece is late. Hand it in today.',
    );
    return '$_temp0';
  }

  @override
  String learnHwWeekNext(int count, String subject, String when) {
    String _temp0 = intl.Intl.pluralLogic(
      count,
      locale: localeName,
      other: '$count pieces due',
      one: '1 piece due',
    );
    return '$_temp0. Next is $subject, $when.';
  }

  @override
  String learnHwWeekDone(int done, int total) {
    return '$done of $total this week handed in';
  }

  @override
  String learnHwWeekLate(int count) {
    String _temp0 = intl.Intl.pluralLogic(
      count,
      locale: localeName,
      other: '$count are overdue',
      one: '1 is overdue',
    );
    return '$_temp0';
  }

  @override
  String get learnHwAssignment => 'Assignment';

  @override
  String get learnHwHomework => 'Homework';

  @override
  String get learnHwNotFoundTitle => 'This homework is not here any more';

  @override
  String get learnHwNotFoundBody =>
      'The teacher may have taken it down. Pull down on the list to refresh it.';

  @override
  String learnHwOutOf(int max) {
    return 'Out of $max';
  }

  @override
  String learnHwSetByOn(String name, String day) {
    return 'Set by $name on $day';
  }

  @override
  String get learnHwReturnedTitle => 'Sent back to do again';

  @override
  String get learnHwHandedInQueued => 'Handed in on this phone';

  @override
  String learnHwHandedInAt(String day, String time) {
    return 'Handed in $day, $time';
  }

  @override
  String get learnHwParentNotYet => 'Not handed in yet.';

  @override
  String get learnHwResult => 'Result';

  @override
  String learnHwNoteBy(String name) {
    return 'From $name';
  }

  @override
  String get learnHwAttachFailed => 'Could not attach that. Try again.';

  @override
  String get learnHwYourAnswer => 'Your answer';

  @override
  String get learnHwAnswerHint =>
      'Type your answer, or add photos of your notebook';

  @override
  String get learnHwTakePhoto => 'Take a photo';

  @override
  String get learnHwFromGallery => 'Gallery';

  @override
  String get learnHwAttachFile => 'Attach a file';

  @override
  String get learnHwDraftHint =>
      'Your answer is saved on this phone as you go.';

  @override
  String learnHwDraftSaved(String time) {
    return 'Draft saved on this phone at $time';
  }

  @override
  String get learnHwLateNotice =>
      'This is past its due date. Your teacher will see it was handed in late.';

  @override
  String get learnHwHandIn => 'Hand in';

  @override
  String get learnHwRemove => 'Remove';

  @override
  String get learnHwTeacherSubtitle => 'Set, collect and mark';

  @override
  String get learnHwTeacherPreview =>
      'sample classes and hand-ins, so you can try marking. Nothing here reaches pupils.';

  @override
  String get learnHwTeacherComingBody =>
      'Setting and marking homework on the phone will appear here as soon as the school\'s system offers it.';

  @override
  String get learnMarkLabel => 'Marking';

  @override
  String get learnMarkNone => 'Nothing waiting to be marked.';

  @override
  String get learnMarkNoneSupport => 'New hand-ins will wait here for you.';

  @override
  String learnMarkWaiting(int count, String title) {
    String _temp0 = intl.Intl.pluralLogic(
      count,
      locale: localeName,
      other: '$count hand-ins to mark',
      one: '1 hand-in to mark',
    );
    return '$_temp0, most on $title.';
  }

  @override
  String learnMarkAcross(int count) {
    String _temp0 = intl.Intl.pluralLogic(
      count,
      locale: localeName,
      other: 'Across $count pieces of homework',
      one: 'On 1 piece of homework',
    );
    return '$_temp0';
  }

  @override
  String get learnMarkStart => 'Start marking';

  @override
  String learnMarkRing(int marked, int total) {
    return '$marked of $total hand-ins marked';
  }

  @override
  String get learnHwSetNew => 'Set homework';

  @override
  String get learnMarkSection => 'To mark';

  @override
  String get learnHwAllSet => 'Everything you set';

  @override
  String get learnHwTeacherEmptyTitle => 'No homework set yet';

  @override
  String get learnHwTeacherEmptyBody =>
      'Homework you set for your sections appears here, with who handed in and who is marked.';

  @override
  String learnSetCounts(int marked, int toMark, int missing) {
    return '$marked marked · $toMark to mark · $missing not in';
  }

  @override
  String learnMarkCount(int count) {
    return 'Mark $count';
  }

  @override
  String get learnMarkTitle => 'Marking';

  @override
  String learnMarkPosition(int index, int total) {
    return '$index of $total';
  }

  @override
  String get learnMarkErrorTitle => 'Could not load the hand-ins';

  @override
  String get learnMarkEmptyTitle => 'Nothing handed in yet';

  @override
  String get learnMarkEmptyBody =>
      'Hand-ins arrive here as pupils send them, in the order they come.';

  @override
  String get learnMarkSayWhy => 'Write what to fix before sending it back.';

  @override
  String get learnMarkPhraseWell => 'Well done.';

  @override
  String get learnMarkPhraseWorking => 'Show your working.';

  @override
  String get learnMarkPhraseNeat => 'Neat and clear.';

  @override
  String get learnMarkPhraseCheck => 'Check your answer again.';

  @override
  String get learnMarkPhraseSeeMe => 'See me in class.';

  @override
  String get learnMarkLate => 'Late';

  @override
  String get learnMarkCheckedOnly => 'Checked, not scored';

  @override
  String get learnMarkGive => 'Marks';

  @override
  String get learnMarkFeedbackHint => 'A note for the pupil (optional)';

  @override
  String get learnMarkUpdate => 'Update';

  @override
  String get learnMarkSaveNext => 'Save and next';

  @override
  String get learnMarkSendBack => 'Send back to redo';

  @override
  String get learnMarkLess => 'One less';

  @override
  String get learnMarkMore => 'One more';

  @override
  String get learnMarkAllDoneTitle => 'All marked';

  @override
  String get learnMarkSomeLeftTitle => 'Some still to mark';

  @override
  String get learnMarkBack => 'Back to homework';

  @override
  String learnSetDone(String sections) {
    return 'Set for $sections. Pupils see it once it is sent.';
  }

  @override
  String get learnSetOffline =>
      'No connection. It will be set as soon as there is one.';

  @override
  String get learnSetTitle => 'What to do';

  @override
  String get learnSetTitleHint => 'Exercise 4.2, questions 1 to 8';

  @override
  String get learnSetRequired => 'Needed';

  @override
  String get learnSetSubject => 'Subject';

  @override
  String get learnSetFor => 'For';

  @override
  String get learnSetNoSections =>
      'No sections on this phone yet. They arrive with the next sync.';

  @override
  String get learnSetPickSection => 'Pick at least one section.';

  @override
  String get learnSetDue => 'Due';

  @override
  String get learnSetMarks => 'Out of';

  @override
  String get learnSetNoMarks => 'No marks';

  @override
  String get learnSetHandIn => 'Pupils hand in';

  @override
  String get learnSetFormatText => 'Typed answer';

  @override
  String get learnSetFormatPhoto => 'Photos';

  @override
  String get learnSetFormatFile => 'Files';

  @override
  String get learnSetInstructions => 'Instructions';

  @override
  String get learnSetInstructionsHint => 'What a good answer looks like';

  @override
  String get learnPracticeSubtitle => 'A few minutes a day';

  @override
  String get learnPracticeErrorTitle => 'Could not load practice';

  @override
  String get learnPracticePreview =>
      'sample practice sets, so you can try this screen. Your streak and scores stay on this phone.';

  @override
  String get learnPracticeComingTitle => 'Practice is coming to the app';

  @override
  String get learnPracticeComingBody =>
      'Practice sets from your teachers will appear here as soon as the school\'s system offers them.';

  @override
  String get learnPracticeSuggested => 'Suggested for you';

  @override
  String get learnPracticeFromTeachers => 'From your teachers';

  @override
  String get learnPracticeEmptyTitle => 'No practice sets yet';

  @override
  String get learnPracticeEmptyBody =>
      'When your teachers share practice, it appears here. A few minutes a day builds a streak.';

  @override
  String get learnPracticeBadges => 'Badges';

  @override
  String get learnPracticeStreakLabel => 'Your practice streak';

  @override
  String get learnPracticeStreakStart => 'Practise today to start a streak.';

  @override
  String learnPracticeStreakKept(int days) {
    String _temp0 = intl.Intl.pluralLogic(
      days,
      locale: localeName,
      other: '$days days in a row. Kept for today!',
      one: 'Day 1 done. Come back tomorrow!',
    );
    return '$_temp0';
  }

  @override
  String learnPracticeStreakKeep(int days) {
    String _temp0 = intl.Intl.pluralLogic(
      days,
      locale: localeName,
      other: 'Practise today to keep your $days days going.',
      one: 'Practise today to make it 2 days.',
    );
    return '$_temp0';
  }

  @override
  String learnPracticeNow(int minutes) {
    return 'Practise now · $minutes min';
  }

  @override
  String learnPracticeDayDone(String day) {
    return '$day: practised';
  }

  @override
  String learnPracticeDayNot(String day) {
    return '$day: no practice';
  }

  @override
  String get learnPracticeWeekLabel => 'Practice · this week';

  @override
  String get learnPracticeWeekNone => 'No right answers yet this week.';

  @override
  String learnPracticeWeekRight(int count) {
    String _temp0 = intl.Intl.pluralLogic(
      count,
      locale: localeName,
      other: '$count right answers this week.',
      one: '1 right answer this week.',
    );
    return '$_temp0';
  }

  @override
  String get learnPracticeWeekHint => 'One short set a day adds up fast.';

  @override
  String learnPracticeWeekVs(int count) {
    return 'Last week: $count';
  }

  @override
  String learnPracticeSize(int count, int minutes) {
    String _temp0 = intl.Intl.pluralLogic(
      count,
      locale: localeName,
      other: '$count questions',
      one: '1 question',
    );
    return '$_temp0 · about $minutes min';
  }

  @override
  String get learnPracticeNew => 'New';

  @override
  String learnPracticeBest(int percent) {
    return 'Best score $percent percent';
  }

  @override
  String get learnPracticeStart => 'Start';

  @override
  String get learnPracticeAgain => 'Try again';

  @override
  String get learnBadgeFirst => 'First set';

  @override
  String get learnBadgeStreak3 => '3 days in a row';

  @override
  String get learnBadgePerfect => 'Perfect score';

  @override
  String get learnBadgeStreak7 => '7 days in a row';

  @override
  String get learnPracticeRight => 'Right!';

  @override
  String learnPracticeWrong(String answer) {
    return 'Not quite. The answer is $answer.';
  }

  @override
  String get learnPracticePerfect => 'Perfect score!';

  @override
  String get learnPracticeGreat => 'Great work!';

  @override
  String learnPracticeCelebrate(int correct, int total, int streak) {
    String _temp0 = intl.Intl.pluralLogic(
      streak,
      locale: localeName,
      other: '$streak days in a row.',
      one: 'Day 1 of your streak.',
      zero: 'Keep going!',
    );
    return '$correct of $total right. $_temp0';
  }

  @override
  String learnPracticeStreakGrew(int days) {
    return '$days days in a row!';
  }

  @override
  String learnPracticeQuestionOf(int index, int total) {
    return 'Question $index of $total';
  }

  @override
  String get learnPracticeGoneTitle => 'This set is not here any more';

  @override
  String get learnPracticeGoneBody =>
      'Go back to Practice to see what is there now.';

  @override
  String get learnPracticeSeeScore => 'See my score';

  @override
  String get learnPracticeNext => 'Next question';

  @override
  String get learnPracticeKept =>
      'Answer saved. You will see what was right when you finish.';

  @override
  String get learnPracticeQueuedTitle => 'Saved on this phone';

  @override
  String get learnPracticeQueuedBody =>
      'There is no signal right now. Your answers will be sent and marked as soon as you are back online, and your score will be here then.';

  @override
  String get learnPracticeRightAnswer => 'the right answer';

  @override
  String get learnPracticeYourAnswer => 'your answer';

  @override
  String learnPracticeScore(int correct, int total) {
    return '$correct of $total right';
  }

  @override
  String get learnPracticeFirstGo => 'Your first go at this set.';

  @override
  String learnPracticeNewBest(int percent) {
    return 'A new best! Before, it was $percent%.';
  }

  @override
  String learnPracticeBestWas(int percent) {
    return 'Your best is $percent%.';
  }

  @override
  String get learnPracticeLookAgain => 'Worth another look';

  @override
  String learnPracticeAnswerIs(String answer) {
    return 'Answer: $answer';
  }

  @override
  String get learnLibTitle => 'Library';

  @override
  String get learnLibAll => 'All';

  @override
  String get learnLibVideos => 'Videos';

  @override
  String get learnLibNotes => 'Notes';

  @override
  String get learnLibQuestions => 'Question banks';

  @override
  String get learnLibSearchHint => 'Search the library';

  @override
  String get learnLibErrorTitle => 'Could not load the library';

  @override
  String get learnLibOfflineBody =>
      'The library will show here when the connection is back. Notes you save can be read with no signal.';

  @override
  String get learnLibOfflineSaved =>
      'You are offline. What is saved on this phone is above, ready to read.';

  @override
  String get learnLibNoMatchTitle => 'Nothing matches';

  @override
  String get learnLibNoMatchBody => 'Try other words, or fewer filters.';

  @override
  String get learnLibEmptyTitle => 'The library is empty';

  @override
  String get learnLibEmptyBody =>
      'Videos and notes from teachers appear here once the school approves them.';

  @override
  String learnLibSaved(int count) {
    return 'Saved on this phone · $count';
  }

  @override
  String learnLibSavedMeta(String size) {
    return 'Reads offline · $size';
  }

  @override
  String get learnLibPending => 'Awaiting review';

  @override
  String get learnLibRejected => 'Turned down';

  @override
  String get learnLibSavedLabel => 'Saved on this phone';

  @override
  String get learnLibAi => 'AI notes';

  @override
  String get learnLibKindVideo => 'Video';

  @override
  String get learnLibKindNotes => 'Notes';

  @override
  String get learnLibKindQuestions => 'Question bank';

  @override
  String get learnLibKindPack => 'Pack';

  @override
  String get learnLibKindCheckpoint => 'Checkpoint';

  @override
  String get learnLibItemErrorTitle => 'Could not open this';

  @override
  String get learnLibSaveOffline =>
      'No connection. Saving needs one, just once.';

  @override
  String get learnLibPremium =>
      'This is part of a paid course. A seat on the course opens it.';

  @override
  String get learnLibSaveFailed => 'Could not save it. Try again in a moment.';

  @override
  String get learnLibPremiumPill => 'Course';

  @override
  String learnLibBy(String name) {
    return 'By $name';
  }

  @override
  String learnLibApprovedBy(String name) {
    return 'Made by AI, checked and approved by $name';
  }

  @override
  String get learnLibPendingBody =>
      'Waiting for the school to review it. Pupils and parents cannot see it yet.';

  @override
  String get learnLibRejectedTitle => 'Turned down in review';

  @override
  String get learnLibProgressLabel => 'On this phone';

  @override
  String get learnLibProgressDone => 'Watched to the end.';

  @override
  String learnLibProgressAt(String time) {
    return 'Watched up to $time.';
  }

  @override
  String get learnLibNoMedia =>
      'The file has not been uploaded yet, so there is nothing to open.';

  @override
  String get learnLibWatch => 'Watch';

  @override
  String get learnLibResume => 'Carry on watching';

  @override
  String get learnLibRead => 'Read';

  @override
  String get learnLibSaveAndRead => 'Save and read';

  @override
  String get learnLibRemove => 'Remove from this phone';

  @override
  String get learnLibSaveHint =>
      'Saved notes open with no signal, until you remove them or sign out.';

  @override
  String get learnLibSearchInside => 'Search inside this lesson';

  @override
  String get learnLibSearchInsideHint => 'A word the teacher said';

  @override
  String get learnLibSearchNone => 'Nothing in this lesson matches.';

  @override
  String get learnLibReaderTitle => 'Reader';

  @override
  String learnLibReaderPages(int count) {
    String _temp0 = intl.Intl.pluralLogic(
      count,
      locale: localeName,
      other: '$count pages',
      one: '1 page',
    );
    return '$_temp0 · saved on this phone';
  }

  @override
  String learnLibReaderPage(int page, int total) {
    return 'Page $page of $total';
  }

  @override
  String get learnLibNotSavedTitle => 'Not saved on this phone';

  @override
  String get learnLibNotSavedBody =>
      'Open it from the library and save it to read here.';

  @override
  String get learnLibCannotShowTitle => 'This phone cannot show it here';

  @override
  String get learnLibCannotShowBody =>
      'It is saved, but it is not a kind of file the app can open yet.';

  @override
  String get learnLibReaderError => 'Could not open the pages';

  @override
  String get learnAgoNow => 'now';

  @override
  String learnAgoMinutes(int count) {
    return '$count m';
  }

  @override
  String learnAgoHours(int count) {
    return '$count h';
  }

  @override
  String learnAgoDays(int count) {
    return '$count d';
  }

  @override
  String get learnDoubtAsk => 'Ask a doubt';

  @override
  String get learnDoubtAskSubtitle =>
      'Your teacher answers in the class channel. Classmates can see it too.';

  @override
  String get learnDoubtErrorTitle => 'Could not load the doubts';

  @override
  String learnDoubtOpen(int count) {
    return 'Open · $count';
  }

  @override
  String learnDoubtAnswered(int count) {
    return 'Answered · $count';
  }

  @override
  String learnDoubtWaiting(int count) {
    return 'Waiting groups · $count';
  }

  @override
  String get learnDoubtNoneOpenTitle => 'No open doubts';

  @override
  String get learnDoubtNoneOpenBody =>
      'Stuck on something? Ask - your teacher answers here.';

  @override
  String get learnDoubtNoneOpenStaff =>
      'Every doubt in your channels has an answer.';

  @override
  String get learnDoubtNoneAnsweredTitle => 'Nothing answered yet';

  @override
  String get learnDoubtNoneAnsweredBody =>
      'Doubts move here once a teacher has replied.';

  @override
  String get learnDoubtYours => 'You asked';

  @override
  String get learnDoubtAnsweredPill => 'Answered';

  @override
  String get learnDoubtOpenPill => 'Open';

  @override
  String learnGroupTakenOn(String name) {
    return 'You are now moderating $name.';
  }

  @override
  String get learnNeedsConnection =>
      'This needs a connection. Try again when you are back online.';

  @override
  String get learnGroupTakeOnFailed =>
      'Could not take it on. Someone may have already.';

  @override
  String get learnGroupNoneWaitingTitle => 'No groups waiting';

  @override
  String get learnGroupNoneWaitingBody =>
      'When pupils ask for a study group, it waits here for a teacher.';

  @override
  String get learnGroupTakeOnHint =>
      'Taking it on seats you as its moderator. It opens for messages then.';

  @override
  String get learnGroupTakeOn => 'Take it on';

  @override
  String get learnDoubtAsked =>
      'Asked. It shows in your doubts until a teacher answers.';

  @override
  String get learnDoubtNowhereTitle => 'No class channel yet';

  @override
  String get learnDoubtNowhereBody =>
      'Doubts are asked in your class channel. The school adds you to it.';

  @override
  String get learnDoubtHint =>
      'What are you stuck on? Say which question or page.';

  @override
  String get learnDoubtSend => 'Ask';

  @override
  String get learnDoubtTitle => 'Doubt';

  @override
  String get learnDoubtGoneTitle => 'This doubt is not here any more';

  @override
  String get learnDoubtGoneBody =>
      'It may have been taken back. Go back to see the others.';

  @override
  String learnGroupModeratedBy(String name) {
    return 'Moderated by $name. Teachers and the school office can read this.';
  }

  @override
  String get learnDoubtNoAnswerYet =>
      'No answer yet. Your teacher has been told.';

  @override
  String get learnGroupReadOnlyTitle => 'You can read this';

  @override
  String get learnGroupReadOnlyBody => 'Only members of this group post here.';

  @override
  String get learnGroupArchivedTitle => 'This group has ended';

  @override
  String get learnGroupArchivedBody => 'Its messages stay here to read.';

  @override
  String get learnGroupMessageActions => 'Message';

  @override
  String get learnGroupReply => 'Reply';

  @override
  String get learnGroupWithdraw => 'Take back this message';

  @override
  String get learnGroupWithdrawHint =>
      'As the moderator. Its place stays, its words go.';

  @override
  String get learnGroupWithdrawWhy => 'Say why. It is kept with the record.';

  @override
  String get learnGroupWithdrawReasonHint =>
      'For example: shared a phone number';

  @override
  String get learnGroupWithdrawn => 'Message taken back.';

  @override
  String get learnGroupWithdrawFailed => 'Could not take it back. Try again.';

  @override
  String get learnGroupTitle => 'Study group';

  @override
  String get learnGroupErrorTitle => 'Could not load the groups';

  @override
  String get learnGroupEmptyTitle => 'No messages yet';

  @override
  String get learnGroupEmptyBody =>
      'Say hello, or share what you are working on.';

  @override
  String get learnGroupSendFailed => 'A message did not send.';

  @override
  String get learnGroupRequest => 'Ask for a study group';

  @override
  String get learnGroupNoneTitle => 'No groups yet';

  @override
  String get learnGroupNoneBody =>
      'Study groups are moderated by a teacher. Ask the school for one.';

  @override
  String get learnGroupNoneStaff =>
      'Groups and class channels you are part of appear here.';

  @override
  String get learnGroupClassChannel => 'Class channel';

  @override
  String get learnGroupStudyGroup => 'Study group';

  @override
  String get learnGroupWaitingSection => 'Waiting for a teacher';

  @override
  String get learnGroupRequestSubtitle =>
      'A teacher takes it on and moderates it. Until then it stays empty.';

  @override
  String get learnGroupRequested => 'Asked. A teacher will take it on.';

  @override
  String get learnGroupRequestFailed => 'Could not ask for it. Try again.';

  @override
  String get learnGroupNoCampus =>
      'A study group belongs to your campus, and this account is not in a class channel there yet.';

  @override
  String get learnGroupName => 'Name';

  @override
  String get learnGroupNameHint => 'Board practice · Class 10';

  @override
  String get learnGroupTopic => 'What it is for';

  @override
  String get learnGroupTopicHint => 'Weekend practice before the boards';

  @override
  String get learnGroupRequestNote =>
      'Every study group is moderated by a teacher, who can read every message.';

  @override
  String get learnGroupRequestSend => 'Send the request';

  @override
  String get learnCoursesErrorTitle => 'Could not load the courses';

  @override
  String get learnCoursesNoneSelf => 'You are not on a course yet';

  @override
  String learnCoursesNone(String name) {
    return '$name is not on a course yet';
  }

  @override
  String get learnCoursesNoneBody =>
      'Courses the school enrols the class on, and any you buy, appear here with their progress.';

  @override
  String get learnCourseTitle => 'Course';

  @override
  String get learnLessonByLesson => 'Lesson by lesson';

  @override
  String get learnCourseSoFar => 'So far';

  @override
  String get learnCourseAllDone => 'Every required lesson is done.';

  @override
  String learnCourseDone(int done, int total) {
    return '$done of $total required lessons done.';
  }

  @override
  String learnCourseNext(String title) {
    return 'Next: $title';
  }

  @override
  String get learnCourseCountsNote =>
      'A lesson finished in another course counts here too.';

  @override
  String get learnStepDone => 'Done';

  @override
  String learnStepScored(int percent) {
    return 'Done · $percent%';
  }

  @override
  String learnStepStarted(int minutes) {
    return 'Started · $minutes min watched';
  }

  @override
  String get learnStepNotStarted => 'Not started';

  @override
  String get learnParentSubtitle => 'Homework, scores and courses';

  @override
  String get learnParentPreview =>
      'the homework here is sample data while the school\'s system does not offer it. The courses are real.';

  @override
  String learnParentHwComing(String name) {
    return '$name\'s homework will show here as soon as the school\'s system offers it.';
  }

  @override
  String learnParentHomework(String name) {
    return '$name\'s homework';
  }

  @override
  String learnParentCourses(String name) {
    return '$name\'s courses';
  }

  @override
  String learnParentAllDone(String name) {
    return '$name has nothing due. All caught up.';
  }

  @override
  String learnParentOverdue(String name, int count) {
    String _temp0 = intl.Intl.pluralLogic(
      count,
      locale: localeName,
      other: '$name has $count pieces of homework overdue.',
      one: '$name has 1 piece of homework overdue.',
    );
    return '$_temp0';
  }

  @override
  String learnParentDue(String name, int count) {
    String _temp0 = intl.Intl.pluralLogic(
      count,
      locale: localeName,
      other: '$name has $count pieces of homework due this week.',
      one: '$name has 1 piece of homework due this week.',
      zero: '$name has nothing due this week.',
    );
    return '$_temp0';
  }

  @override
  String learnParentNext(String subject, String when) {
    return 'Next: $subject, $when';
  }

  @override
  String get learnParentScoresLabel => 'Homework scores';

  @override
  String learnParentAverage(String name, int percent) {
    return '$name averaged $percent% on marked homework.';
  }

  @override
  String learnParentAcross(int count) {
    String _temp0 = intl.Intl.pluralLogic(
      count,
      locale: localeName,
      other: 'Across $count marked pieces',
      one: 'Across 1 marked piece',
    );
    return '$_temp0';
  }

  @override
  String get learnParentCoursesLabel => 'Courses';

  @override
  String learnParentLessons(String name, int done, int total) {
    return '$name has done $done of $total required lessons.';
  }

  @override
  String learnParentCourseCounts(int active, int finished) {
    return '$active in progress · $finished finished';
  }

  @override
  String get learnCoursesTab => 'Courses';

  @override
  String get learnDoubtsTab => 'Doubts';

  @override
  String get learnGroupsTab => 'Groups';

  @override
  String get learnStudentSubtitle => 'Library, courses, doubts and groups';

  @override
  String get learnTeacherLibrarySubtitle => 'Content, doubts and study groups';

  @override
  String get taglineLearn => 'Courses by teachers, for school students.';

  @override
  String get errNameMissing => 'Enter your name.';

  @override
  String get nameLabel => 'Your name';

  @override
  String get phoneHelpOpen => 'We will text a 6-digit code to this number.';

  @override
  String get learnSignUpTitle => 'Create your account';

  @override
  String get adultConfirm =>
      'I am 18 or older. Parents add their children after signing up.';

  @override
  String get errAdultOnly =>
      'Only adults sign up. A parent adds their children from their own account after signing up.';

  @override
  String get learnBack => 'Back';

  @override
  String get learnFirstRunTitle => 'Learning for your child?';

  @override
  String get learnFirstRunBody =>
      'Add your child to your account. Then buy a course for them and switch to them at the top of Home.';

  @override
  String get learnFirstRunAction => 'Add your child';

  @override
  String get learnFirstRunLater => 'Not now';

  @override
  String learnFindCourseFor(String name) {
    return 'Find a course for $name';
  }

  @override
  String get navExplore => 'Explore';

  @override
  String get navYou => 'Profile';

  @override
  String get learnAppHomeTitle => 'Keep learning!';

  @override
  String get learnAppHomeSubtitle => 'Pick up where you left off.';

  @override
  String get youTitle => 'You';

  @override
  String get youLanguage => 'Language';

  @override
  String get welcomeTitle => 'Learn smarter, start learning today';

  @override
  String get welcomeBody => 'Courses by teachers, made for school students.';

  @override
  String get welcomeStart => 'Get started';

  @override
  String get learnContinue => 'Continue learning';

  @override
  String get learnContinueAction => 'Continue';

  @override
  String get learnForYou => 'Courses for you';

  @override
  String get learnFilterTooltip => 'Filters';

  @override
  String get learnAllSubjects => 'All';

  @override
  String get learnStartFirst => 'Find your first course';

  @override
  String get learnStartFirstBody =>
      'Pick a subject and start a lesson. It shows up here.';

  @override
  String get learnSeeAll => 'See all';

  @override
  String get messagesSearchTooltip => 'Search messages';

  @override
  String get messagesNewChat => 'New chat';

  @override
  String get messagesArchived => 'Archived chats';

  @override
  String get messagesArchivedEmpty => 'Nothing archived';

  @override
  String get messagesEmptyTitle => 'No chats yet';

  @override
  String get messagesEmptyBody =>
      'Quiet as a classroom during a surprise test. Start one with New chat.';

  @override
  String get messagesOfflineTitle => 'You\'re offline';

  @override
  String get messagesOfflineBody =>
      'Chats will show when you have signal. Messages you write are saved on this phone and sent when you\'re back.';

  @override
  String get messagesErrorTitle => 'Chats didn\'t load';

  @override
  String get messagesErrorBody => 'Nothing was changed. Try again in a moment.';

  @override
  String get messagesRetry => 'Try again';

  @override
  String get messagesNoPermissionTitle =>
      'Messages aren\'t switched on for this account';

  @override
  String get messagesNoPermissionBody =>
      'Ask the school office to give you access to Messages.';

  @override
  String get messagesSavedOffline =>
      'Showing chats saved on this phone. New messages arrive when you\'re back online.';

  @override
  String get messagesNoMessagesYet => 'No messages yet';

  @override
  String messagesYouPrefix(String text) {
    return 'You: $text';
  }

  @override
  String get messagesPin => 'Pin chat';

  @override
  String get messagesUnpin => 'Unpin chat';

  @override
  String get messagesMute => 'Mute';

  @override
  String get messagesUnmute => 'Unmute';

  @override
  String get messagesMute8h => 'Mute for 8 hours';

  @override
  String get messagesMute1w => 'Mute for 1 week';

  @override
  String get messagesMuteAlways => 'Mute always';

  @override
  String get messagesArchive => 'Archive';

  @override
  String get messagesUnarchive => 'Move back to chats';

  @override
  String get messagesObserverNotice =>
      'You can read this chat but not write in it. Only the people in the conversation can.';

  @override
  String get messagesEndedNotice =>
      'Your place in this chat has ended. You can still read what came before.';

  @override
  String get messagesPendingNotice =>
      'Waiting for a teacher to take this chat on. Nothing can be sent yet.';

  @override
  String get messagesClosedNotice =>
      'This chat is finished. You can still read it.';

  @override
  String get messagesHeld => 'Will be delivered at 7 AM';

  @override
  String get messagesThreadEmptyTitle => 'Say hello';

  @override
  String get messagesThreadEmptyBody =>
      'What you write here can be read by the teachers and the school office.';

  @override
  String get messagesThreadGoneTitle => 'This chat isn\'t available';

  @override
  String get messagesThreadGoneBody =>
      'It may have been removed, or you may not be part of it.';

  @override
  String get messagesPinnedBar => 'Pinned message';

  @override
  String get messagesPinnedMessages => 'Pinned messages';

  @override
  String get messagesReply => 'Reply';

  @override
  String get messagesCopy => 'Copy';

  @override
  String get messagesCopied => 'Copied';

  @override
  String get messagesEdit => 'Edit';

  @override
  String get messagesEditing => 'Editing message';

  @override
  String get messagesEditTooLate =>
      'You can only edit for 15 minutes. Send a correction instead.';

  @override
  String get messagesReport => 'Report';

  @override
  String get messagesWithdraw => 'Withdraw';

  @override
  String get messagesPinMessage => 'Pin message';

  @override
  String get messagesUnpinMessage => 'Unpin message';

  @override
  String get messagesReportTitle => 'Report this message';

  @override
  String get messagesReportBody =>
      'The school\'s safeguarding team will look at it. The sender isn\'t told who reported.';

  @override
  String get messagesReportHint => 'What\'s wrong? A few words';

  @override
  String get messagesReportSend => 'Send report';

  @override
  String get messagesReported => 'Reported. Thank you.';

  @override
  String get messagesWithdrawTitle => 'Withdraw this message';

  @override
  String get messagesWithdrawBody =>
      'Everyone will see \"This message was withdrawn\". The school keeps a record.';

  @override
  String get messagesWithdrawHint => 'Why? A few words';

  @override
  String get messagesWithdrawn => 'Message withdrawn';

  @override
  String get messagesAttachPhoto => 'Photo from gallery';

  @override
  String get messagesAttachCamera => 'Take a photo';

  @override
  String get messagesAttachDocument => 'Document';

  @override
  String get messagesNeedsConnection =>
      'Files need a connection to send. Try again when you have signal.';

  @override
  String get messagesUploading => 'Sending file…';

  @override
  String get messagesTooLarge => 'That file is too large.';

  @override
  String get messagesUnsupported => 'Chat can\'t carry that kind of file.';

  @override
  String get messagesMicDenied =>
      'Allow the microphone to record voice messages.';

  @override
  String get messagesRecording => 'Recording…';

  @override
  String get messagesRecordCancel => 'Cancel recording';

  @override
  String get messagesRecordSend => 'Send voice message';

  @override
  String get messagesTooLong => 'That message is too long. Please shorten it.';

  @override
  String get messagesActionFailed => 'That didn\'t work. Nothing was changed.';

  @override
  String get messagesNotAllowed => 'You can\'t do that here.';

  @override
  String get messagesGone => 'That message is no longer available.';

  @override
  String get messagesAttachmentPending => 'File waiting to send';

  @override
  String get messagesMembers => 'Members';

  @override
  String get messagesNewTitle => 'New chat';

  @override
  String get messagesNewSearchHint => 'Search by name';

  @override
  String get messagesNewEmptyTitle => 'No one to message yet';

  @override
  String get messagesNewEmptyBody =>
      'The school decides who you can message, usually the teachers. Others aren\'t offered, to keep everyone safe.';

  @override
  String get messagesNewNoMatch => 'No one matches';

  @override
  String get messagesNewNoMatchBody =>
      'Check the spelling, or clear the search.';

  @override
  String get messagesNewOpenFailed => 'Couldn\'t open that chat.';

  @override
  String get messagesNewPickChild => 'About which child?';

  @override
  String get messagesNewSafety =>
      'Only people the school allows are shown here.';

  @override
  String messagesRelClassTeacher(String child) {
    return '$child\'s class teacher';
  }

  @override
  String messagesRelTeacher(String child) {
    return '$child\'s teacher';
  }

  @override
  String messagesRelGuardian(String child) {
    return '$child\'s parent';
  }

  @override
  String messagesRelPupil(String child) {
    return 'Student: $child';
  }

  @override
  String get messagesRelColleague => 'Colleague';

  @override
  String get messagesRelYourClassTeacher => 'Your class teacher';

  @override
  String get messagesRelYourTeacher => 'Your teacher';

  @override
  String get messagesSearchTitle => 'Search messages';

  @override
  String get messagesSearchHint => 'Search what you can read';

  @override
  String get messagesSearchMin => 'Type at least 2 letters';

  @override
  String get messagesSearchNone => 'Nothing found';

  @override
  String get messagesSearchNoneBody =>
      'Only messages you can read are searched.';

  @override
  String messagesTabUnread(int count) {
    String _temp0 = intl.Intl.pluralLogic(
      count,
      locale: localeName,
      other: '$count unread chats',
      one: '1 unread chat',
    );
    return '$_temp0';
  }

  @override
  String chatWithdrawnReason(String reason) {
    return 'Reason: $reason';
  }

  @override
  String get messagesEntryEmpty =>
      'Chat with the people your school allows. Start one any time.';

  @override
  String get messagesEntryAllRead => 'All caught up';

  @override
  String get accountNotifications => 'Notifications';

  @override
  String get notifTitle => 'Notifications';

  @override
  String get notifIntro =>
      'Choose how the school reaches you. A notification only says that something is waiting - never what was said, a mark or an amount. You see those inside the app.';

  @override
  String get notifQuietTitle => 'Quiet hours';

  @override
  String get notifQuietBody =>
      'Hold alerts outside the school day and bring them in the morning. Absence alerts, payment receipts and child sign-ins always come straight away.';

  @override
  String get notifChannelPush => 'Push';

  @override
  String get notifChannelWhatsapp => 'WhatsApp';

  @override
  String get notifChannelSms => 'SMS';

  @override
  String get notifNeedsPhone =>
      'WhatsApp and SMS go to a mobile number, and your account has none. Ask the school to add yours.';

  @override
  String get notifNeedsPhoneShort =>
      'WhatsApp and SMS need a mobile number on your account.';

  @override
  String get notifOfflineCopy =>
      'You are offline. These are your last saved choices - connect to change them.';

  @override
  String get notifSaveFailed =>
      'That change could not be saved, so it was put back.';

  @override
  String get notifNoPermission =>
      'Notification choices are not available to this login.';

  @override
  String get notifEmptyTitle => 'Nothing to choose yet';

  @override
  String get notifEmptyBody =>
      'When the school sends you something, you will choose how it reaches you here.';

  @override
  String get notifPermissionOffTitle => 'Notifications are off on this phone';

  @override
  String get notifPermissionOffBody =>
      'Allow them to hear from the school when the app is closed.';

  @override
  String get notifPermissionBlocked =>
      'Turn notifications on for this app in your phone\'s Settings.';

  @override
  String get notifPermissionAllow => 'Allow notifications';

  @override
  String get notifEventChatMessage => 'Messages';

  @override
  String get notifEventNotice => 'Notices';

  @override
  String get notifEventHomework => 'Homework';

  @override
  String get notifEventFeeDue => 'Fee reminders';

  @override
  String get notifEventPaymentReceipt => 'Payment receipts';

  @override
  String get notifEventAbsenceAlert => 'Absence alerts';

  @override
  String get notifEventPupilLogin => 'Child sign-ins';

  @override
  String get notifEventPreTripFailed => 'Failed bus checks';

  @override
  String get pushOpen => 'Open';

  @override
  String get pushAllow => 'Allow';

  @override
  String get pushNotNow => 'Not now';

  @override
  String get pushExplainerTitle => 'Hear from the school?';

  @override
  String get pushExplainerBody =>
      'We can send a notification when there is a new message, notice or homework, a fee is due, a payment arrives, or your child is marked absent.';

  @override
  String get pushExplainerPrivacy =>
      'A notification only says that something is waiting. Marks, amounts and what people wrote stay inside the app. You can change this any time in Notifications.';

  @override
  String get pushBannerChatMessage => 'New message';

  @override
  String get pushBannerNotice => 'New notice from the school';

  @override
  String get pushBannerHomework => 'New homework';

  @override
  String get pushBannerFeeDue => 'A fee is due soon';

  @override
  String get pushBannerPaymentReceipt => 'Payment received';

  @override
  String get pushBannerAbsenceAlert => 'Absence alert';

  @override
  String get pushBannerPupilLogin => 'Your child signed in';

  @override
  String get pushBannerPreTripFailed => 'A bus failed its pre-trip check';

  @override
  String get buyUnavailable =>
      'The payment service did not answer. Nothing was charged - try again.';

  @override
  String get learnAddChild => 'Add a child';

  @override
  String get learnAddChildTitle => 'Add a child';

  @override
  String get learnAddChildBody =>
      'Your child learns under their own profile on your account. They do not sign in themselves.';

  @override
  String learnBoughtFor(String who) {
    return 'For $who';
  }

  @override
  String get learnBoughtForLabel => 'Bought for';

  @override
  String get learnCancel => 'Cancel';

  @override
  String learnChildAdded(String name) {
    return '$name is added. Switch to them at the top of Home.';
  }

  @override
  String get learnChildBorn => 'Date of birth';

  @override
  String get learnChildGrade => 'Class or grade';

  @override
  String get learnChildName => 'Child\'s full name';

  @override
  String learnChildren(int count) {
    String _temp0 = intl.Intl.pluralLogic(
      count,
      locale: localeName,
      other: '$count children',
      one: '1 child',
    );
    return '$_temp0';
  }

  @override
  String get learnConsentAgree =>
      'I am this child\'s parent or guardian, I have read this, and I agree.';

  @override
  String get learnConsentChanged =>
      'The consent text was updated. Read the new one and agree again.';

  @override
  String get learnConsentChildText => 'Consent for a child\'s profile';

  @override
  String get learnConsentErrorTitle => 'The consent text could not be loaded';

  @override
  String learnConsentGiven(String date, String version) {
    return 'Consent given on $date (version $version)';
  }

  @override
  String get learnConsentLinkText => 'Consent for linking a school';

  @override
  String get learnConsentTexts => 'Read the consent texts';

  @override
  String get learnConsentTitle => 'Please read before you agree';

  @override
  String learnConsentVersion(String version) {
    return 'Version $version';
  }

  @override
  String get learnConsentsGiven => 'Consents you gave';

  @override
  String get learnConsentsNone => 'No child profiles, so no consents yet';

  @override
  String get learnCreditNote => 'Credit note';

  @override
  String get learnFamilyTitle => 'Family';

  @override
  String get learnFamilyBody =>
      'Add your children, and learn as them from the top of Home.';

  @override
  String get learnFamilyEmptyTitle => 'No children added yet';

  @override
  String get learnFamilyEmptyBody =>
      'Add a child to buy courses for them and follow their progress.';

  @override
  String get learnFamilyErrorTitle => 'Your family could not be loaded';

  @override
  String get learnFormerChild => 'A removed profile';

  @override
  String get learnGstLine => 'GST';

  @override
  String get learnInvoiceNumber => 'Invoice number';

  @override
  String get learnLearnerMe => 'Me';

  @override
  String get learnLearnerSwitch => 'Who is learning';

  @override
  String get learnLessonsAfterBuying =>
      'The lessons open once the course is bought.';

  @override
  String get learnLinkCode => 'One-time link code';

  @override
  String get learnLinkCodeInvalid =>
      'That code is not valid. Check it with the school - codes work once and expire.';

  @override
  String get learnLinkNoProfile => 'No profile here';

  @override
  String get learnLinkRelationship => 'You are the child\'s';

  @override
  String get learnLinkRelationshipHint => 'Mother, Father, Guardian';

  @override
  String get learnLinkSchool => 'Link a school';

  @override
  String get learnLinkSchoolTitle => 'Link your child\'s school';

  @override
  String get learnLinkSchoolBody =>
      'Enter the school code and the one-time code from the slip the school gave you.';

  @override
  String get learnLinkTooMany =>
      'Too many wrong codes. Wait 15 minutes and try again.';

  @override
  String get learnLinkWhichChild => 'Which of your children is this?';

  @override
  String learnLinked(String school) {
    return 'Linked to $school.';
  }

  @override
  String learnLinkedOn(String date) {
    return 'Linked on $date';
  }

  @override
  String get learnNotSentOffline =>
      'You are offline. Nothing was sent - try again when you are connected.';

  @override
  String get learnOptional => 'Optional';

  @override
  String get learnPaid => 'Paid';

  @override
  String get learnPaidOn => 'Paid on';

  @override
  String get learnPayFailed => 'Payment failed';

  @override
  String get learnPayPending => 'Waiting for the bank';

  @override
  String get learnPrivacyTitle => 'Privacy and consent';

  @override
  String get learnPrivacyMenu => 'What we keep, and the consents you gave';

  @override
  String get learnPrivacySeller =>
      'A course\'s seller is told the amount and your billing state, never who bought it or why a refund was asked for.';

  @override
  String get learnPrivacyChildren =>
      'A child\'s profile exists only with your consent. Withdraw it and the profile is removed.';

  @override
  String get learnPrivacySchools =>
      'Linking a school lets you see your child there by signing in to the school with this phone. You can unlink at any time.';

  @override
  String get learnPrivacyNoPush => 'This app does not send notifications.';

  @override
  String get learnPurchaseTitle => 'Purchase';

  @override
  String get learnPurchaseMissingTitle => 'Purchase not found';

  @override
  String get learnPurchaseMissingBody =>
      'This purchase is not on your account.';

  @override
  String get learnPurchasesTitle => 'Purchases';

  @override
  String get learnPurchasesBody =>
      'Every course you bought, its invoice and any refund.';

  @override
  String get learnPurchasesMenu => 'Invoices and refunds';

  @override
  String get learnPurchasesEmptyTitle => 'Nothing bought yet';

  @override
  String get learnPurchasesEmptyBody =>
      'Courses you buy, for you or your children, appear here with their invoices.';

  @override
  String get learnPurchasesErrorTitle => 'Your purchases could not be loaded';

  @override
  String get learnRefundTitle => 'Money back';

  @override
  String get learnRefundAsk => 'Ask for a refund';

  @override
  String get learnRefundConfirmTitle => 'Ask for your money back?';

  @override
  String learnRefundConfirmBody(String amount, String course) {
    return '$amount for $course is refunded to the way you paid, and the course stops playing.';
  }

  @override
  String learnRefundOpenNow(int percent) {
    return 'You can ask for your money back now. $percent% of the course is watched.';
  }

  @override
  String learnRefundUntil(String date, int percent) {
    return 'You can ask for your money back until $date. $percent% of the course is watched.';
  }

  @override
  String learnRefundPromise(String policy) {
    return 'Refunds: $policy';
  }

  @override
  String get learnRefundReason => 'Why do you want a refund?';

  @override
  String get learnRefundReasonHelp =>
      'Only Realtime Schools reads this. The seller is never told.';

  @override
  String get learnRefundUnavailable =>
      'The payment service did not answer. Nothing changed - try again.';

  @override
  String get learnRefundNotPaid =>
      'This purchase was never paid for, so there is nothing to refund.';

  @override
  String get learnRefundWindowClosed =>
      'The refund window for this course has closed.';

  @override
  String get learnRefundWatchedTooMuch =>
      'Too much of this course has been watched for a refund.';

  @override
  String get learnRefunding => 'Refunding';

  @override
  String get learnRefundingBody =>
      'Your refund is on its way to the way you paid.';

  @override
  String get learnRefundOpen => 'Refund being reviewed';

  @override
  String get learnRefundOpenBody =>
      'Realtime Schools is looking at your request and will decide soon.';

  @override
  String get learnRefunded => 'Refunded';

  @override
  String get learnRefundedBody => 'Your money was refunded.';

  @override
  String get learnRefundDeclined => 'Refund declined';

  @override
  String get learnRefundDeclinedBody =>
      'Realtime Schools decided this purchase is not refunded.';

  @override
  String get learnRefundFailed => 'Refund failed';

  @override
  String get learnRefundFailedBody =>
      'The refund could not be paid out. Realtime Schools will contact you.';

  @override
  String learnSchoolSignIn(String slug) {
    return 'Sign in to the school with this phone and the school code $slug to see your child there.';
  }

  @override
  String get learnSchoolsTitle => 'Linked schools';

  @override
  String get learnSchoolsBody =>
      'Link your child\'s school with the code it gave you.';

  @override
  String get learnSchoolsMenu => 'Link your child\'s school';

  @override
  String get learnSchoolsEmptyTitle => 'No schools linked';

  @override
  String get learnSchoolsEmptyBody =>
      'If your child\'s school uses Realtime Schools, ask it for a link code.';

  @override
  String get learnSchoolsErrorTitle =>
      'Your linked schools could not be loaded';

  @override
  String get learnSeller => 'Sold by';

  @override
  String get learnUnlinkAction => 'Unlink';

  @override
  String learnUnlinkTitle(String school) {
    return 'Unlink $school?';
  }

  @override
  String learnUnlinkBody(String child) {
    return 'You will no longer see $child at this school. Linking again needs a new code from the school.';
  }

  @override
  String get learnUnlinkConfirm => 'Unlink';

  @override
  String learnUnlinkedOn(String date) {
    return 'Unlinked on $date';
  }

  @override
  String get learnWithdrawAction => 'Withdraw consent';

  @override
  String learnWithdrawTitle(String name) {
    return 'Remove $name\'s profile?';
  }

  @override
  String learnWithdrawBody(String name) {
    return 'Withdrawing consent removes $name\'s profile and their progress from this app. Courses bought for them stay on your purchases.';
  }

  @override
  String get learnWithdrawConfirm => 'Withdraw and remove';

  @override
  String learnWithdrawn(String name) {
    return '$name\'s profile was removed.';
  }

  @override
  String get navShorts => 'Shorts';

  @override
  String get shortsEmptyTitle => 'No shorts yet';

  @override
  String get shortsEmptyBody =>
      'Teachers are recording their first shorts. Check back soon.';

  @override
  String get shortsErrorTitle => 'Shorts did not load';

  @override
  String get shortsOfflineBody =>
      'Shorts need a connection. They play as soon as you are back online.';

  @override
  String get shortsViewCourse => 'View course';

  @override
  String get shortsTapUnmute => 'Tap for sound';

  @override
  String get shortsReport => 'Report';

  @override
  String get shortsReportTitle => 'Report this short';

  @override
  String get shortsReportBody =>
      'Tell us what is wrong. Our team reviews every report.';

  @override
  String get shortsReportSend => 'Send report';

  @override
  String get shortsReportSent => 'Thank you. Our team will look at it.';

  @override
  String get shortsReportAlready => 'You have already reported this short.';

  @override
  String get shortsReportSignIn => 'Sign in to report a short.';

  @override
  String get shortsReportFailed => 'The report did not go through. Try again.';

  @override
  String get shortsReasonMisleading => 'Misleading';

  @override
  String get shortsReasonInappropriate => 'Inappropriate';

  @override
  String get shortsReasonCopyright => 'Copyright';

  @override
  String get shortsReasonUnsafe => 'Unsafe for children';

  @override
  String get shortsReasonSpam => 'Spam';

  @override
  String get shortsReasonOther => 'Something else';

  @override
  String get shortsPlayFailed => 'This short could not play.';

  @override
  String get lessonContentMissingTitle => 'This lesson is not ready yet';

  @override
  String get lessonContentMissingBody =>
      'The teacher has not finished it. It will open here once they do.';

  @override
  String get lessonTextEmptyTitle => 'Nothing written yet';

  @override
  String get lessonTextEmptyBody =>
      'The teacher has not written this lesson yet.';

  @override
  String lessonReadingTime(int minutes) {
    return '$minutes min read';
  }

  @override
  String get lessonMarkRead => 'I\'ve finished reading';

  @override
  String get lessonFileTitle => 'A file to read';

  @override
  String get lessonFileBody =>
      'It opens in your phone\'s viewer. Opening it marks this lesson done.';

  @override
  String get lessonFileOpen => 'Open the file';

  @override
  String get quizEmptyTitle => 'No questions yet';

  @override
  String get quizEmptyBody =>
      'The teacher has not added questions to this quiz.';

  @override
  String quizPassMark(int pct) {
    return 'Pass mark $pct%';
  }

  @override
  String quizAttemptsLeft(int count) {
    String _temp0 = intl.Intl.pluralLogic(
      count,
      locale: localeName,
      other: '$count attempts left',
      one: '1 attempt left',
    );
    return '$_temp0';
  }

  @override
  String quizBest(int pct) {
    return 'Your best $pct%';
  }

  @override
  String quizScore(int pct, int earned, int total) {
    return 'You scored $pct% ($earned of $total)';
  }

  @override
  String get quizPassed => 'Passed - this lesson is done.';

  @override
  String quizNotPassed(int pct) {
    return 'You need $pct% to pass. Look at the answers, then try again.';
  }

  @override
  String get quizNoAttempts => 'No attempts left on this quiz.';

  @override
  String get quizSendFailed => 'Your answers were not checked';

  @override
  String get quizAnswerAll => 'Answer every question first.';

  @override
  String get quizSubmit => 'Check my answers';

  @override
  String get quizTryAgain => 'Try again';

  @override
  String get quizTrue => 'True';

  @override
  String get quizFalse => 'False';

  @override
  String get quizShortHint => 'Type your answer';

  @override
  String quizAccepted(String answers) {
    return 'Answer: $answers';
  }

  @override
  String quizQuestionOf(int index, int count) {
    return 'Question $index of $count';
  }

  @override
  String get quizRight => 'Right';

  @override
  String get quizWrong => 'Not quite';

  @override
  String quizPoints(int count) {
    String _temp0 = intl.Intl.pluralLogic(
      count,
      locale: localeName,
      other: '$count points',
      one: '1 point',
    );
    return '$_temp0';
  }

  @override
  String get quizPickAll => 'Pick every right answer.';

  @override
  String get quizNeedsAnswer => 'Answer this one.';

  @override
  String get assignmentBrief => 'Assignment';

  @override
  String assignmentSuggestedDays(int count) {
    String _temp0 = intl.Intl.pluralLogic(
      count,
      locale: localeName,
      other: '$count days',
      one: '1 day',
    );
    return '$_temp0';
  }

  @override
  String get assignmentPassed => 'Passed - this lesson is done.';

  @override
  String assignmentPassedScore(int pct) {
    return 'Passed with $pct% - this lesson is done.';
  }

  @override
  String get assignmentNeedsWork =>
      'Needs work - read the feedback and hand in again.';

  @override
  String get assignmentWaiting => 'Handed in. Your teacher will review it.';

  @override
  String get assignmentYourWork => 'Your work';

  @override
  String get assignmentHandInAgainTitle => 'Hand in again';

  @override
  String get assignmentReplaces =>
      'Until it is reviewed, a new hand-in replaces the last one.';

  @override
  String get assignmentWordsHint => 'Write your answer or working here';

  @override
  String get assignmentRemoveFile => 'Remove';

  @override
  String get assignmentAddPhoto => 'Add a photo';

  @override
  String get assignmentAddFile => 'Add a PDF';

  @override
  String get assignmentNothing => 'Write something or add a file first.';

  @override
  String get assignmentFileType => 'Add a photo or a PDF.';

  @override
  String get assignmentFileTooBig => 'That file is over 20 MB.';

  @override
  String assignmentTooManyFiles(int count) {
    return 'Up to $count files.';
  }

  @override
  String get assignmentSendFailed => 'Your work was not handed in';

  @override
  String get assignmentHandIn => 'Hand in';

  @override
  String assignmentRound(int round) {
    return 'Hand-in $round';
  }

  @override
  String get quizOfflineBody =>
      'You are offline. Your answers are kept here - check them when you are back online.';

  @override
  String get assignmentOfflineBody =>
      'You are offline. Your work is kept here - hand it in when you are back online.';

  @override
  String get lessonContentOfflineBody =>
      'This lesson opens when the connection is back.';

  @override
  String get communityJustNow => 'just now';

  @override
  String communityMinutesAgo(int n) {
    return '$n min ago';
  }

  @override
  String communityHoursAgo(int n) {
    return '$n h ago';
  }

  @override
  String get communityOffline => 'This will load when you are back online.';

  @override
  String get communityQueued =>
      'Saved on this phone. It will post when you are back online.';

  @override
  String get communityFailed =>
      'That did not go through. Try again in a moment.';

  @override
  String get reviewsTitle => 'Reviews';

  @override
  String reviewsCount(int count) {
    String _temp0 = intl.Intl.pluralLogic(
      count,
      locale: localeName,
      other: '$count ratings',
      one: '1 rating',
    );
    return '$_temp0';
  }

  @override
  String get reviewsAll => 'All reviews';

  @override
  String get reviewsEmpty =>
      'No reviews yet. Learners who buy this course can rate it.';

  @override
  String get reviewsNoneLikeThat => 'No reviews with those stars.';

  @override
  String get reviewsMore => 'Show more reviews';

  @override
  String get reviewsError => 'The reviews did not load';

  @override
  String reviewReplyFrom(String name) {
    return 'Reply from $name';
  }

  @override
  String get reviewEdited => 'edited';

  @override
  String get rateCourse => 'Rate this course';

  @override
  String rateYours(int stars) {
    return '$stars ★ Your rating';
  }

  @override
  String get rateTitle => 'How was this course?';

  @override
  String get rateBody =>
      'Your first name and your review are shown on the course page.';

  @override
  String get rateWords => 'Tell other learners about it (optional)';

  @override
  String get ratePost => 'Post review';

  @override
  String get rateUpdate => 'Save changes';

  @override
  String get rateRemove => 'Remove review';

  @override
  String get rateHidden =>
      'The platform has hidden this review. You can edit it.';

  @override
  String get rateStar1 => 'Poor';

  @override
  String get rateStar2 => 'Fair';

  @override
  String get rateStar3 => 'Good';

  @override
  String get rateStar4 => 'Very good';

  @override
  String get rateStar5 => 'Excellent';

  @override
  String get doubtsTitle => 'Doubts';

  @override
  String get doubtsCourse => 'Whole course';

  @override
  String get doubtsLesson => 'This lesson';

  @override
  String get doubtsWaiting => 'Waiting';

  @override
  String get doubtsAnswered => 'Answered';

  @override
  String get doubtsMine => 'Mine';

  @override
  String get doubtsEmpty =>
      'No doubts here yet. Stuck on something? Ask - your teacher will see it.';

  @override
  String get doubtsMore => 'Show more doubts';

  @override
  String get doubtsError => 'The doubts did not load';

  @override
  String doubtReplies(int count) {
    String _temp0 = intl.Intl.pluralLogic(
      count,
      locale: localeName,
      other: '$count replies',
      one: '1 reply',
      zero: 'No replies yet',
    );
    return '$_temp0';
  }

  @override
  String doubtAbout(String lesson) {
    return 'About: $lesson';
  }

  @override
  String get doubtAsk => 'Ask a doubt';

  @override
  String get doubtAskBody =>
      'Be specific: what you tried, and where you got stuck. Maths between dollar signs works, like \$x^2\$.';

  @override
  String get doubtFieldTitle => 'Your question in one line';

  @override
  String get doubtFieldBody => 'Details: what did you try?';

  @override
  String doubtAboutLesson(String lesson) {
    return 'About this lesson: $lesson';
  }

  @override
  String get doubtTitleShort => 'Write at least 3 characters.';

  @override
  String get doubtBodyRequired => 'Add a few words about it.';

  @override
  String get doubtPost => 'Post doubt';

  @override
  String get doubtYou => 'You';

  @override
  String get doubtTeacher => 'Teacher';

  @override
  String get doubtAnswer => 'Answer';

  @override
  String get doubtMarkAnswer => 'Mark as answer';

  @override
  String get doubtUnmark => 'Not the answer';

  @override
  String get doubtReplyHint => 'Write a reply';

  @override
  String get doubtSend => 'Reply';

  @override
  String get doubtNoReplies => 'No replies yet. Your teacher has been told.';

  @override
  String get doubtHiddenOwn =>
      'The platform took this doubt down. Only you can see it.';

  @override
  String get learnSignInTitle => 'Welcome back';

  @override
  String get learnSignInLead =>
      'Sign in with the phone number you signed up with. We will text you a code.';

  @override
  String get welcomeHaveAccount => 'I already have an account';

  @override
  String get learnHaveAccount => 'Already have an account? Sign in';

  @override
  String get learnNoAccount => 'New here? Create an account';

  @override
  String get proofGoogle => 'Continue with Google';

  @override
  String get proofEmail => 'Continue with email';

  @override
  String get proofOrPhone => 'or use your mobile number';

  @override
  String get proofOpeningGoogle => 'Opening Google';

  @override
  String get proofWaysOff =>
      'Google and email sign-in are not switched on here yet. Your mobile number works as always.';

  @override
  String get proofGoogleClosed =>
      'Google closed before you chose an account. Try again, or use another way.';

  @override
  String get proofUnavailable =>
      'This way in is not switched on for the app yet. Use your mobile number.';

  @override
  String get proofOffline =>
      'You are offline. Connect to the internet and try again.';

  @override
  String get proofBusy =>
      'Too many tries from this phone. Wait a few minutes and try again.';

  @override
  String get proofFailed => 'Something went wrong. Please try again.';

  @override
  String get proofExpired =>
      'We could not confirm that sign-in. Please start again.';

  @override
  String get proofDisabled =>
      'This account is closed. Write to support if you think that is a mistake.';

  @override
  String get proofEmailTitle => 'Continue with email';

  @override
  String get proofEmailLead =>
      'We will email you a link that signs you in. No password needed.';

  @override
  String get proofEmailLabel => 'Email address';

  @override
  String get proofEmailInvalid =>
      'Enter an email address like name@example.com.';

  @override
  String get proofSendLink => 'Email me a sign-in link';

  @override
  String get proofSentTitle => 'Check your email';

  @override
  String proofSentLead(String email) {
    return 'We sent a sign-in link to $email.';
  }

  @override
  String get proofSentHow =>
      'Tapping it signs you in on the Learn website. To sign in here in the app, copy the link from the email and paste it below.';

  @override
  String get proofPasteLabel => 'Paste the sign-in link';

  @override
  String get proofPasteAction => 'Sign in with this link';

  @override
  String get proofNotALink =>
      'That is not a sign-in link. Copy the whole link from the email.';

  @override
  String get proofLinkExpired =>
      'This link has expired or was already used. Ask for a new one.';

  @override
  String get proofWrongEmail =>
      'This link was sent to a different email. Ask for a new one for this address.';

  @override
  String get proofResendLink => 'Send the link again';

  @override
  String proofResendIn(int seconds) {
    return 'Send again in ${seconds}s';
  }

  @override
  String get proofOtherEmail => 'Use a different email';

  @override
  String get proofSigningIn => 'Signing you in';

  @override
  String get proofNoAccountTitle => 'No account with this email yet';

  @override
  String proofNoAccountLead(String email) {
    return '$email is not on a Learn account yet.';
  }

  @override
  String get proofCreate => 'Create an account with this email';

  @override
  String get proofJoinedWithPhone => 'I joined with my mobile number';

  @override
  String get proofJoinedWithPhoneLead =>
      'Sign in with a code once and we add this email, so it works next time.';

  @override
  String get proofFinishTitle => 'Almost done';

  @override
  String get proofFinishLead =>
      'Your name and one confirmation, and your account is ready.';

  @override
  String proofContinuingAs(String email) {
    return 'Continuing as $email';
  }

  @override
  String get proofCreateAction => 'Create my account';

  @override
  String get proofLinkTitle => 'Sign in to add your email';

  @override
  String proofLinkLead(String email) {
    return 'Sign in with your mobile number once. We will add $email to your account.';
  }

  @override
  String proofLinkedNot(String email) {
    return 'You are signed in, but $email could not be added: another account already uses it.';
  }

  @override
  String get proofTryAnotherWay => 'Try another way';

  @override
  String get learnMenu => 'Menu';

  @override
  String get shortsLike => 'Like';

  @override
  String get shortsUnlike => 'Liked';

  @override
  String get shortsLikeSignIn => 'Sign in to like a short.';

  @override
  String get shortsLikeOffline => 'You are offline. The like was not saved.';

  @override
  String get shortsLikeFailed => 'The like did not save. Try again.';

  @override
  String get crewDutyTitle => 'Bus duty';

  @override
  String crewDutyRunning(String code) {
    return 'Trip running · $code';
  }

  @override
  String crewDutyRoutes(int count) {
    String _temp0 = intl.Intl.pluralLogic(
      count,
      locale: localeName,
      other: '$count routes today',
      one: '1 route today',
    );
    return '$_temp0';
  }

  @override
  String get crewOpen => 'Open';

  @override
  String get crewWhichWay => 'Which way?';

  @override
  String get crewToSchool => 'To school';

  @override
  String get crewFromSchool => 'Home';

  @override
  String get crewStart => 'Start trip';

  @override
  String get crewCheckTitle => 'Before you start';

  @override
  String get crewCheckLead =>
      'Check each one on the bus. If something is wrong, say so and carry on.';

  @override
  String get crewCheckOk => 'OK';

  @override
  String get crewCheckProblem => 'Problem';

  @override
  String get crewCheckNoteHint => 'What is wrong? (optional)';

  @override
  String get crewCheckPhotoAdd => 'Photo of the empty bus (optional)';

  @override
  String get crewCheckPhotoAgain => 'Take the photo again';

  @override
  String get crewCheckProblemNote =>
      'The transport desk is told. You can still start the trip.';

  @override
  String get crewEnd => 'End trip';

  @override
  String get crewEndTitle => 'End this trip?';

  @override
  String get crewEndBody =>
      'The bus leaves the parents\' map. Positions not sent yet still go.';

  @override
  String get crewKeepGoing => 'Keep going';

  @override
  String get crewExplainTitle => 'Share where the bus is';

  @override
  String get crewExplainBody =>
      'While a trip runs, the school and the pupils\' parents see where the bus is. Only between Start trip and End trip, never after work.';

  @override
  String get crewAllow => 'Allow location';

  @override
  String get crewBlocked =>
      'Location is turned off for this app. Turn it on in the phone\'s settings to share the bus.';

  @override
  String get crewServiceOff =>
      'The phone\'s location is switched off. Turn it on to share the bus.';

  @override
  String get crewOpenSettings => 'Open settings';

  @override
  String get crewSharingOn => 'Sharing the bus\'s position';

  @override
  String get crewSharingWaiting => 'Waiting for the phone\'s position…';

  @override
  String get crewNotificationTitle => 'Sharing the bus\'s position';

  @override
  String get crewNotificationText => 'Until you end the trip';

  @override
  String get crewStops => 'Stops';

  @override
  String get crewBoard => 'Boarded';

  @override
  String get crewAlight => 'Dropped';

  @override
  String get crewNoPupils => 'No pupils board here';

  @override
  String crewQueued(int count) {
    String _temp0 = intl.Intl.pluralLogic(
      count,
      locale: localeName,
      other: '$count changes not sent yet. They go when there is signal.',
      one: '1 change not sent yet. It goes when there is signal.',
    );
    return '$_temp0';
  }

  @override
  String get crewNoRoutesTitle => 'No bus duty today';

  @override
  String get crewNoRoutesBody =>
      'You are not on a route. The transport office puts you on one.';

  @override
  String get crewFailedTitle => 'Could not load the route';

  @override
  String get crewFailedBody =>
      'Nothing was changed. Try again when the phone has signal.';

  @override
  String get crewOfflineBody =>
      'The pupils show once the phone has connected. A trip and its taps are kept and sent later.';

  @override
  String get crewNotYours =>
      'This route is not yours today. The transport office can check who crews it.';

  @override
  String get crewTryAgain => 'Try again';

  @override
  String get busLabel => 'Bus';

  @override
  String busNoRouteTitle(String name) {
    return '$name is not on a bus route';
  }

  @override
  String get busNoRouteBody =>
      'When the school puts them on a route, the bus shows here.';

  @override
  String get busNotRunningTitle => 'The bus is not on the road';

  @override
  String get busNotRunningBody =>
      'It shows here once the crew starts the trip.';

  @override
  String busPickupAt(String stop, String time) {
    return 'Pickup at $stop, $time';
  }

  @override
  String busDropAt(String stop, String time) {
    return 'Drop at $stop, $time';
  }

  @override
  String get busStartingTitle => 'The trip has started';

  @override
  String get busStartingBody => 'Waiting for the bus\'s first position.';

  @override
  String busMinutes(int minutes) {
    String _temp0 = intl.Intl.pluralLogic(
      minutes,
      locale: localeName,
      other: '$minutes min',
      one: '1 min',
    );
    return '$_temp0';
  }

  @override
  String busToStop(String stop) {
    return 'to $stop';
  }

  @override
  String busToDrop(String stop) {
    return 'to drop at $stop';
  }

  @override
  String busArriving(String stop) {
    return 'At $stop now';
  }

  @override
  String busOnBus(String name) {
    return '$name is on the bus';
  }

  @override
  String busBoardedAt(String stop, String time) {
    return 'Boarded at $stop, $time';
  }

  @override
  String busDropped(String name) {
    return '$name was dropped';
  }

  @override
  String busDroppedAt(String stop, String time) {
    return 'At $stop, $time';
  }

  @override
  String busAway(String km) {
    return '$km km away';
  }

  @override
  String busSpeed(String kmh) {
    return '$kmh km/h';
  }

  @override
  String busHeard(String time) {
    return 'Updated $time';
  }

  @override
  String get busStale =>
      'No position for a few minutes. The crew’s phone may be out of signal.';

  @override
  String busReconnecting(String time) {
    return 'Reconnecting. Showing what was last heard at $time.';
  }

  @override
  String busRoute(String code) {
    return 'Route $code';
  }

  @override
  String get busToday => 'Today';

  @override
  String busTodayBoard(String stop) {
    return 'Boarded at $stop';
  }

  @override
  String busTodayAlight(String stop) {
    return 'Dropped at $stop';
  }

  @override
  String get busNothingToday => 'No boardings yet today.';

  @override
  String get busErrorTitle => 'Could not load the bus';

  @override
  String get busErrorBody => 'Nothing was changed. Try again.';

  @override
  String get busOfflineBody =>
      'You are offline. The bus shows here when the phone connects.';

  @override
  String get busNoPermission =>
      'The school has not shared this child’s bus with this account.';

  @override
  String get busRequestsTitle => 'Tell the bus';

  @override
  String get busRequestsLead =>
      'Not riding needs nobody’s say-so. A new stop goes to the transport desk.';

  @override
  String get busNotRidingAction => 'Not riding';

  @override
  String get busChangeStopAction => 'Change stop';

  @override
  String busOffMorning(String name) {
    return '$name is not riding this morning';
  }

  @override
  String busOffEvening(String name) {
    return '$name is not riding this evening';
  }

  @override
  String busOffToday(String name) {
    return '$name is not riding today';
  }

  @override
  String get busSessionMorning => 'Morning';

  @override
  String get busSessionEvening => 'Evening';

  @override
  String get busSessionBoth => 'Morning and evening';

  @override
  String get busRidingAfterAll => 'Riding after all';

  @override
  String busNotRidingSheetTitle(String name) {
    return '$name will not ride';
  }

  @override
  String get busWhichDays => 'Which days';

  @override
  String get busDayToday => 'Today';

  @override
  String get busDayTomorrow => 'Tomorrow';

  @override
  String get busDayChoose => 'Choose dates';

  @override
  String get busWhichTrips => 'Which trips';

  @override
  String get busReasonOptional => 'Reason (optional)';

  @override
  String get busTellBus => 'Tell the bus';

  @override
  String busStopSheetTitle(String name) {
    return 'A new stop for $name';
  }

  @override
  String get busStopRoute => 'Route';

  @override
  String get busStopStop => 'Stop';

  @override
  String get busStopFromDate => 'From a date';

  @override
  String get busStopSomeDays => 'On certain days';

  @override
  String busStopFirstDay(String date) {
    return 'First day: $date';
  }

  @override
  String get busStopSend => 'Send to the transport desk';

  @override
  String busStopTo(String stop, String code) {
    return '$stop, route $code';
  }

  @override
  String busStopFrom(String date) {
    return 'From $date';
  }

  @override
  String busStopEvery(String days, String date) {
    return 'Every $days, from $date';
  }

  @override
  String get busStopWaiting => 'Waiting';

  @override
  String get busStopApproved => 'Approved';

  @override
  String get busStopDeclined => 'Declined';

  @override
  String get busStopWithdrawn => 'Taken back';

  @override
  String get busStopEnded => 'Ended';

  @override
  String get busStopTakeBack => 'Take back';

  @override
  String get busStopEnd => 'Stop this';

  @override
  String get busRequestFailed =>
      'That did not go through. Check your connection and try again.';

  @override
  String get crewNotRidingMorning => 'Not riding this morning';

  @override
  String get crewNotRidingEvening => 'Not riding this evening';

  @override
  String get crewNotRidingToday => 'Not riding today';

  @override
  String get notifEventStopChangeDecided => 'Bus stop changes';

  @override
  String get notifEventPaperDue => 'Transport papers due';

  @override
  String get pushBannerStopChangeDecided =>
      'The school decided your stop change';

  @override
  String get pushBannerPaperDue => 'A bus or crew paper needs renewing';

  @override
  String busPickupTime(String time) {
    return 'Pickup $time';
  }

  @override
  String busDropTime(String time) {
    return 'Drop $time';
  }

  @override
  String get parentNpsQuestion =>
      'How likely are you to recommend this app to another parent?';

  @override
  String get parentNpsNotNow => 'Not now';

  @override
  String get parentNpsUnlikely => 'Not at all likely';

  @override
  String get parentNpsLikely => 'Extremely likely';

  @override
  String get parentNpsComment =>
      'What is the one thing we should do better? (optional)';

  @override
  String get parentNpsMayCall => 'You may call me about this';

  @override
  String get parentNpsSend => 'Send';

  @override
  String get parentNpsThanks =>
      'Thank you - that goes straight to the people who build the app.';

  @override
  String get parentNpsFailed => 'That did not go through. Try again.';

  @override
  String get kitTitle => 'Books and kit';

  @override
  String get kitRowSub => 'Received, still to come, and what goes back';

  @override
  String get kitMineTitle => 'My items';

  @override
  String get kitMineRowSub => 'Your kit, and what you hold from the school';

  @override
  String get kitNoneTitle => 'Nothing from the school yet';

  @override
  String get kitNoneBody =>
      'When the school sets a kit or hands something over, it appears here.';

  @override
  String get kitNotShared =>
      'The school has not shared books and kit with this login.';

  @override
  String kitReceived(String count) {
    return 'Received $count';
  }

  @override
  String kitPending(String count) {
    return '$count to come';
  }

  @override
  String get kitAllReceived => 'All received';

  @override
  String kitPendingTotal(String count) {
    return '$count still to come';
  }

  @override
  String kitCollectedBy(String who, String day) {
    return 'Collected by $who on $day';
  }

  @override
  String get kitCollectorParent => 'a parent';

  @override
  String get kitReturnables => 'To bring back';

  @override
  String kitDueOn(String day) {
    return 'Due back $day';
  }

  @override
  String kitOverdue(String day) {
    return 'Overdue since $day';
  }

  @override
  String get kitHeld => 'Given to you';

  @override
  String get kitCharges => 'Charged';

  @override
  String kitChargeLine(String qty, String invoice) {
    return '$qty on invoice $invoice';
  }

  @override
  String kitChargedTotal(String amount) {
    return 'Total charged $amount';
  }

  @override
  String get kitFree => 'Free';

  @override
  String kitPriceEach(String price) {
    return '$price each';
  }

  @override
  String get kitOpenFees => 'See fees';

  @override
  String get kitOverdueShort => 'Overdue';

  @override
  String get readingTitle => 'AI reading';

  @override
  String get readingRowSub =>
      'How they are doing, checked by the class teacher';

  @override
  String readingCheckedBy(String teacher, String date) {
    return 'Written with AI, checked by $teacher on $date';
  }

  @override
  String get readingStrengths => 'Going well';

  @override
  String get readingNextSteps => 'Next steps';

  @override
  String get readingConcerns => 'To work on';

  @override
  String get readingEarlier => 'Earlier readings';

  @override
  String get readingNoneTitle => 'No reading yet';

  @override
  String get readingNoneBody =>
      'A reading appears here after the class teacher has checked it.';

  @override
  String get readingConsentOffTitle => 'AI readings are off';

  @override
  String get readingConsentOffBody =>
      'Consent to AI reading of your child’s progress is not in force, so no reading is shown. The school office can record it.';

  @override
  String get readingNotShared =>
      'The school has not shared AI readings with this login.';

  @override
  String get drawerMenu => 'Menu';

  @override
  String get classAudienceParents => 'Parents';

  @override
  String get classAudiencePupils => 'Pupils';

  @override
  String get classMessageParents => 'Message parents';

  @override
  String get classMessagePupils => 'Message pupils';

  @override
  String classGroupLabel(String section, String audience) {
    return '$section · $audience';
  }

  @override
  String classGroupLine(String audience, String members) {
    return '$audience · $members';
  }

  @override
  String get classRingInRoom => 'In the room today';

  @override
  String get classRingNotTaken => 'Register not taken';

  @override
  String get classGroupsOffline =>
      'Class groups need a signal. Your sections below are saved on this phone.';

  @override
  String get classGroupsError => 'Could not load your class groups.';

  @override
  String get classGroupOpenFailed =>
      'Could not open that class group. Try again.';

  @override
  String get chatClassGroups => 'Class groups';

  @override
  String classCardSemantic(String section, String summary) {
    return '$section, $summary. Opens the section.';
  }

  @override
  String classLineToTake(String greeting, int count) {
    String _temp0 = intl.Intl.pluralLogic(
      count,
      locale: localeName,
      other: '$count registers still to take',
      one: '1 register still to take',
    );
    return '$greeting - $_temp0';
  }

  @override
  String get classLineAllTaken => 'All registers taken. Gold star!';

  @override
  String get classBubbleUnopened => 'Ring the bell - start this group';

  @override
  String get classThreadEmptyTitle => 'First bench is waiting. Say hello!';

  @override
  String get attentionKindExamMarks => 'Exam marks';

  @override
  String get examMarksTitle => 'Exam marks';

  @override
  String get examMarksCardLabel => 'Exams · marks to enter';

  @override
  String examMarksWaiting(int count) {
    String _temp0 = intl.Intl.pluralLogic(
      count,
      locale: localeName,
      other: '$count papers waiting for marks',
      one: '1 paper waiting for marks',
    );
    return '$_temp0';
  }

  @override
  String get examMarksAllIn => 'Marks are in for every open paper';

  @override
  String examMarksChildrenLeft(int count) {
    String _temp0 = intl.Intl.pluralLogic(
      count,
      locale: localeName,
      other: '$count children still without a mark',
      one: '1 child still without a mark',
    );
    return '$_temp0';
  }

  @override
  String get examMarksOpen => 'Enter marks';

  @override
  String examMarksProgress(int entered, int children) {
    return '$entered of $children entered';
  }

  @override
  String get examMarksStatusOpen => 'Open';

  @override
  String get examMarksStatusNotOpen => 'Not open';

  @override
  String get examMarksStatusSubmitted => 'Handed in';

  @override
  String get examMarksStatusSignedOff => 'Signed off';

  @override
  String get examMarksStatusPublished => 'Published';

  @override
  String examMarksOutOf(String total) {
    return 'out of $total';
  }

  @override
  String examMarksSitsOn(String day) {
    return 'Written on $day';
  }

  @override
  String get examMarksNoneTitle => 'No papers to mark yet';

  @override
  String get examMarksNoneBody =>
      'Papers of the subjects you teach appear here once the exam\'s date sheet is published.';

  @override
  String get examMarksNotShared =>
      'Your school has not given this login marks entry.';

  @override
  String get examMarksAllSections => 'All sections';

  @override
  String get examMarksAbsent => 'Absent';

  @override
  String examMarksFieldLabel(String name) {
    return 'Marks for $name';
  }

  @override
  String examMarksAbsentLabel(String name) {
    return '$name was absent';
  }

  @override
  String examMarksOverMax(String total) {
    return 'At most $total.';
  }

  @override
  String get examMarksNotNumber => 'Numbers only, up to two decimals.';

  @override
  String examMarksUnsaved(int count) {
    String _temp0 = intl.Intl.pluralLogic(
      count,
      locale: localeName,
      other: '$count unsaved changes',
      one: '1 unsaved change',
      zero: 'No changes yet',
    );
    return '$_temp0';
  }

  @override
  String get examMarksSave => 'Save';

  @override
  String examMarksSaved(int count) {
    String _temp0 = intl.Intl.pluralLogic(
      count,
      locale: localeName,
      other: 'Saved $count marks.',
      one: 'Saved 1 mark.',
    );
    return '$_temp0';
  }

  @override
  String examMarksQueued(int count) {
    String _temp0 = intl.Intl.pluralLogic(
      count,
      locale: localeName,
      other:
          'No signal. $count marks are kept on this phone and will send when you are online.',
      one:
          'No signal. 1 mark is kept on this phone and will send when you are online.',
    );
    return '$_temp0';
  }

  @override
  String examMarksWaitingSend(int count) {
    String _temp0 = intl.Intl.pluralLogic(
      count,
      locale: localeName,
      other: '$count marks on this phone, not sent yet',
      one: '1 mark on this phone, not sent yet',
    );
    return '$_temp0';
  }

  @override
  String examMarksRefused(String reason) {
    return 'The school did not take these marks: $reason';
  }

  @override
  String get examMarksRefusedNoReason =>
      'The school did not take these marks. Nothing was changed.';

  @override
  String get examMarksSaveFailed =>
      'Could not save the marks. Nothing was changed. Try again.';

  @override
  String get examMarksDiscard => 'Discard';

  @override
  String get examMarksLockedSubmitted =>
      'These marks are handed in, so they can only be read. Ask the exam office to reopen them to change a mark.';

  @override
  String get examMarksLockedPublished =>
      'These marks are published to families, so they can only be read.';

  @override
  String get examMarksLockedNotOpen => 'Marks for this paper are not open yet.';

  @override
  String get examMarksRowNotYours => 'Not yours to change';

  @override
  String get examMarksNoRows => 'No children in this section sit this paper.';

  @override
  String examMarksAdmission(String number) {
    return 'Adm. $number';
  }

  @override
  String get examMarksLeaveTitle => 'Leave without saving?';

  @override
  String examMarksLeaveBody(int count) {
    String _temp0 = intl.Intl.pluralLogic(
      count,
      locale: localeName,
      other: '$count changes are not saved yet. They will be lost.',
      one: '1 change is not saved yet. It will be lost.',
    );
    return '$_temp0';
  }

  @override
  String get examMarksLeave => 'Leave';

  @override
  String get examMarksStay => 'Keep editing';

  @override
  String get examMarksIncomplete => 'Enter a mark or mark the child absent.';

  @override
  String get examMarksUnsavedShort => 'Not saved';

  @override
  String get dateSheetTitle => 'Exam timetable';

  @override
  String get dateSheetCardLabel => 'Exams · timetable';

  @override
  String dateSheetCardSentence(String exam, String from, String to) {
    return '$exam: $from to $to';
  }

  @override
  String dateSheetYouTeach(int count) {
    String _temp0 = intl.Intl.pluralLogic(
      count,
      locale: localeName,
      other: '$count papers you teach',
      one: '1 paper you teach',
    );
    return '$_temp0';
  }

  @override
  String get dateSheetOpen => 'See timetable';

  @override
  String dateSheetWindow(String from, String to) {
    return '$from to $to';
  }

  @override
  String dateSheetMinutes(int minutes) {
    return '$minutes min';
  }

  @override
  String dateSheetHours(int hours) {
    return '$hours h';
  }

  @override
  String dateSheetHoursMinutes(int hours, int minutes) {
    return '$hours h $minutes min';
  }

  @override
  String dateSheetMarks(String marks) {
    return '$marks marks';
  }

  @override
  String dateSheetPass(String marks) {
    return 'pass $marks';
  }

  @override
  String get dateSheetNoTime => 'Time to be told';

  @override
  String get dateSheetNoneTitle => 'No exam timetable yet';

  @override
  String get dateSheetTeacherNoneBody =>
      'When the school publishes a date sheet, the papers of the subjects you teach appear here by day.';

  @override
  String dateSheetPapers(int count) {
    String _temp0 = intl.Intl.pluralLogic(
      count,
      locale: localeName,
      other: '$count papers',
      one: '1 paper',
    );
    return '$_temp0';
  }

  @override
  String dateSheetChildPapers(String name, int count) {
    String _temp0 = intl.Intl.pluralLogic(
      count,
      locale: localeName,
      other: '$count papers for $name',
      one: '1 paper for $name',
    );
    return '$_temp0';
  }

  @override
  String get dateSheetNotShared =>
      'Your school has not shared the exam timetable with this login.';

  @override
  String get dateSheetFamilyNoneBody =>
      'When the school publishes a date sheet, each paper\'s day, time and marks appear here.';

  @override
  String teacherRegistersNext(String sections, int more) {
    String _temp0 = intl.Intl.pluralLogic(
      more,
      locale: localeName,
      other: 'Next: $sections · $more more',
      zero: 'Next: $sections',
    );
    return '$_temp0';
  }

  @override
  String get booksTitle => 'Library books';

  @override
  String get booksRowSub => 'Books out, holds, fines and returns';

  @override
  String get booksNotShared =>
      'The school has not shared library books with this login.';

  @override
  String get booksNoneTitle => 'No library books yet';

  @override
  String get booksNoneBody =>
      'Books borrowed from the school library show here, with the day each is due back.';

  @override
  String get booksReady => 'Ready to collect';

  @override
  String booksCollectBy(String day) {
    return 'Collect by $day';
  }

  @override
  String booksExpired(String day) {
    return 'Was kept until $day';
  }

  @override
  String get booksOut => 'Books out';

  @override
  String booksDue(String day) {
    return 'Due back $day';
  }

  @override
  String booksOverdueDays(int days) {
    String _temp0 = intl.Intl.pluralLogic(
      days,
      locale: localeName,
      other: '$days days overdue',
      one: '1 day overdue',
    );
    return '$_temp0';
  }

  @override
  String get booksOverdueShort => 'Overdue';

  @override
  String booksRenewed(int count) {
    String _temp0 = intl.Intl.pluralLogic(
      count,
      locale: localeName,
      other: 'Renewed $count times',
      one: 'Renewed once',
    );
    return '$_temp0';
  }

  @override
  String booksFineLine(String amount) {
    return 'Fine $amount';
  }

  @override
  String get booksWaiting => 'Waiting for';

  @override
  String booksPosition(int place) {
    return 'Number $place in the queue';
  }

  @override
  String get booksFines => 'Fines owed';

  @override
  String booksFinesTotal(String amount) {
    return 'Total owed $amount';
  }

  @override
  String get booksFinesNote =>
      'Paid at the school library desk, not in the app.';

  @override
  String get booksReturned => 'Returned';

  @override
  String booksReturnedOn(String day) {
    return 'Returned $day';
  }

  @override
  String get booksLost => 'Marked lost';

  @override
  String get notifEventLibrary => 'Library books';

  @override
  String get pushBannerLibrary =>
      'A library book is due, overdue or ready to collect';
}
