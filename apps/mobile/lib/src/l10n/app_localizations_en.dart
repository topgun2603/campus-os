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
}
