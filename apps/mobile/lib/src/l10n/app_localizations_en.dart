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
  String get languageToggle => 'हिन्दी';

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
  String get loading => 'Loading…';

  @override
  String get signOut => 'Sign out';

  @override
  String get retry => 'Try again';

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
  String courseBuy(String amount) {
    return 'Buy · $amount';
  }

  @override
  String courseBuyFor(String name, String amount) {
    return 'Buy for $name · $amount';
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
}
