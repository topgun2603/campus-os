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
  String get syncDebugTitle => 'ஒத்திசைவு';

  @override
  String get syncDebugRunning => 'ஒத்திசைக்கிறது…';

  @override
  String get syncDebugIdle => 'இப்போது ஒத்திசைக்கவில்லை';

  @override
  String get syncDebugNow => 'இப்போது ஒத்திசை';

  @override
  String get syncDebugNever => 'இன்னும் இல்லை';

  @override
  String syncDebugLastComplete(String time) {
    return 'கடைசி முழு ஒத்திசைவு: $time';
  }

  @override
  String syncDebugNextAttempt(String time) {
    return 'அடுத்த முயற்சி: $time';
  }

  @override
  String syncDebugLastError(String error) {
    return 'கடைசிப் பிழை: $error';
  }

  @override
  String syncDebugRows(int count) {
    String _temp0 = intl.Intl.pluralLogic(
      count,
      locale: localeName,
      other: 'இந்த போனில் $count வரிசைகள்',
      one: 'இந்த போனில் 1 வரிசை',
    );
    return '$_temp0';
  }

  @override
  String syncDebugCursor(String cursor) {
    return 'கர்சர் $cursor';
  }

  @override
  String get syncDebugNoCursor => 'இன்னும் கர்சர் இல்லை';

  @override
  String syncDebugPulledAt(String time) {
    return 'கடைசிப் பக்கம்: $time';
  }

  @override
  String get syncDebugRestarting => 'மீண்டும் தொடங்குகிறது';

  @override
  String get syncDebugDenied =>
      'இந்தக் கணக்குக்கு அனுமதி இல்லை, அதனால் எதுவும் சேமிக்கப்படவில்லை';

  @override
  String get syncDebugOutbox => 'அனுப்பக் காத்திருப்பவை';

  @override
  String syncDebugQueued(int count) {
    String _temp0 = intl.Intl.pluralLogic(
      count,
      locale: localeName,
      other: '$count மாற்றங்கள் காத்திருக்கின்றன',
      one: '1 மாற்றம் காத்திருக்கிறது',
      zero: 'எதுவும் காத்திருக்கவில்லை',
    );
    return '$_temp0';
  }

  @override
  String syncDebugNeedsAttention(int count) {
    String _temp0 = intl.Intl.pluralLogic(
      count,
      locale: localeName,
      other: '$count கவனிக்க வேண்டியவை',
      one: '1 கவனிக்க வேண்டியது',
    );
    return '$_temp0';
  }

  @override
  String get outboxWillSend => 'இணைப்பு வந்ததும் அனுப்பப்படும்';

  @override
  String get outboxSending => 'அனுப்புகிறது…';

  @override
  String get outboxFailed =>
      'அனுப்பப்படவில்லை. மீண்டும் முயல அல்லது கைவிடத் தட்டவும்.';

  @override
  String get outboxConflict =>
      'பள்ளியின் பதிவில் வேறு உள்ளது; அதுவே நிலைக்கும்.';

  @override
  String get outboxTryAgain => 'மீண்டும் முயலவும்';

  @override
  String get outboxDiscard => 'கைவிடு';

  @override
  String get attentionTitle => 'கவனம் தேவை';

  @override
  String attentionHeadline(int count) {
    String _temp0 = intl.Intl.pluralLogic(
      count,
      locale: localeName,
      other: '$count மாற்றங்கள் பள்ளியைச் சேரவில்லை',
      one: '1 மாற்றம் பள்ளியைச் சேரவில்லை',
    );
    return '$_temp0';
  }

  @override
  String get attentionHeadlineSub =>
      'நீங்கள் கைவிடும் வரை எதுவும் இழக்கப்படாது. மீண்டும் முயலவும், அல்லது விட்டுவிடவும்.';

  @override
  String get attentionEmptyTitle => 'எல்லாம் அனுப்பப்பட்டது';

  @override
  String get attentionEmptyBody =>
      'அனுப்ப முடியாத மாற்றம் உங்களுக்காக இங்கே காத்திருக்கும்.';

  @override
  String get attentionErrorTitle => 'பட்டியல் ஏற்றப்படவில்லை';

  @override
  String get attentionErrorBody =>
      'உங்கள் மாற்றங்கள் இன்னும் இந்த போனில் உள்ளன. மீண்டும் முயலவும்.';

  @override
  String get attentionNoPermissionBody =>
      'இந்த போனில் காத்திருக்கும் மாற்றங்களைப் பார்க்க மீண்டும் உள்நுழையவும்.';

  @override
  String get attentionOffline =>
      'இணைப்பு இல்லை. இணைப்பு வந்ததும் மீண்டும் முயன்றால் மாற்றம் அனுப்பப்படும்.';

  @override
  String get attentionDismiss => 'சரி';

  @override
  String get attentionDiscardTitle => 'இந்த மாற்றத்தைக் கைவிடவா?';

  @override
  String get attentionDiscardBody =>
      'இது இந்த போனிலிருந்து நீக்கப்படும்; பள்ளிக்கு ஒருபோதும் சேராது.';

  @override
  String get attentionKeep => 'வைத்திரு';

  @override
  String get attentionWhyForbidden =>
      'இந்த உள்நுழைவுக்கு அந்த மாற்றம் செய்யப் பள்ளி அனுமதிக்கவில்லை.';

  @override
  String get attentionWhyRejected => 'பள்ளி இந்த மாற்றத்தை மறுத்தது.';

  @override
  String get attentionWhyServer =>
      'பள்ளியின் சர்வர் தொடர்ந்து தோல்வியடைந்தது. பிறகு முயலவும்.';

  @override
  String get attentionWhyOutranked =>
      'பள்ளியின் பதிவில் வேறு உள்ளது; அதுவே நிலைக்கும்.';

  @override
  String get attentionWhyOther => 'இதை அனுப்ப முடியவில்லை.';

  @override
  String attentionKindAttendance(String name) {
    return '$name-இன் வருகைப்பதிவு';
  }

  @override
  String attentionKindRemark(String name) {
    return '$name-இன் குறிப்பு நீக்கப்பட்டது';
  }

  @override
  String get attentionKindChat => 'ஒரு செய்தி';

  @override
  String get attentionKindProgress => 'பாட முன்னேற்றம்';

  @override
  String get attentionKindHomeworkSubmit => 'வீட்டுப்பாட ஒப்படைப்பு';

  @override
  String get attentionKindHomeworkMark => 'வீட்டுப்பாட மதிப்பெண்கள்';

  @override
  String get attentionKindHomeworkCreate => 'புதிய வீட்டுப்பாடம்';

  @override
  String get attentionKindPractice => 'பயிற்சி விடைகள்';

  @override
  String get attentionKindCheckpoint => 'பாடச் சோதனைப் புள்ளி';

  @override
  String get attentionKindOther => 'இந்த போனில் செய்த மாற்றம்';

  @override
  String attentionAttendanceDetail(String state, String date) {
    return '$date அன்று $state';
  }

  @override
  String attentionOnDate(String date) {
    return '$date-க்கு';
  }

  @override
  String attentionBanner(int count) {
    String _temp0 = intl.Intl.pluralLogic(
      count,
      locale: localeName,
      other: '$count மாற்றங்களுக்கு நீங்கள் தேவை',
      one: '1 மாற்றத்துக்கு நீங்கள் தேவை',
    );
    return '$_temp0';
  }

  @override
  String get attentionBannerAction => 'பார்';

  @override
  String get attentionMenu => 'உங்கள் கவனம் தேவைப்படும் மாற்றங்கள்';

  @override
  String outboxSignOutWarning(int count) {
    String _temp0 = intl.Intl.pluralLogic(
      count,
      locale: localeName,
      other:
          'இந்த போனில் $count மாற்றங்கள் அனுப்பப்படவில்லை. வெளியேறினால் அவை நீக்கப்படும்.',
      one:
          'இந்த போனில் 1 மாற்றம் அனுப்பப்படவில்லை. வெளியேறினால் அது நீக்கப்படும்.',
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
  String get loading => 'ஏற்றுகிறது…';

  @override
  String get signOut => 'வெளியேறு';

  @override
  String get retry => 'மீண்டும் முயல்க';

  @override
  String get signOutUnsentTitle => 'சில மாற்றங்கள் பள்ளியைச் சேரவில்லை';

  @override
  String signOutUnsentBody(int count) {
    String _temp0 = intl.Intl.pluralLogic(
      count,
      locale: localeName,
      other:
          'இந்த போனில் செய்த $count மாற்றங்கள் இன்னும் அனுப்பப்படவில்லை. வெளியேறினால் அவை நீக்கப்படும்.',
      one:
          'இந்த போனில் செய்த 1 மாற்றம் இன்னும் அனுப்பப்படவில்லை. வெளியேறினால் அது நீக்கப்படும்.',
    );
    return '$_temp0';
  }

  @override
  String get signOutStay => 'உள்நுழைந்தே இரு';

  @override
  String get signOutAnyway => 'பரவாயில்லை, வெளியேறு';

  @override
  String get sectionParent => 'பெற்றோர்';

  @override
  String get sectionStudent => 'மாணவர்';

  @override
  String get sectionTeacher => 'ஆசிரியர்';

  @override
  String homeArrivesIn(String item) {
    return 'முகப்புத் திரை $item-இல் வரும்.';
  }

  @override
  String get selectedChild => 'காட்டப்படுவது';

  @override
  String get switchChild => 'குழந்தையை மாற்று';

  @override
  String get childrenTitle => 'உங்கள் குழந்தைகள்';

  @override
  String get childUnplaced => 'இன்னும் வகுப்பில் சேர்க்கப்படவில்லை';

  @override
  String get noChildrenTitle => 'இன்னும் குழந்தைகள் இணைக்கப்படவில்லை';

  @override
  String get noChildrenBody =>
      'இந்த எண் எந்த மாணவருடனும் இணைக்கப்படவில்லை. உங்களைப் பாதுகாவலராகச் சேர்க்கப் பள்ளி அலுவலகத்திடம் கேட்கவும்.';

  @override
  String get childrenErrorTitle => 'உங்கள் குழந்தைகளை ஏற்ற முடியவில்லை';

  @override
  String get offlineTitle => 'இணைப்பு இல்லை';

  @override
  String get offlineBody =>
      'இணைப்பு திரும்பியதும் உங்கள் குழந்தைகள் இங்கே தோன்றுவார்கள்.';

  @override
  String get noPermissionTitle => 'உங்களுக்குக் கிடைக்காது';

  @override
  String get noPermissionBody =>
      'உங்கள் பள்ளி இந்தக் கணக்குக்கு இங்கே அனுமதி தரவில்லை. பள்ளி அலுவலகத்திடம் கேட்கவும்.';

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
  String get campusTagline => 'Learn. Grow. Lead.';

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
      'தனியாக விற்கப்படுவதில்லை. பள்ளியே குழந்தைகளை இந்தப் பாடநெறியில் சேர்க்கிறது.';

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
    return 'பாடநெறியின் கண்காணிக்கப்படும் கலந்துரையாடல் $item உடன் வரும்.';
  }

  @override
  String get courseDiscussionLater =>
      'பாடநெறியின் கண்காணிக்கப்படும் கலந்துரையாடல் விரைவில் வரும்.';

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
      'குழந்தைக்குப் பாடநெறி வாங்க, அவரை இந்தக் கணக்குடன் இணைக்கவும்.';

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
    return '$name-இன் முன்னேற்றம் இந்த போனில் சேமிக்கப்பட்டுள்ளது. இதைப் பதிவு செய்ய இந்தக் கணக்குக்குப் பள்ளி இன்னும் அனுமதிக்கவில்லை.';
  }

  @override
  String get lessonComplete => 'பாடம் முடிந்தது';

  @override
  String get taglineParent => 'உங்கள் குழந்தையின் பள்ளி நாள், ஒரே பார்வையில்.';

  @override
  String get taglineStudent =>
      'கற்கவும், பயிற்சி செய்யவும், எவ்வளவு முன்னேறினீர்கள் என்று பார்க்கவும்.';

  @override
  String get taglineTeacher => 'உங்கள் வகுப்புகள், அரை நிமிடத்தில்.';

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
  String get parentOf => 'பெற்றோர்:';

  @override
  String get notifications => 'அறிவிப்புகள்';

  @override
  String get account => 'கணக்கு';

  @override
  String get designKit => 'வடிவமைப்புக் கருவி';

  @override
  String childChosen(String name) {
    return '$name, இப்போது காட்டப்படுகிறது';
  }

  @override
  String childChoose(String name) {
    return '$name-ஐக் காட்டு';
  }

  @override
  String get navHome => 'முகப்பு';

  @override
  String get navToday => 'இன்று';

  @override
  String get navBus => 'பேருந்து';

  @override
  String get navFees => 'கட்டணம்';

  @override
  String get navLearn => 'கற்க';

  @override
  String get navMessages => 'செய்திகள்';

  @override
  String get navHomework => 'வீட்டுப்பாடம்';

  @override
  String get navPractice => 'பயிற்சி';

  @override
  String get navClass => 'வகுப்பு';

  @override
  String get navAttendance => 'வருகை';

  @override
  String get navLibrary => 'நூலகம்';

  @override
  String comingSoonTitle(String feature) {
    return '$feature விரைவில் வருகிறது';
  }

  @override
  String comingSoonBody(String item) {
    return 'செயலியின் இந்தப் பகுதி உருவாக்கப்படுகிறது, $item உடன் வரும். மற்றவை போலவே இணைப்பு இல்லாமலும் வேலை செய்யும்.';
  }

  @override
  String get comingSoonBodyLater =>
      'செயலியின் இந்தப் பகுதி உருவாக்கப்படுகிறது. மற்றவை போலவே இணைப்பு இல்லாமலும் வேலை செய்யும்.';

  @override
  String get homeLearningTitle => 'கற்றல்';

  @override
  String get homeShortcutsTitle => 'குறுக்குவழிகள்';

  @override
  String get homeTodayTitle => 'உங்கள் நாள்';

  @override
  String insightCourseFinished(String name, String course) {
    return '$name $course முடித்தார்';
  }

  @override
  String insightCourseNotStarted(String name, String course) {
    return '$name இன்னும் $course தொடங்கவில்லை';
  }

  @override
  String insightCourseProgress(String name, int percent, String course) {
    return '$name $course-இல் $percent% முடித்துள்ளார்';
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
    return 'புதுப்பிக்க முடியவில்லை. கடைசியாகப் புதுப்பித்தது $time';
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
  String get willSendOnline => 'இணைப்பு வந்ததும் அனுப்பப்படும்';

  @override
  String errorReference(String id) {
    return 'குறிப்பு எண் $id';
  }

  @override
  String get copyReference => 'குறிப்பு எண்ணை நகலெடு';

  @override
  String get copied => 'நகலெடுக்கப்பட்டது';

  @override
  String get nothingWritten =>
      'எதுவும் சேமிக்கப்படவில்லை, அதனால் மீண்டும் முயலலாம்.';

  @override
  String get done => 'முடிந்தது';

  @override
  String percentValue(int value) {
    return '$value சதவீதம்';
  }

  @override
  String deltaUp(String value) {
    return '$value உயர்வு';
  }

  @override
  String deltaDown(String value) {
    return '$value குறைவு';
  }

  @override
  String get deltaSame => 'மாற்றம் இல்லை';

  @override
  String get dayPresent => 'வருகை';

  @override
  String get dayAbsent => 'வரவில்லை';

  @override
  String get dayLate => 'தாமதம்';

  @override
  String get dayHoliday => 'விடுமுறை';

  @override
  String get dayUpcoming => 'இன்னும் இல்லை';

  @override
  String get celebrateSkip => 'தொடர எங்கேனும் தட்டவும்';

  @override
  String streakDays(int count) {
    String _temp0 = intl.Intl.pluralLogic(
      count,
      locale: localeName,
      other: '$count நாள் தொடர்ச்சி',
      one: '1 நாள் தொடர்ச்சி',
    );
    return '$_temp0';
  }

  @override
  String get badgeEarned => 'பெற்றது';

  @override
  String get badgeLocked => 'இன்னும் பெறவில்லை';

  @override
  String get chatYou => 'நீங்கள்';

  @override
  String get chatToday => 'இன்று';

  @override
  String get chatYesterday => 'நேற்று';

  @override
  String get chatTyping => 'தட்டச்சு செய்கிறார்…';

  @override
  String chatTypingName(String name) {
    return '$name தட்டச்சு செய்கிறார்…';
  }

  @override
  String get chatStatusQueued => 'அனுப்பக் காத்திருக்கிறது';

  @override
  String get chatStatusSent => 'அனுப்பப்பட்டது';

  @override
  String get chatStatusDelivered => 'சேர்ந்தது';

  @override
  String get chatStatusRead => 'படிக்கப்பட்டது';

  @override
  String get chatStatusFailed => 'அனுப்பப்படவில்லை. மீண்டும் முயலத் தட்டவும்.';

  @override
  String get chatEdited => 'திருத்தப்பட்டது';

  @override
  String get chatWithdrawn => 'இந்தச் செய்தி திரும்பப் பெறப்பட்டது';

  @override
  String chatVoiceNote(String duration) {
    return 'குரல் செய்தி, $duration';
  }

  @override
  String get chatPhoto => 'புகைப்படம்';

  @override
  String get chatDocument => 'ஆவணம்';

  @override
  String chatReplyingTo(String name) {
    return '$name-க்குப் பதில்';
  }

  @override
  String get chatComposerHint => 'செய்தி';

  @override
  String get chatAttach => 'இணை';

  @override
  String get chatRecordVoice => 'குரல் செய்தியைப் பதிவு செய்';

  @override
  String get chatSend => 'அனுப்பு';

  @override
  String get chatCancelReply => 'பதிலை ரத்துசெய்';

  @override
  String get chatModerated => 'பள்ளியால் கண்காணிக்கப்படுகிறது';

  @override
  String get chatModeratedBody =>
      'ஆசிரியர்களும் பள்ளி அலுவலகமும் இந்த அரட்டையைப் படிக்கலாம்.';

  @override
  String get chatAnnouncementTitle => 'அறிவிப்புகள் மட்டும்';

  @override
  String get chatAnnouncementBody =>
      'இங்கே ஆசிரியர்கள் மட்டுமே பதிவிடுவார்கள். நீங்கள் படித்து எதிர்வினையாற்றலாம்.';

  @override
  String chatMembers(int count) {
    String _temp0 = intl.Intl.pluralLogic(
      count,
      locale: localeName,
      other: '$count உறுப்பினர்கள்',
      one: '1 உறுப்பினர்',
    );
    return '$_temp0';
  }

  @override
  String get chatModerator => 'கண்காணிப்பாளர்';

  @override
  String get chatPinned => 'பின் செய்யப்பட்டது';

  @override
  String get chatMuted => 'ஒலியடக்கப்பட்டது';

  @override
  String chatUnread(int count) {
    String _temp0 = intl.Intl.pluralLogic(
      count,
      locale: localeName,
      other: '$count படிக்காத செய்திகள்',
      one: '1 படிக்காத செய்தி',
    );
    return '$_temp0';
  }

  @override
  String get chatDraft => 'வரைவு';

  @override
  String get chatOpen => 'திற';

  @override
  String chatReactions(int count, String emoji) {
    return '$count பேர் $emoji எதிர்வினை';
  }

  @override
  String get dayPartial => 'நாளின் ஒரு பகுதி';

  @override
  String get dayUnmarked => 'குறிக்கப்படவில்லை';

  @override
  String get dayNoSchool => 'பள்ளி இல்லை';

  @override
  String get parentOfflineNothingSaved =>
      'இணைப்பு இல்லை, இங்கிருந்து எதுவும் இன்னும் இந்த போனில் சேமிக்கப்படவில்லை. சிக்னல் கிடைத்ததும் மீண்டும் முயலவும்.';

  @override
  String get parentComingTitle => 'விரைவில் செயலியில் வரும்';

  @override
  String get parentComingBody =>
      'உங்கள் பள்ளியின் அமைப்பு இதை இன்னும் செயலியுடன் பகிரவில்லை. அதுவரை பள்ளி அலுவலகம் உதவும்.';

  @override
  String get parentErrorTitle => 'இதை ஏற்ற முடியவில்லை';

  @override
  String parentArrivesWith(String item) {
    return '$item உடன் வரும்';
  }

  @override
  String parentForChild(String name) {
    return '$name-க்கு';
  }

  @override
  String parentVsExam(String change, String exam) {
    return '$exam முதல் $change';
  }

  @override
  String get parentVsLastMonth => 'கடந்த மாதத்திலிருந்து மாற்றம்';

  @override
  String parentResultsWas(String exam, String percent) {
    return '$exam: $percent';
  }

  @override
  String parentSinceExam(String exam) {
    return '$exam முதல் மாற்றம்';
  }

  @override
  String get parentThisMonth => 'இந்த மாதம்';

  @override
  String get parentThisWeek => 'இந்த வாரம்';

  @override
  String parentLastMonthWas(String percent) {
    return 'கடந்த மாதம் $percent';
  }

  @override
  String get parentPreviousMonth => 'முந்தைய மாதம்';

  @override
  String get parentNextMonth => 'அடுத்த மாதம்';

  @override
  String get parentAttendanceLabel => 'வருகைப்பதிவு · இந்த வாரம்';

  @override
  String get parentAttendanceTitle => 'வருகைப்பதிவு';

  @override
  String get parentAttendanceRowSub =>
      'ஒவ்வொரு நாளும், ஆசிரியரின் குறிப்புகளுடன்';

  @override
  String parentAttendanceWeekAll(String name) {
    return 'இந்த வாரம் $name ஒவ்வொரு நாளும் பள்ளிக்கு வந்தார்';
  }

  @override
  String parentAttendanceWeekMissed(String name, int count) {
    String _temp0 = intl.Intl.pluralLogic(
      count,
      locale: localeName,
      other: 'இந்த வாரம் $name $count நாட்கள் வரவில்லை',
      one: 'இந்த வாரம் $name 1 நாள் வரவில்லை',
    );
    return '$_temp0';
  }

  @override
  String parentAttendanceWeekPartial(String name, int count) {
    String _temp0 = intl.Intl.pluralLogic(
      count,
      locale: localeName,
      other: 'இந்த வாரம் $name $count நாட்களின் பகுதிக்கு வரவில்லை',
      one: 'இந்த வாரம் $name ஒரு நாளின் பகுதிக்கு வரவில்லை',
    );
    return '$_temp0';
  }

  @override
  String parentAttendanceWeekLate(String name, int count) {
    String _temp0 = intl.Intl.pluralLogic(
      count,
      locale: localeName,
      other: 'இந்த வாரம் $name $count முறை தாமதமாக வந்தார்',
      one: 'இந்த வாரம் $name ஒருமுறை தாமதமாக வந்தார்',
    );
    return '$_temp0';
  }

  @override
  String get parentAttendanceWeekNone =>
      'இந்த வாரம் இன்னும் வருகைப்பதிவு எடுக்கப்படவில்லை';

  @override
  String parentAttendanceDaysMarked(int attended, int marked) {
    return '$marked நாட்களில் $attended நாட்கள் பள்ளியில்';
  }

  @override
  String parentAttendanceLastWeek(int attended, int marked) {
    return 'கடந்த வாரம் $marked-இல் $attended நாட்கள்';
  }

  @override
  String parentAttendanceClass(String percent) {
    return 'வகுப்பு: $percent';
  }

  @override
  String parentResultsClass(String percent) {
    return 'வகுப்புச் சராசரி $percent';
  }

  @override
  String parentAttendanceMonth(String percent) {
    return 'இந்த மாதம் $percent';
  }

  @override
  String parentAttendanceMonthVs(String percent, String previous) {
    return 'இந்த மாதம் $percent (கடந்த மாதம் $previous)';
  }

  @override
  String parentAttendanceNone(String name) {
    return '$name-க்கு இன்னும் வருகைப்பதிவு இல்லை';
  }

  @override
  String get parentAttendanceNoneSupport =>
      'வகுப்பு ஆசிரியர் வருகைப்பதிவு எடுத்ததும் ஒவ்வொரு நாளும் இங்கே தோன்றும்.';

  @override
  String get parentAttendanceNotShared =>
      'வருகைப்பதிவு இந்த உள்நுழைவுடன் பகிரப்படவில்லை. பள்ளி அலுவலகம் இதை மாற்றலாம்.';

  @override
  String get parentAttendanceOffline =>
      'இணைப்பு இல்லை, வருகைப்பதிவு இன்னும் இந்த போனுக்கு வரவில்லை. அடுத்த முறை சிக்னல் கிடைக்கும்போது வரும்.';

  @override
  String get parentSeeAttendance => 'வருகைப்பதிவைப் பார்';

  @override
  String get parentDaysAtSchool => 'பள்ளியில் இருந்த நாட்கள்';

  @override
  String parentAttendanceToNote(String month) {
    return '$month-இல் கவனிக்க';
  }

  @override
  String parentAttendanceAllPresent(String name) {
    return 'இந்த மாதம் குறிக்கப்பட்ட ஒவ்வொரு நாளும் $name வந்திருந்தார்.';
  }

  @override
  String get parentAttendanceMonthEmpty =>
      'இந்த மாதம் வருகைப்பதிவு எடுக்கப்படவில்லை.';

  @override
  String get parentNoNote => 'ஆசிரியரின் குறிப்பு இல்லை';

  @override
  String get parentAttendanceComparedNote =>
      'உங்கள் குழந்தையின் முந்தைய வாரங்கள், மாதங்களுடன் ஒப்பிடப்பட்டது. வகுப்பின் விவரம் இன்னும் செயலியுடன் பகிரப்படவில்லை.';

  @override
  String parentAttendanceComparedClass(String percent) {
    return 'உங்கள் குழந்தையின் முந்தைய வாரங்கள், மாதங்களுடன் ஒப்பிடப்பட்டது. இந்த மாதம் வகுப்பு முழுவதும் $percent நேரம் பள்ளியில் இருந்தது.';
  }

  @override
  String get parentFeesLabel => 'கட்டணம்';

  @override
  String get parentSeeFees => 'கட்டணத்தைப் பார்';

  @override
  String parentFeesDue(String amount, String name) {
    return '$name-க்கு $amount செலுத்த வேண்டும்';
  }

  @override
  String parentFeesOverdue(String amount, String name) {
    return '$name-க்கு $amount தாமத நிலுவை';
  }

  @override
  String parentFeesClear(String name) {
    return '$name-இன் கட்டணம் முழுவதும் செலுத்தப்பட்டது';
  }

  @override
  String parentFeesOverdueDays(int count) {
    String _temp0 = intl.Intl.pluralLogic(
      count,
      locale: localeName,
      other: 'பழைய பில் $count நாள் தாமதம்',
      one: 'பழைய பில் 1 நாள் தாமதம்',
    );
    return '$_temp0';
  }

  @override
  String parentFeesDueBy(String date) {
    return 'அடுத்த நிலுவை $date';
  }

  @override
  String get parentFeesNothingOverdue => 'இன்னும் தாமத நிலுவை இல்லை';

  @override
  String parentFeesBills(int count) {
    String _temp0 = intl.Intl.pluralLogic(
      count,
      locale: localeName,
      other: '$count பில்கள்',
      one: '1 பில்',
    );
    return '$_temp0';
  }

  @override
  String parentFeesOwedInAll(String amount) {
    return 'மொத்தம் $amount';
  }

  @override
  String parentFeesYear(String collected, String billed, String year) {
    return '$year-க்கு $billed-இல் $collected குடும்பம் செலுத்தியுள்ளது';
  }

  @override
  String get parentFeesNoneBilled =>
      'இந்த ஆண்டு இன்னும் எதுவும் பில் செய்யப்படவில்லை.';

  @override
  String get parentFeesNotShared =>
      'கட்டணம் இந்த உள்நுழைவுடன் பகிரப்படவில்லை. பள்ளி அலுவலகம் இதை மாற்றலாம்.';

  @override
  String parentFeesYearLabel(String year) {
    return 'கல்வியாண்டு $year';
  }

  @override
  String get parentFeesFamilyLabel => 'உங்கள் குடும்பம் · செலுத்த வேண்டியது';

  @override
  String parentFeesToPay(String amount) {
    return '$amount செலுத்த வேண்டும்';
  }

  @override
  String get parentFeesAllPaid => 'முழுவதும் செலுத்தப்பட்டது';

  @override
  String get parentFeesNothingToPay => 'இப்போது செலுத்த எதுவும் இல்லை';

  @override
  String parentFeesPaidShare(String collected, String billed, String percent) {
    return 'இந்த ஆண்டு $billed-இல் $collected செலுத்தப்பட்டது · $percent';
  }

  @override
  String get parentFeesByChild => 'குழந்தை வாரியாக';

  @override
  String get parentFeesChildClear => 'செலுத்தப்பட்டது';

  @override
  String get parentFeesHowPaid =>
      'பணம் பள்ளியின் கட்டணக் கூட்டாளர் வழியாக நேரடியாகப் பள்ளிக்குச் செல்லும். செயலி உங்கள் பணத்தை ஒருபோதும் வைத்திருக்காது.';

  @override
  String parentFeesFor(String name) {
    return '$name-இன் கட்டணம்';
  }

  @override
  String get parentFeesNotYourChild =>
      'இந்தக் குழந்தை உங்கள் உள்நுழைவுடன் இணைக்கப்படவில்லை. இது தவறு என்றால் பள்ளி அலுவலகத்திடம் கேட்கவும்.';

  @override
  String get parentToPay => 'செலுத்த வேண்டியது';

  @override
  String get parentPaid => 'செலுத்தப்பட்டது';

  @override
  String get parentDue => 'நிலுவை';

  @override
  String get parentOverdue => 'தாமத நிலுவை';

  @override
  String get parentPartPaid => 'பகுதி செலுத்தப்பட்டது';

  @override
  String get parentVoided => 'ரத்துசெய்யப்பட்டது';

  @override
  String get parentPending => 'நிலுவையில்';

  @override
  String get parentFailed => 'தோல்வி';

  @override
  String get parentRefunded => 'பணம் திருப்பப்பட்டது';

  @override
  String get parentBillsTitle => 'பில்கள்';

  @override
  String get parentBillsNone => 'இந்த ஆண்டு பில்கள் இல்லை';

  @override
  String get parentBillsNoneBody =>
      'பள்ளி ஒரு பருவக் கட்டணத்துக்கு பில் போட்டதும் அது இங்கே தோன்றும்.';

  @override
  String get parentBillsComingTitle =>
      'ஒவ்வொரு பில்லும் இங்கே பட்டியலிடப்படும்';

  @override
  String get parentBillsComingBody =>
      'உங்கள் பள்ளியின் அமைப்பு ஒவ்வொரு பில்லையும் இன்னும் செயலியுடன் பகிரவில்லை. மேலே உள்ள மொத்தம் புதுப்பிக்கப்பட்டது; எந்த பில்லின் நகலையும் பள்ளி அலுவலகம் தரும்.';

  @override
  String parentBillOwed(String amount, String date) {
    return '$amount நிலுவை $date';
  }

  @override
  String parentBillPaidOf(String amount) {
    return '$amount செலுத்தப்பட்டது';
  }

  @override
  String get parentReceiptsTitle => 'ரசீதுகள்';

  @override
  String get parentReceiptsNone => 'இன்னும் பணம் செலுத்தவில்லை';

  @override
  String get parentReceiptsNoneBody =>
      'நீங்கள் செலுத்தும் ஒவ்வொரு தொகையும் அதன் ரசீதுடன் இங்கே தோன்றும்.';

  @override
  String get parentReceiptsComingTitle => 'ரசீதுகள் இங்கே பட்டியலிடப்படும்';

  @override
  String get parentReceiptsComingBody =>
      'உங்கள் பள்ளியின் அமைப்பு பணம் செலுத்திய வரலாற்றை இன்னும் செயலியுடன் பகிரவில்லை. ஒவ்வொரு ரசீதும் பள்ளியால் உங்களுக்கும் அனுப்பப்படும்.';

  @override
  String parentReceiptRef(String reference) {
    return 'குறிப்பு $reference';
  }

  @override
  String get parentMethodUpi => 'UPI';

  @override
  String get parentMethodCard => 'கார்டு';

  @override
  String get parentMethodNetbanking => 'நெட் பேங்கிங்';

  @override
  String get parentMethodCash => 'அலுவலகத்தில் ரொக்கம்';

  @override
  String parentPayAmount(String amount) {
    return '$amount செலுத்து';
  }

  @override
  String parentPayDescription(String what, String name) {
    return '$what · $name';
  }

  @override
  String get parentPayInSheet =>
      'கட்டணச் சாளரத்தில் பணம் செலுத்துதலை முடிக்கவும்.';

  @override
  String get parentPayConfirming =>
      'பணம் வந்ததா எனப் பள்ளியிடம் சரிபார்க்கிறது…';

  @override
  String parentPayDone(String amount) {
    return '$amount செலுத்தப்பட்டது. ரசீது வந்துகொண்டிருக்கிறது.';
  }

  @override
  String get parentPayAwaiting =>
      'உங்கள் வங்கி இன்னும் உறுதிப்படுத்துகிறது. பள்ளி பெற்றவுடன் இங்கே தெரியும் - மீண்டும் செலுத்த வேண்டாம்.';

  @override
  String get parentPayCheckAgain => 'மீண்டும் பார்';

  @override
  String get parentPayFailed =>
      'பணம் செலுத்துதல் நடக்கவில்லை. பணம் எடுக்கப்படவில்லை.';

  @override
  String get parentPayClosed =>
      'செலுத்தும் முன் கட்டணச் சாளரம் மூடப்பட்டது. பணம் எடுக்கப்படவில்லை.';

  @override
  String get parentPayNothingDue =>
      'இந்தக் குழந்தைக்கு இப்போது நிலுவை எதுவும் இல்லை.';

  @override
  String get parentPayNotAllowedTitle =>
      'செயலியில் பணம் செலுத்துதல் இன்னும் இயக்கப்படவில்லை';

  @override
  String get parentPayNotAllowedBody =>
      'செயலியில் பெற்றோர் கட்டணம் செலுத்துவதை உங்கள் பள்ளி இன்னும் இயக்கவில்லை. பள்ளி அலுவலகத்தில், அல்லது பள்ளி அனுப்பும் இணைப்பில் செலுத்தவும்; அது இங்கே தெரியும்.';

  @override
  String get parentPayUnavailableTitle =>
      'செயலியில் பணம் செலுத்துதல் விரைவில் வரும்';

  @override
  String get parentPayUnavailableBody =>
      'மேலே உள்ள தொகை புதுப்பிக்கப்பட்டது. இங்கே செலுத்த முடியும் வரை, பள்ளி அலுவலகத்தில் அல்லது பள்ளி அனுப்பும் இணைப்பில் செலுத்தவும்.';

  @override
  String get parentPayOffline =>
      'இணைப்பு இல்லை. பணம் செலுத்துதல் போனில் காத்திருக்காது, அதனால் எதுவும் வசூலிக்கப்படவில்லை. சிக்னல் கிடைத்ததும் மீண்டும் முயலவும்.';

  @override
  String get parentPayAlreadyPaid =>
      'இந்த பில் ஏற்கெனவே முழுமையாகச் செலுத்தப்பட்டது, அல்லது மீதம் நடந்துகொண்டிருக்கும் ஒரு கட்டணத்தில் உள்ளது.';

  @override
  String get parentPayNotPayable =>
      'இந்த பில்லை இப்போது செலுத்த முடியாது. காரணத்தைப் பள்ளி அலுவலகம் சொல்லும்.';

  @override
  String get parentPayNothingCharged => 'எதுவும் வசூலிக்கப்படவில்லை.';

  @override
  String get parentPaySheetTitle => 'எவ்வளவு செலுத்த வேண்டும்';

  @override
  String parentPayLeft(String amount) {
    return 'செலுத்த மீதம்: $amount';
  }

  @override
  String parentPayHeldInProgress(String amount) {
    return '$amount ஏற்கெனவே நடந்துகொண்டிருக்கும் ஒரு கட்டணத்தில் உள்ளது, அதனால் இங்கே கணக்கிடப்படவில்லை.';
  }

  @override
  String get parentPayAmountLabel => 'தொகை';

  @override
  String parentPayAmountHelp(String amount) {
    return '₹1 முதல் $amount வரை எந்தத் தொகையும்';
  }

  @override
  String get parentPayAmountEmpty => 'தொகையை உள்ளிடுக.';

  @override
  String get parentPayAmountMalformed =>
      '1500 அல்லது 1500.50 போல ரூபாயில் உள்ளிடுக.';

  @override
  String get parentPayAmountTooSmall => 'குறைந்தபட்சத் தொகை ₹1.';

  @override
  String parentPayAmountTooBig(String amount) {
    return 'இது செலுத்த மீதமுள்ள $amount-ஐ விட அதிகம்.';
  }

  @override
  String parentPayAll(String amount) {
    return 'முழுத் தொகை $amount செலுத்து';
  }

  @override
  String get parentPayWithUpi => 'UPI மூலம் செலுத்து';

  @override
  String parentPayAmountWithUpi(String amount) {
    return 'UPI மூலம் $amount செலுத்து';
  }

  @override
  String get parentPayUpiApps =>
      'இந்த போனில் உள்ள GPay, PhonePe, Paytm அல்லது ஏதேனும் UPI செயலியைத் திறக்கும். அங்கே உங்கள் UPI PIN மூலம் பணம் செலுத்துதலை அங்கீகரிக்கவும்.';

  @override
  String get parentPayAllInProgress =>
      'இந்த பில்லின் மீதம் நடந்துகொண்டிருக்கும் ஒரு கட்டணத்தில் உள்ளது. அது நடக்கவில்லை என்றால், சுமார் அரை மணி நேரத்தில் இங்கே மீண்டும் செலுத்தலாம்.';

  @override
  String get parentInProgressTitle => 'நடந்துகொண்டிருக்கிறது';

  @override
  String parentInProgressStarted(String time) {
    return '$time தொடங்கியது';
  }

  @override
  String get parentInProgressNote =>
      'உங்கள் வங்கி இவற்றை இன்னும் உறுதிப்படுத்தவில்லை, அதனால் மீண்டும் செலுத்த வேண்டாம். பள்ளி பெற்றதும் ஒவ்வொன்றும் ரசீதுகளுக்குச் செல்லும்; நடக்காதது பணம் எடுக்காமல் இந்தப் பட்டியலிலிருந்து நீங்கும்.';

  @override
  String get parentResultsLabel => 'முடிவுகள்';

  @override
  String parentResultsLabelExam(String exam) {
    return 'முடிவுகள் · $exam';
  }

  @override
  String get parentResultsTitle => 'முடிவுகளும் மதிப்பெண் அட்டைகளும்';

  @override
  String get parentResultsRowSub => 'ஒவ்வொரு தேர்வும், பாடம் வாரியாக';

  @override
  String parentResultsScored(String name, String percent, String exam) {
    return '$exam-இல் $name பெற்றது $percent';
  }

  @override
  String parentResultsOut(String name, String exam) {
    return '$name-இன் $exam முடிவுகள் வந்துவிட்டன';
  }

  @override
  String parentResultsNone(String name) {
    return '$name-க்கு இன்னும் முடிவுகள் இல்லை';
  }

  @override
  String get parentResultsNoneSupport =>
      'பள்ளி வெளியிட்டதும் மதிப்பெண்கள் தோன்றும்.';

  @override
  String get parentResultsEmptyBody =>
      'பள்ளி ஒரு தேர்வின் மதிப்பெண்களை வெளியிட்டதும், ஒவ்வொரு பாடத்துக்கும் மதிப்பெண் அட்டையுடன் இங்கே தோன்றும்.';

  @override
  String parentResultsBest(String subject, String mark) {
    return '$subject-இல் சிறப்பு ($mark)';
  }

  @override
  String parentResultsNeedsSupport(int count) {
    String _temp0 = intl.Intl.pluralLogic(
      count,
      locale: localeName,
      other: '$count பாடங்களில் உதவி தேவை',
      one: '1 பாடத்தில் உதவி தேவை',
    );
    return '$_temp0';
  }

  @override
  String parentResultsSubjects(int count) {
    String _temp0 = intl.Intl.pluralLogic(
      count,
      locale: localeName,
      other: '$count பாடங்கள்',
      one: '1 பாடம்',
    );
    return '$_temp0';
  }

  @override
  String parentResultsTrend(String values) {
    return 'தேர்வுகளின் மதிப்பெண்கள்: $values';
  }

  @override
  String get parentSeeResults => 'மதிப்பெண் அட்டையைப் பார்';

  @override
  String get parentResultsNotShared =>
      'முடிவுகள் இந்த உள்நுழைவுடன் பகிரப்படவில்லை. பள்ளி அலுவலகம் இதை மாற்றலாம்.';

  @override
  String get parentResultsExams => 'தேர்வுகள்';

  @override
  String parentResultsExamSub(int count, String date) {
    String _temp0 = intl.Intl.pluralLogic(
      count,
      locale: localeName,
      other: '$count பாடங்கள் · வெளியீடு $date',
      one: '1 பாடம் · வெளியீடு $date',
    );
    return '$_temp0';
  }

  @override
  String get parentResultsAcross => 'தேர்வுகள் முழுவதும்';

  @override
  String parentResultsUp(String name, String change, String exam) {
    return '$exam முதல் $name $change உயர்ந்துள்ளார்';
  }

  @override
  String parentResultsDown(String name, String change, String exam) {
    return '$exam முதல் $name $change குறைந்துள்ளார்';
  }

  @override
  String parentResultsSteady(String name) {
    return '$name சீராக இருக்கிறார்';
  }

  @override
  String parentResultsRange(String low, String high, int count) {
    return '$count தேர்வுகளில் $low முதல் $high வரை';
  }

  @override
  String get parentReportTitle => 'மதிப்பெண் அட்டை';

  @override
  String get parentReportOverall => 'மொத்தமாக';

  @override
  String parentReportTotal(String marks, String total) {
    return '$total-இல் $marks மதிப்பெண்கள்';
  }

  @override
  String get parentReportTotalLabel => 'மொத்த மதிப்பெண்கள்';

  @override
  String parentReportAbsences(int count) {
    String _temp0 = intl.Intl.pluralLogic(
      count,
      locale: localeName,
      other: '$count தாள்களுக்கு வரவில்லை',
      one: '1 தாளுக்கு வரவில்லை',
    );
    return '$_temp0';
  }

  @override
  String get parentReportSubjects => 'பாடங்கள்';

  @override
  String parentReportSignedOff(String names) {
    return '$names கையொப்பமிட்டது';
  }

  @override
  String parentReportScale(String scale) {
    return '$scale அளவில் தரம்';
  }

  @override
  String parentReportPublished(String date) {
    return 'வெளியீடு $date';
  }

  @override
  String get parentReportGoneTitle => 'இந்த மதிப்பெண் அட்டை கிடைக்கவில்லை';

  @override
  String get parentReportGoneBody =>
      'இது வேறொரு குழந்தையினுடையதாக இருக்கலாம், அல்லது பள்ளி திருத்திக்கொண்டிருக்கலாம். மீண்டும் வெளியிட்டதும் திரும்ப வரும்.';

  @override
  String parentMarksOf(String marks, String total) {
    return '$marks / $total';
  }

  @override
  String get parentNotPassed => 'தேர்ச்சி மதிப்பெண்ணுக்குக் கீழ்';

  @override
  String parentTeacherRemark(String remark) {
    return '“$remark”';
  }

  @override
  String get parentMessagesLabel => 'செய்திகள்';

  @override
  String get parentMessagesNone => 'எல்லாம் படித்துவிட்டீர்கள்';

  @override
  String get parentMessagesNoneSupport =>
      'ஆசிரியர்களிடமிருந்தும் பள்ளியிடமிருந்தும் வரும் புதிய செய்திகள் இங்கே தோன்றும்.';

  @override
  String get parentMessagesSupport =>
      'உங்கள் குழந்தைகளின் ஆசிரியர்களிடமிருந்தும் பள்ளியிடமிருந்தும்';

  @override
  String get parentDayLabel => 'இன்றைய கால அட்டவணை';

  @override
  String parentDayLessons(String name, int count) {
    String _temp0 = intl.Intl.pluralLogic(
      count,
      locale: localeName,
      other: '$count பாடவேளைகள்',
      one: '1 பாடவேளை',
    );
    return 'இன்று $name-க்கு $_temp0';
  }

  @override
  String parentDayHours(String from, String to) {
    return '$from முதல் $to வரை';
  }

  @override
  String parentDayStarts(String from, String to, String subject) {
    return '$from முதல் $to வரை · முதலில் $subject';
  }

  @override
  String parentDayAlso(String title) {
    return 'இன்று மேலும்: $title';
  }

  @override
  String parentDayClosed(String title) {
    return 'இன்று பள்ளி இல்லை: $title';
  }

  @override
  String parentDayClosedSupport(String name) {
    return 'இன்று $name-க்குப் பாடவேளைகள் இல்லை.';
  }

  @override
  String parentDayNone(String name) {
    return 'இன்று $name-க்குப் பாடவேளைகள் இல்லை';
  }

  @override
  String get parentDayNoneSupport =>
      'இன்றைய கால அட்டவணையில் எதுவும் இல்லை. பள்ளி இன்னும் வெளியிடாமல் இருக்கலாம்.';

  @override
  String get parentDayNotShared =>
      'கால அட்டவணை இந்த உள்நுழைவுடன் பகிரப்படவில்லை. பள்ளி அலுவலகம் இதை மாற்றலாம்.';

  @override
  String get parentDayOffline =>
      'இன்றைய கால அட்டவணைக்கு இணைப்பு தேவை. இணைப்பு வந்ததும் இங்கே தோன்றும்.';

  @override
  String get parentOpenMessages => 'செய்திகளைத் திற';

  @override
  String get parentHomeworkLabel => 'வீட்டுப்பாடம்';

  @override
  String parentHomeworkDue(String name, int count) {
    String _temp0 = intl.Intl.pluralLogic(
      count,
      locale: localeName,
      other: '$name $count வீட்டுப்பாடங்கள் ஒப்படைக்க வேண்டும்',
      one: '$name 1 வீட்டுப்பாடம் ஒப்படைக்க வேண்டும்',
    );
    return '$_temp0';
  }

  @override
  String parentHomeworkNone(String name) {
    return '$name-க்கு நிலுவை வீட்டுப்பாடம் இல்லை';
  }

  @override
  String parentHomeworkOverdue(int count) {
    String _temp0 = intl.Intl.pluralLogic(
      count,
      locale: localeName,
      other: '$count தேதி கடந்தவை',
      one: '1 தேதி கடந்தது',
    );
    return '$_temp0';
  }

  @override
  String parentHomeworkNext(String title, String date) {
    return 'அடுத்தது: $title, $date';
  }

  @override
  String get parentHomeworkComing => 'கற்றல் புதுப்பிப்புடன் வரும்';

  @override
  String get parentNoticesTitle => 'அறிவிப்புகள்';

  @override
  String get parentNoticesRowSub => 'பள்ளியின் அறிவிப்புகள்';

  @override
  String get parentNoticesNone => 'இன்னும் அறிவிப்புகள் இல்லை';

  @override
  String get parentNoticesNoneBody =>
      'பள்ளி ஒரு அறிவிப்பை வெளியிட்டதும் - விடுமுறை, கூட்டம், நேர மாற்றம் - அது இங்கே தோன்றும்.';

  @override
  String get parentNoticesNotShared =>
      'அறிவிப்புகள் இந்த உள்நுழைவுடன் பகிரப்படவில்லை. பள்ளி அலுவலகம் இதை மாற்றலாம்.';

  @override
  String parentNoticeBy(String author, String time) {
    return '$author · $time';
  }

  @override
  String get parentBusComingTitle =>
      'நேரலைப் பேருந்துக் கண்காணிப்பு விரைவில் வருகிறது';

  @override
  String parentBusComingBody(String name) {
    return '$name-இன் பேருந்து எங்கே உள்ளது, உங்கள் நிறுத்தத்திலிருந்து எவ்வளவு தொலைவு, $name எப்போது ஏறி இறங்குகிறார் என்பதை விரைவில் இங்கேயே பார்க்கலாம்.';
  }

  @override
  String get parentBusComingBodyAny =>
      'உங்கள் குழந்தையின் பேருந்து எங்கே உள்ளது, உங்கள் நிறுத்தத்திலிருந்து எவ்வளவு தொலைவு, அவர் எப்போது ஏறி இறங்குகிறார் என்பதை விரைவில் இங்கேயே பார்க்கலாம்.';

  @override
  String get parentBusWhatYouSee => 'நீங்கள் பார்ப்பவை';

  @override
  String get parentBusLive => 'வரைபடத்தில் பேருந்து, நேரலையாக';

  @override
  String get parentBusLiveSub =>
      'இயங்கும்போது சில வினாடிகளுக்கு ஒருமுறை புதுப்பிக்கப்படும்';

  @override
  String get parentBusNear => 'உங்கள் நிறுத்தத்துக்கு முன் ஒரு நினைவூட்டல்';

  @override
  String get parentBusNearSub =>
      '\"இன்னும் 2 நிறுத்தங்கள்\", வெயிலில் யாரும் காத்திருக்க வேண்டாம்';

  @override
  String get parentBusBoarded => 'ஏறியது, இறங்கியது';

  @override
  String get parentBusBoardedSub =>
      'பேருந்தில் உங்கள் குழந்தையின் அட்டை படிக்கப்படும்போது';

  @override
  String get parentBusMeanwhile =>
      'அதுவரை வழித்தடம், நிறுத்தங்கள், நேரங்கள் பள்ளி அலுவலகத்திடம் உள்ளன.';

  @override
  String get parentBusPicture => 'வீட்டிலிருந்து பள்ளிக்குச் செல்லும் பேருந்து';

  @override
  String studentTodayGreeting(String greeting, String name) {
    return '$greeting, $name';
  }

  @override
  String get studentTodayError => 'இன்றைய விவரம் ஏற்றப்படவில்லை';

  @override
  String get studentOfflineBody =>
      'இதற்கு இணையம் தேவை. இணைப்பு வந்ததும் ஏற்றப்படும்.';

  @override
  String get studentNoPermissionBody =>
      'மாணவரின் உள்நுழைவில் என்ன காட்டலாம் என்பதைப் பள்ளி முடிவு செய்கிறது. உங்கள் வகுப்பு ஆசிரியரிடம் கேட்கவும்.';

  @override
  String get studentNotPupilTitle =>
      'இந்த உள்நுழைவு இன்னும் மாணவருடன் இணைக்கப்படவில்லை';

  @override
  String get studentNotPupilBody =>
      'உங்கள் பள்ளி இந்த உள்நுழைவை உங்கள் பதிவுடன் இணைத்ததும் கால அட்டவணையும் முடிவுகளும் இங்கே தோன்றும். உங்கள் பாடநெறிகள் ஏற்கெனவே வேலை செய்கின்றன.';

  @override
  String get studentReadError =>
      'இதை ஏற்ற முடியவில்லை. எதுவும் மாற்றப்படவில்லை - சிறிது நேரத்தில் மீண்டும் முயலவும்.';

  @override
  String get studentComingSoonBody =>
      'செயலியின் இந்தப் பகுதி விரைவில் வரும். மற்றவை போலவே இணைப்பு இல்லாமலும் வேலை செய்யும்.';

  @override
  String get studentYourDay => 'உங்கள் நாள்';

  @override
  String get studentFullWeek => 'முழு வாரம்';

  @override
  String studentDayLabel(String day) {
    return 'இன்று · $day';
  }

  @override
  String studentNowOn(String subject, String time) {
    return 'இப்போது $subject, $time வரை';
  }

  @override
  String studentNextUp(String subject, String time) {
    return 'அடுத்தது $subject, $time-க்கு';
  }

  @override
  String studentThenNext(String subject, String time) {
    return 'பிறகு $time-க்கு $subject';
  }

  @override
  String studentLessonsLeft(int left, int total) {
    return '$total-இல் $left பாடவேளைகள் மீதம்';
  }

  @override
  String get studentDayDone => 'இன்றைய பாடவேளைகள் அனைத்தும் முடிந்தன';

  @override
  String get studentNoLessonsToday => 'இன்று பாடவேளைகள் இல்லை';

  @override
  String studentNextSchoolDay(String subject, String day, String time) {
    return 'அடுத்தது: $subject, $day $time-க்கு';
  }

  @override
  String studentDayRing(int done, int total) {
    return 'இன்று $total-இல் $done பாடவேளைகள் முடிந்தன';
  }

  @override
  String get studentLessonUnnamed => 'பாடவேளை';

  @override
  String get studentNow => 'இப்போது';

  @override
  String get studentBreak => 'இடைவேளை';

  @override
  String get studentFreePeriod => 'ஓய்வுப் பாடவேளை';

  @override
  String get studentTimetableTitle => 'கால அட்டவணை';

  @override
  String get studentTimetableError => 'உங்கள் கால அட்டவணை ஏற்றப்படவில்லை';

  @override
  String get studentTimetableEmptyTitle => 'இன்னும் கால அட்டவணை இல்லை';

  @override
  String get studentTimetableEmptyBody =>
      'உங்கள் பள்ளி வெளியிட்டதும் கால அட்டவணை இங்கே தோன்றும்.';

  @override
  String studentTimetableNoDay(String day) {
    return '$day அன்று பாடவேளைகள் இல்லை';
  }

  @override
  String studentTimetableDay(String day, int count, String from, String to) {
    String _temp0 = intl.Intl.pluralLogic(
      count,
      locale: localeName,
      other: '$count பாடவேளைகள்',
      one: '1 பாடவேளை',
    );
    return '$day · $_temp0, $from முதல் $to வரை';
  }

  @override
  String get studentHomeworkLabel => 'வீட்டுப்பாடம் · இந்த வாரம்';

  @override
  String studentHomeworkDue(int count) {
    String _temp0 = intl.Intl.pluralLogic(
      count,
      locale: localeName,
      other: 'ஒப்படைக்க $count வீட்டுப்பாடங்கள்',
      one: 'ஒப்படைக்க 1 வீட்டுப்பாடம்',
    );
    return '$_temp0';
  }

  @override
  String studentHomeworkNext(String subject, String title, String due) {
    return 'அடுத்தது: $subject · $title, $due';
  }

  @override
  String get studentHomeworkAllDone => 'எல்லா வீட்டுப்பாடமும் முடிந்தது';

  @override
  String get studentHomeworkNothingDue =>
      'அடுத்த 7 நாட்களில் நிலுவை எதுவும் இல்லை';

  @override
  String studentHomeworkHandedIn(int done, int total) {
    return '$total-இல் $done ஒப்படைக்கப்பட்டது';
  }

  @override
  String get studentHomeworkOpen => 'வீட்டுப்பாடத்தைத் திற';

  @override
  String get studentHomeworkError => 'வீட்டுப்பாடம் ஏற்றப்படவில்லை';

  @override
  String get studentAllDone => 'எல்லாம் முடிந்தது';

  @override
  String get studentDueToday => 'இன்று நிலுவை';

  @override
  String get studentDueTomorrow => 'நாளை நிலுவை';

  @override
  String studentDueOn(String day) {
    return '$day நிலுவை';
  }

  @override
  String get studentOverdue => 'தாமதம்';

  @override
  String studentDueTodayCount(int count) {
    return 'இன்று $count நிலுவை';
  }

  @override
  String studentOverdueCount(int count) {
    return '$count தாமதம்';
  }

  @override
  String get studentStreakLabel => 'கற்றல் தொடர்';

  @override
  String studentStreakSentence(int count) {
    String _temp0 = intl.Intl.pluralLogic(
      count,
      locale: localeName,
      other: 'தொடர்ந்து $count நாட்கள் கற்றல்',
      one: 'தொடர்ந்து 1 நாள் கற்றல்',
      zero: 'இன்றே ஒரு தொடரைத் தொடங்குங்கள்',
    );
    return '$_temp0';
  }

  @override
  String get studentStreakTodayDone =>
      'இன்று கணக்கில் சேர்ந்தது - நாளை சந்திப்போம்';

  @override
  String get studentStreakKeepGoing =>
      'தொடரைத் தக்கவைக்க இன்று ஏதாவது கற்றுக்கொள்ளுங்கள்';

  @override
  String studentStreakBest(int count) {
    return 'உங்கள் சிறந்தது: $count நாட்கள்';
  }

  @override
  String get studentStreakPersonalBest => 'உங்கள் இதுவரையிலான சிறந்தது';

  @override
  String studentStreakWeek(int count) {
    return 'கடந்த 7 நாட்களில் $count நாட்கள் கற்றீர்கள்';
  }

  @override
  String studentStreakCelebrateTitle(int count) {
    return '$count நாள் தொடர்!';
  }

  @override
  String studentStreakCelebrateBody(int count) {
    return '$count நாட்களாகத் தினமும் ஏதாவது கற்றுள்ளீர்கள். தொடருங்கள்!';
  }

  @override
  String get studentResultsTitle => 'முடிவுகள்';

  @override
  String studentResultsLabel(String exam) {
    return 'முடிவுகள் · $exam';
  }

  @override
  String studentResultsOut(String exam) {
    return 'உங்கள் $exam முடிவுகள் வெளிவந்துள்ளன';
  }

  @override
  String studentStrongest(String subject, String exam) {
    return '$exam-இல் உங்கள் வலுவான பாடம் $subject';
  }

  @override
  String studentOverallWas(String overall, String previous, String before) {
    return 'மொத்தம் $overall · $previous-இல் $before';
  }

  @override
  String studentOverallOnly(String overall, int count) {
    String _temp0 = intl.Intl.pluralLogic(
      count,
      locale: localeName,
      other: '$count பாடங்களில் மொத்தம் $overall',
      one: '1 பாடத்தில் மொத்தம் $overall',
    );
    return '$_temp0';
  }

  @override
  String get studentSeeResults => 'எல்லா முடிவுகளையும் பார்';

  @override
  String get studentResultsEmptyTitle => 'இன்னும் முடிவுகள் இல்லை';

  @override
  String get studentResultsEmptyBody =>
      'துறைத் தலைவர் ஒப்புதல் தந்த பிறகு ஆசிரியர்கள் வெளியிட்டதும் முடிவுகள் இங்கே தோன்றும்.';

  @override
  String get studentResultsNoPermissionTitle =>
      'உங்கள் உள்நுழைவுக்கு முடிவுகள் இன்னும் திறக்கப்படவில்லை';

  @override
  String get studentResultsNoPermissionBody =>
      'மாணவரின் உள்நுழைவில் என்ன தெரியும் என்பதைப் பள்ளி முடிவு செய்கிறது. உங்கள் வகுப்பு ஆசிரியரிடம் கேளுங்கள்.';

  @override
  String get studentResultsError => 'முடிவுகளை ஏற்ற முடியவில்லை';

  @override
  String studentExamOverall(String exam) {
    return '$exam · மொத்தம்';
  }

  @override
  String studentScored(String overall, String exam) {
    return '$exam-இல் நீங்கள் மொத்தம் $overall பெற்றீர்கள்';
  }

  @override
  String studentVsPrevious(String previous, String before) {
    return '$previous: $before';
  }

  @override
  String studentStrongestLine(String subject) {
    return 'வலுவானது: $subject';
  }

  @override
  String studentOverallTrend(String values) {
    return 'தேர்வுகள் வாரியாக மொத்தம்: $values';
  }

  @override
  String get studentBySubject => 'பாடம் வாரியாக';

  @override
  String studentSubjectTrend(String subject, String values) {
    return 'தேர்வுகள் வாரியாக $subject: $values';
  }

  @override
  String studentNextBand(String points, String grade) {
    return 'இன்னும் $points பெற்றால் $grade';
  }

  @override
  String get studentTopBand => 'உயர் தரம் - தொடருங்கள்';

  @override
  String get studentAbsent => 'வரவில்லை';

  @override
  String get studentAbsentBody => 'இந்தத் தாளுக்கு மதிப்பெண்கள் இல்லை';

  @override
  String get studentNoGrade => 'தரம் இல்லை';

  @override
  String studentTeacherSays(String remark) {
    return '“$remark”';
  }

  @override
  String get studentGradeMeaningTitle => 'உங்கள் தரத்தின் பொருள்';

  @override
  String get studentGradeMeaningBody =>
      'இந்த முடிவுகள் வெளியிடப்பட்டபோது பள்ளி பயன்படுத்திய அளவுகோலின்படி, உங்கள் சதவீதத்திலிருந்து தரம் வருகிறது.';

  @override
  String get studentGradeMeaningError => 'தர அளவுகோலை ஏற்ற முடியவில்லை';

  @override
  String studentScaleName(String name, int revision) {
    return '$name · திருத்தம் $revision';
  }

  @override
  String studentGradeRange(String from, String to) {
    return '$from–$to%';
  }

  @override
  String studentGradePoint(String point) {
    return 'தரப் புள்ளி $point';
  }

  @override
  String get studentBelowPass => 'தேர்ச்சி மதிப்பெண்ணுக்குக் கீழ்';

  @override
  String get studentNoticesTitle => 'பள்ளியிலிருந்து';

  @override
  String get studentSeeAll => 'அனைத்தையும் பார்';

  @override
  String get studentNoticesEmptyTitle => 'இப்போது அறிவிப்புகள் இல்லை';

  @override
  String get studentNoticesEmptyBody =>
      'பள்ளி மற்றும் வகுப்பு ஆசிரியரின் அறிவிப்புகள் இங்கே தோன்றும்.';

  @override
  String get studentNoticesError => 'அறிவிப்புகளை ஏற்ற முடியவில்லை';

  @override
  String studentNoticeFrom(String from, String when) {
    return '$from · $when';
  }

  @override
  String get studentPinned => 'பின் செய்யப்பட்டது';

  @override
  String studentPostedToday(String time) {
    return 'இன்று, $time';
  }

  @override
  String get studentPostedYesterday => 'நேற்று';

  @override
  String get studentClassError => 'உங்கள் வகுப்பை ஏற்ற முடியவில்லை';

  @override
  String get studentClassUnplaced =>
      'இன்னும் எந்த வகுப்பிலும் சேர்க்கப்படவில்லை';

  @override
  String studentClassAdmission(String number) {
    return 'சேர்க்கை எண் $number';
  }

  @override
  String get studentClassInsightLabel => 'உங்கள் வகுப்பு · ஒவ்வொரு வாரமும்';

  @override
  String studentClassWeek(String subjects, String teachers) {
    return '$subjects, $teachers';
  }

  @override
  String studentSubjectsCount(int count) {
    String _temp0 = intl.Intl.pluralLogic(
      count,
      locale: localeName,
      other: '$count பாடங்கள்',
      one: '1 பாடம்',
    );
    return '$_temp0';
  }

  @override
  String studentTeachersCount(int count) {
    String _temp0 = intl.Intl.pluralLogic(
      count,
      locale: localeName,
      other: '$count ஆசிரியர்கள்',
      one: '1 ஆசிரியர்',
    );
    return '$_temp0';
  }

  @override
  String studentLessonsAWeek(int count) {
    String _temp0 = intl.Intl.pluralLogic(
      count,
      locale: localeName,
      other: 'வாரம் $count பாடவேளைகள்',
      one: 'வாரம் 1 பாடவேளை',
    );
    return '$_temp0';
  }

  @override
  String studentMostOften(String subject, int count) {
    return 'அதிகம் $subject ($count)';
  }

  @override
  String studentSubjectLoad(String subject, int count) {
    return '$subject: வாரம் $count';
  }

  @override
  String get studentTeachersTitle => 'உங்கள் ஆசிரியர்கள்';

  @override
  String get studentTeachersEmpty =>
      'கால அட்டவணையில் பெயர்கள் சேர்ந்ததும் உங்கள் ஆசிரியர்கள் இங்கே தோன்றுவார்கள்.';

  @override
  String get studentClassAndSchool => 'வகுப்பும் பள்ளியும்';

  @override
  String get studentRowTimetable => 'முழு வாரம், பாடவேளை வாரியாக';

  @override
  String get studentRowResults => 'ஒவ்வொரு தேர்வும், பாடம் வாரியாக';

  @override
  String get studentRowNotices => 'பள்ளி மற்றும் வகுப்பு ஆசிரியரிடமிருந்து';

  @override
  String get studentClassmatesNote =>
      'வகுப்புத் தோழர்கள் இங்கே பட்டியலிடப்படவில்லை: ஒவ்வொரு மாணவரின் விவரமும் அவருக்கும் அவர் குடும்பத்துக்கும் மட்டுமே.';

  @override
  String get studentAskParentTitle =>
      'இந்தப் பாடநெறியை வாங்கப் பெற்றோரிடம் கேளுங்கள்';

  @override
  String get studentAskParentBody =>
      'பாடநெறிகளைப் பெற்றோர் அல்லது பள்ளி வாங்கும். அவர்கள் செயலியில் இந்தப் பாடநெறியைக் காட்டுங்கள்.';

  @override
  String get studentBuyCheckFailed =>
      'இந்தப் பாடநெறியை யார் வாங்கலாம் என்று சரிபார்க்க முடியவில்லை. எதுவும் வாங்கப்படவில்லை - மீண்டும் முயலவும்.';

  @override
  String get teacherOfflineBody =>
      'போன் ஒருமுறை இணைந்ததும் உங்கள் வகுப்புகள் இங்கே தெரியும். அதன் பிறகு சிக்னல் இல்லாமலும் வேலை செய்யும்.';

  @override
  String get teacherErrorTitle => 'உங்கள் வகுப்புகளை ஏற்ற முடியவில்லை';

  @override
  String get teacherErrorBody =>
      'பள்ளியின் சர்வர் சரியாகப் பதில் தரவில்லை. இந்த போனில் எதுவும் மாறவில்லை, மீண்டும் முயலலாம்.';

  @override
  String get teacherNoPermissionBody =>
      'உங்கள் பங்கில் வருகைப்பதிவு அல்லது மாணவர் விவரங்கள் இல்லை. பள்ளி நிர்வாகி அவற்றை உங்கள் பங்கில் சேர்க்கலாம்.';

  @override
  String get teacherNoSectionsTitle => 'இன்னும் வகுப்புகள் இல்லை';

  @override
  String get teacherNoSectionsBody =>
      'நீங்கள் கற்பிக்கும் வகுப்பில் பள்ளி அலுவலகம் குழந்தைகளைச் சேர்த்ததும் உங்கள் பிரிவுகள் இங்கே தோன்றும்.';

  @override
  String get teacherNoStudentsYet =>
      'உங்கள் பிரிவுகளில் இன்னும் குழந்தைகள் இல்லை';

  @override
  String get teacherRegistersLabel => 'வருகைப் பதிவேடுகள் · இன்று';

  @override
  String get teacherRegistersAllTaken =>
      'இன்றைய எல்லாப் பதிவேடுகளும் எடுக்கப்பட்டன';

  @override
  String teacherRegistersNone(int total) {
    String _temp0 = intl.Intl.pluralLogic(
      total,
      locale: localeName,
      other: 'உங்கள் $total பதிவேடுகளில் எதுவும் இன்னும் எடுக்கப்படவில்லை',
      one: 'இன்றைய பதிவேடு இன்னும் எடுக்கப்படவில்லை',
    );
    return '$_temp0';
  }

  @override
  String teacherRegistersSome(int taken, int total) {
    return '$total-இல் $taken பதிவேடுகள் எடுக்கப்பட்டன';
  }

  @override
  String teacherRegistersLeft(String sections) {
    return 'இன்னும் எடுக்க வேண்டியவை: $sections';
  }

  @override
  String teacherChildrenMarked(int marked, int children) {
    return '$children-இல் $marked குழந்தைகள் குறிக்கப்பட்டனர்';
  }

  @override
  String teacherTakeRegister(String section) {
    return '$section பதிவேட்டை எடு';
  }

  @override
  String get teacherAttendanceLabel => 'வருகைப்பதிவு · இன்று';

  @override
  String teacherAttendanceToday(int percent) {
    return 'இன்று உங்கள் குழந்தைகளில் $percent% வந்துள்ளனர்';
  }

  @override
  String teacherAttendanceSoFar(int percent) {
    return 'இன்று இதுவரை $percent% வருகை';
  }

  @override
  String teacherAttendanceLastDay(int percent) {
    return 'கடந்த பள்ளி நாளில் $percent% வந்தனர்';
  }

  @override
  String teacherAttendanceAverage(int days, int percent) {
    String _temp0 = intl.Intl.pluralLogic(
      days,
      locale: localeName,
      other: 'கடந்த $days பள்ளி நாட்கள்: சராசரி $percent%',
      one: 'முந்தைய பள்ளி நாள்: $percent%',
    );
    return '$_temp0';
  }

  @override
  String teacherAttendanceTrend(int days, int from, int to) {
    return 'கடந்த $days பள்ளி நாட்களில் வருகை $from%-இலிருந்து $to%';
  }

  @override
  String get teacherMarkingLabel => 'வீட்டுப்பாடம் · திருத்த வேண்டியவை';

  @override
  String teacherMarkingCount(int count) {
    String _temp0 = intl.Intl.pluralLogic(
      count,
      locale: localeName,
      other: 'திருத்த $count சமர்ப்பிப்புகள்',
      one: 'திருத்த 1 சமர்ப்பிப்பு',
    );
    return '$_temp0';
  }

  @override
  String teacherMarkingAcross(int count) {
    String _temp0 = intl.Intl.pluralLogic(
      count,
      locale: localeName,
      other: '$count வீட்டுப்பாடங்கள்',
      one: '1 வீட்டுப்பாடம்',
    );
    return '$_temp0';
  }

  @override
  String teacherMarkingOldest(String day) {
    return 'பழையது $day முதல்';
  }

  @override
  String get teacherMarkingNone => 'திருத்த எதுவும் காத்திருக்கவில்லை';

  @override
  String get teacherMarkingOpen => 'திருத்தத் தொடங்கு';

  @override
  String get teacherAlertsTitle => 'கவனிக்க வேண்டியவை';

  @override
  String teacherAlertAbsent(String name, int days) {
    return '$name தொடர்ந்து $days நாட்களாக வரவில்லை';
  }

  @override
  String teacherAlertSince(String day) {
    return '$day முதல்';
  }

  @override
  String teacherAlertLastIn(String day) {
    return 'கடைசியாக $day அன்று வந்தார்';
  }

  @override
  String teacherAlertFailed(int count) {
    String _temp0 = intl.Intl.pluralLogic(
      count,
      locale: localeName,
      other: '$count பதிவுகள் அனுப்பப்படவில்லை',
      one: '1 பதிவு அனுப்பப்படவில்லை',
    );
    return '$_temp0';
  }

  @override
  String teacherAlertConflict(int count) {
    String _temp0 = intl.Intl.pluralLogic(
      count,
      locale: localeName,
      other: '$count குழந்தைகளுக்குப் பள்ளி வேறு பதிவுகளை வைத்துள்ளது',
      one: '1 குழந்தைக்குப் பள்ளி வேறு பதிவை வைத்துள்ளது',
    );
    return '$_temp0';
  }

  @override
  String get teacherAlertOpenRegister => 'பார்க்கப் பதிவேட்டைத் திறக்கவும்';

  @override
  String get teacherPeriodsTitle => 'இன்றைய உங்கள் பாடவேளைகள்';

  @override
  String get teacherNoPeriods =>
      'இன்று உங்கள் கால அட்டவணையில் பாடவேளைகள் இல்லை';

  @override
  String get teacherPeriodNow => 'இப்போது';

  @override
  String get teacherPeriodCover => 'மாற்று';

  @override
  String get teacherTimetablePending =>
      'பள்ளியின் கால அட்டவணை செயலிக்கு வந்ததும் உங்கள் பாடவேளைகள் இங்கே தெரியும்.';

  @override
  String get teacherSectionsTitle => 'உங்கள் பிரிவுகள்';

  @override
  String get teacherClassTeacher => 'வகுப்பு ஆசிரியர்';

  @override
  String teacherStudents(int count) {
    String _temp0 = intl.Intl.pluralLogic(
      count,
      locale: localeName,
      other: '$count குழந்தைகள்',
      one: '1 குழந்தை',
      zero: 'குழந்தைகள் இல்லை',
    );
    return '$_temp0';
  }

  @override
  String teacherRoom(String room) {
    return 'அறை $room';
  }

  @override
  String get teacherRegisterTaken => 'பதிவேடு எடுக்கப்பட்டது';

  @override
  String teacherRegisterTakenAt(String time) {
    return 'எடுக்கப்பட்டது · கடைசியாக $time-க்குச் சேமிக்கப்பட்டது';
  }

  @override
  String get teacherRegisterNotTaken => 'எடுக்கப்படவில்லை';

  @override
  String teacherRegisterPartial(int marked, int total) {
    return '$total-இல் $marked குறிக்கப்பட்டது';
  }

  @override
  String get teacherPillTaken => 'எடுக்கப்பட்டது';

  @override
  String get teacherPillWaiting => 'அனுப்ப வேண்டும்';

  @override
  String teacherPillPartial(int marked, int total) {
    return '$marked/$total';
  }

  @override
  String get teacherRegisterNew =>
      'இன்னும் எடுக்கப்படவில்லை. அனைவரும் வருகை எனத் தொடங்குவர்: இங்கே இல்லாதவரைத் தட்டவும்.';

  @override
  String get teacherAttendanceTitle => 'வருகைப்பதிவு';

  @override
  String get teacherChooseSection => 'பிரிவு';

  @override
  String get teacherDateToday => 'இன்று';

  @override
  String get teacherDateYesterday => 'நேற்று';

  @override
  String get teacherPreviousDay => 'முந்தைய நாள்';

  @override
  String get teacherNextDay => 'அடுத்த நாள்';

  @override
  String teacherPastDayNotice(String day) {
    return '$day அன்றைய பதிவேட்டைப் பார்க்கிறீர்கள். இங்கே செய்யும் மாற்றம் அந்த நாளைத் திருத்தும்.';
  }

  @override
  String teacherEmptySectionTitle(String section) {
    return '$section-இல் இன்னும் குழந்தைகள் இல்லை';
  }

  @override
  String get teacherEmptySectionBody =>
      'பள்ளி அலுவலகம் இந்தப் பிரிவில் குழந்தைகளைச் சேர்த்ததும் அவர்கள் இங்கே தோன்றுவார்கள்.';

  @override
  String teacherOfTotal(int total) {
    return '/ $total';
  }

  @override
  String teacherSummarySemantics(int present, int absent, int late, int total) {
    return '$total-இல் $present வருகை, $absent வரவில்லை, $late தாமதம்';
  }

  @override
  String teacherMarksWaiting(int count) {
    String _temp0 = intl.Intl.pluralLogic(
      count,
      locale: localeName,
      other: 'இணைப்பு வந்ததும் $count பதிவுகள் அனுப்பப்படும்',
      one: 'இணைப்பு வந்ததும் 1 பதிவு அனுப்பப்படும்',
    );
    return '$_temp0';
  }

  @override
  String get teacherAllPresent => 'அனைவரும் வருகை';

  @override
  String get teacherAllAbsent => 'அனைவரும் வரவில்லை';

  @override
  String get teacherUndoChanges => 'மாற்றங்களைத் திரும்பப் பெறு';

  @override
  String teacherSubmitRegister(int count) {
    return 'பதிவேட்டைச் சமர்ப்பி · $count';
  }

  @override
  String teacherSaveChanges(int count) {
    String _temp0 = intl.Intl.pluralLogic(
      count,
      locale: localeName,
      other: '$count மாற்றங்களைச் சேமி',
      one: '1 மாற்றத்தைச் சேமி',
    );
    return '$_temp0';
  }

  @override
  String teacherConfirmTitle(String section) {
    return '$section பதிவேடு எடுக்கப்பட்டது';
  }

  @override
  String teacherConfirmBody(int present, int absent, int late) {
    return '$present வருகை · $absent வரவில்லை · $late தாமதம்';
  }

  @override
  String get teacherConfirmSent => 'பள்ளிக்கு அனுப்பப்பட்டது';

  @override
  String get teacherRowChanged => 'மாற்றப்பட்டது · இன்னும் சமர்ப்பிக்கவில்லை';

  @override
  String get teacherRowNotSent =>
      'அனுப்பப்படவில்லை. மீண்டும் முயலவும், அல்லது மாற்றத்தைக் கைவிடவும்.';

  @override
  String get teacherConflictOk => 'சரி';

  @override
  String get teacherMarkedByBus =>
      'பேருந்திலிருந்து · பதிவேடு உறுதிப்படுத்துகிறது';

  @override
  String get teacherMarkedByGate =>
      'வாயில் ரீடரிலிருந்து · பதிவேடு உறுதிப்படுத்துகிறது';

  @override
  String get teacherHintMarkAbsent => 'வரவில்லை எனக் குறிக்க இருமுறை தட்டவும்';

  @override
  String get teacherHintMarkPresent => 'வருகை எனக் குறிக்க இருமுறை தட்டவும்';

  @override
  String get teacherActionPresent => 'வருகை எனக் குறி';

  @override
  String get teacherActionAbsent => 'வரவில்லை எனக் குறி';

  @override
  String get teacherActionLate => 'தாமதம் எனக் குறி';

  @override
  String get teacherActionRemark => 'குறிப்பைச் சேர்';

  @override
  String get teacherSwipeRemark => 'குறிப்பு';

  @override
  String teacherRemarkFor(String day) {
    return '$day-க்கான குறிப்பு';
  }

  @override
  String get teacherRemarkLabel => 'குறிப்பு';

  @override
  String get teacherRemarkHint => 'எ.கா. மதியம் சென்றார், பல் மருத்துவர்';

  @override
  String get teacherRemarkHelp =>
      'சமர்ப்பிக்கும்போது பதிவேட்டுடன் செல்லும். பெற்றோர் இதைப் பற்றிக் கேட்கலாம், எனவே உண்மைகளை மட்டும் எழுதவும்.';

  @override
  String get teacherRemarkKept =>
      'ஏற்கெனவே சேமித்த குறிப்பை நீங்கள் நீக்காதவரை அது இருக்கும்.';

  @override
  String get teacherRemarkRemove => 'சேமித்த குறிப்பை நீக்கு';

  @override
  String get teacherClassTitle => 'வகுப்பு';

  @override
  String get teacherSearchHint => 'உங்கள் மாணவர்களைத் தேடு';

  @override
  String teacherSearchEmpty(String query) {
    return 'உங்கள் வகுப்புகளில் “$query” உடன் பொருந்தும் குழந்தை இல்லை';
  }

  @override
  String get teacherSectionGoneTitle => 'இந்தப் பிரிவு உங்களுடையது அல்ல';

  @override
  String get teacherGoneBody =>
      'அவர்கள் மாறியிருக்கலாம், அல்லது உங்கள் அணுகல் மாறியிருக்கலாம். பள்ளி அலுவலகம் மேலும் சொல்லும்.';

  @override
  String get teacherRosterTitle => 'குழந்தைகள்';

  @override
  String get teacherEnrolled => 'இந்தப் பிரிவில் சேர்ந்தவர்கள்';

  @override
  String teacherCapacity(int capacity) {
    return '$capacity பேருக்கு இடம்';
  }

  @override
  String get teacherThisWeek => 'இந்த வாரம்';

  @override
  String teacherLastWeek(int percent) {
    return 'கடந்த வாரம் $percent%';
  }

  @override
  String get teacherNoMarksLastWeek => 'கடந்த வாரம் பதிவுகள் இல்லை';

  @override
  String get teacherNoMarksYet => 'இன்னும் வருகை குறிக்கப்படவில்லை';

  @override
  String teacherAttendedShare(int percent, int weeks) {
    return 'கடந்த $weeks வாரங்களில் $percent% நேரம் வகுப்பில் இருந்தார்';
  }

  @override
  String get teacherStudentTitle => 'மாணவர்';

  @override
  String get teacherStudentGoneTitle =>
      'இந்தக் குழந்தை உங்கள் வகுப்புகளில் இல்லை';

  @override
  String teacherAdmissionNo(String number) {
    return 'சேர்க்கை $number';
  }

  @override
  String teacherStudentAttendanceLabel(int weeks) {
    return 'வருகைப்பதிவு · கடந்த $weeks வாரங்கள்';
  }

  @override
  String teacherStudentInRoom(int attended, int days) {
    return '$days பள்ளி நாட்களில் $attended நாள் வகுப்பில்';
  }

  @override
  String teacherPercentOfDays(int percent) {
    return 'குறிக்கப்பட்ட நாட்களில் $percent% · இந்த வாரம் கீழே';
  }

  @override
  String get teacherRecentAbsences => 'சமீபத்திய வராத, தாமத நாட்கள்';

  @override
  String get teacherNoAbsences => 'கடந்த ஆறு வாரங்களில் வராமலோ தாமதமாகவோ இல்லை';

  @override
  String get teacherMedicalNote => 'மருத்துவக் குறிப்பு';

  @override
  String get teacherCounsellorNote => 'ஆலோசகரின் குறிப்பு';

  @override
  String get teacherDetails => 'விவரங்கள்';

  @override
  String teacherBorn(int age) {
    return 'பிறந்த தேதி · $age வயது';
  }

  @override
  String get teacherGender => 'பாலினம்';

  @override
  String get teacherStatus => 'நிலை';

  @override
  String get teacherStatusEnrolled => 'சேர்ந்துள்ளார்';

  @override
  String get teacherStatusSuspended => 'இடைநீக்கம்';

  @override
  String get teacherStatusWithdrawn => 'விலகினார்';

  @override
  String get teacherStatusAlumni => 'முன்னாள் மாணவர்';

  @override
  String get teacherMaskNote =>
      'உங்கள் பங்கு அனுமதிப்பதை மட்டும் பார்க்கிறீர்கள். சில விவரங்கள் பள்ளி அலுவலகத்துக்கு மட்டும்.';

  @override
  String get learnPreviewLabel => 'முன்னோட்டம்:';

  @override
  String get learnComingTitle => 'விரைவில் வருகிறது';

  @override
  String get learnComingBody =>
      'பள்ளியின் அமைப்பில் இது இன்னும் இல்லை. வந்ததும் இங்கே தானாகத் தோன்றும்.';

  @override
  String get learnOfflineGeneric => 'இணைப்பு திரும்பியதும் இது இங்கே தோன்றும்.';

  @override
  String learnDueLate(int days) {
    String _temp0 = intl.Intl.pluralLogic(
      days,
      locale: localeName,
      other: '$days நாட்கள் தாமதம்',
      one: '1 நாள் தாமதம்',
    );
    return '$_temp0';
  }

  @override
  String learnDueToday(String time) {
    return 'இன்று $time-க்குள்';
  }

  @override
  String learnDueTomorrow(String time) {
    return 'நாளை $time-க்குள்';
  }

  @override
  String learnDueOn(String day) {
    return '$day-க்குள்';
  }

  @override
  String learnDueWas(String day) {
    return '$day-க்குள் முடிக்க வேண்டியது';
  }

  @override
  String get learnHwQueued => 'ஒப்படைக்கப்பட்டது · அனுப்பப்படும்';

  @override
  String get learnHwChecked => 'சரிபார்க்கப்பட்டது';

  @override
  String learnHwMarks(String marks, int max) {
    return '$marks / $max';
  }

  @override
  String get learnHwSubmitted => 'ஒப்படைக்கப்பட்டது';

  @override
  String get learnHwSubmittedLate => 'தாமதமாக ஒப்படைக்கப்பட்டது';

  @override
  String get learnHwReturned => 'மீண்டும் செய்';

  @override
  String get learnHwOverdue => 'தாமதம்';

  @override
  String get learnHwDueToday => 'இன்று நிலுவை';

  @override
  String get learnHwToDo => 'செய்ய வேண்டியவை';

  @override
  String learnWhenToday(String time) {
    return 'இன்று, $time';
  }

  @override
  String learnWhenTomorrow(String time) {
    return 'நாளை, $time';
  }

  @override
  String learnHwAssignmentOf(String subject) {
    return 'ஒப்படைப்பு · $subject';
  }

  @override
  String learnHwSetBy(String name) {
    return 'கொடுத்தவர் $name';
  }

  @override
  String get learnHwTabSubtitle => 'நிலுவை, ஒப்படைத்தவை, திருத்தியவை';

  @override
  String get learnHwErrorTitle => 'வீட்டுப்பாடத்தை ஏற்ற முடியவில்லை';

  @override
  String get learnNoStudentTitle => 'இந்த உள்நுழைவில் மாணவர் விவரம் இல்லை';

  @override
  String get learnNoStudentBody =>
      'இந்தக் கணக்கு இன்னும் மாணவருடன் இணைக்கப்படவில்லை. பள்ளி அலுவலகம் இணைக்கலாம்.';

  @override
  String get learnHwPreview =>
      'இந்தத் திரையை முயல மாதிரி வீட்டுப்பாடம். இங்குள்ள எதுவும் பள்ளிக்குச் செல்லாது.';

  @override
  String get learnHwComingTitle => 'வீட்டுப்பாடம் செயலிக்கு வருகிறது';

  @override
  String get learnHwComingBody =>
      'பள்ளியின் அமைப்பில் வந்ததும் ஆசிரியர்களின் வீட்டுப்பாடம் இங்கே தோன்றும். அதுவரை வகுப்பில் கொடுக்கப்படும்.';

  @override
  String learnHwFilterTodo(int count) {
    return 'செய்ய வேண்டியவை · $count';
  }

  @override
  String learnHwFilterHandedIn(int count) {
    return 'ஒப்படைத்தவை · $count';
  }

  @override
  String learnHwFilterMarked(int count) {
    return 'திருத்தியவை · $count';
  }

  @override
  String get learnHwAllDoneTitle => 'எல்லாம் முடிந்தது!';

  @override
  String get learnHwAllDoneBody =>
      'செய்ய எதுவும் இல்லை. ஆசிரியர்களின் புதிய வீட்டுப்பாடம் இங்கே தோன்றும்.';

  @override
  String get learnHwNoneWaitingTitle =>
      'ஆசிரியருக்காக எதுவும் காத்திருக்கவில்லை';

  @override
  String get learnHwNoneWaitingBody =>
      'நீங்கள் ஒப்படைப்பவை திருத்தப்படும் வரை இங்கே இருக்கும்.';

  @override
  String get learnHwNoneMarkedTitle => 'இன்னும் எதுவும் திருத்தப்படவில்லை';

  @override
  String get learnHwNoneMarkedBody =>
      'மதிப்பெண்களும் ஆசிரியர்களின் குறிப்புகளும் இங்கே தெரியும்.';

  @override
  String get learnHwWeekLabel => 'வீட்டுப்பாடம் · இந்த வாரம்';

  @override
  String get learnHwWeekClear => 'இந்த வாரம் எல்லாம் முடித்துவிட்டீர்கள்.';

  @override
  String learnHwWeekOnlyLate(int count) {
    String _temp0 = intl.Intl.pluralLogic(
      count,
      locale: localeName,
      other: '$count தாமதமாகியுள்ளன. இன்றே ஒப்படையுங்கள்.',
      one: '1 தாமதமாகியுள்ளது. இன்றே ஒப்படையுங்கள்.',
    );
    return '$_temp0';
  }

  @override
  String learnHwWeekNext(int count, String subject, String when) {
    String _temp0 = intl.Intl.pluralLogic(
      count,
      locale: localeName,
      other: '$count நிலுவையில்',
      one: '1 நிலுவையில்',
    );
    return '$_temp0. அடுத்தது $subject, $when.';
  }

  @override
  String learnHwWeekDone(int done, int total) {
    return 'இந்த வாரம் $total-இல் $done ஒப்படைக்கப்பட்டன';
  }

  @override
  String learnHwWeekLate(int count) {
    String _temp0 = intl.Intl.pluralLogic(
      count,
      locale: localeName,
      other: '$count தாமதம்',
      one: '1 தாமதம்',
    );
    return '$_temp0';
  }

  @override
  String get learnHwAssignment => 'ஒப்படைப்பு';

  @override
  String get learnHwHomework => 'வீட்டுப்பாடம்';

  @override
  String get learnHwNotFoundTitle => 'இந்த வீட்டுப்பாடம் இப்போது இல்லை';

  @override
  String get learnHwNotFoundBody =>
      'ஆசிரியர் இதை நீக்கியிருக்கலாம். புதுப்பிக்கப் பட்டியலைக் கீழே இழுக்கவும்.';

  @override
  String learnHwOutOf(int max) {
    return '$max-க்கு';
  }

  @override
  String learnHwSetByOn(String name, String day) {
    return '$day அன்று $name கொடுத்தது';
  }

  @override
  String get learnHwReturnedTitle => 'மீண்டும் செய்யத் திருப்பி அனுப்பப்பட்டது';

  @override
  String get learnHwHandedInQueued => 'இந்த போனில் ஒப்படைக்கப்பட்டது';

  @override
  String learnHwHandedInAt(String day, String time) {
    return '$day, $time ஒப்படைக்கப்பட்டது';
  }

  @override
  String get learnHwParentNotYet => 'இன்னும் ஒப்படைக்கவில்லை.';

  @override
  String get learnHwResult => 'முடிவு';

  @override
  String learnHwNoteBy(String name) {
    return '$name அவர்களிடமிருந்து';
  }

  @override
  String get learnHwAttachFailed => 'இணைக்க முடியவில்லை. மீண்டும் முயலவும்.';

  @override
  String get learnHwYourAnswer => 'உங்கள் விடை';

  @override
  String get learnHwAnswerHint =>
      'விடையை எழுதுங்கள், அல்லது நோட்டுப் புத்தகத்தின் படங்களைச் சேருங்கள்';

  @override
  String get learnHwTakePhoto => 'படம் எடு';

  @override
  String get learnHwFromGallery => 'கேலரி';

  @override
  String get learnHwAttachFile => 'கோப்பை இணை';

  @override
  String get learnHwDraftHint =>
      'நீங்கள் எழுதும்போதே விடை இந்த போனில் சேமிக்கப்படும்.';

  @override
  String learnHwDraftSaved(String time) {
    return 'வரைவு இந்த போனில் $time-க்குச் சேமிக்கப்பட்டது';
  }

  @override
  String get learnHwLateNotice =>
      'இதன் கடைசித் தேதி முடிந்துவிட்டது. தாமதமாக ஒப்படைத்ததை ஆசிரியர் பார்ப்பார்.';

  @override
  String get learnHwHandIn => 'ஒப்படை';

  @override
  String get learnHwRemove => 'நீக்கு';

  @override
  String get learnHwTeacherSubtitle => 'கொடு, பெறு, திருத்து';

  @override
  String get learnHwTeacherPreview =>
      'திருத்திப் பார்க்க மாதிரி வகுப்புகளும் ஒப்படைப்புகளும். இங்குள்ள எதுவும் மாணவர்களுக்குச் செல்லாது.';

  @override
  String get learnHwTeacherComingBody =>
      'பள்ளியின் அமைப்பில் வந்ததும் போனில் வீட்டுப்பாடம் கொடுப்பதும் திருத்துவதும் இங்கே தோன்றும்.';

  @override
  String get learnMarkLabel => 'திருத்துதல்';

  @override
  String get learnMarkNone => 'திருத்த எதுவும் காத்திருக்கவில்லை.';

  @override
  String get learnMarkNoneSupport =>
      'புதிய ஒப்படைப்புகள் இங்கே உங்களுக்காகக் காத்திருக்கும்.';

  @override
  String learnMarkWaiting(int count, String title) {
    String _temp0 = intl.Intl.pluralLogic(
      count,
      locale: localeName,
      other: 'திருத்த $count ஒப்படைப்புகள்',
      one: 'திருத்த 1 ஒப்படைப்பு',
    );
    return '$_temp0, அதிகம் $title-இல்.';
  }

  @override
  String learnMarkAcross(int count) {
    String _temp0 = intl.Intl.pluralLogic(
      count,
      locale: localeName,
      other: '$count வீட்டுப்பாடங்களில்',
      one: '1 வீட்டுப்பாடத்தில்',
    );
    return '$_temp0';
  }

  @override
  String get learnMarkStart => 'திருத்தத் தொடங்கு';

  @override
  String learnMarkRing(int marked, int total) {
    return '$total-இல் $marked ஒப்படைப்புகள் திருத்தப்பட்டன';
  }

  @override
  String get learnHwSetNew => 'வீட்டுப்பாடம் கொடு';

  @override
  String get learnMarkSection => 'திருத்த வேண்டியவை';

  @override
  String get learnHwAllSet => 'நீங்கள் கொடுத்தவை அனைத்தும்';

  @override
  String get learnHwTeacherEmptyTitle => 'இன்னும் வீட்டுப்பாடம் கொடுக்கவில்லை';

  @override
  String get learnHwTeacherEmptyBody =>
      'உங்கள் பிரிவுகளுக்குக் கொடுக்கும் வீட்டுப்பாடம், யார் ஒப்படைத்தார், யாருக்குத் திருத்தப்பட்டது என்பதுடன் இங்கே தோன்றும்.';

  @override
  String learnSetCounts(int marked, int toMark, int missing) {
    return '$marked திருத்தியவை · $toMark திருத்த வேண்டியவை · $missing வரவில்லை';
  }

  @override
  String learnMarkCount(int count) {
    return '$count திருத்து';
  }

  @override
  String get learnMarkTitle => 'திருத்துதல்';

  @override
  String learnMarkPosition(int index, int total) {
    return '$total-இல் $index';
  }

  @override
  String get learnMarkErrorTitle => 'ஒப்படைப்புகளை ஏற்ற முடியவில்லை';

  @override
  String get learnMarkEmptyTitle => 'இன்னும் எதுவும் ஒப்படைக்கப்படவில்லை';

  @override
  String get learnMarkEmptyBody =>
      'மாணவர்கள் அனுப்பும் வரிசையில் ஒப்படைப்புகள் இங்கே வரும்.';

  @override
  String get learnMarkSayWhy =>
      'திருப்பி அனுப்பும் முன் எதைச் சரிசெய்ய வேண்டும் என்று எழுதவும்.';

  @override
  String get learnMarkPhraseWell => 'நன்றாகச் செய்தாய்.';

  @override
  String get learnMarkPhraseWorking => 'செய்முறையைக் காட்டு.';

  @override
  String get learnMarkPhraseNeat => 'நேர்த்தியாகவும் தெளிவாகவும் உள்ளது.';

  @override
  String get learnMarkPhraseCheck => 'உன் விடையை மீண்டும் சரிபார்.';

  @override
  String get learnMarkPhraseSeeMe => 'வகுப்பில் என்னைப் பார்.';

  @override
  String get learnMarkLate => 'தாமதம்';

  @override
  String get learnMarkCheckedOnly => 'சரிபார்க்கப்பட்டது, மதிப்பெண் இல்லை';

  @override
  String get learnMarkGive => 'மதிப்பெண்கள்';

  @override
  String get learnMarkFeedbackHint => 'மாணவருக்கு ஒரு குறிப்பு (விருப்பம்)';

  @override
  String get learnMarkUpdate => 'புதுப்பி';

  @override
  String get learnMarkSaveNext => 'சேமித்து அடுத்தது';

  @override
  String get learnMarkSendBack => 'மீண்டும் செய்யத் திருப்பி அனுப்பு';

  @override
  String get learnMarkLess => 'ஒன்று குறை';

  @override
  String get learnMarkMore => 'ஒன்று கூட்டு';

  @override
  String get learnMarkAllDoneTitle => 'எல்லாம் திருத்தப்பட்டன';

  @override
  String get learnMarkSomeLeftTitle => 'சில இன்னும் திருத்த வேண்டும்';

  @override
  String get learnMarkBack => 'வீட்டுப்பாடத்துக்குத் திரும்பு';

  @override
  String learnSetDone(String sections) {
    return '$sections-க்குக் கொடுக்கப்பட்டது. அனுப்பியதும் மாணவர்கள் பார்ப்பார்கள்.';
  }

  @override
  String get learnSetOffline =>
      'இணைப்பு இல்லை. இணைப்பு வந்ததும் கொடுக்கப்படும்.';

  @override
  String get learnSetTitle => 'என்ன செய்ய வேண்டும்';

  @override
  String get learnSetTitleHint => 'பயிற்சி 4.2, கேள்விகள் 1 முதல் 8';

  @override
  String get learnSetRequired => 'தேவை';

  @override
  String get learnSetSubject => 'பாடம்';

  @override
  String get learnSetFor => 'யாருக்கு';

  @override
  String get learnSetNoSections =>
      'இந்த போனில் இன்னும் பிரிவுகள் இல்லை. அடுத்த ஒத்திசைவில் வரும்.';

  @override
  String get learnSetPickSection => 'குறைந்தது ஒரு பிரிவைத் தேர்ந்தெடுக்கவும்.';

  @override
  String get learnSetDue => 'கடைசி நாள்';

  @override
  String get learnSetMarks => 'மொத்த மதிப்பெண்';

  @override
  String get learnSetNoMarks => 'மதிப்பெண் இல்லை';

  @override
  String get learnSetHandIn => 'மாணவர்கள் ஒப்படைப்பது';

  @override
  String get learnSetFormatText => 'தட்டச்சு விடை';

  @override
  String get learnSetFormatPhoto => 'படங்கள்';

  @override
  String get learnSetFormatFile => 'கோப்புகள்';

  @override
  String get learnSetInstructions => 'வழிமுறைகள்';

  @override
  String get learnSetInstructionsHint => 'நல்ல விடை எப்படி இருக்கும்';

  @override
  String get learnPracticeSubtitle => 'தினமும் சில நிமிடங்கள்';

  @override
  String get learnPracticeErrorTitle => 'பயிற்சியை ஏற்ற முடியவில்லை';

  @override
  String get learnPracticePreview =>
      'இந்தத் திரையை முயல மாதிரிப் பயிற்சிகள். உங்கள் தொடரும் மதிப்பெண்களும் இந்த போனில் மட்டும் இருக்கும்.';

  @override
  String get learnPracticeComingTitle => 'பயிற்சி செயலிக்கு வருகிறது';

  @override
  String get learnPracticeComingBody =>
      'பள்ளியின் அமைப்பில் வந்ததும் ஆசிரியர்களின் பயிற்சிகள் இங்கே தோன்றும்.';

  @override
  String get learnPracticeSuggested => 'உங்களுக்குப் பரிந்துரை';

  @override
  String get learnPracticeFromTeachers => 'உங்கள் ஆசிரியர்களிடமிருந்து';

  @override
  String get learnPracticeEmptyTitle => 'இன்னும் பயிற்சிகள் இல்லை';

  @override
  String get learnPracticeEmptyBody =>
      'ஆசிரியர்கள் பயிற்சி பகிர்ந்ததும் இங்கே தோன்றும். தினமும் சில நிமிடங்கள் ஒரு தொடரை உருவாக்கும்.';

  @override
  String get learnPracticeBadges => 'பதக்கங்கள்';

  @override
  String get learnPracticeStreakLabel => 'உங்கள் பயிற்சித் தொடர்';

  @override
  String get learnPracticeStreakStart =>
      'தொடரைத் தொடங்க இன்று பயிற்சி செய்யுங்கள்.';

  @override
  String learnPracticeStreakKept(int days) {
    String _temp0 = intl.Intl.pluralLogic(
      days,
      locale: localeName,
      other: 'தொடர்ந்து $days நாட்கள். இன்றும் தக்கவைத்தீர்கள்!',
      one: 'நாள் 1 முடிந்தது. நாளை வாருங்கள்!',
    );
    return '$_temp0';
  }

  @override
  String learnPracticeStreakKeep(int days) {
    String _temp0 = intl.Intl.pluralLogic(
      days,
      locale: localeName,
      other: 'உங்கள் $days நாள் தொடரைத் தக்கவைக்க இன்று பயிற்சி செய்யுங்கள்.',
      one: '2 நாட்களாக்க இன்று பயிற்சி செய்யுங்கள்.',
    );
    return '$_temp0';
  }

  @override
  String learnPracticeNow(int minutes) {
    return 'இப்போது பயிற்சி · $minutes நிமி';
  }

  @override
  String learnPracticeDayDone(String day) {
    return '$day: பயிற்சி செய்தது';
  }

  @override
  String learnPracticeDayNot(String day) {
    return '$day: பயிற்சி இல்லை';
  }

  @override
  String get learnPracticeWeekLabel => 'பயிற்சி · இந்த வாரம்';

  @override
  String get learnPracticeWeekNone =>
      'இந்த வாரம் இன்னும் சரியான விடைகள் இல்லை.';

  @override
  String learnPracticeWeekRight(int count) {
    String _temp0 = intl.Intl.pluralLogic(
      count,
      locale: localeName,
      other: 'இந்த வாரம் $count சரியான விடைகள்.',
      one: 'இந்த வாரம் 1 சரியான விடை.',
    );
    return '$_temp0';
  }

  @override
  String get learnPracticeWeekHint =>
      'தினமும் ஒரு சிறு பயிற்சி விரைவில் கூடும்.';

  @override
  String learnPracticeWeekVs(int count) {
    return 'கடந்த வாரம்: $count';
  }

  @override
  String learnPracticeSize(int count, int minutes) {
    String _temp0 = intl.Intl.pluralLogic(
      count,
      locale: localeName,
      other: '$count கேள்விகள்',
      one: '1 கேள்வி',
    );
    return '$_temp0 · சுமார் $minutes நிமி';
  }

  @override
  String get learnPracticeNew => 'புதியது';

  @override
  String learnPracticeBest(int percent) {
    return 'சிறந்த மதிப்பெண் $percent சதவீதம்';
  }

  @override
  String get learnPracticeStart => 'தொடங்கு';

  @override
  String get learnPracticeAgain => 'மீண்டும் முயல்க';

  @override
  String get learnBadgeFirst => 'முதல் பயிற்சி';

  @override
  String get learnBadgeStreak3 => 'தொடர்ந்து 3 நாட்கள்';

  @override
  String get learnBadgePerfect => 'முழு மதிப்பெண்';

  @override
  String get learnBadgeStreak7 => 'தொடர்ந்து 7 நாட்கள்';

  @override
  String get learnPracticeRight => 'சரி!';

  @override
  String learnPracticeWrong(String answer) {
    return 'சரியில்லை. விடை $answer.';
  }

  @override
  String get learnPracticePerfect => 'முழு மதிப்பெண்!';

  @override
  String get learnPracticeGreat => 'அருமை!';

  @override
  String learnPracticeCelebrate(int correct, int total, int streak) {
    String _temp0 = intl.Intl.pluralLogic(
      streak,
      locale: localeName,
      other: 'தொடர்ந்து $streak நாட்கள்.',
      one: 'உங்கள் தொடரின் நாள் 1.',
      zero: 'தொடருங்கள்!',
    );
    return '$total-இல் $correct சரி. $_temp0';
  }

  @override
  String learnPracticeStreakGrew(int days) {
    return 'தொடர்ந்து $days நாட்கள்!';
  }

  @override
  String learnPracticeQuestionOf(int index, int total) {
    return 'கேள்வி $index / $total';
  }

  @override
  String get learnPracticeGoneTitle => 'இந்தப் பயிற்சி இப்போது இல்லை';

  @override
  String get learnPracticeGoneBody =>
      'இப்போது என்ன உள்ளது என்று பார்க்கப் பயிற்சிக்குத் திரும்பவும்.';

  @override
  String get learnPracticeSeeScore => 'என் மதிப்பெண்ணைப் பார்';

  @override
  String get learnPracticeNext => 'அடுத்த கேள்வி';

  @override
  String get learnPracticeKept =>
      'விடை சேமிக்கப்பட்டது. முடித்ததும் எது சரி என்று பார்ப்பீர்கள்.';

  @override
  String get learnPracticeQueuedTitle => 'இந்த போனில் சேமிக்கப்பட்டது';

  @override
  String get learnPracticeQueuedBody =>
      'இப்போது சிக்னல் இல்லை. இணைப்பு வந்ததும் உங்கள் விடைகள் அனுப்பப்பட்டுத் திருத்தப்படும், மதிப்பெண் இங்கே தெரியும்.';

  @override
  String get learnPracticeRightAnswer => 'சரியான விடை';

  @override
  String get learnPracticeYourAnswer => 'உங்கள் விடை';

  @override
  String learnPracticeScore(int correct, int total) {
    return '$total-இல் $correct சரி';
  }

  @override
  String get learnPracticeFirstGo => 'இந்தப் பயிற்சியில் உங்கள் முதல் முயற்சி.';

  @override
  String learnPracticeNewBest(int percent) {
    return 'புதிய சாதனை! முன்பு $percent% இருந்தது.';
  }

  @override
  String learnPracticeBestWas(int percent) {
    return 'உங்கள் சிறந்தது $percent%.';
  }

  @override
  String get learnPracticeLookAgain => 'மீண்டும் பார்க்கலாம்';

  @override
  String learnPracticeAnswerIs(String answer) {
    return 'விடை: $answer';
  }

  @override
  String get learnLibTitle => 'நூலகம்';

  @override
  String get learnLibAll => 'அனைத்தும்';

  @override
  String get learnLibVideos => 'வீடியோக்கள்';

  @override
  String get learnLibNotes => 'குறிப்புகள்';

  @override
  String get learnLibQuestions => 'வினா வங்கிகள்';

  @override
  String get learnLibSearchHint => 'நூலகத்தில் தேடு';

  @override
  String get learnLibErrorTitle => 'நூலகத்தை ஏற்ற முடியவில்லை';

  @override
  String get learnLibOfflineBody =>
      'இணைப்பு திரும்பியதும் நூலகம் இங்கே தெரியும். சேமித்த குறிப்புகளைச் சிக்னல் இல்லாமலும் படிக்கலாம்.';

  @override
  String get learnLibOfflineSaved =>
      'இணைப்பு இல்லை. இந்த போனில் சேமித்தவை மேலே உள்ளன, படிக்கத் தயார்.';

  @override
  String get learnLibNoMatchTitle => 'பொருந்துவது எதுவும் இல்லை';

  @override
  String get learnLibNoMatchBody =>
      'வேறு சொற்களை அல்லது குறைவான வடிகட்டிகளை முயலவும்.';

  @override
  String get learnLibEmptyTitle => 'நூலகம் காலியாக உள்ளது';

  @override
  String get learnLibEmptyBody =>
      'பள்ளி அங்கீகரித்ததும் ஆசிரியர்களின் வீடியோக்களும் குறிப்புகளும் இங்கே தோன்றும்.';

  @override
  String learnLibSaved(int count) {
    return 'இந்த போனில் சேமித்தவை · $count';
  }

  @override
  String learnLibSavedMeta(String size) {
    return 'இணைப்பின்றிப் படிக்கலாம் · $size';
  }

  @override
  String get learnLibPending => 'பரிசீலனைக்குக் காத்திருக்கிறது';

  @override
  String get learnLibRejected => 'நிராகரிக்கப்பட்டது';

  @override
  String get learnLibSavedLabel => 'இந்த போனில் சேமிக்கப்பட்டது';

  @override
  String get learnLibAi => 'AI குறிப்புகள்';

  @override
  String get learnLibKindVideo => 'வீடியோ';

  @override
  String get learnLibKindNotes => 'குறிப்புகள்';

  @override
  String get learnLibKindQuestions => 'வினா வங்கி';

  @override
  String get learnLibKindPack => 'தொகுப்பு';

  @override
  String get learnLibKindCheckpoint => 'சோதனைப் புள்ளி';

  @override
  String get learnLibItemErrorTitle => 'இதைத் திறக்க முடியவில்லை';

  @override
  String get learnLibSaveOffline =>
      'இணைப்பு இல்லை. சேமிக்க ஒருமுறை இணைப்பு தேவை.';

  @override
  String get learnLibPremium =>
      'இது கட்டணப் பாடநெறியின் ஒரு பகுதி. பாடநெறியில் சேர்ந்தால் திறக்கும்.';

  @override
  String get learnLibSaveFailed =>
      'சேமிக்க முடியவில்லை. சிறிது நேரத்தில் மீண்டும் முயலவும்.';

  @override
  String get learnLibPremiumPill => 'பாடநெறி';

  @override
  String learnLibBy(String name) {
    return '$name வழங்குவது';
  }

  @override
  String learnLibApprovedBy(String name) {
    return 'AI உருவாக்கியது, $name சரிபார்த்து அங்கீகரித்தார்';
  }

  @override
  String get learnLibPendingBody =>
      'பள்ளியின் மதிப்பாய்வுக்குக் காத்திருக்கிறது. மாணவர்களும் பெற்றோரும் இதை இன்னும் பார்க்க முடியாது.';

  @override
  String get learnLibRejectedTitle => 'மதிப்பாய்வில் நிராகரிக்கப்பட்டது';

  @override
  String get learnLibProgressLabel => 'இந்தத் தொலைபேசியில்';

  @override
  String get learnLibProgressDone => 'முழுவதும் பார்த்தாயிற்று.';

  @override
  String learnLibProgressAt(String time) {
    return '$time வரை பார்த்தது.';
  }

  @override
  String get learnLibNoMedia =>
      'கோப்பு இன்னும் பதிவேற்றப்படவில்லை, அதனால் திறக்க எதுவும் இல்லை.';

  @override
  String get learnLibWatch => 'பார்';

  @override
  String get learnLibResume => 'தொடர்ந்து பார்';

  @override
  String get learnLibRead => 'படி';

  @override
  String get learnLibSaveAndRead => 'சேமித்துப் படி';

  @override
  String get learnLibRemove => 'இந்தத் தொலைபேசியிலிருந்து நீக்கு';

  @override
  String get learnLibSaveHint =>
      'சேமித்த குறிப்புகள் சிக்னல் இல்லாமலும் திறக்கும், நீங்கள் நீக்கும் வரை அல்லது வெளியேறும் வரை.';

  @override
  String get learnLibSearchInside => 'இந்தப் பாடத்துக்குள் தேடு';

  @override
  String get learnLibSearchInsideHint => 'ஆசிரியர் சொன்ன ஒரு சொல்';

  @override
  String get learnLibSearchNone =>
      'இந்தப் பாடத்தில் பொருந்துவது எதுவும் இல்லை.';

  @override
  String get learnLibReaderTitle => 'வாசிப்பான்';

  @override
  String learnLibReaderPages(int count) {
    String _temp0 = intl.Intl.pluralLogic(
      count,
      locale: localeName,
      other: '$count பக்கங்கள்',
      one: '1 பக்கம்',
    );
    return '$_temp0 · இந்தத் தொலைபேசியில் சேமிக்கப்பட்டது';
  }

  @override
  String learnLibReaderPage(int page, int total) {
    return 'பக்கம் $page / $total';
  }

  @override
  String get learnLibNotSavedTitle => 'இந்தத் தொலைபேசியில் சேமிக்கப்படவில்லை';

  @override
  String get learnLibNotSavedBody =>
      'நூலகத்திலிருந்து திறந்து, இங்கே படிக்கச் சேமிக்கவும்.';

  @override
  String get learnLibCannotShowTitle =>
      'இந்தத் தொலைபேசியில் இதைக் காட்ட முடியாது';

  @override
  String get learnLibCannotShowBody =>
      'இது சேமிக்கப்பட்டுள்ளது, ஆனால் இந்த வகைக் கோப்பைச் செயலி இன்னும் திறக்காது.';

  @override
  String get learnLibReaderError => 'பக்கங்களைத் திறக்க முடியவில்லை';

  @override
  String get learnAgoNow => 'இப்போது';

  @override
  String learnAgoMinutes(int count) {
    return '$count நிமி';
  }

  @override
  String learnAgoHours(int count) {
    return '$count மணி';
  }

  @override
  String learnAgoDays(int count) {
    return '$count நாள்';
  }

  @override
  String get learnDoubtAsk => 'சந்தேகம் கேள்';

  @override
  String get learnDoubtAskSubtitle =>
      'உங்கள் ஆசிரியர் வகுப்புச் சேனலில் பதில் தருவார். வகுப்புத் தோழர்களும் பார்க்கலாம்.';

  @override
  String get learnDoubtErrorTitle => 'சந்தேகங்களை ஏற்ற முடியவில்லை';

  @override
  String learnDoubtOpen(int count) {
    return 'திறந்தவை · $count';
  }

  @override
  String learnDoubtAnswered(int count) {
    return 'பதில் கிடைத்தவை · $count';
  }

  @override
  String learnDoubtWaiting(int count) {
    return 'காத்திருக்கும் குழுக்கள் · $count';
  }

  @override
  String get learnDoubtNoneOpenTitle => 'திறந்த சந்தேகங்கள் இல்லை';

  @override
  String get learnDoubtNoneOpenBody =>
      'எங்காவது சிக்கிக்கொண்டீர்களா? கேளுங்கள் - உங்கள் ஆசிரியர் இங்கே பதில் தருவார்.';

  @override
  String get learnDoubtNoneOpenStaff =>
      'உங்கள் சேனல்களில் உள்ள எல்லா சந்தேகங்களுக்கும் பதில் உள்ளது.';

  @override
  String get learnDoubtNoneAnsweredTitle => 'இன்னும் எதற்கும் பதில் இல்லை';

  @override
  String get learnDoubtNoneAnsweredBody =>
      'ஆசிரியர் பதிலளித்ததும் சந்தேகங்கள் இங்கே வரும்.';

  @override
  String get learnDoubtYours => 'நீங்கள் கேட்டது';

  @override
  String get learnDoubtAnsweredPill => 'பதில் உண்டு';

  @override
  String get learnDoubtOpenPill => 'திறந்தது';

  @override
  String learnGroupTakenOn(String name) {
    return 'இப்போது நீங்கள் $name குழுவை நெறிப்படுத்துகிறீர்கள்.';
  }

  @override
  String get learnNeedsConnection =>
      'இதற்கு இணைப்பு தேவை. இணைப்பு திரும்பியதும் மீண்டும் முயலவும்.';

  @override
  String get learnGroupTakeOnFailed =>
      'ஏற்க முடியவில்லை. ஏற்கெனவே யாராவது ஏற்றிருக்கலாம்.';

  @override
  String get learnGroupNoneWaitingTitle => 'காத்திருக்கும் குழுக்கள் இல்லை';

  @override
  String get learnGroupNoneWaitingBody =>
      'மாணவர்கள் படிப்புக் குழு கேட்டால், அது ஆசிரியருக்காக இங்கே காத்திருக்கும்.';

  @override
  String get learnGroupTakeOnHint =>
      'ஏற்றால் நீங்கள் இதன் நெறியாளர் ஆவீர்கள். அதன் பிறகு செய்திகள் தொடங்கும்.';

  @override
  String get learnGroupTakeOn => 'ஏற்றுக்கொள்';

  @override
  String get learnDoubtAsked =>
      'கேட்கப்பட்டது. ஆசிரியர் பதில் தரும் வரை இது உங்கள் சந்தேகங்களில் தெரியும்.';

  @override
  String get learnDoubtNowhereTitle => 'இன்னும் வகுப்புச் சேனல் இல்லை';

  @override
  String get learnDoubtNowhereBody =>
      'சந்தேகங்கள் உங்கள் வகுப்புச் சேனலில் கேட்கப்படுகின்றன. பள்ளி உங்களை அதில் சேர்க்கும்.';

  @override
  String get learnDoubtHint =>
      'எதில் சிக்கியுள்ளீர்கள்? எந்தக் கேள்வி அல்லது பக்கம் என்று சொல்லுங்கள்.';

  @override
  String get learnDoubtSend => 'கேள்';

  @override
  String get learnDoubtTitle => 'சந்தேகம்';

  @override
  String get learnDoubtGoneTitle => 'இந்தச் சந்தேகம் இப்போது இங்கே இல்லை';

  @override
  String get learnDoubtGoneBody =>
      'இது திரும்பப் பெறப்பட்டிருக்கலாம். மற்றவற்றைப் பார்க்கப் பின்செல்லவும்.';

  @override
  String learnGroupModeratedBy(String name) {
    return 'நெறியாளர்: $name. ஆசிரியர்களும் பள்ளி அலுவலகமும் இதைப் படிக்கலாம்.';
  }

  @override
  String get learnDoubtNoAnswerYet =>
      'இன்னும் பதில் இல்லை. உங்கள் ஆசிரியருக்குத் தெரிவிக்கப்பட்டுள்ளது.';

  @override
  String get learnGroupReadOnlyTitle => 'இதை நீங்கள் படிக்கலாம்';

  @override
  String get learnGroupReadOnlyBody =>
      'இந்தக் குழுவின் உறுப்பினர்கள் மட்டுமே இங்கே எழுதுவார்கள்.';

  @override
  String get learnGroupArchivedTitle => 'இந்தக் குழு முடிந்துவிட்டது';

  @override
  String get learnGroupArchivedBody =>
      'இதன் செய்திகள் படிக்க இங்கேயே இருக்கும்.';

  @override
  String get learnGroupMessageActions => 'செய்தி';

  @override
  String get learnGroupReply => 'பதில்';

  @override
  String get learnGroupWithdraw => 'இந்தச் செய்தியைத் திரும்பப் பெறு';

  @override
  String get learnGroupWithdrawHint =>
      'நெறியாளராக. அதன் இடம் இருக்கும், சொற்கள் நீங்கும்.';

  @override
  String get learnGroupWithdrawWhy =>
      'காரணம் சொல்லுங்கள். இது பதிவுடன் வைக்கப்படும்.';

  @override
  String get learnGroupWithdrawReasonHint =>
      'எ.கா.: தொலைபேசி எண்ணைப் பகிர்ந்தார்';

  @override
  String get learnGroupWithdrawn => 'செய்தி திரும்பப் பெறப்பட்டது.';

  @override
  String get learnGroupWithdrawFailed =>
      'திரும்பப் பெற முடியவில்லை. மீண்டும் முயலவும்.';

  @override
  String get learnGroupTitle => 'படிப்புக் குழு';

  @override
  String get learnGroupErrorTitle => 'குழுக்களை ஏற்ற முடியவில்லை';

  @override
  String get learnGroupEmptyTitle => 'இன்னும் செய்திகள் இல்லை';

  @override
  String get learnGroupEmptyBody =>
      'வணக்கம் சொல்லுங்கள், அல்லது நீங்கள் செய்வதைப் பகிருங்கள்.';

  @override
  String get learnGroupSendFailed => 'ஒரு செய்தி அனுப்பப்படவில்லை.';

  @override
  String get learnGroupRequest => 'படிப்புக் குழு கேள்';

  @override
  String get learnGroupNoneTitle => 'இன்னும் குழுக்கள் இல்லை';

  @override
  String get learnGroupNoneBody =>
      'படிப்புக் குழுக்களை ஓர் ஆசிரியர் நெறிப்படுத்துவார். பள்ளியிடம் ஒன்றைக் கேளுங்கள்.';

  @override
  String get learnGroupNoneStaff =>
      'நீங்கள் உள்ள குழுக்களும் வகுப்புச் சேனல்களும் இங்கே தோன்றும்.';

  @override
  String get learnGroupClassChannel => 'வகுப்புச் சேனல்';

  @override
  String get learnGroupStudyGroup => 'படிப்புக் குழு';

  @override
  String get learnGroupWaitingSection => 'ஆசிரியருக்காகக் காத்திருக்கிறது';

  @override
  String get learnGroupRequestSubtitle =>
      'ஓர் ஆசிரியர் இதை ஏற்று நெறிப்படுத்துவார். அதுவரை இது காலியாக இருக்கும்.';

  @override
  String get learnGroupRequested => 'கேட்கப்பட்டது. ஓர் ஆசிரியர் இதை ஏற்பார்.';

  @override
  String get learnGroupRequestFailed => 'கேட்க முடியவில்லை. மீண்டும் முயலவும்.';

  @override
  String get learnGroupNoCampus =>
      'படிப்புக் குழு உங்கள் வளாகத்தைச் சேர்ந்தது, இந்தக் கணக்கு அங்கே இன்னும் எந்த வகுப்புச் சேனலிலும் இல்லை.';

  @override
  String get learnGroupName => 'பெயர்';

  @override
  String get learnGroupNameHint => 'பொதுத் தேர்வுப் பயிற்சி · வகுப்பு 10';

  @override
  String get learnGroupTopic => 'எதற்காக';

  @override
  String get learnGroupTopicHint =>
      'பொதுத் தேர்வுக்கு முன் வார இறுதிப் பயிற்சி';

  @override
  String get learnGroupRequestNote =>
      'ஒவ்வொரு படிப்புக் குழுவையும் ஓர் ஆசிரியர் நெறிப்படுத்துவார், அவர் எல்லாச் செய்திகளையும் படிக்கலாம்.';

  @override
  String get learnGroupRequestSend => 'கோரிக்கையை அனுப்பு';

  @override
  String get learnCoursesErrorTitle => 'பாடநெறிகளை ஏற்ற முடியவில்லை';

  @override
  String get learnCoursesNoneSelf =>
      'நீங்கள் இன்னும் எந்தப் பாடநெறியிலும் இல்லை';

  @override
  String learnCoursesNone(String name) {
    return '$name இன்னும் எந்தப் பாடநெறியிலும் இல்லை';
  }

  @override
  String get learnCoursesNoneBody =>
      'பள்ளி வகுப்பைச் சேர்க்கும் பாடநெறிகளும், நீங்கள் வாங்குபவையும் அவற்றின் முன்னேற்றத்துடன் இங்கே தோன்றும்.';

  @override
  String get learnCourseTitle => 'பாடநெறி';

  @override
  String get learnLessonByLesson => 'பாடம் பாடமாக';

  @override
  String get learnCourseSoFar => 'இதுவரை';

  @override
  String get learnCourseAllDone => 'தேவையான எல்லாப் பாடங்களும் முடிந்தன.';

  @override
  String learnCourseDone(int done, int total) {
    return 'தேவையான $total பாடங்களில் $done முடிந்தன.';
  }

  @override
  String learnCourseNext(String title) {
    return 'அடுத்தது: $title';
  }

  @override
  String get learnCourseCountsNote =>
      'வேறு பாடநெறியில் முடித்த பாடமும் இங்கே கணக்கில் வரும்.';

  @override
  String get learnStepDone => 'முடிந்தது';

  @override
  String learnStepScored(int percent) {
    return 'முடிந்தது · $percent%';
  }

  @override
  String learnStepStarted(int minutes) {
    return 'தொடங்கியது · $minutes நிமி பார்த்தது';
  }

  @override
  String get learnStepNotStarted => 'தொடங்கவில்லை';

  @override
  String get learnParentSubtitle => 'வீட்டுப்பாடம், மதிப்பெண்கள், பாடநெறிகள்';

  @override
  String get learnParentPreview =>
      'பள்ளியின் அமைப்பு வீட்டுப்பாடத்தை இன்னும் வழங்காததால் இங்குள்ள வீட்டுப்பாடம் மாதிரித் தரவு. பாடநெறிகள் உண்மையானவை.';

  @override
  String learnParentHwComing(String name) {
    return 'பள்ளியின் அமைப்பு வழங்கியதும் $name அவர்களின் வீட்டுப்பாடம் இங்கே தெரியும்.';
  }

  @override
  String learnParentHomework(String name) {
    return '$name அவர்களின் வீட்டுப்பாடம்';
  }

  @override
  String learnParentCourses(String name) {
    return '$name அவர்களின் பாடநெறிகள்';
  }

  @override
  String learnParentAllDone(String name) {
    return '$name அவர்களுக்கு நிலுவை எதுவும் இல்லை. எல்லாம் முடிந்தது.';
  }

  @override
  String learnParentOverdue(String name, int count) {
    String _temp0 = intl.Intl.pluralLogic(
      count,
      locale: localeName,
      other: '$name அவர்களின் $count வீட்டுப்பாடங்கள் தாமதமாகியுள்ளன.',
      one: '$name அவர்களின் 1 வீட்டுப்பாடம் தாமதமாகியுள்ளது.',
    );
    return '$_temp0';
  }

  @override
  String learnParentDue(String name, int count) {
    String _temp0 = intl.Intl.pluralLogic(
      count,
      locale: localeName,
      other:
          '$name அவர்களுக்கு இந்த வாரம் $count வீட்டுப்பாடங்கள் நிலுவையில் உள்ளன.',
      one: '$name அவர்களுக்கு இந்த வாரம் 1 வீட்டுப்பாடம் நிலுவையில் உள்ளது.',
      zero: '$name அவர்களுக்கு இந்த வாரம் நிலுவை எதுவும் இல்லை.',
    );
    return '$_temp0';
  }

  @override
  String learnParentNext(String subject, String when) {
    return 'அடுத்தது: $subject, $when';
  }

  @override
  String get learnParentScoresLabel => 'வீட்டுப்பாட மதிப்பெண்கள்';

  @override
  String learnParentAverage(String name, int percent) {
    return 'திருத்தப்பட்ட வீட்டுப்பாடங்களில் $name அவர்களின் சராசரி $percent%.';
  }

  @override
  String learnParentAcross(int count) {
    String _temp0 = intl.Intl.pluralLogic(
      count,
      locale: localeName,
      other: 'திருத்தப்பட்ட $count வேலைகளில்',
      one: 'திருத்தப்பட்ட 1 வேலையில்',
    );
    return '$_temp0';
  }

  @override
  String get learnParentCoursesLabel => 'பாடநெறிகள்';

  @override
  String learnParentLessons(String name, int done, int total) {
    return 'தேவையான $total பாடங்களில் $done பாடங்களை $name முடித்துள்ளார்.';
  }

  @override
  String learnParentCourseCounts(int active, int finished) {
    return '$active நடப்பில் · $finished முடிந்தவை';
  }

  @override
  String get learnCoursesTab => 'பாடநெறிகள்';

  @override
  String get learnDoubtsTab => 'சந்தேகங்கள்';

  @override
  String get learnGroupsTab => 'குழுக்கள்';

  @override
  String get learnStudentSubtitle =>
      'நூலகம், பாடநெறிகள், சந்தேகங்கள், குழுக்கள்';

  @override
  String get learnTeacherLibrarySubtitle =>
      'உள்ளடக்கம், சந்தேகங்கள், படிப்புக் குழுக்கள்';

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
  String get messagesSearchTooltip => 'செய்திகளைத் தேடு';

  @override
  String get messagesNewChat => 'புதிய அரட்டை';

  @override
  String get messagesArchived => 'காப்பக அரட்டைகள்';

  @override
  String get messagesArchivedEmpty => 'காப்பகத்தில் எதுவும் இல்லை';

  @override
  String get messagesEmptyTitle => 'இன்னும் அரட்டைகள் இல்லை';

  @override
  String get messagesEmptyBody =>
      'திடீர் தேர்வு நடக்கும் வகுப்பறை போல அமைதி. புதிய அரட்டையைத் தொடங்குங்கள்.';

  @override
  String get messagesOfflineTitle => 'இணைப்பு இல்லை';

  @override
  String get messagesOfflineBody =>
      'சிக்னல் கிடைத்ததும் அரட்டைகள் தெரியும். நீங்கள் எழுதும் செய்திகள் இந்தத் தொலைபேசியில் சேமிக்கப்பட்டு, இணைப்பு திரும்பியதும் அனுப்பப்படும்.';

  @override
  String get messagesErrorTitle => 'அரட்டைகளை ஏற்ற முடியவில்லை';

  @override
  String get messagesErrorBody =>
      'எதுவும் மாற்றப்படவில்லை. சிறிது நேரத்தில் மீண்டும் முயலவும்.';

  @override
  String get messagesRetry => 'மீண்டும் முயல்க';

  @override
  String get messagesNoPermissionTitle =>
      'இந்தக் கணக்குக்குச் செய்திகள் இயக்கப்படவில்லை';

  @override
  String get messagesNoPermissionBody =>
      'செய்திகளுக்கான அனுமதியைப் பள்ளி அலுவலகத்திடம் கேளுங்கள்.';

  @override
  String get messagesSavedOffline =>
      'இந்தத் தொலைபேசியில் சேமித்த அரட்டைகள் காட்டப்படுகின்றன. இணைப்பு திரும்பியதும் புதிய செய்திகள் வரும்.';

  @override
  String get messagesNoMessagesYet => 'இன்னும் செய்திகள் இல்லை';

  @override
  String messagesYouPrefix(String text) {
    return 'நீங்கள்: $text';
  }

  @override
  String get messagesPin => 'அரட்டையைப் பின் செய்';

  @override
  String get messagesUnpin => 'பின்னை அகற்று';

  @override
  String get messagesMute => 'ஒலியடக்கு';

  @override
  String get messagesUnmute => 'ஒலியடக்கத்தை நீக்கு';

  @override
  String get messagesMute8h => '8 மணிநேரம் ஒலியடக்கு';

  @override
  String get messagesMute1w => '1 வாரம் ஒலியடக்கு';

  @override
  String get messagesMuteAlways => 'எப்போதும் ஒலியடக்கு';

  @override
  String get messagesArchive => 'காப்பகப்படுத்து';

  @override
  String get messagesUnarchive => 'அரட்டைகளுக்குத் திருப்பு';

  @override
  String get messagesObserverNotice =>
      'இந்த அரட்டையை நீங்கள் படிக்கலாம், எழுத முடியாது. உரையாடலில் உள்ளவர்கள் மட்டுமே எழுதலாம்.';

  @override
  String get messagesEndedNotice =>
      'இந்த அரட்டையில் உங்கள் பங்கேற்பு முடிந்தது. முன்பு வந்தவற்றை இன்னும் படிக்கலாம்.';

  @override
  String get messagesPendingNotice =>
      'இந்த அரட்டையை ஓர் ஆசிரியர் ஏற்கக் காத்திருக்கிறது. இப்போது எதையும் அனுப்ப முடியாது.';

  @override
  String get messagesClosedNotice =>
      'இந்த அரட்டை முடிந்தது. இதை இன்னும் படிக்கலாம்.';

  @override
  String get messagesHeld => 'காலை 7 மணிக்குச் சேர்க்கப்படும்';

  @override
  String get messagesThreadEmptyTitle => 'வணக்கம் சொல்லுங்கள்';

  @override
  String get messagesThreadEmptyBody =>
      'இங்கே நீங்கள் எழுதுவதை ஆசிரியர்களும் பள்ளி அலுவலகமும் படிக்கலாம்.';

  @override
  String get messagesThreadGoneTitle => 'இந்த அரட்டை கிடைக்கவில்லை';

  @override
  String get messagesThreadGoneBody =>
      'இது நீக்கப்பட்டிருக்கலாம், அல்லது நீங்கள் இதில் இல்லாமல் இருக்கலாம்.';

  @override
  String get messagesPinnedBar => 'பின் செய்த செய்தி';

  @override
  String get messagesPinnedMessages => 'பின் செய்த செய்திகள்';

  @override
  String get messagesReply => 'பதில்';

  @override
  String get messagesCopy => 'நகலெடு';

  @override
  String get messagesCopied => 'நகலெடுக்கப்பட்டது';

  @override
  String get messagesEdit => 'திருத்து';

  @override
  String get messagesEditing => 'செய்தியைத் திருத்துகிறீர்கள்';

  @override
  String get messagesEditTooLate =>
      '15 நிமிடங்கள் வரை மட்டுமே திருத்தலாம். பதிலாகத் திருத்தத்தை அனுப்பவும்.';

  @override
  String get messagesReport => 'புகாரளி';

  @override
  String get messagesWithdraw => 'திரும்பப் பெறு';

  @override
  String get messagesPinMessage => 'செய்தியைப் பின் செய்';

  @override
  String get messagesUnpinMessage => 'செய்தியின் பின்னை அகற்று';

  @override
  String get messagesReportTitle => 'இந்தச் செய்தியைப் புகாரளி';

  @override
  String get messagesReportBody =>
      'பள்ளியின் பாதுகாப்புக் குழு இதைப் பார்க்கும். யார் புகாரளித்தார் என்று அனுப்பியவருக்குச் சொல்லப்படாது.';

  @override
  String get messagesReportHint => 'என்ன பிரச்சினை? சில சொற்களில்';

  @override
  String get messagesReportSend => 'புகாரை அனுப்பு';

  @override
  String get messagesReported => 'புகாரளிக்கப்பட்டது. நன்றி.';

  @override
  String get messagesWithdrawTitle => 'இந்தச் செய்தியைத் திரும்பப் பெறு';

  @override
  String get messagesWithdrawBody =>
      'அனைவருக்கும் \"இந்தச் செய்தி திரும்பப் பெறப்பட்டது\" எனத் தெரியும். பள்ளி ஒரு பதிவை வைத்திருக்கும்.';

  @override
  String get messagesWithdrawHint => 'ஏன்? சில சொற்களில்';

  @override
  String get messagesWithdrawn => 'செய்தி திரும்பப் பெறப்பட்டது';

  @override
  String get messagesAttachPhoto => 'கேலரியிலிருந்து படம்';

  @override
  String get messagesAttachCamera => 'படம் எடு';

  @override
  String get messagesAttachDocument => 'ஆவணம்';

  @override
  String get messagesNeedsConnection =>
      'கோப்புகளை அனுப்ப இணைப்பு தேவை. சிக்னல் கிடைத்ததும் மீண்டும் முயலவும்.';

  @override
  String get messagesUploading => 'கோப்பை அனுப்புகிறது…';

  @override
  String get messagesTooLarge => 'அந்தக் கோப்பு மிகப் பெரியது.';

  @override
  String get messagesUnsupported =>
      'இந்த வகைக் கோப்பை அரட்டையில் அனுப்ப முடியாது.';

  @override
  String get messagesMicDenied =>
      'குரல் செய்திகளைப் பதிவுசெய்ய மைக்ரோஃபோனை அனுமதிக்கவும்.';

  @override
  String get messagesRecording => 'பதிவாகிறது…';

  @override
  String get messagesRecordCancel => 'பதிவை ரத்துசெய்';

  @override
  String get messagesRecordSend => 'குரல் செய்தியை அனுப்பு';

  @override
  String get messagesTooLong =>
      'அந்தச் செய்தி மிக நீளமானது. தயவுசெய்து சுருக்கவும்.';

  @override
  String get messagesActionFailed =>
      'அது நடக்கவில்லை. எதுவும் மாற்றப்படவில்லை.';

  @override
  String get messagesNotAllowed => 'இதை இங்கே செய்ய முடியாது.';

  @override
  String get messagesGone => 'அந்தச் செய்தி இப்போது கிடைக்கவில்லை.';

  @override
  String get messagesAttachmentPending => 'கோப்பு அனுப்பக் காத்திருக்கிறது';

  @override
  String get messagesMembers => 'உறுப்பினர்கள்';

  @override
  String get messagesNewTitle => 'புதிய அரட்டை';

  @override
  String get messagesNewSearchHint => 'பெயரால் தேடு';

  @override
  String get messagesNewEmptyTitle => 'செய்தி அனுப்ப இன்னும் யாரும் இல்லை';

  @override
  String get messagesNewEmptyBody =>
      'நீங்கள் யாருக்குச் செய்தி அனுப்பலாம் என்பதைப் பள்ளி முடிவு செய்கிறது, பொதுவாக ஆசிரியர்கள். அனைவரின் பாதுகாப்புக்காக மற்றவர்கள் காட்டப்படுவதில்லை.';

  @override
  String get messagesNewNoMatch => 'யாரும் பொருந்தவில்லை';

  @override
  String get messagesNewNoMatchBody =>
      'எழுத்துப்பிழையைச் சரிபார்க்கவும், அல்லது தேடலை அழிக்கவும்.';

  @override
  String get messagesNewOpenFailed => 'அந்த அரட்டையைத் திறக்க முடியவில்லை.';

  @override
  String get messagesNewPickChild => 'எந்தக் குழந்தையைப் பற்றி?';

  @override
  String get messagesNewSafety =>
      'பள்ளி அனுமதிக்கும் நபர்கள் மட்டுமே இங்கே காட்டப்படுவார்கள்.';

  @override
  String messagesRelClassTeacher(String child) {
    return '$child அவர்களின் வகுப்பு ஆசிரியர்';
  }

  @override
  String messagesRelTeacher(String child) {
    return '$child அவர்களின் ஆசிரியர்';
  }

  @override
  String messagesRelGuardian(String child) {
    return '$child அவர்களின் பெற்றோர்';
  }

  @override
  String messagesRelPupil(String child) {
    return 'மாணவர்: $child';
  }

  @override
  String get messagesRelColleague => 'சக பணியாளர்';

  @override
  String get messagesRelYourClassTeacher => 'உங்கள் வகுப்பு ஆசிரியர்';

  @override
  String get messagesRelYourTeacher => 'உங்கள் ஆசிரியர்';

  @override
  String get messagesSearchTitle => 'செய்திகளைத் தேடு';

  @override
  String get messagesSearchHint => 'நீங்கள் படிக்கக்கூடியவற்றில் தேடு';

  @override
  String get messagesSearchMin => 'குறைந்தது 2 எழுத்துகள் உள்ளிடுக';

  @override
  String get messagesSearchNone => 'எதுவும் கிடைக்கவில்லை';

  @override
  String get messagesSearchNoneBody =>
      'நீங்கள் படிக்கக்கூடிய செய்திகளில் மட்டுமே தேடப்படும்.';

  @override
  String messagesTabUnread(int count) {
    String _temp0 = intl.Intl.pluralLogic(
      count,
      locale: localeName,
      other: 'படிக்காத $count அரட்டைகள்',
      one: 'படிக்காத 1 அரட்டை',
    );
    return '$_temp0';
  }

  @override
  String chatWithdrawnReason(String reason) {
    return 'காரணம்: $reason';
  }

  @override
  String get messagesEntryEmpty =>
      'பள்ளி அனுமதிக்கும் நபர்களுடன் அரட்டையடியுங்கள். எப்போது வேண்டுமானாலும் தொடங்கலாம்.';

  @override
  String get messagesEntryAllRead => 'எல்லாம் படித்தாயிற்று';

  @override
  String get accountNotifications => 'அறிவிப்புகள்';

  @override
  String get notifTitle => 'அறிவிப்புகள்';

  @override
  String get notifIntro =>
      'பள்ளி உங்களை எப்படித் தொடர்புகொள்ள வேண்டும் என்று தேர்வு செய்யுங்கள். அறிவிப்பு, ஏதோ காத்திருக்கிறது என்பதை மட்டுமே சொல்லும் - என்ன சொல்லப்பட்டது, மதிப்பெண் அல்லது தொகையை ஒருபோதும் சொல்லாது. அவற்றைச் செயலிக்குள் பார்ப்பீர்கள்.';

  @override
  String get notifQuietTitle => 'அமைதி நேரம்';

  @override
  String get notifQuietBody =>
      'பள்ளி நேரத்துக்கு வெளியே வரும் அறிவிப்புகளை நிறுத்தி வைத்துக் காலையில் தரும். வரவில்லை அறிவிப்புகள், பணம் செலுத்திய ரசீதுகள், குழந்தையின் உள்நுழைவுகள் எப்போதும் உடனே வரும்.';

  @override
  String get notifChannelPush => 'புஷ்';

  @override
  String get notifChannelWhatsapp => 'WhatsApp';

  @override
  String get notifChannelSms => 'SMS';

  @override
  String get notifNeedsPhone =>
      'WhatsApp, SMS மொபைல் எண்ணுக்குச் செல்லும், உங்கள் கணக்கில் எண் இல்லை. உங்கள் எண்ணைச் சேர்க்கப் பள்ளியிடம் கேளுங்கள்.';

  @override
  String get notifNeedsPhoneShort =>
      'WhatsApp, SMS-க்கு உங்கள் கணக்கில் மொபைல் எண் தேவை.';

  @override
  String get notifOfflineCopy =>
      'இணைப்பு இல்லை. இவை கடைசியாகச் சேமித்த தேர்வுகள் - மாற்ற இணையத்துடன் இணைக்கவும்.';

  @override
  String get notifSaveFailed =>
      'அந்த மாற்றத்தைச் சேமிக்க முடியவில்லை, அதனால் பழையபடி வைக்கப்பட்டது.';

  @override
  String get notifNoPermission =>
      'இந்த உள்நுழைவுக்கு அறிவிப்புத் தேர்வுகள் இல்லை.';

  @override
  String get notifEmptyTitle => 'இன்னும் தேர்வு செய்ய எதுவும் இல்லை';

  @override
  String get notifEmptyBody =>
      'பள்ளி உங்களுக்கு ஏதாவது அனுப்பும்போது, அது எப்படி வர வேண்டும் என்று இங்கே தேர்வு செய்வீர்கள்.';

  @override
  String get notifPermissionOffTitle =>
      'இந்தத் தொலைபேசியில் அறிவிப்புகள் அணைக்கப்பட்டுள்ளன';

  @override
  String get notifPermissionOffBody =>
      'செயலி மூடியிருக்கும்போதும் பள்ளியின் தகவல் பெற அவற்றை அனுமதிக்கவும்.';

  @override
  String get notifPermissionBlocked =>
      'தொலைபேசியின் அமைப்புகளில் இந்தச் செயலிக்கு அறிவிப்புகளை இயக்கவும்.';

  @override
  String get notifPermissionAllow => 'அறிவிப்புகளை அனுமதி';

  @override
  String get notifEventChatMessage => 'செய்திகள்';

  @override
  String get notifEventNotice => 'சுற்றறிக்கைகள்';

  @override
  String get notifEventHomework => 'வீட்டுப்பாடம்';

  @override
  String get notifEventFeeDue => 'கட்டண நினைவூட்டல்கள்';

  @override
  String get notifEventPaymentReceipt => 'பணம் செலுத்திய ரசீதுகள்';

  @override
  String get notifEventAbsenceAlert => 'வரவில்லை அறிவிப்புகள்';

  @override
  String get notifEventPupilLogin => 'குழந்தையின் உள்நுழைவுகள்';

  @override
  String get notifEventPreTripFailed => 'தோல்வியுற்ற பேருந்துச் சோதனைகள்';

  @override
  String get pushOpen => 'திற';

  @override
  String get pushAllow => 'அனுமதி';

  @override
  String get pushNotNow => 'இப்போது வேண்டாம்';

  @override
  String get pushExplainerTitle => 'பள்ளியின் தகவல்களைப் பெறவா?';

  @override
  String get pushExplainerBody =>
      'புதிய செய்தி, சுற்றறிக்கை அல்லது வீட்டுப்பாடம் வந்தால், கட்டணம் நிலுவையில் இருந்தால், பணம் வந்தால், அல்லது உங்கள் குழந்தை வரவில்லை எனக் குறிக்கப்பட்டால் அறிவிப்பு அனுப்பலாம்.';

  @override
  String get pushExplainerPrivacy =>
      'அறிவிப்பு, ஏதோ காத்திருக்கிறது என்பதை மட்டுமே சொல்லும். மதிப்பெண்கள், தொகைகள், மற்றவர்கள் எழுதியவை செயலிக்குள்ளேயே இருக்கும். இதை அறிவிப்புகளில் எப்போது வேண்டுமானாலும் மாற்றலாம்.';

  @override
  String get pushBannerChatMessage => 'புதிய செய்தி';

  @override
  String get pushBannerNotice => 'பள்ளியிடமிருந்து புதிய சுற்றறிக்கை';

  @override
  String get pushBannerHomework => 'புதிய வீட்டுப்பாடம்';

  @override
  String get pushBannerFeeDue => 'கட்டணம் விரைவில் செலுத்த வேண்டும்';

  @override
  String get pushBannerPaymentReceipt => 'பணம் பெறப்பட்டது';

  @override
  String get pushBannerAbsenceAlert => 'வரவில்லை அறிவிப்பு';

  @override
  String get pushBannerPupilLogin => 'உங்கள் குழந்தை உள்நுழைந்தது';

  @override
  String get pushBannerPreTripFailed =>
      'ஒரு பேருந்து பயணத்துக்கு முந்தைய சோதனையில் தோல்வியடைந்தது';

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
      'இதை Realtime Schools மட்டுமே படிக்கும். விற்பவருக்கு ஒருபோதும் சொல்லப்படாது.';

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
      'Realtime Schools உங்கள் கோரிக்கையைப் பார்த்து விரைவில் முடிவு செய்யும்.';

  @override
  String get learnRefunded => 'பணம் திருப்பப்பட்டது';

  @override
  String get learnRefundedBody => 'உங்கள் பணம் திருப்பித் தரப்பட்டது.';

  @override
  String get learnRefundDeclined => 'பணத் திருப்பம் மறுக்கப்பட்டது';

  @override
  String get learnRefundDeclinedBody =>
      'இந்த வாங்குதலுக்குப் பணம் திருப்பித் தரப்படாது என Realtime Schools முடிவு செய்தது.';

  @override
  String get learnRefundFailed => 'பணத் திருப்பம் தோல்வி';

  @override
  String get learnRefundFailedBody =>
      'பணத்தைத் திருப்பி அனுப்ப முடியவில்லை. Realtime Schools உங்களைத் தொடர்புகொள்ளும்.';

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
      'உங்கள் குழந்தையின் பள்ளி Realtime Schools பயன்படுத்தினால், இணைப்புக் குறியீட்டைக் கேளுங்கள்.';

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
  String get proofGoogle => 'Google மூலம் தொடர்க';

  @override
  String get proofEmail => 'மின்னஞ்சல் மூலம் தொடர்க';

  @override
  String get proofOrPhone => 'அல்லது உங்கள் மொபைல் எண்ணைப் பயன்படுத்தவும்';

  @override
  String get proofOpeningGoogle => 'Google திறக்கிறது';

  @override
  String get proofWaysOff =>
      'Google, மின்னஞ்சல் உள்நுழைவு இங்கே இன்னும் இயக்கப்படவில்லை. உங்கள் மொபைல் எண் வழக்கம்போல் வேலை செய்யும்.';

  @override
  String get proofGoogleClosed =>
      'நீங்கள் கணக்கைத் தேர்வு செய்யும் முன் Google மூடிவிட்டது. மீண்டும் முயலவும், அல்லது வேறு வழியைப் பயன்படுத்தவும்.';

  @override
  String get proofUnavailable =>
      'இந்த வழி செயலிக்கு இன்னும் இயக்கப்படவில்லை. உங்கள் மொபைல் எண்ணைப் பயன்படுத்தவும்.';

  @override
  String get proofOffline =>
      'இணைப்பு இல்லை. இணையத்துடன் இணைத்து மீண்டும் முயலவும்.';

  @override
  String get proofBusy =>
      'இந்தத் தொலைபேசியிலிருந்து பல முறை முயற்சிக்கப்பட்டது. சில நிமிடங்கள் கழித்து மீண்டும் முயலவும்.';

  @override
  String get proofFailed => 'ஏதோ தவறு நடந்தது. மீண்டும் முயலவும்.';

  @override
  String get proofExpired =>
      'அந்த உள்நுழைவை உறுதிசெய்ய முடியவில்லை. மீண்டும் தொடங்கவும்.';

  @override
  String get proofDisabled =>
      'இந்தக் கணக்கு மூடப்பட்டுள்ளது. இது தவறு என்று நினைத்தால் உதவிக் குழுவுக்கு எழுதவும்.';

  @override
  String get proofEmailTitle => 'மின்னஞ்சல் மூலம் தொடர்க';

  @override
  String get proofEmailLead =>
      'உங்களை உள்நுழையச் செய்யும் இணைப்பை மின்னஞ்சலில் அனுப்புவோம். கடவுச்சொல் தேவையில்லை.';

  @override
  String get proofEmailLabel => 'மின்னஞ்சல் முகவரி';

  @override
  String get proofEmailInvalid =>
      'name@example.com போன்ற மின்னஞ்சல் முகவரியை உள்ளிடுக.';

  @override
  String get proofSendLink => 'உள்நுழைவு இணைப்பை அனுப்பு';

  @override
  String get proofSentTitle => 'மின்னஞ்சலைப் பாருங்கள்';

  @override
  String proofSentLead(String email) {
    return '$email முகவரிக்கு உள்நுழைவு இணைப்பை அனுப்பியுள்ளோம்.';
  }

  @override
  String get proofSentHow =>
      'அதைத் தொட்டால் Learn இணையதளத்தில் உள்நுழைவீர்கள். இங்கே செயலியில் உள்நுழைய, மின்னஞ்சலில் உள்ள இணைப்பை நகலெடுத்துக் கீழே ஒட்டவும்.';

  @override
  String get proofPasteLabel => 'உள்நுழைவு இணைப்பை ஒட்டவும்';

  @override
  String get proofPasteAction => 'இந்த இணைப்பால் உள்நுழை';

  @override
  String get proofNotALink =>
      'இது உள்நுழைவு இணைப்பு அல்ல. மின்னஞ்சலில் உள்ள முழு இணைப்பையும் நகலெடுக்கவும்.';

  @override
  String get proofLinkExpired =>
      'இந்த இணைப்பு காலாவதியானது அல்லது ஏற்கெனவே பயன்படுத்தப்பட்டது. புதியதைக் கேளுங்கள்.';

  @override
  String get proofWrongEmail =>
      'இந்த இணைப்பு வேறு மின்னஞ்சலுக்கு அனுப்பப்பட்டது. இந்த முகவரிக்குப் புதியதைக் கேளுங்கள்.';

  @override
  String get proofResendLink => 'இணைப்பை மீண்டும் அனுப்பு';

  @override
  String proofResendIn(int seconds) {
    return '$seconds வினாடியில் மீண்டும் அனுப்பலாம்';
  }

  @override
  String get proofOtherEmail => 'வேறு மின்னஞ்சலைப் பயன்படுத்து';

  @override
  String get proofSigningIn => 'உள்நுழைகிறது';

  @override
  String get proofNoAccountTitle => 'இந்த மின்னஞ்சலில் இன்னும் கணக்கு இல்லை';

  @override
  String proofNoAccountLead(String email) {
    return '$email இன்னும் எந்த Learn கணக்கிலும் இல்லை.';
  }

  @override
  String get proofCreate => 'இந்த மின்னஞ்சலில் கணக்கை உருவாக்கு';

  @override
  String get proofJoinedWithPhone => 'நான் மொபைல் எண் மூலம் சேர்ந்தேன்';

  @override
  String get proofJoinedWithPhoneLead =>
      'ஒருமுறை குறியீட்டுடன் உள்நுழையுங்கள், இந்த மின்னஞ்சலைச் சேர்ப்போம், அடுத்த முறை இது வேலை செய்யும்.';

  @override
  String get proofFinishTitle => 'கிட்டத்தட்ட முடிந்தது';

  @override
  String get proofFinishLead =>
      'உங்கள் பெயரும் ஓர் உறுதிப்படுத்தலும் போதும், கணக்கு தயார்.';

  @override
  String proofContinuingAs(String email) {
    return '$email ஆகத் தொடர்கிறீர்கள்';
  }

  @override
  String get proofCreateAction => 'என் கணக்கை உருவாக்கு';

  @override
  String get proofLinkTitle => 'மின்னஞ்சலைச் சேர்க்க உள்நுழையுங்கள்';

  @override
  String proofLinkLead(String email) {
    return 'ஒருமுறை உங்கள் மொபைல் எண்ணுடன் உள்நுழையுங்கள். $email முகவரியை உங்கள் கணக்கில் சேர்ப்போம்.';
  }

  @override
  String proofLinkedNot(String email) {
    return 'நீங்கள் உள்நுழைந்துள்ளீர்கள், ஆனால் $email சேர்க்க முடியவில்லை: வேறொரு கணக்கு ஏற்கெனவே அதைப் பயன்படுத்துகிறது.';
  }

  @override
  String get proofTryAnotherWay => 'வேறு வழியை முயல்க';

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
  String get crewCheckPhotoAdd => 'காலிப் பேருந்தின் படம் (விருப்பம்)';

  @override
  String get crewCheckPhotoAgain => 'மீண்டும் படம் எடு';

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
  String get busRequestsTitle => 'பேருந்துக்குத் தெரிவி';

  @override
  String get busRequestsLead =>
      'பேருந்தில் வராததற்கு யாருடைய அனுமதியும் தேவையில்லை. புதிய நிறுத்தம் போக்குவரத்துப் பிரிவுக்குச் செல்லும்.';

  @override
  String get busNotRidingAction => 'வரவில்லை';

  @override
  String get busChangeStopAction => 'நிறுத்தத்தை மாற்று';

  @override
  String busOffMorning(String name) {
    return '$name இன்று காலை பேருந்தில் வரமாட்டார்';
  }

  @override
  String busOffEvening(String name) {
    return '$name இன்று மாலை பேருந்தில் வரமாட்டார்';
  }

  @override
  String busOffToday(String name) {
    return '$name இன்று பேருந்தில் வரமாட்டார்';
  }

  @override
  String get busSessionMorning => 'காலை';

  @override
  String get busSessionEvening => 'மாலை';

  @override
  String get busSessionBoth => 'காலையும் மாலையும்';

  @override
  String get busRidingAfterAll => 'பேருந்தில் வருவார்';

  @override
  String busNotRidingSheetTitle(String name) {
    return '$name பேருந்தில் வரமாட்டார்';
  }

  @override
  String get busWhichDays => 'எந்த நாட்கள்';

  @override
  String get busDayToday => 'இன்று';

  @override
  String get busDayTomorrow => 'நாளை';

  @override
  String get busDayChoose => 'தேதிகளைத் தேர்வு செய்';

  @override
  String get busWhichTrips => 'எந்தப் பயணங்கள்';

  @override
  String get busReasonOptional => 'காரணம் (விருப்பம்)';

  @override
  String get busTellBus => 'பேருந்துக்குத் தெரிவி';

  @override
  String busStopSheetTitle(String name) {
    return '$name அவர்களுக்குப் புதிய நிறுத்தம்';
  }

  @override
  String get busStopRoute => 'வழி';

  @override
  String get busStopStop => 'நிறுத்தம்';

  @override
  String get busStopFromDate => 'ஒரு தேதியிலிருந்து';

  @override
  String get busStopSomeDays => 'சில நாட்களில்';

  @override
  String busStopFirstDay(String date) {
    return 'முதல் நாள்: $date';
  }

  @override
  String get busStopSend => 'போக்குவரத்துப் பிரிவுக்கு அனுப்பு';

  @override
  String busStopTo(String stop, String code) {
    return '$stop, வழி $code';
  }

  @override
  String busStopFrom(String date) {
    return '$date முதல்';
  }

  @override
  String busStopEvery(String days, String date) {
    return 'ஒவ்வொரு $days, $date முதல்';
  }

  @override
  String get busStopWaiting => 'நிலுவையில்';

  @override
  String get busStopApproved => 'அங்கீகரிக்கப்பட்டது';

  @override
  String get busStopDeclined => 'நிராகரிக்கப்பட்டது';

  @override
  String get busStopWithdrawn => 'திரும்பப் பெறப்பட்டது';

  @override
  String get busStopEnded => 'முடிந்தது';

  @override
  String get busStopTakeBack => 'திரும்பப் பெறு';

  @override
  String get busStopEnd => 'இதை நிறுத்து';

  @override
  String get busRequestFailed =>
      'அது நடக்கவில்லை. இணைப்பைச் சரிபார்த்து மீண்டும் முயலவும்.';

  @override
  String get crewNotRidingMorning => 'இன்று காலை வரவில்லை';

  @override
  String get crewNotRidingEvening => 'இன்று மாலை வரவில்லை';

  @override
  String get crewNotRidingToday => 'இன்று வரவில்லை';

  @override
  String get notifEventStopChangeDecided => 'பேருந்து நிறுத்த மாற்றங்கள்';

  @override
  String get notifEventPaperDue => 'போக்குவரத்து ஆவணங்கள் நிலுவை';

  @override
  String get pushBannerStopChangeDecided =>
      'உங்கள் நிறுத்த மாற்றம் குறித்துப் பள்ளி முடிவெடுத்தது';

  @override
  String get pushBannerPaperDue =>
      'பேருந்து அல்லது பணியாளர் ஆவணத்தைப் புதுப்பிக்க வேண்டும்';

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
  String get kitTitle => 'புத்தகங்களும் பொருட்களும்';

  @override
  String get kitRowSub =>
      'பெற்றவை, இன்னும் வர வேண்டியவை, திருப்பித் தர வேண்டியவை';

  @override
  String get kitMineTitle => 'என் பொருட்கள்';

  @override
  String get kitMineRowSub =>
      'உங்கள் பொருட்கள், பள்ளியிடமிருந்து உங்களிடம் உள்ளவை';

  @override
  String get kitNoneTitle => 'பள்ளியிடமிருந்து இன்னும் எதுவும் இல்லை';

  @override
  String get kitNoneBody =>
      'பள்ளி பொருட்களை அமைக்கும்போது அல்லது ஏதாவது வழங்கும்போது, அது இங்கே தோன்றும்.';

  @override
  String get kitNotShared =>
      'புத்தகங்கள், பொருட்களைப் பள்ளி இந்த உள்நுழைவுடன் பகிரவில்லை.';

  @override
  String kitReceived(String count) {
    return 'பெற்றவை $count';
  }

  @override
  String kitPending(String count) {
    return '$count வர வேண்டும்';
  }

  @override
  String get kitAllReceived => 'அனைத்தும் பெறப்பட்டன';

  @override
  String kitPendingTotal(String count) {
    return 'இன்னும் $count வர வேண்டும்';
  }

  @override
  String kitCollectedBy(String who, String day) {
    return '$day அன்று $who பெற்றுக்கொண்டார்';
  }

  @override
  String get kitCollectorParent => 'ஒரு பெற்றோர்';

  @override
  String get kitReturnables => 'திருப்பித் தர வேண்டியவை';

  @override
  String kitDueOn(String day) {
    return '$day அன்று திருப்பித் தர வேண்டும்';
  }

  @override
  String kitOverdue(String day) {
    return '$day முதல் தாமதம்';
  }

  @override
  String get kitHeld => 'உங்களுக்கு வழங்கப்பட்டவை';

  @override
  String get kitCharges => 'கட்டணம் விதிக்கப்பட்டவை';

  @override
  String kitChargeLine(String qty, String invoice) {
    return '$qty, விலைப்பட்டியல் $invoice';
  }

  @override
  String kitChargedTotal(String amount) {
    return 'மொத்தக் கட்டணம் $amount';
  }

  @override
  String get kitFree => 'இலவசம்';

  @override
  String kitPriceEach(String price) {
    return 'ஒன்றுக்கு $price';
  }

  @override
  String get kitOpenFees => 'கட்டணத்தைப் பார்';

  @override
  String get kitOverdueShort => 'தாமதம்';

  @override
  String get readingTitle => 'AI மதிப்பீடு';

  @override
  String get readingRowSub =>
      'எப்படிச் செய்கிறார்கள், வகுப்பு ஆசிரியர் சரிபார்த்தது';

  @override
  String readingCheckedBy(String teacher, String date) {
    return 'AI உதவியுடன் எழுதப்பட்டது, $date அன்று $teacher சரிபார்த்தார்';
  }

  @override
  String get readingStrengths => 'நன்றாகச் செல்கிறது';

  @override
  String get readingNextSteps => 'அடுத்த படிகள்';

  @override
  String get readingConcerns => 'மேம்படுத்த வேண்டியவை';

  @override
  String get readingEarlier => 'முந்தைய மதிப்பீடுகள்';

  @override
  String get readingNoneTitle => 'இன்னும் மதிப்பீடு இல்லை';

  @override
  String get readingNoneBody =>
      'வகுப்பு ஆசிரியர் சரிபார்த்த பிறகு மதிப்பீடு இங்கே தோன்றும்.';

  @override
  String get readingConsentOffTitle => 'AI மதிப்பீடுகள் அணைக்கப்பட்டுள்ளன';

  @override
  String get readingConsentOffBody =>
      'உங்கள் குழந்தையின் முன்னேற்றத்தை AI மதிப்பிடுவதற்கான ஒப்புதல் நடைமுறையில் இல்லை, அதனால் மதிப்பீடு காட்டப்படவில்லை. பள்ளி அலுவலகம் இதைப் பதிவுசெய்யலாம்.';

  @override
  String get readingNotShared =>
      'AI மதிப்பீடுகளைப் பள்ளி இந்த உள்நுழைவுடன் பகிரவில்லை.';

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

  @override
  String get attentionKindExamMarks => 'தேர்வு மதிப்பெண்கள்';

  @override
  String get examMarksTitle => 'தேர்வு மதிப்பெண்கள்';

  @override
  String get examMarksCardLabel => 'தேர்வுகள் · மதிப்பெண் பதிவு';

  @override
  String examMarksWaiting(int count) {
    String _temp0 = intl.Intl.pluralLogic(
      count,
      locale: localeName,
      other: '$count தாள்களுக்கு மதிப்பெண் பதிய வேண்டும்',
      one: '1 தாளுக்கு மதிப்பெண் பதிய வேண்டும்',
    );
    return '$_temp0';
  }

  @override
  String get examMarksAllIn =>
      'திறந்துள்ள எல்லாத் தாள்களுக்கும் மதிப்பெண் பதிந்தாயிற்று';

  @override
  String examMarksChildrenLeft(int count) {
    String _temp0 = intl.Intl.pluralLogic(
      count,
      locale: localeName,
      other: 'இன்னும் $count மாணவர்களுக்கு மதிப்பெண் இல்லை',
      one: 'இன்னும் 1 மாணவருக்கு மதிப்பெண் இல்லை',
    );
    return '$_temp0';
  }

  @override
  String get examMarksOpen => 'மதிப்பெண் பதியுங்கள்';

  @override
  String examMarksProgress(int entered, int children) {
    return '$children இல் $entered பதிவு';
  }

  @override
  String get examMarksStatusOpen => 'திறந்துள்ளது';

  @override
  String get examMarksStatusNotOpen => 'இன்னும் திறக்கவில்லை';

  @override
  String get examMarksStatusSubmitted => 'ஒப்படைக்கப்பட்டது';

  @override
  String get examMarksStatusSignedOff => 'ஒப்புதல் பெற்றது';

  @override
  String get examMarksStatusPublished => 'வெளியிடப்பட்டது';

  @override
  String examMarksOutOf(String total) {
    return '$total இல்';
  }

  @override
  String examMarksSitsOn(String day) {
    return '$day அன்று தேர்வு';
  }

  @override
  String get examMarksNoneTitle => 'மதிப்பெண் பதிய இன்னும் தாள் இல்லை';

  @override
  String get examMarksNoneBody =>
      'நீங்கள் கற்பிக்கும் பாடங்களின் தாள்கள், தேர்வு அட்டவணை வெளியானதும் இங்கே தோன்றும்.';

  @override
  String get examMarksNotShared =>
      'இந்த உள்நுழைவுக்கு மதிப்பெண் பதிவு அனுமதியைப் பள்ளி வழங்கவில்லை.';

  @override
  String get examMarksAllSections => 'எல்லாப் பிரிவுகளும்';

  @override
  String get examMarksAbsent => 'வரவில்லை';

  @override
  String examMarksFieldLabel(String name) {
    return '$name இன் மதிப்பெண்';
  }

  @override
  String examMarksAbsentLabel(String name) {
    return '$name வரவில்லை';
  }

  @override
  String examMarksOverMax(String total) {
    return 'அதிகபட்சம் $total.';
  }

  @override
  String get examMarksNotNumber => 'எண்கள் மட்டும், இரண்டு தசம இடங்கள் வரை.';

  @override
  String examMarksUnsaved(int count) {
    String _temp0 = intl.Intl.pluralLogic(
      count,
      locale: localeName,
      other: 'சேமிக்காத $count மாற்றங்கள்',
      one: 'சேமிக்காத 1 மாற்றம்',
      zero: 'இன்னும் மாற்றம் இல்லை',
    );
    return '$_temp0';
  }

  @override
  String get examMarksSave => 'சேமி';

  @override
  String examMarksSaved(int count) {
    String _temp0 = intl.Intl.pluralLogic(
      count,
      locale: localeName,
      other: '$count மதிப்பெண்கள் சேமிக்கப்பட்டன.',
      one: '1 மதிப்பெண் சேமிக்கப்பட்டது.',
    );
    return '$_temp0';
  }

  @override
  String examMarksQueued(int count) {
    String _temp0 = intl.Intl.pluralLogic(
      count,
      locale: localeName,
      other:
          'சிக்னல் இல்லை. $count மதிப்பெண்கள் இந்தப் போனில் உள்ளன, இணைப்பு கிடைத்ததும் அனுப்பப்படும்.',
      one:
          'சிக்னல் இல்லை. 1 மதிப்பெண் இந்தப் போனில் உள்ளது, இணைப்பு கிடைத்ததும் அனுப்பப்படும்.',
    );
    return '$_temp0';
  }

  @override
  String examMarksWaitingSend(int count) {
    String _temp0 = intl.Intl.pluralLogic(
      count,
      locale: localeName,
      other:
          '$count மதிப்பெண்கள் இந்தப் போனில் உள்ளன, இன்னும் அனுப்பப்படவில்லை',
      one: '1 மதிப்பெண் இந்தப் போனில் உள்ளது, இன்னும் அனுப்பப்படவில்லை',
    );
    return '$_temp0';
  }

  @override
  String examMarksRefused(String reason) {
    return 'பள்ளி இந்த மதிப்பெண்களை ஏற்கவில்லை: $reason';
  }

  @override
  String get examMarksRefusedNoReason =>
      'பள்ளி இந்த மதிப்பெண்களை ஏற்கவில்லை. எதுவும் மாற்றப்படவில்லை.';

  @override
  String get examMarksSaveFailed =>
      'மதிப்பெண்களைச் சேமிக்க முடியவில்லை. எதுவும் மாற்றப்படவில்லை. மீண்டும் முயலுங்கள்.';

  @override
  String get examMarksDiscard => 'நீக்கு';

  @override
  String get examMarksLockedSubmitted =>
      'இந்த மதிப்பெண்கள் ஒப்படைக்கப்பட்டுவிட்டன; படிக்க மட்டுமே முடியும். ஒரு மதிப்பெண்ணை மாற்ற, தேர்வு அலுவலகத்திடம் மீண்டும் திறக்கக் கேளுங்கள்.';

  @override
  String get examMarksLockedPublished =>
      'இந்த மதிப்பெண்கள் குடும்பங்களுக்கு வெளியிடப்பட்டுவிட்டன; படிக்க மட்டுமே முடியும்.';

  @override
  String get examMarksLockedNotOpen =>
      'இந்தத் தாளுக்கான மதிப்பெண் பதிவு இன்னும் திறக்கவில்லை.';

  @override
  String get examMarksRowNotYours => 'இதை மாற்ற உங்களுக்கு அனுமதி இல்லை';

  @override
  String get examMarksNoRows =>
      'இந்தப் பிரிவில் இந்தத் தாளை எழுதும் மாணவர் இல்லை.';

  @override
  String examMarksAdmission(String number) {
    return 'சேர்க்கை $number';
  }

  @override
  String get examMarksLeaveTitle => 'சேமிக்காமல் வெளியேறவா?';

  @override
  String examMarksLeaveBody(int count) {
    String _temp0 = intl.Intl.pluralLogic(
      count,
      locale: localeName,
      other: '$count மாற்றங்கள் இன்னும் சேமிக்கப்படவில்லை. அவை இழக்கப்படும்.',
      one: '1 மாற்றம் இன்னும் சேமிக்கப்படவில்லை. அது இழக்கப்படும்.',
    );
    return '$_temp0';
  }

  @override
  String get examMarksLeave => 'வெளியேறு';

  @override
  String get examMarksStay => 'தொடர்ந்து பதியுங்கள்';

  @override
  String get examMarksIncomplete =>
      'மதிப்பெண்ணைப் பதியுங்கள் அல்லது மாணவர் வரவில்லை எனக் குறியுங்கள்.';

  @override
  String get examMarksUnsavedShort => 'சேமிக்கவில்லை';

  @override
  String get dateSheetTitle => 'தேர்வு அட்டவணை';

  @override
  String get dateSheetCardLabel => 'தேர்வுகள் · அட்டவணை';

  @override
  String dateSheetCardSentence(String exam, String from, String to) {
    return '$exam: $from முதல் $to வரை';
  }

  @override
  String dateSheetYouTeach(int count) {
    String _temp0 = intl.Intl.pluralLogic(
      count,
      locale: localeName,
      other: 'நீங்கள் கற்பிக்கும் $count தாள்கள்',
      one: 'நீங்கள் கற்பிக்கும் 1 தாள்',
    );
    return '$_temp0';
  }

  @override
  String get dateSheetOpen => 'அட்டவணையைப் பார்க்க';

  @override
  String dateSheetWindow(String from, String to) {
    return '$from முதல் $to வரை';
  }

  @override
  String dateSheetMinutes(int minutes) {
    return '$minutes நிமி';
  }

  @override
  String dateSheetHours(int hours) {
    return '$hours மணி';
  }

  @override
  String dateSheetHoursMinutes(int hours, int minutes) {
    return '$hours மணி $minutes நிமி';
  }

  @override
  String dateSheetMarks(String marks) {
    return '$marks மதிப்பெண்கள்';
  }

  @override
  String dateSheetPass(String marks) {
    return 'தேர்ச்சி $marks';
  }

  @override
  String get dateSheetNoTime => 'நேரம் பின்னர் அறிவிக்கப்படும்';

  @override
  String get dateSheetNoneTitle => 'இன்னும் தேர்வு அட்டவணை இல்லை';

  @override
  String get dateSheetTeacherNoneBody =>
      'பள்ளி தேர்வு அட்டவணையை வெளியிட்டதும், நீங்கள் கற்பிக்கும் பாடங்களின் தாள்கள் நாள் வாரியாக இங்கே தோன்றும்.';

  @override
  String dateSheetPapers(int count) {
    String _temp0 = intl.Intl.pluralLogic(
      count,
      locale: localeName,
      other: '$count தாள்கள்',
      one: '1 தாள்',
    );
    return '$_temp0';
  }

  @override
  String dateSheetChildPapers(String name, int count) {
    String _temp0 = intl.Intl.pluralLogic(
      count,
      locale: localeName,
      other: '$nameக்கு $count தாள்கள்',
      one: '$nameக்கு 1 தாள்',
    );
    return '$_temp0';
  }

  @override
  String get dateSheetNotShared =>
      'உங்கள் பள்ளி இந்த உள்நுழைவுடன் தேர்வு அட்டவணையைப் பகிரவில்லை.';

  @override
  String get dateSheetFamilyNoneBody =>
      'பள்ளி தேர்வு அட்டவணையை வெளியிட்டதும், ஒவ்வொரு தாளின் நாள், நேரம், மதிப்பெண்கள் இங்கே தோன்றும்.';

  @override
  String teacherRegistersNext(String sections, int more) {
    String _temp0 = intl.Intl.pluralLogic(
      more,
      locale: localeName,
      other: 'அடுத்து: $sections · இன்னும் $more',
      zero: 'அடுத்து: $sections',
    );
    return '$_temp0';
  }

  @override
  String get booksTitle => 'நூலகப் புத்தகங்கள்';

  @override
  String get booksRowSub =>
      'எடுத்த புத்தகங்கள், முன்பதிவுகள், அபராதங்கள், திருப்பியவை';

  @override
  String get booksNotShared =>
      'பள்ளி இந்த உள்நுழைவுடன் நூலகப் புத்தகங்களைப் பகிரவில்லை.';

  @override
  String get booksNoneTitle => 'இன்னும் நூலகப் புத்தகங்கள் இல்லை';

  @override
  String get booksNoneBody =>
      'பள்ளி நூலகத்திலிருந்து எடுத்த புத்தகங்கள், ஒவ்வொன்றையும் திருப்பித் தர வேண்டிய நாளுடன், இங்கே தோன்றும்.';

  @override
  String get booksReady => 'பெற்றுக்கொள்ளத் தயார்';

  @override
  String booksCollectBy(String day) {
    return '$day க்குள் பெற்றுக்கொள்ளவும்';
  }

  @override
  String booksExpired(String day) {
    return '$day வரை வைக்கப்பட்டிருந்தது';
  }

  @override
  String get booksOut => 'எடுத்த புத்தகங்கள்';

  @override
  String booksDue(String day) {
    return '$day க்குள் திருப்பித் தர வேண்டும்';
  }

  @override
  String booksOverdueDays(int days) {
    String _temp0 = intl.Intl.pluralLogic(
      days,
      locale: localeName,
      other: '$days நாட்கள் தாமதம்',
      one: '1 நாள் தாமதம்',
    );
    return '$_temp0';
  }

  @override
  String get booksOverdueShort => 'தாமதம்';

  @override
  String booksRenewed(int count) {
    String _temp0 = intl.Intl.pluralLogic(
      count,
      locale: localeName,
      other: '$count முறை புதுப்பிக்கப்பட்டது',
      one: 'ஒரு முறை புதுப்பிக்கப்பட்டது',
    );
    return '$_temp0';
  }

  @override
  String booksFineLine(String amount) {
    return 'அபராதம் $amount';
  }

  @override
  String get booksWaiting => 'காத்திருப்பவை';

  @override
  String booksPosition(int place) {
    return 'வரிசையில் $place-ஆவது';
  }

  @override
  String get booksFines => 'செலுத்த வேண்டிய அபராதங்கள்';

  @override
  String booksFinesTotal(String amount) {
    return 'மொத்தம் $amount';
  }

  @override
  String get booksFinesNote =>
      'பள்ளி நூலக மேசையில் செலுத்தவும், செயலியில் அல்ல.';

  @override
  String get booksReturned => 'திருப்பியவை';

  @override
  String booksReturnedOn(String day) {
    return '$day அன்று திருப்பியது';
  }

  @override
  String get booksLost => 'தொலைந்ததாகப் பதிவு';

  @override
  String get notifEventLibrary => 'நூலகப் புத்தகங்கள்';

  @override
  String get pushBannerLibrary =>
      'ஒரு நூலகப் புத்தகம் திருப்பித் தர வேண்டியது, தாமதமானது அல்லது பெற்றுக்கொள்ளத் தயார்';
}
