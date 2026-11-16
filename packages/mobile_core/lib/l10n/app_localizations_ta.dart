// ignore: unused_import
import 'package:intl/intl.dart' as intl;
import 'app_localizations.dart';

// ignore_for_file: type=lint

/// The translations for Tamil (`ta`).
class AppLocalizationsTa extends AppLocalizations {
  AppLocalizationsTa([String locale = 'ta']) : super(locale);

  @override
  String get signInTitle => 'உள்நுழைக';

  @override
  String get languageToggle => 'தமிழ்';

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
  String get schoolStepTitle => 'உங்கள் பள்ளி';

  @override
  String get schoolLabel => 'பள்ளிக் குறியீடு';

  @override
  String get schoolHint => 'எ.கா. greenwood-public';

  @override
  String get schoolHelp =>
      'பள்ளிக் குறியீடு பள்ளியின் வரவேற்பு SMS-இலும் இணையதள முகவரியிலும் இருக்கும்.';

  @override
  String get continueAction => 'தொடரவும்';

  @override
  String get phoneStepTitle => 'உங்கள் மொபைல் எண்';

  @override
  String get phoneLabel => 'மொபைல் எண்';

  @override
  String get phoneHelp => 'பள்ளியில் உங்களுக்காகப் பதிவு செய்யப்பட்டுள்ள எண்.';

  @override
  String get sendCode => 'குறியீட்டை அனுப்பு';

  @override
  String get changeSchool => 'பள்ளியை மாற்று';

  @override
  String get codeStepTitle => 'குறியீட்டை உள்ளிடுக';

  @override
  String codeSentTo(String phone) {
    return '$phone எண்ணுக்கு 6 இலக்கக் குறியீட்டை அனுப்பினோம்.';
  }

  @override
  String get codeLabel => '6 இலக்கக் குறியீடு';

  @override
  String get verifyAction => 'உள்நுழைக';

  @override
  String resendIn(int seconds) {
    return '$seconds வினாடியில் மீண்டும் அனுப்பலாம்';
  }

  @override
  String get resendNow => 'குறியீட்டை மீண்டும் அனுப்பு';

  @override
  String get changeNumber => 'எண்ணை மாற்று';

  @override
  String attemptsLeft(int count) {
    String _temp0 = intl.Intl.pluralLogic(
      count,
      locale: localeName,
      other: '$count முயற்சிகள் மீதம்',
      one: '1 முயற்சி மீதம்',
    );
    return '$_temp0';
  }

  @override
  String get errSchoolInvalid =>
      'பள்ளிக் குறியீட்டில் சிறிய ஆங்கில எழுத்துகள், எண்கள், கோடுகள் மட்டும் இருக்கலாம்.';

  @override
  String get errSchoolUnknown =>
      'அந்தப் பள்ளியைக் கண்டுபிடிக்க முடியவில்லை. குறியீட்டைச் சரிபார்க்கவும்.';

  @override
  String get errPhoneInvalid => '10 இலக்க மொபைல் எண்ணை உள்ளிடுக.';

  @override
  String get errCodeIncomplete => 'குறியீட்டின் 6 இலக்கங்களையும் உள்ளிடுக.';

  @override
  String get errWrongCode =>
      'அந்தக் குறியீடு சரியில்லை. SMS-ஐப் பார்த்து மீண்டும் முயலவும்.';

  @override
  String get errExpired =>
      'அந்தக் குறியீட்டின் நேரம் முடிந்துவிட்டது. புதியதைக் கேட்கவும்.';

  @override
  String get errTooManyAttempts =>
      'பல தவறான முயற்சிகள். புதிய குறியீட்டைக் கேட்கவும்.';

  @override
  String get errTooManyRequests =>
      'அதிகமான குறியீடுகள் கேட்கப்பட்டன. 15 நிமிடம் கழித்து முயலவும்.';

  @override
  String get errOffline =>
      'இணைய இணைப்பு இல்லை. இணைப்பைச் சரிபார்த்து மீண்டும் முயலவும்.';

  @override
  String get errUnknown =>
      'எங்கள் பக்கத்தில் ஏதோ தவறு நடந்தது. சிறிது நேரம் கழித்து முயலவும்.';

  @override
  String get passwordStepTitle => 'உங்கள் மின்னஞ்சல் மற்றும் கடவுச்சொல்';

  @override
  String get usePasswordInstead =>
      'மின்னஞ்சல் மற்றும் கடவுச்சொல் மூலம் உள்நுழையவும்';

  @override
  String get usePhoneInstead => 'மொபைல் குறியீடு மூலம் உள்நுழையவும்';

  @override
  String get emailLabel => 'மின்னஞ்சல்';

  @override
  String get passwordLabel => 'கடவுச்சொல்';

  @override
  String get passwordHelp =>
      'பள்ளி கொடுத்த கடவுச்சொல், அல்லது நீங்கள் அமைத்தது. மறந்துவிட்டீர்களா? பள்ளி அலுவலகம் அதை மீட்டமைக்கலாம்.';

  @override
  String get showPassword => 'கடவுச்சொல்லைக் காட்டு';

  @override
  String get hidePassword => 'கடவுச்சொல்லை மறை';

  @override
  String get errEmailInvalid =>
      'name@school.in போன்ற மின்னஞ்சல் முகவரியை உள்ளிடவும்.';

  @override
  String get errPasswordMissing => 'உங்கள் கடவுச்சொல்லை உள்ளிடவும்.';

  @override
  String get errWrongPassword =>
      'மின்னஞ்சல் அல்லது கடவுச்சொல் சரியில்லை. 10 தவறான முயற்சிகளுக்குப் பிறகு உள்நுழைவு 15 நிமிடங்கள் பூட்டப்படும்.';

  @override
  String get loading => 'Loading…';

  @override
  String get signOut => 'வெளியேறு';

  @override
  String get retry => 'மீண்டும் முயல்க';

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
  String get offlineTitle => 'இணைப்பு இல்லை';

  @override
  String get offlineBody =>
      'Your children will show here when the connection is back.';

  @override
  String get noPermissionTitle => 'உங்களுக்குக் கிடைக்காது';

  @override
  String get noPermissionBody =>
      'Your school has not given this account access here. Ask the school office.';

  @override
  String get learnTitle => 'பாடங்கள்';

  @override
  String learnFor(String name) {
    return '$name-க்கு';
  }

  @override
  String get learnSearchHint => 'பாடங்களைத் தேடு';

  @override
  String get learnClassLabel => 'வகுப்பு';

  @override
  String get learnSubjectLabel => 'பாடம்';

  @override
  String learnLessons(int count) {
    String _temp0 = intl.Intl.pluralLogic(
      count,
      locale: localeName,
      other: '$count பாடங்கள்',
      one: '1 பாடம்',
      zero: 'பாடங்கள் இல்லை',
    );
    return '$_temp0';
  }

  @override
  String get learnOwned => 'வாங்கியது';

  @override
  String get learnBrowse => 'பாடங்களைப் பார்';

  @override
  String get learnEmptyTitle => 'இன்னும் பாடங்கள் இல்லை';

  @override
  String get learnEmptyBody =>
      'இன்னும் எந்தப் பாடமும் வெளியிடப்படவில்லை. புதியவை இங்கே தோன்றும்.';

  @override
  String get learnNoMatchTitle => 'பொருந்துவது எதுவும் இல்லை';

  @override
  String get learnNoMatchBody =>
      'குறைவான சொற்களை அல்லது வேறு வகுப்பு, பாடத்தை முயலவும்.';

  @override
  String get learnClearFilters => 'தேடலையும் வடிகட்டிகளையும் அழி';

  @override
  String get learnErrorTitle => 'பாடங்களை ஏற்ற முடியவில்லை';

  @override
  String get learnOfflineBody =>
      'இணைப்பு திரும்பியதும் பாடங்கள் இங்கே தோன்றும்.';

  @override
  String get learnNoPermissionBody =>
      'இந்தக் கணக்குக்குப் பாடங்கள் இன்னும் திறக்கப்படவில்லை.';

  @override
  String get myCoursesTitle => 'உங்கள் பாடங்கள்';

  @override
  String get myCoursesEmpty => 'இன்னும் எந்தப் பாடமும் வாங்கவில்லை.';

  @override
  String get myCoursesErrorTitle => 'பாடங்களை ஏற்ற முடியவில்லை';

  @override
  String childCoursesTitle(String name) {
    return '$name-இன் பாடங்கள்';
  }

  @override
  String childCoursesEmpty(String name) {
    return '$name-க்கு இன்னும் பாடங்கள் வாங்கப்படவில்லை.';
  }

  @override
  String get courseErrorTitle => 'இந்தப் பாடத்தை ஏற்ற முடியவில்லை';

  @override
  String get courseNotFoundTitle => 'இந்தப் பாடம் கிடைக்கவில்லை';

  @override
  String get courseNotFoundBody => 'இது நீக்கப்பட்டிருக்கலாம்.';

  @override
  String courseBy(String name) {
    return '$name வழங்குவது';
  }

  @override
  String get coursePrice => 'விலை';

  @override
  String courseGst(String rate) {
    return 'GST $rate%';
  }

  @override
  String get courseTotal => 'மொத்தம்';

  @override
  String get coursePriceErrorTitle => 'விலையை ஏற்ற முடியவில்லை';

  @override
  String get courseBuy => 'இப்போதே சேருங்கள்';

  @override
  String courseBuyFor(String name) {
    return '$name-க்கு வாங்கு';
  }

  @override
  String get courseTotalInclGst => 'மொத்தம், GST உட்பட';

  @override
  String get learnExploreCourses => 'படிப்புகளை ஆராயுங்கள்';

  @override
  String learnCourseCount(int count) {
    String _temp0 = intl.Intl.pluralLogic(
      count,
      locale: localeName,
      other: '$count படிப்புகள்',
      one: '1 படிப்பு',
    );
    return '$_temp0';
  }

  @override
  String get learnRecommended => 'உங்களுக்கான பரிந்துரைகள்';

  @override
  String get learnTagline => 'உங்கள் முழுமையான கற்றல் தளம்';

  @override
  String get lessonTabDoubts => 'சந்தேகங்கள்';

  @override
  String get courseSeatUnavailable =>
      'இந்தப் படிப்பை வாங்கியுள்ளீர்கள், ஆனால் இப்போது பாடங்களைத் திறக்க முடியவில்லை. உதவி மையத்தைத் தொடர்பு கொள்ளுங்கள், சரிசெய்கிறோம்.';

  @override
  String get youStatCourses => 'படிப்புகள்';

  @override
  String get youStatOngoing => 'நடப்பில்';

  @override
  String get youStatCompleted => 'முடிந்தவை';

  @override
  String get youParentBadge => 'பெற்றோர்';

  @override
  String get courseTabAbout => 'அறிமுகம்';

  @override
  String get courseTabCurriculum => 'பாடத்திட்டம்';

  @override
  String get courseTabReviews => 'மதிப்புரைகள்';

  @override
  String get onbSkip => 'தவிர்';

  @override
  String get campusTagline => 'ஒருங்கிணைந்த வளாக மேலாண்மை தளம்';

  @override
  String get campusStudent1Lead => 'எப்போதும் கற்கலாம்,';

  @override
  String get campusStudent1Accent => 'எங்கும் கற்கலாம்';

  @override
  String get campusStudent1Body =>
      'உங்கள் வகுப்புகள், வீட்டுப்பாடம், பாடங்கள் உங்கள் போனிலேயே.';

  @override
  String get campusStudent2Lead => 'உயிரோட்டமான';

  @override
  String get campusStudent2Accent => 'பாடங்கள்';

  @override
  String get campusStudent2Body =>
      'வீடியோ பாடங்களைப் பாருங்கள், குறிப்புகளைப் படியுங்கள், சந்தேகத்தை ஆசிரியரிடம் கேளுங்கள்.';

  @override
  String get campusStudent3Lead => 'தேர்வுகள், முடிவுகள்';

  @override
  String get campusStudent3Accent => 'பரிசுகள்';

  @override
  String get campusStudent3Body =>
      'உங்கள் மதிப்பெண்கள், முன்னேற்றம், சாதனைகள் எல்லாம் ஒரே இடத்தில்.';

  @override
  String get campusTeacher1Lead => 'உங்கள் வகுப்பறை';

  @override
  String get campusTeacher1Accent => 'உங்கள் கையில்';

  @override
  String get campusTeacher1Body =>
      'கால அட்டவணை, வகுப்புகள், பள்ளிச் செய்திகள் எங்கிருந்தாலும்.';

  @override
  String get campusTeacher2Lead => 'வருகையும் மதிப்பெண்ணும்';

  @override
  String get campusTeacher2Accent => 'நொடியில்';

  @override
  String get campusTeacher2Body =>
      'சிக்னல் இல்லாமலும் வருகைப் பதிவு எடுங்கள் - நெட்வொர்க் கிடைத்ததும் தானாகச் செல்லும்.';

  @override
  String get campusTeacher3Lead => 'ஒவ்வொரு குழந்தையின்';

  @override
  String get campusTeacher3Accent => 'முன்னேற்றம் தெளிவாக';

  @override
  String get campusTeacher3Body =>
      'ஒவ்வொரு வகுப்பின் வீட்டுப்பாடம், தேர்வுகள், முடிவுகள் ஒரே பார்வையில்.';

  @override
  String get campusParent1Lead => 'உங்கள் குழந்தையின்';

  @override
  String get campusParent1Accent => 'பள்ளி நாளுடன் இணைந்திருங்கள்';

  @override
  String get campusParent1Body =>
      'வருகை, வீட்டுப்பாடம், பள்ளிச் செய்திகள் அந்த நொடியே.';

  @override
  String get campusParent2Lead => 'முடிவுகள், கட்டணம்';

  @override
  String get campusParent2Accent => 'அறிக்கைகள்';

  @override
  String get campusParent2Body =>
      'ஒவ்வொரு குழந்தையின் மதிப்பெண்கள், கட்டணம், அறிக்கை அட்டை ஒரே இடத்தில்.';

  @override
  String get campusParent3Lead => 'உங்கள் குழந்தை';

  @override
  String get campusParent3Accent => 'எப்படிச் செய்கிறது';

  @override
  String get campusParent3Body =>
      'பாடங்கள், பருவங்கள் வாரியான முன்னேற்றம் எளிதாக.';

  @override
  String get campusReadyLead => 'தொடங்கத்';

  @override
  String get campusReadyAccent => 'தயாரா?';

  @override
  String get campusReadyBody => 'பள்ளி கொடுத்த விவரங்களுடன் உள்நுழையுங்கள்.';

  @override
  String get onbNext => 'அடுத்து';

  @override
  String get onb1Lead => 'எப்போதும் கற்கலாம்,';

  @override
  String get onb1Accent => 'எங்கும் கற்கலாம்';

  @override
  String get onb1Body =>
      'உண்மையான ஆசிரியர்களின் பாடங்கள், வீடியோக்கள், குறிப்புகள் உங்கள் போனிலேயே.';

  @override
  String get onb2Lead => 'சக்திவாய்ந்த';

  @override
  String get onb2Accent => 'கற்றல் கருவிகள்';

  @override
  String get onb2Body =>
      'வீடியோ பாடங்கள், குறிப்புகள், வினாடி வினா, ஆசிரியர் பதில்கள் எல்லாம் ஒரே இடத்தில்.';

  @override
  String get onbToolVideo => 'வீடியோ பாடங்கள்';

  @override
  String get onbToolNotes => 'குறிப்புகள்';

  @override
  String get onbToolQuiz => 'வினாடி வினா';

  @override
  String get onbToolDoubts => 'சந்தேகங்கள்';

  @override
  String get onb3Lead => 'கவனி, பயிற்சி செய்';

  @override
  String get onb3Accent => 'வெற்றி பெறு';

  @override
  String get onb3Body =>
      'உங்கள் குழந்தையின் முன்னேற்றத்தைப் பாருங்கள், தினமும் கொஞ்சம் கற்றுக்கொண்டே இருங்கள்.';

  @override
  String get onbReadyLead => 'கற்கத்';

  @override
  String get onbReadyAccent => 'தொடங்கலாமா?';

  @override
  String get onbReadyBody =>
      'இந்தியா முழுவதும் உள்ள கற்பவர்களுடன் சேர்ந்து உங்கள் இலக்கை நோக்கி அடுத்த அடி எடுங்கள்.';

  @override
  String get onbSignIn => 'உள்நுழை';

  @override
  String get authLogin => 'உள்நுழை';

  @override
  String get authSignUp => 'பதிவு செய்';

  @override
  String get authWelcomeBack => 'மீண்டும் வருக 👋';

  @override
  String get authCreateLead => 'கற்கத் தொடங்க உங்கள் கணக்கை உருவாக்குங்கள்.';

  @override
  String learnPercentDone(int percent) {
    return '$percent% முடிந்தது';
  }

  @override
  String get courseNotForSale =>
      'Not sold separately. The school puts children on this course.';

  @override
  String get courseHeld => 'இந்தப் பாடம் உங்களிடம் உள்ளது';

  @override
  String courseHeldBy(String name) {
    return '$name-இடம் இந்தப் பாடம் உள்ளது';
  }

  @override
  String get courseLessonsTitle => 'பாடங்கள்';

  @override
  String get courseNoLessons => 'இந்தப் பாடத்தில் இன்னும் பாடப்பகுதிகள் இல்லை';

  @override
  String get courseLessonOptional => 'விருப்பம்';

  @override
  String get courseLessonLocked => 'முந்தைய பாடத்திற்குப் பிறகு சிறந்தது';

  @override
  String courseProgress(int done, int total) {
    return '$total-இல் $done பாடங்கள் முடிந்தன';
  }

  @override
  String get courseProgressUnknown => 'முன்னேற்றம் இன்னும் கிடைக்கவில்லை';

  @override
  String courseWatched(int minutes) {
    return '$minutes நிமி பார்த்தது';
  }

  @override
  String get courseFinished => 'முடிந்தது';

  @override
  String get courseDiscussion => 'கலந்துரையாடல்';

  @override
  String courseDiscussionArrives(String item) {
    return 'The course\'s moderated discussion arrives with $item.';
  }

  @override
  String get courseDiscussionLater =>
      'The course\'s moderated discussion is on its way.';

  @override
  String get buyOpening => 'பணம் செலுத்துதலைத் திறக்கிறது…';

  @override
  String get buyConfirming => 'பணம் செலுத்தியதைச் சரிபார்க்கிறது…';

  @override
  String buyPaid(String name) {
    return 'பணம் செலுத்தப்பட்டது. $name-இடம் பாடம் உள்ளது.';
  }

  @override
  String get buyPaidSelf => 'பணம் செலுத்தப்பட்டது. பாடம் உங்களுடையது.';

  @override
  String buyInvoice(String number) {
    return 'விலைப்பட்டியல் $number';
  }

  @override
  String get buyAwaitingBank =>
      'வங்கி இன்னும் உறுதிப்படுத்தவில்லை. உறுதியானதும் பாடம் திறக்கும்; இரண்டு முறை பணம் எடுக்கப்படாது.';

  @override
  String get buyCheckAgain => 'மீண்டும் பார்';

  @override
  String get buyNotPaid =>
      'பணம் செலுத்துதல் முடியவில்லை. பணம் எடுக்கப்படவில்லை.';

  @override
  String get buyFailed =>
      'பணம் செலுத்துதல் தோல்வியடைந்தது. உங்கள் கணக்கிலிருந்து பணம் போயிருந்தால் வங்கி திருப்பித் தரும்.';

  @override
  String get buyOffline =>
      'இணைப்பு இல்லை. வாங்க இணைப்பு தேவை; எதுவும் வசூலிக்கப்படவில்லை.';

  @override
  String get buyNotForSale => 'இந்தப் பாடம் இனி விற்பனையில் இல்லை.';

  @override
  String get buyAlreadyHeld => 'இந்தப் பாடம் ஏற்கெனவே வாங்கப்பட்டுவிட்டது.';

  @override
  String get buyForbidden => 'இந்தக் கணக்கால் பாடங்களை வாங்க முடியாது.';

  @override
  String get buyNeedsChild =>
      'Link a child to this account to buy a course for them.';

  @override
  String get lessonTitle => 'பாடம்';

  @override
  String lessonOf(int number, int total) {
    return '$total-இல் பாடம் $number';
  }

  @override
  String lessonMinutes(int minutes) {
    return '$minutes நிமி';
  }

  @override
  String lessonNext(String title) {
    return 'அடுத்தது: $title';
  }

  @override
  String get lessonPlay => 'இயக்கு';

  @override
  String get lessonPause => 'இடைநிறுத்து';

  @override
  String get lessonNotEntitledTitle => 'இந்தப் பாடம் கட்டணப் பாடத்தின் பகுதி';

  @override
  String get lessonNotEntitledBody => 'பார்க்க பாடத்தை வாங்கவும்.';

  @override
  String get lessonBackToCourse => 'பாடத்திற்குத் திரும்பு';

  @override
  String get lessonErrorTitle => 'இந்தப் பாடத்தை இயக்க முடியவில்லை';

  @override
  String get lessonOfflineBody => 'இணைப்பு திரும்பியதும் பாடம் இயங்கும்.';

  @override
  String get lessonNoMediaTitle => 'இந்தப் பாடத்திற்கு இன்னும் வீடியோ இல்லை';

  @override
  String get lessonNoMediaBody =>
      'ஆசிரியர் இன்னும் பதிவேற்றவில்லை. பதிவேற்றியதும் இங்கே இயங்கும்.';

  @override
  String get lessonNotVideoTitle => 'செயலியில் இன்னும் இயக்க முடியாது';

  @override
  String lessonNotVideoBody(String type) {
    return 'செயலி வீடியோ பாடங்களை இயக்கும். இது $type.';
  }

  @override
  String get lessonProgressKept =>
      'முன்னேற்றம் இந்த போனில் சேமிக்கப்பட்டு, இணைப்பு வந்ததும் அனுப்பப்படும்.';

  @override
  String lessonProgressRefused(String name) {
    return '$name\'s progress is saved on this phone. The school has not let this account record it yet.';
  }

  @override
  String get lessonComplete => 'பாடம் முடிந்தது';

  @override
  String get taglineParent => 'Your child\'s school day, at a glance.';

  @override
  String get taglineStudent => 'Learn, practise, and see how far you\'ve come.';

  @override
  String get taglineTeacher => 'Your classes, in half a minute.';

  @override
  String signInStep(int number, int total) {
    return 'படி $number / $total';
  }

  @override
  String get greetingMorning => 'காலை வணக்கம்';

  @override
  String get greetingAfternoon => 'மதிய வணக்கம்';

  @override
  String get greetingEvening => 'மாலை வணக்கம்';

  @override
  String get parentOf => 'Parent of';

  @override
  String get notifications => 'Notifications';

  @override
  String get account => 'கணக்கு';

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
  String get navHome => 'முகப்பு';

  @override
  String get navToday => 'Today';

  @override
  String get navBus => 'Bus';

  @override
  String get navFees => 'Fees';

  @override
  String get navLearn => 'கற்க';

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
  String get homeLearningTitle => 'கற்றல்';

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
    return 'நீங்கள் $course முடித்தீர்கள்';
  }

  @override
  String insightCourseNotStartedSelf(String course) {
    return 'நீங்கள் இன்னும் $course தொடங்கவில்லை';
  }

  @override
  String insightCourseProgressSelf(int percent, String course) {
    return '$course-இல் நீங்கள் $percent% முடித்துள்ளீர்கள்';
  }

  @override
  String mirrorStale(String time) {
    return 'Could not refresh. Last updated $time';
  }

  @override
  String offlineSince(String time) {
    return 'இணைப்பு இல்லை · $time வரை சேமித்தவை காட்டப்படுகின்றன';
  }

  @override
  String queuedCount(int count) {
    String _temp0 = intl.Intl.pluralLogic(
      count,
      locale: localeName,
      other: '$count அனுப்பக் காத்திருக்கின்றன',
      one: '1 அனுப்பக் காத்திருக்கிறது',
    );
    return '$_temp0';
  }

  @override
  String get willSendOnline => 'Will send when online';

  @override
  String errorReference(String id) {
    return 'குறிப்பு எண் $id';
  }

  @override
  String get copyReference => 'குறிப்பு எண்ணை நகலெடு';

  @override
  String get copied => 'நகலெடுக்கப்பட்டது';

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
  String get learnOfflineGeneric => 'இணைப்பு திரும்பியதும் இது இங்கே தோன்றும்.';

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
  String get taglineLearn => 'ஆசிரியர்களின் பாடங்கள், பள்ளி மாணவர்களுக்காக.';

  @override
  String get errNameMissing => 'உங்கள் பெயரை உள்ளிடுக.';

  @override
  String get nameLabel => 'உங்கள் பெயர்';

  @override
  String get phoneHelpOpen =>
      'இந்த எண்ணுக்கு 6 இலக்கக் குறியீட்டை SMS-இல் அனுப்புவோம்.';

  @override
  String get learnSignUpTitle => 'உங்கள் கணக்கை உருவாக்குங்கள்';

  @override
  String get adultConfirm =>
      'எனக்கு 18 வயது அல்லது அதற்கு மேல். பெற்றோர் பதிவு செய்த பிறகு தங்கள் குழந்தைகளைச் சேர்க்கிறார்கள்.';

  @override
  String get errAdultOnly =>
      'பெரியவர்கள் மட்டுமே பதிவு செய்ய முடியும். பெற்றோர் பதிவு செய்த பிறகு தங்கள் கணக்கிலிருந்து குழந்தைகளைச் சேர்க்கிறார்கள்.';

  @override
  String get learnBack => 'பின்செல்';

  @override
  String get learnFirstRunTitle => 'உங்கள் குழந்தைக்காகக் கற்கிறீர்களா?';

  @override
  String get learnFirstRunBody =>
      'உங்கள் குழந்தையை உங்கள் கணக்கில் சேர்க்கவும். பிறகு அவர்களுக்காக ஒரு பாடத்தை வாங்கி, முகப்பின் மேலே அவர்களுக்கு மாறுங்கள்.';

  @override
  String get learnFirstRunAction => 'உங்கள் குழந்தையைச் சேர்க்கவும்';

  @override
  String get learnFirstRunLater => 'இப்போது வேண்டாம்';

  @override
  String learnFindCourseFor(String name) {
    return '$name அவர்களுக்கு ஒரு பாடம் தேடுங்கள்';
  }

  @override
  String get navExplore => 'தேடு';

  @override
  String get navYou => 'சுயவிவரம்';

  @override
  String get learnAppHomeTitle => 'தொடர்ந்து கற்போம்!';

  @override
  String get learnAppHomeSubtitle => 'நிறுத்திய இடத்திலிருந்து தொடருங்கள்.';

  @override
  String get youTitle => 'நீங்கள்';

  @override
  String get youLanguage => 'மொழி';

  @override
  String get welcomeTitle => 'புத்திசாலித்தனமாகக் கற்போம், இன்றே தொடங்குவோம்';

  @override
  String get welcomeBody => 'ஆசிரியர்களின் பாடங்கள், பள்ளி மாணவர்களுக்காக.';

  @override
  String get welcomeStart => 'தொடங்குங்கள்';

  @override
  String get learnContinue => 'கற்றலைத் தொடருங்கள்';

  @override
  String get learnContinueAction => 'தொடர்';

  @override
  String get learnForYou => 'உங்களுக்கான பாடங்கள்';

  @override
  String get learnFilterTooltip => 'வடிகட்டிகள்';

  @override
  String get learnAllSubjects => 'அனைத்தும்';

  @override
  String get learnStartFirst => 'உங்கள் முதல் பாடத்தைக் கண்டுபிடியுங்கள்';

  @override
  String get learnStartFirstBody =>
      'ஒரு பாடத்தைத் தேர்ந்தெடுத்துத் தொடங்குங்கள். அது இங்கே தோன்றும்.';

  @override
  String get learnSeeAll => 'அனைத்தையும் பார்';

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
      'திடீர் தேர்வு நடக்கும் வகுப்பறை போல அமைதி. புதிய அரட்டையைத் தொடங்குங்கள்.';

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
      'கட்டணச் சேவை பதில் தரவில்லை. எந்தப் பணமும் எடுக்கப்படவில்லை - மீண்டும் முயலவும்.';

  @override
  String get learnAddChild => 'குழந்தையைச் சேர்';

  @override
  String get learnAddChildTitle => 'குழந்தையைச் சேர்';

  @override
  String get learnAddChildBody =>
      'உங்கள் குழந்தை உங்கள் கணக்கில் தன் சொந்த சுயவிவரத்தில் கற்கும். அவர்கள் தாமாக உள்நுழைய மாட்டார்கள்.';

  @override
  String learnBoughtFor(String who) {
    return '$who க்காக';
  }

  @override
  String get learnBoughtForLabel => 'யாருக்காக வாங்கியது';

  @override
  String get learnCancel => 'ரத்துசெய்';

  @override
  String learnChildAdded(String name) {
    return '$name சேர்க்கப்பட்டார். முகப்பின் மேலிருந்து அவருக்கு மாறலாம்.';
  }

  @override
  String get learnChildBorn => 'பிறந்த தேதி';

  @override
  String get learnChildGrade => 'வகுப்பு';

  @override
  String get learnChildName => 'குழந்தையின் முழுப் பெயர்';

  @override
  String learnChildren(int count) {
    String _temp0 = intl.Intl.pluralLogic(
      count,
      locale: localeName,
      other: '$count குழந்தைகள்',
      one: '1 குழந்தை',
    );
    return '$_temp0';
  }

  @override
  String get learnConsentAgree =>
      'நான் இந்தக் குழந்தையின் பெற்றோர் அல்லது பாதுகாவலர், இதைப் படித்தேன், ஒப்புக்கொள்கிறேன்.';

  @override
  String get learnConsentChanged =>
      'ஒப்புதல் உரை மாற்றப்பட்டுள்ளது. புதியதைப் படித்து மீண்டும் ஒப்புக்கொள்ளவும்.';

  @override
  String get learnConsentChildText => 'குழந்தையின் சுயவிவரத்துக்கான ஒப்புதல்';

  @override
  String get learnConsentErrorTitle => 'ஒப்புதல் உரையை ஏற்ற முடியவில்லை';

  @override
  String learnConsentGiven(String date, String version) {
    return '$date அன்று ஒப்புதல் தரப்பட்டது (பதிப்பு $version)';
  }

  @override
  String get learnConsentLinkText => 'பள்ளியை இணைப்பதற்கான ஒப்புதல்';

  @override
  String get learnConsentTexts => 'ஒப்புதல் உரைகளைப் படிக்க';

  @override
  String get learnConsentTitle => 'ஒப்புக்கொள்ளும் முன் படிக்கவும்';

  @override
  String learnConsentVersion(String version) {
    return 'பதிப்பு $version';
  }

  @override
  String get learnConsentsGiven => 'நீங்கள் தந்த ஒப்புதல்கள்';

  @override
  String get learnConsentsNone =>
      'குழந்தை சுயவிவரம் இல்லை, அதனால் இன்னும் ஒப்புதல் இல்லை';

  @override
  String get learnCreditNote => 'கிரெடிட் நோட்';

  @override
  String get learnFamilyTitle => 'குடும்பம்';

  @override
  String get learnFamilyBody =>
      'உங்கள் குழந்தைகளைச் சேர்த்து, முகப்பின் மேலிருந்து அவர்களாகக் கற்கலாம்.';

  @override
  String get learnFamilyEmptyTitle => 'இன்னும் குழந்தைகள் சேர்க்கப்படவில்லை';

  @override
  String get learnFamilyEmptyBody =>
      'குழந்தைக்காகப் பாடநெறிகள் வாங்கவும் முன்னேற்றத்தைப் பார்க்கவும் அவரைச் சேர்க்கவும்.';

  @override
  String get learnFamilyErrorTitle => 'உங்கள் குடும்பத்தை ஏற்ற முடியவில்லை';

  @override
  String get learnFormerChild => 'நீக்கப்பட்ட சுயவிவரம்';

  @override
  String get learnGstLine => 'ஜிஎஸ்டி';

  @override
  String get learnInvoiceNumber => 'விலைப்பட்டியல் எண்';

  @override
  String get learnLearnerMe => 'நான்';

  @override
  String get learnLearnerSwitch => 'யார் கற்கிறார்கள்';

  @override
  String get learnLessonsAfterBuying =>
      'பாடநெறியை வாங்கிய பின் பாடங்கள் திறக்கும்.';

  @override
  String get learnLinkCode => 'ஒருமுறை இணைப்புக் குறியீடு';

  @override
  String get learnLinkCodeInvalid =>
      'அந்தக் குறியீடு செல்லாது. பள்ளியிடம் சரிபார்க்கவும் - குறியீடு ஒருமுறைதான் வேலை செய்யும், காலாவதியாகும்.';

  @override
  String get learnLinkNoProfile => 'இங்கு சுயவிவரம் இல்லை';

  @override
  String get learnLinkRelationship => 'நீங்கள் குழந்தையின்';

  @override
  String get learnLinkRelationshipHint => 'அம்மா, அப்பா, பாதுகாவலர்';

  @override
  String get learnLinkSchool => 'பள்ளியை இணை';

  @override
  String get learnLinkSchoolTitle => 'உங்கள் குழந்தையின் பள்ளியை இணைக்கவும்';

  @override
  String get learnLinkSchoolBody =>
      'பள்ளிக் குறியீட்டையும், பள்ளி தந்த சீட்டில் உள்ள ஒருமுறைக் குறியீட்டையும் உள்ளிடுக.';

  @override
  String get learnLinkTooMany =>
      'பல தவறான குறியீடுகள். 15 நிமிடம் காத்திருந்து மீண்டும் முயலவும்.';

  @override
  String get learnLinkWhichChild => 'இது உங்களின் எந்தக் குழந்தை?';

  @override
  String learnLinked(String school) {
    return '$school உடன் இணைக்கப்பட்டது.';
  }

  @override
  String learnLinkedOn(String date) {
    return '$date அன்று இணைக்கப்பட்டது';
  }

  @override
  String get learnNotSentOffline =>
      'நீங்கள் ஆஃப்லைனில் உள்ளீர்கள். எதுவும் அனுப்பப்படவில்லை - இணைந்ததும் மீண்டும் முயலவும்.';

  @override
  String get learnOptional => 'விருப்பத்தேர்வு';

  @override
  String get learnPaid => 'செலுத்தப்பட்டது';

  @override
  String get learnPaidOn => 'செலுத்திய தேதி';

  @override
  String get learnPayFailed => 'கட்டணம் தோல்வி';

  @override
  String get learnPayPending => 'வங்கிக்காகக் காத்திருக்கிறது';

  @override
  String get learnPrivacyTitle => 'தனியுரிமையும் ஒப்புதலும்';

  @override
  String get learnPrivacyMenu =>
      'நாங்கள் வைத்திருப்பவை, நீங்கள் தந்த ஒப்புதல்கள்';

  @override
  String get learnPrivacySeller =>
      'பாடநெறியை விற்பவருக்குத் தொகையும் உங்கள் பில்லிங் மாநிலமும் மட்டுமே சொல்லப்படும்; யார் வாங்கினார், ஏன் பணம் திரும்பக் கேட்டார் என்பது ஒருபோதும் சொல்லப்படாது.';

  @override
  String get learnPrivacyChildren =>
      'குழந்தையின் சுயவிவரம் உங்கள் ஒப்புதலுடன் மட்டுமே இருக்கும். ஒப்புதலைத் திரும்பப் பெற்றால் சுயவிவரம் நீக்கப்படும்.';

  @override
  String get learnPrivacySchools =>
      'பள்ளியை இணைத்தால், இதே தொலைபேசியில் பள்ளியில் உள்நுழைந்து உங்கள் குழந்தையைப் பார்க்கலாம். எப்போது வேண்டுமானாலும் இணைப்பை நீக்கலாம்.';

  @override
  String get learnPrivacyNoPush => 'இந்தச் செயலி அறிவிப்புகளை அனுப்பாது.';

  @override
  String get learnPurchaseTitle => 'வாங்குதல்';

  @override
  String get learnPurchaseMissingTitle => 'வாங்குதல் கிடைக்கவில்லை';

  @override
  String get learnPurchaseMissingBody =>
      'இந்த வாங்குதல் உங்கள் கணக்கில் இல்லை.';

  @override
  String get learnPurchasesTitle => 'வாங்கியவை';

  @override
  String get learnPurchasesBody =>
      'நீங்கள் வாங்கிய ஒவ்வொரு பாடநெறியும், அதன் விலைப்பட்டியலும், பணத் திருப்பமும்.';

  @override
  String get learnPurchasesMenu => 'விலைப்பட்டியல்களும் பணத் திருப்பங்களும்';

  @override
  String get learnPurchasesEmptyTitle => 'இன்னும் எதுவும் வாங்கவில்லை';

  @override
  String get learnPurchasesEmptyBody =>
      'உங்களுக்காகவோ குழந்தைகளுக்காகவோ வாங்கும் பாடநெறிகள் விலைப்பட்டியலுடன் இங்கே தெரியும்.';

  @override
  String get learnPurchasesErrorTitle =>
      'நீங்கள் வாங்கியவற்றை ஏற்ற முடியவில்லை';

  @override
  String get learnRefundTitle => 'பணம் திரும்ப';

  @override
  String get learnRefundAsk => 'பணத்தைத் திரும்பக் கேள்';

  @override
  String get learnRefundConfirmTitle => 'உங்கள் பணத்தைத் திரும்பக் கேட்கவா?';

  @override
  String learnRefundConfirmBody(String amount, String course) {
    return '$course க்கான $amount நீங்கள் செலுத்திய வழியிலேயே திருப்பித் தரப்படும், பாடநெறி இயங்குவது நின்றுவிடும்.';
  }

  @override
  String learnRefundOpenNow(int percent) {
    return 'இப்போது பணத்தைத் திரும்பக் கேட்கலாம். பாடநெறியில் $percent% பார்க்கப்பட்டுள்ளது.';
  }

  @override
  String learnRefundUntil(String date, int percent) {
    return '$date வரை பணத்தைத் திரும்பக் கேட்கலாம். பாடநெறியில் $percent% பார்க்கப்பட்டுள்ளது.';
  }

  @override
  String learnRefundPromise(String policy) {
    return 'பணத் திருப்பம்: $policy';
  }

  @override
  String get learnRefundReason => 'ஏன் பணம் திரும்ப வேண்டும்?';

  @override
  String get learnRefundReasonHelp =>
      'இதை Campus OS மட்டுமே படிக்கும். விற்பவருக்கு ஒருபோதும் சொல்லப்படாது.';

  @override
  String get learnRefundUnavailable =>
      'கட்டணச் சேவை பதில் தரவில்லை. எதுவும் மாறவில்லை - மீண்டும் முயலவும்.';

  @override
  String get learnRefundNotPaid =>
      'இந்த வாங்குதலுக்குப் பணம் செலுத்தப்படவில்லை, அதனால் திருப்பித் தர எதுவும் இல்லை.';

  @override
  String get learnRefundWindowClosed =>
      'இந்தப் பாடநெறிக்கான பணத் திருப்பக் காலம் முடிந்துவிட்டது.';

  @override
  String get learnRefundWatchedTooMuch =>
      'பணம் திரும்பப் பெற முடியாத அளவுக்கு இந்தப் பாடநெறி பார்க்கப்பட்டுவிட்டது.';

  @override
  String get learnRefunding => 'பணம் திரும்புகிறது';

  @override
  String get learnRefundingBody =>
      'நீங்கள் செலுத்திய வழிக்கு உங்கள் பணம் திரும்ப அனுப்பப்படுகிறது.';

  @override
  String get learnRefundOpen => 'பணத் திருப்பம் பரிசீலனையில்';

  @override
  String get learnRefundOpenBody =>
      'Campus OS உங்கள் கோரிக்கையைப் பார்த்து விரைவில் முடிவு செய்யும்.';

  @override
  String get learnRefunded => 'பணம் திருப்பப்பட்டது';

  @override
  String get learnRefundedBody => 'உங்கள் பணம் திருப்பித் தரப்பட்டது.';

  @override
  String get learnRefundDeclined => 'பணத் திருப்பம் மறுக்கப்பட்டது';

  @override
  String get learnRefundDeclinedBody =>
      'இந்த வாங்குதலுக்குப் பணம் திருப்பித் தரப்படாது என Campus OS முடிவு செய்தது.';

  @override
  String get learnRefundFailed => 'பணத் திருப்பம் தோல்வி';

  @override
  String get learnRefundFailedBody =>
      'பணத்தைத் திருப்பி அனுப்ப முடியவில்லை. Campus OS உங்களைத் தொடர்புகொள்ளும்.';

  @override
  String learnSchoolSignIn(String slug) {
    return 'பள்ளியில் உங்கள் குழந்தையைப் பார்க்க, இதே தொலைபேசியிலும் பள்ளிக் குறியீடு $slug உடனும் உள்நுழையவும்.';
  }

  @override
  String get learnSchoolsTitle => 'இணைக்கப்பட்ட பள்ளிகள்';

  @override
  String get learnSchoolsBody =>
      'பள்ளி தந்த குறியீட்டைக் கொண்டு உங்கள் குழந்தையின் பள்ளியை இணைக்கவும்.';

  @override
  String get learnSchoolsMenu => 'உங்கள் குழந்தையின் பள்ளியை இணைக்கவும்';

  @override
  String get learnSchoolsEmptyTitle => 'எந்தப் பள்ளியும் இணைக்கப்படவில்லை';

  @override
  String get learnSchoolsEmptyBody =>
      'உங்கள் குழந்தையின் பள்ளி Campus OS பயன்படுத்தினால், இணைப்புக் குறியீட்டைக் கேளுங்கள்.';

  @override
  String get learnSchoolsErrorTitle => 'இணைக்கப்பட்ட பள்ளிகளை ஏற்ற முடியவில்லை';

  @override
  String get learnSeller => 'விற்பவர்';

  @override
  String get learnUnlinkAction => 'இணைப்பை நீக்கு';

  @override
  String learnUnlinkTitle(String school) {
    return '$school இணைப்பை நீக்கவா?';
  }

  @override
  String learnUnlinkBody(String child) {
    return 'இனி இந்தப் பள்ளியில் $child ஐப் பார்க்க முடியாது. மீண்டும் இணைக்கப் பள்ளியிடம் புதிய குறியீடு தேவை.';
  }

  @override
  String get learnUnlinkConfirm => 'இணைப்பை நீக்கு';

  @override
  String learnUnlinkedOn(String date) {
    return '$date அன்று இணைப்பு நீக்கப்பட்டது';
  }

  @override
  String get learnWithdrawAction => 'ஒப்புதலை நீக்கு';

  @override
  String learnWithdrawTitle(String name) {
    return '$name இன் சுயவிவரத்தை நீக்கவா?';
  }

  @override
  String learnWithdrawBody(String name) {
    return 'ஒப்புதலைத் திரும்பப் பெற்றால் $name இன் சுயவிவரமும் முன்னேற்றமும் இந்தச் செயலியிலிருந்து நீக்கப்படும். அவருக்காக வாங்கிய பாடநெறிகள் உங்கள் வாங்கியவற்றில் இருக்கும்.';
  }

  @override
  String get learnWithdrawConfirm => 'திரும்பப் பெற்று நீக்கு';

  @override
  String learnWithdrawn(String name) {
    return '$name இன் சுயவிவரம் நீக்கப்பட்டது.';
  }

  @override
  String get navShorts => 'ஷார்ட்ஸ்';

  @override
  String get shortsEmptyTitle => 'இன்னும் ஷார்ட்ஸ் இல்லை';

  @override
  String get shortsEmptyBody =>
      'ஆசிரியர்கள் தங்கள் முதல் ஷார்ட்ஸைப் பதிவு செய்கிறார்கள். விரைவில் மீண்டும் பாருங்கள்.';

  @override
  String get shortsErrorTitle => 'ஷார்ட்ஸ் ஏற்றப்படவில்லை';

  @override
  String get shortsOfflineBody =>
      'ஷார்ட்ஸுக்கு இணைப்பு தேவை. இணைப்பு வந்ததும் இயங்கும்.';

  @override
  String get shortsViewCourse => 'பாடத்தைப் பார்';

  @override
  String get shortsTapUnmute => 'ஒலிக்குத் தட்டவும்';

  @override
  String get shortsReport => 'புகார்';

  @override
  String get shortsReportTitle => 'இந்த ஷார்ட்டைப் புகாரளி';

  @override
  String get shortsReportBody =>
      'என்ன தவறு என்று சொல்லுங்கள். எங்கள் குழு ஒவ்வொரு புகாரையும் பார்க்கும்.';

  @override
  String get shortsReportSend => 'புகாரை அனுப்பு';

  @override
  String get shortsReportSent => 'நன்றி. எங்கள் குழு இதைப் பார்க்கும்.';

  @override
  String get shortsReportAlready =>
      'இந்த ஷார்ட்டை ஏற்கெனவே புகாரளித்துவிட்டீர்கள்.';

  @override
  String get shortsReportSignIn => 'புகாரளிக்க உள்நுழைக.';

  @override
  String get shortsReportFailed =>
      'புகார் அனுப்பப்படவில்லை. மீண்டும் முயலவும்.';

  @override
  String get shortsReasonMisleading => 'தவறான தகவல்';

  @override
  String get shortsReasonInappropriate => 'பொருத்தமற்றது';

  @override
  String get shortsReasonCopyright => 'பதிப்புரிமை';

  @override
  String get shortsReasonUnsafe => 'குழந்தைகளுக்குப் பாதுகாப்பற்றது';

  @override
  String get shortsReasonSpam => 'ஸ்பேம்';

  @override
  String get shortsReasonOther => 'வேறு ஏதோ';

  @override
  String get shortsPlayFailed => 'இந்த ஷார்ட் இயங்கவில்லை.';

  @override
  String get lessonContentMissingTitle => 'இந்தப் பாடம் இன்னும் தயாராகவில்லை';

  @override
  String get lessonContentMissingBody =>
      'ஆசிரியர் இதை இன்னும் முடிக்கவில்லை. முடிந்ததும் இங்கே திறக்கும்.';

  @override
  String get lessonTextEmptyTitle => 'இன்னும் எதுவும் எழுதப்படவில்லை';

  @override
  String get lessonTextEmptyBody =>
      'ஆசிரியர் இந்தப் பாடத்தை இன்னும் எழுதவில்லை.';

  @override
  String lessonReadingTime(int minutes) {
    return '$minutes நிமிட வாசிப்பு';
  }

  @override
  String get lessonMarkRead => 'படித்து முடித்தேன்';

  @override
  String get lessonFileTitle => 'படிக்க ஒரு கோப்பு';

  @override
  String get lessonFileBody =>
      'இது உங்கள் போனின் பார்வையாளரில் திறக்கும். திறந்ததும் இந்தப் பாடம் முடிந்ததாகக் குறிக்கப்படும்.';

  @override
  String get lessonFileOpen => 'கோப்பைத் திற';

  @override
  String get quizEmptyTitle => 'இன்னும் கேள்விகள் இல்லை';

  @override
  String get quizEmptyBody =>
      'ஆசிரியர் இந்த வினாடி வினாவில் இன்னும் கேள்விகளைச் சேர்க்கவில்லை.';

  @override
  String quizPassMark(int pct) {
    return 'தேர்ச்சி மதிப்பெண் $pct%';
  }

  @override
  String quizAttemptsLeft(int count) {
    return '$count முயற்சிகள் மீதம்';
  }

  @override
  String quizBest(int pct) {
    return 'உங்கள் சிறந்தது $pct%';
  }

  @override
  String quizScore(int pct, int earned, int total) {
    return 'நீங்கள் பெற்றது $pct% ($total இல் $earned)';
  }

  @override
  String get quizPassed => 'தேர்ச்சி - இந்தப் பாடம் முடிந்தது.';

  @override
  String quizNotPassed(int pct) {
    return 'தேர்ச்சிக்கு $pct% தேவை. விடைகளைப் பார்த்து மீண்டும் முயலுங்கள்.';
  }

  @override
  String get quizNoAttempts => 'இந்த வினாடி வினாவில் முயற்சிகள் இல்லை.';

  @override
  String get quizSendFailed => 'உங்கள் விடைகள் சரிபார்க்கப்படவில்லை';

  @override
  String get quizAnswerAll => 'முதலில் எல்லாக் கேள்விகளுக்கும் விடையளியுங்கள்.';

  @override
  String get quizSubmit => 'என் விடைகளைச் சரிபார்';

  @override
  String get quizTryAgain => 'மீண்டும் முயல்க';

  @override
  String get quizTrue => 'சரி';

  @override
  String get quizFalse => 'தவறு';

  @override
  String get quizShortHint => 'உங்கள் விடையை எழுதுங்கள்';

  @override
  String quizAccepted(String answers) {
    return 'விடை: $answers';
  }

  @override
  String quizQuestionOf(int index, int count) {
    return 'கேள்வி $index / $count';
  }

  @override
  String get quizRight => 'சரி';

  @override
  String get quizWrong => 'சரியல்ல';

  @override
  String quizPoints(int count) {
    return '$count புள்ளிகள்';
  }

  @override
  String get quizPickAll => 'சரியான எல்லா விடைகளையும் தேர்ந்தெடுங்கள்.';

  @override
  String get quizNeedsAnswer => 'இதற்கு விடையளியுங்கள்.';

  @override
  String get assignmentBrief => 'ஒப்படைப்பு';

  @override
  String assignmentSuggestedDays(int count) {
    return '$count நாட்கள்';
  }

  @override
  String get assignmentPassed => 'தேர்ச்சி - இந்தப் பாடம் முடிந்தது.';

  @override
  String assignmentPassedScore(int pct) {
    return '$pct% உடன் தேர்ச்சி - இந்தப் பாடம் முடிந்தது.';
  }

  @override
  String get assignmentNeedsWork =>
      'திருத்தம் தேவை - கருத்தைப் படித்து மீண்டும் ஒப்படையுங்கள்.';

  @override
  String get assignmentWaiting =>
      'ஒப்படைக்கப்பட்டது. உங்கள் ஆசிரியர் சரிபார்ப்பார்.';

  @override
  String get assignmentYourWork => 'உங்கள் வேலை';

  @override
  String get assignmentHandInAgainTitle => 'மீண்டும் ஒப்படை';

  @override
  String get assignmentReplaces =>
      'சரிபார்க்கும் வரை, புதிய ஒப்படைப்பு முந்தையதை மாற்றும்.';

  @override
  String get assignmentWordsHint =>
      'உங்கள் விடை அல்லது தீர்வை இங்கே எழுதுங்கள்';

  @override
  String get assignmentRemoveFile => 'நீக்கு';

  @override
  String get assignmentAddPhoto => 'புகைப்படம் சேர்';

  @override
  String get assignmentAddFile => 'PDF சேர்';

  @override
  String get assignmentNothing =>
      'முதலில் ஏதாவது எழுதுங்கள் அல்லது கோப்பைச் சேருங்கள்.';

  @override
  String get assignmentFileType => 'புகைப்படம் அல்லது PDF சேருங்கள்.';

  @override
  String get assignmentFileTooBig => 'இந்தக் கோப்பு 20 MB-க்கு மேல் உள்ளது.';

  @override
  String assignmentTooManyFiles(int count) {
    return 'அதிகபட்சம் $count கோப்புகள்.';
  }

  @override
  String get assignmentSendFailed => 'உங்கள் வேலை ஒப்படைக்கப்படவில்லை';

  @override
  String get assignmentHandIn => 'ஒப்படை';

  @override
  String assignmentRound(int round) {
    return 'ஒப்படைப்பு $round';
  }

  @override
  String get quizOfflineBody =>
      'நீங்கள் ஆஃப்லைனில் உள்ளீர்கள். உங்கள் விடைகள் இங்கே உள்ளன - இணைப்பு வந்ததும் சரிபாருங்கள்.';

  @override
  String get assignmentOfflineBody =>
      'நீங்கள் ஆஃப்லைனில் உள்ளீர்கள். உங்கள் வேலை இங்கே உள்ளது - இணைப்பு வந்ததும் ஒப்படையுங்கள்.';

  @override
  String get lessonContentOfflineBody =>
      'இணைப்பு வந்ததும் இந்தப் பாடம் திறக்கும்.';

  @override
  String get communityJustNow => 'இப்போது';

  @override
  String communityMinutesAgo(int n) {
    return '$n நிமி. முன்';
  }

  @override
  String communityHoursAgo(int n) {
    return '$n மணி முன்';
  }

  @override
  String get communityOffline => 'இணைப்பு வந்ததும் இது ஏற்றப்படும்.';

  @override
  String get communityQueued =>
      'இந்த போனில் சேமிக்கப்பட்டது. இணைப்பு வந்ததும் இடப்படும்.';

  @override
  String get communityFailed =>
      'அனுப்ப முடியவில்லை. சிறிது நேரத்தில் மீண்டும் முயலுங்கள்.';

  @override
  String get reviewsTitle => 'மதிப்புரைகள்';

  @override
  String reviewsCount(int count) {
    return '$count மதிப்பீடுகள்';
  }

  @override
  String get reviewsAll => 'அனைத்து மதிப்புரைகளும்';

  @override
  String get reviewsEmpty =>
      'இன்னும் மதிப்புரைகள் இல்லை. வாங்கியவர்கள் மதிப்பிடலாம்.';

  @override
  String get reviewsNoneLikeThat =>
      'அந்த நட்சத்திரங்களுடன் மதிப்புரைகள் இல்லை.';

  @override
  String get reviewsMore => 'மேலும் மதிப்புரைகள்';

  @override
  String get reviewsError => 'மதிப்புரைகள் ஏற்றப்படவில்லை';

  @override
  String reviewReplyFrom(String name) {
    return '$name இன் பதில்';
  }

  @override
  String get reviewEdited => 'திருத்தப்பட்டது';

  @override
  String get rateCourse => 'இந்தப் பாடநெறியை மதிப்பிடு';

  @override
  String rateYours(int stars) {
    return '$stars ★ உங்கள் மதிப்பீடு';
  }

  @override
  String get rateTitle => 'இந்தப் பாடநெறி எப்படி இருந்தது?';

  @override
  String get rateBody =>
      'உங்கள் முதல் பெயரும் மதிப்புரையும் பாடநெறிப் பக்கத்தில் காட்டப்படும்.';

  @override
  String get rateWords => 'மற்றவர்களுக்குச் சொல்லுங்கள் (விருப்பம்)';

  @override
  String get ratePost => 'மதிப்புரையை இடு';

  @override
  String get rateUpdate => 'மாற்றங்களைச் சேமி';

  @override
  String get rateRemove => 'மதிப்புரையை நீக்கு';

  @override
  String get rateHidden =>
      'இந்த மதிப்புரையைத் தளம் மறைத்துள்ளது. நீங்கள் திருத்தலாம்.';

  @override
  String get rateStar1 => 'மோசம்';

  @override
  String get rateStar2 => 'சுமார்';

  @override
  String get rateStar3 => 'நன்று';

  @override
  String get rateStar4 => 'மிக நன்று';

  @override
  String get rateStar5 => 'சிறப்பு';

  @override
  String get doubtsTitle => 'சந்தேகங்கள்';

  @override
  String get doubtsCourse => 'முழுப் பாடநெறி';

  @override
  String get doubtsLesson => 'இந்தப் பாடம்';

  @override
  String get doubtsWaiting => 'காத்திருக்கிறது';

  @override
  String get doubtsAnswered => 'பதிலளிக்கப்பட்டது';

  @override
  String get doubtsMine => 'என்னுடையவை';

  @override
  String get doubtsEmpty =>
      'இன்னும் சந்தேகங்கள் இல்லை. ஏதாவது புரியவில்லையா? கேளுங்கள் - ஆசிரியர் பார்ப்பார்.';

  @override
  String get doubtsMore => 'மேலும் சந்தேகங்கள்';

  @override
  String get doubtsError => 'சந்தேகங்கள் ஏற்றப்படவில்லை';

  @override
  String doubtReplies(int count) {
    return '$count பதில்கள்';
  }

  @override
  String doubtAbout(String lesson) {
    return 'பாடம்: $lesson';
  }

  @override
  String get doubtAsk => 'சந்தேகம் கேள்';

  @override
  String get doubtAskBody =>
      'தெளிவாக எழுதுங்கள்: என்ன முயன்றீர்கள், எங்கே சிக்கினீர்கள். கணிதம் டாலர் குறிகளுக்கு இடையே, \$x^2\$ போல.';

  @override
  String get doubtFieldTitle => 'ஒரு வரியில் உங்கள் கேள்வி';

  @override
  String get doubtFieldBody => 'விவரங்கள்: என்ன முயன்றீர்கள்?';

  @override
  String doubtAboutLesson(String lesson) {
    return 'இந்தப் பாடம் பற்றி: $lesson';
  }

  @override
  String get doubtTitleShort => 'குறைந்தது 3 எழுத்துகள் எழுதுங்கள்.';

  @override
  String get doubtBodyRequired => 'இதைப் பற்றி சில வார்த்தைகள் எழுதுங்கள்.';

  @override
  String get doubtPost => 'சந்தேகத்தை இடு';

  @override
  String get doubtYou => 'நீங்கள்';

  @override
  String get doubtTeacher => 'ஆசிரியர்';

  @override
  String get doubtAnswer => 'பதில்';

  @override
  String get doubtMarkAnswer => 'பதிலாகக் குறி';

  @override
  String get doubtUnmark => 'பதில் அல்ல';

  @override
  String get doubtReplyHint => 'பதில் எழுதுங்கள்';

  @override
  String get doubtSend => 'பதிலளி';

  @override
  String get doubtNoReplies =>
      'இன்னும் பதில் இல்லை. ஆசிரியருக்குத் தெரிவிக்கப்பட்டது.';

  @override
  String get doubtHiddenOwn =>
      'இந்தச் சந்தேகத்தைத் தளம் நீக்கியது. நீங்கள் மட்டுமே பார்க்கலாம்.';

  @override
  String get learnSignInTitle => 'மீண்டும் வருக';

  @override
  String get learnSignInLead =>
      'பதிவுசெய்த தொலைபேசி எண்ணுடன் உள்நுழையுங்கள். உங்களுக்கு ஒரு குறியீட்டை அனுப்புவோம்.';

  @override
  String get welcomeHaveAccount => 'எனக்கு ஏற்கனவே கணக்கு உள்ளது';

  @override
  String get learnHaveAccount => 'ஏற்கனவே கணக்கு உள்ளதா? உள்நுழையுங்கள்';

  @override
  String get learnNoAccount => 'புதியவரா? கணக்கை உருவாக்குங்கள்';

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
  String get learnMenu => 'பட்டியல்';

  @override
  String get shortsLike => 'விருப்பம்';

  @override
  String get shortsUnlike => 'விரும்பியது';

  @override
  String get shortsLikeSignIn => 'ஷார்ட்டை விரும்ப உள்நுழையுங்கள்.';

  @override
  String get shortsLikeOffline =>
      'நீங்கள் இணைப்பில் இல்லை. விருப்பம் சேமிக்கப்படவில்லை.';

  @override
  String get shortsLikeFailed =>
      'விருப்பம் சேமிக்கப்படவில்லை. மீண்டும் முயலுங்கள்.';

  @override
  String get crewDutyTitle => 'பேருந்துப் பணி';

  @override
  String crewDutyRunning(String code) {
    return 'பயணம் நடக்கிறது · $code';
  }

  @override
  String crewDutyRoutes(int count) {
    String _temp0 = intl.Intl.pluralLogic(
      count,
      locale: localeName,
      other: 'இன்று $count வழிகள்',
      one: 'இன்று 1 வழி',
    );
    return '$_temp0';
  }

  @override
  String get crewOpen => 'திற';

  @override
  String get crewWhichWay => 'எந்தப் பக்கம்?';

  @override
  String get crewToSchool => 'பள்ளிக்கு';

  @override
  String get crewFromSchool => 'வீட்டுக்கு';

  @override
  String get crewStart => 'பயணம் தொடங்கு';

  @override
  String get crewCheckTitle => 'தொடங்கும் முன்';

  @override
  String get crewCheckLead =>
      'பேருந்தில் ஒவ்வொன்றையும் சரிபார்க்கவும். ஏதேனும் பிரச்சினை இருந்தால் தெரிவித்து தொடரவும்.';

  @override
  String get crewCheckOk => 'சரி';

  @override
  String get crewCheckProblem => 'பிரச்சினை';

  @override
  String get crewCheckNoteHint => 'என்ன பிரச்சினை? (விருப்பம்)';

  @override
  String get crewCheckPhotoAdd => 'Photo of the empty bus (optional)';

  @override
  String get crewCheckPhotoAgain => 'Take the photo again';

  @override
  String get crewCheckProblemNote =>
      'போக்குவரத்து மேசைக்கு தெரிவிக்கப்படும். நீங்கள் பயணத்தைத் தொடங்கலாம்.';

  @override
  String get crewEnd => 'பயணம் முடி';

  @override
  String get crewEndTitle => 'இந்தப் பயணத்தை முடிக்கவா?';

  @override
  String get crewEndBody =>
      'பெற்றோரின் வரைபடத்திலிருந்து பேருந்து நீங்கும். இன்னும் அனுப்பாத இடங்கள் அனுப்பப்படும்.';

  @override
  String get crewKeepGoing => 'தொடரவும்';

  @override
  String get crewExplainTitle => 'பேருந்தின் இடத்தைப் பகிரவும்';

  @override
  String get crewExplainBody =>
      'பயணம் நடக்கும்போது பள்ளியும் மாணவர்களின் பெற்றோரும் பேருந்து எங்கே என்று பார்ப்பார்கள். பயணம் தொடங்கியதிலிருந்து முடியும் வரை மட்டும், பணி முடிந்த பின் ஒருபோதும் இல்லை.';

  @override
  String get crewAllow => 'இருப்பிடத்தை அனுமதி';

  @override
  String get crewBlocked =>
      'இந்தச் செயலிக்கு இருப்பிடம் அணைக்கப்பட்டுள்ளது. பேருந்தைப் பகிர தொலைபேசி அமைப்புகளில் இயக்கவும்.';

  @override
  String get crewServiceOff =>
      'தொலைபேசியின் இருப்பிடம் அணைக்கப்பட்டுள்ளது. பேருந்தைப் பகிர இயக்கவும்.';

  @override
  String get crewOpenSettings => 'அமைப்புகளைத் திற';

  @override
  String get crewSharingOn => 'பேருந்தின் இடம் பகிரப்படுகிறது';

  @override
  String get crewSharingWaiting =>
      'தொலைபேசியின் இடத்துக்காகக் காத்திருக்கிறது…';

  @override
  String get crewNotificationTitle => 'பேருந்தின் இடம் பகிரப்படுகிறது';

  @override
  String get crewNotificationText => 'பயணம் முடிக்கும் வரை';

  @override
  String get crewStops => 'நிறுத்தங்கள்';

  @override
  String get crewBoard => 'ஏறினார்';

  @override
  String get crewAlight => 'இறங்கினார்';

  @override
  String get crewNoPupils => 'இங்கு யாரும் ஏறுவதில்லை';

  @override
  String crewQueued(int count) {
    String _temp0 = intl.Intl.pluralLogic(
      count,
      locale: localeName,
      other:
          '$count மாற்றங்கள் இன்னும் அனுப்பப்படவில்லை. இணைப்பு கிடைத்ததும் செல்லும்.',
      one: '1 மாற்றம் இன்னும் அனுப்பப்படவில்லை. இணைப்பு கிடைத்ததும் செல்லும்.',
    );
    return '$_temp0';
  }

  @override
  String get crewNoRoutesTitle => 'இன்று பேருந்துப் பணி இல்லை';

  @override
  String get crewNoRoutesBody =>
      'நீங்கள் எந்த வழியிலும் இல்லை. போக்குவரத்து அலுவலகம் உங்களை ஒரு வழியில் சேர்க்கும்.';

  @override
  String get crewFailedTitle => 'வழியை ஏற்ற முடியவில்லை';

  @override
  String get crewFailedBody =>
      'எதுவும் மாற்றப்படவில்லை. இணைப்பு கிடைத்ததும் மீண்டும் முயலுங்கள்.';

  @override
  String get crewOfflineBody =>
      'தொலைபேசி இணைந்ததும் மாணவர்கள் தெரிவார்கள். பயணமும் தட்டல்களும் சேமித்து பின்னர் அனுப்பப்படும்.';

  @override
  String get crewNotYours =>
      'இன்று இந்த வழி உங்களுடையது அல்ல. யார் இதில் இருக்கிறார்கள் என்று போக்குவரத்து அலுவலகம் பார்க்கலாம்.';

  @override
  String get crewTryAgain => 'மீண்டும் முயலவும்';

  @override
  String get busLabel => 'பேருந்து';

  @override
  String busNoRouteTitle(String name) {
    return '$name எந்தப் பேருந்து வழியிலும் இல்லை';
  }

  @override
  String get busNoRouteBody =>
      'பள்ளி ஒரு வழியில் சேர்த்ததும், பேருந்து இங்கே தெரியும்.';

  @override
  String get busNotRunningTitle => 'பேருந்து இப்போது சாலையில் இல்லை';

  @override
  String get busNotRunningBody =>
      'பணியாளர் பயணத்தைத் தொடங்கியதும் இங்கே தெரியும்.';

  @override
  String busPickupAt(String stop, String time) {
    return '$stop இல் ஏற்றம், $time';
  }

  @override
  String busDropAt(String stop, String time) {
    return '$stop இல் இறக்கம், $time';
  }

  @override
  String get busStartingTitle => 'பயணம் தொடங்கியது';

  @override
  String get busStartingBody =>
      'பேருந்தின் முதல் இடத்துக்காகக் காத்திருக்கிறது.';

  @override
  String busMinutes(int minutes) {
    String _temp0 = intl.Intl.pluralLogic(
      minutes,
      locale: localeName,
      other: '$minutes நிமி',
      one: '1 நிமி',
    );
    return '$_temp0';
  }

  @override
  String busToStop(String stop) {
    return '$stop வரை';
  }

  @override
  String busToDrop(String stop) {
    return '$stop இல் இறக்க';
  }

  @override
  String busArriving(String stop) {
    return 'இப்போது $stop இல்';
  }

  @override
  String busOnBus(String name) {
    return '$name பேருந்தில் இருக்கிறார்';
  }

  @override
  String busBoardedAt(String stop, String time) {
    return '$stop இல் ஏறினார், $time';
  }

  @override
  String busDropped(String name) {
    return '$name இறக்கிவிடப்பட்டார்';
  }

  @override
  String busDroppedAt(String stop, String time) {
    return '$stop இல், $time';
  }

  @override
  String busAway(String km) {
    return '$km கிமீ தொலைவில்';
  }

  @override
  String busSpeed(String kmh) {
    return '$kmh கிமீ/மணி';
  }

  @override
  String busHeard(String time) {
    return '$time புதுப்பிக்கப்பட்டது';
  }

  @override
  String get busStale =>
      'சில நிமிடங்களாக இடம் கிடைக்கவில்லை. பணியாளரின் தொலைபேசி இணைப்பில் இல்லாமல் இருக்கலாம்.';

  @override
  String busReconnecting(String time) {
    return 'மீண்டும் இணைக்கிறது. $time இல் கிடைத்த இடத்தைக் காட்டுகிறது.';
  }

  @override
  String busRoute(String code) {
    return 'வழி $code';
  }

  @override
  String get busToday => 'இன்று';

  @override
  String busTodayBoard(String stop) {
    return '$stop இல் ஏறினார்';
  }

  @override
  String busTodayAlight(String stop) {
    return '$stop இல் இறங்கினார்';
  }

  @override
  String get busNothingToday => 'இன்று இன்னும் ஏறல் இல்லை.';

  @override
  String get busErrorTitle => 'பேருந்தை ஏற்ற முடியவில்லை';

  @override
  String get busErrorBody => 'எதுவும் மாற்றப்படவில்லை. மீண்டும் முயலுங்கள்.';

  @override
  String get busOfflineBody =>
      'நீங்கள் இணைப்பில் இல்லை. தொலைபேசி இணைந்ததும் பேருந்து இங்கே தெரியும்.';

  @override
  String get busNoPermission =>
      'இந்தக் குழந்தையின் பேருந்தைப் பள்ளி இந்தக் கணக்குடன் பகிரவில்லை.';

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
    return 'ஏற்றம் $time';
  }

  @override
  String busDropTime(String time) {
    return 'இறக்கம் $time';
  }

  @override
  String get parentNpsQuestion =>
      'இந்த செயலியை வேறொரு பெற்றோருக்குப் பரிந்துரைக்க எவ்வளவு வாய்ப்பு உள்ளது?';

  @override
  String get parentNpsNotNow => 'இப்போது வேண்டாம்';

  @override
  String get parentNpsUnlikely => 'வாய்ப்பே இல்லை';

  @override
  String get parentNpsLikely => 'மிக அதிக வாய்ப்பு';

  @override
  String get parentNpsComment =>
      'நாங்கள் மேம்படுத்த வேண்டிய ஒரு விஷயம் என்ன? (விருப்பம்)';

  @override
  String get parentNpsMayCall => 'இது பற்றி என்னை அழைக்கலாம்';

  @override
  String get parentNpsSend => 'அனுப்பு';

  @override
  String get parentNpsThanks =>
      'நன்றி - இது நேரடியாக செயலியை உருவாக்குபவர்களுக்குச் செல்லும்.';

  @override
  String get parentNpsFailed => 'அது நடக்கவில்லை. மீண்டும் முயலவும்.';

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
  String get drawerMenu => 'பட்டியல்';

  @override
  String get classAudienceParents => 'பெற்றோர்';

  @override
  String get classAudiencePupils => 'மாணவர்கள்';

  @override
  String get classMessageParents => 'பெற்றோருக்கு செய்தி';

  @override
  String get classMessagePupils => 'மாணவர்களுக்கு செய்தி';

  @override
  String classGroupLabel(String section, String audience) {
    return '$section · $audience';
  }

  @override
  String classGroupLine(String audience, String members) {
    return '$audience · $members';
  }

  @override
  String get classRingInRoom => 'இன்று வகுப்பில்';

  @override
  String get classRingNotTaken => 'வருகைப் பதிவு எடுக்கப்படவில்லை';

  @override
  String get classGroupsOffline =>
      'வகுப்புக் குழுக்களுக்கு இணைய இணைப்பு வேண்டும். கீழுள்ள உங்கள் பிரிவுகள் இந்தத் தொலைபேசியில் சேமிக்கப்பட்டுள்ளன.';

  @override
  String get classGroupsError => 'உங்கள் வகுப்புக் குழுக்களை ஏற்ற முடியவில்லை.';

  @override
  String get classGroupOpenFailed =>
      'அந்த வகுப்புக் குழுவைத் திறக்க முடியவில்லை. மீண்டும் முயலவும்.';

  @override
  String get chatClassGroups => 'வகுப்புக் குழுக்கள்';

  @override
  String classCardSemantic(String section, String summary) {
    return '$section, $summary. பிரிவைத் திறக்கும்.';
  }

  @override
  String classLineToTake(String greeting, int count) {
    String _temp0 = intl.Intl.pluralLogic(
      count,
      locale: localeName,
      other: 'இன்னும் $count வருகைப் பதிவுகள் எடுக்க வேண்டும்',
      one: 'இன்னும் 1 வருகைப் பதிவு எடுக்க வேண்டும்',
    );
    return '$greeting - $_temp0';
  }

  @override
  String get classLineAllTaken =>
      'எல்லா வருகைப் பதிவுகளும் முடிந்தன. தங்க நட்சத்திரம் உங்களுக்கே!';

  @override
  String get classBubbleUnopened =>
      'மணி அடியுங்கள் - இந்தக் குழுவைத் தொடங்குங்கள்';

  @override
  String get classThreadEmptyTitle =>
      'முதல் பெஞ்ச் காத்திருக்கிறது. வணக்கம் சொல்லுங்கள்!';
}
