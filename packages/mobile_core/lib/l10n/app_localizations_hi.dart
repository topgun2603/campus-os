// ignore: unused_import
import 'package:intl/intl.dart' as intl;
import 'app_localizations.dart';

// ignore_for_file: type=lint

/// The translations for Hindi (`hi`).
class AppLocalizationsHi extends AppLocalizations {
  AppLocalizationsHi([String locale = 'hi']) : super(locale);

  @override
  String get signInTitle => 'साइन इन करें';

  @override
  String get syncDebugTitle => 'सिंक';

  @override
  String get syncDebugRunning => 'सिंक हो रहा है…';

  @override
  String get syncDebugIdle => 'अभी सिंक नहीं हो रहा';

  @override
  String get syncDebugNow => 'अभी सिंक करें';

  @override
  String get syncDebugNever => 'अभी तक नहीं';

  @override
  String syncDebugLastComplete(String time) {
    return 'पिछला पूरा सिंक: $time';
  }

  @override
  String syncDebugNextAttempt(String time) {
    return 'अगला प्रयास: $time';
  }

  @override
  String syncDebugLastError(String error) {
    return 'पिछली त्रुटि: $error';
  }

  @override
  String syncDebugRows(int count) {
    String _temp0 = intl.Intl.pluralLogic(
      count,
      locale: localeName,
      other: 'इस फ़ोन पर $count पंक्तियाँ',
      one: 'इस फ़ोन पर 1 पंक्ति',
    );
    return '$_temp0';
  }

  @override
  String syncDebugCursor(String cursor) {
    return 'कर्सर $cursor';
  }

  @override
  String get syncDebugNoCursor => 'अभी कोई कर्सर नहीं';

  @override
  String syncDebugPulledAt(String time) {
    return 'पिछला पेज: $time';
  }

  @override
  String get syncDebugRestarting => 'फिर से शुरू हो रहा है';

  @override
  String get syncDebugDenied =>
      'इस खाते के लिए अनुमति नहीं, इसलिए कुछ नहीं रखा गया';

  @override
  String get syncDebugOutbox => 'भेजने के लिए प्रतीक्षा में';

  @override
  String syncDebugQueued(int count) {
    String _temp0 = intl.Intl.pluralLogic(
      count,
      locale: localeName,
      other: '$count बदलाव प्रतीक्षा में',
      one: '1 बदलाव प्रतीक्षा में',
      zero: 'कुछ भी प्रतीक्षा में नहीं',
    );
    return '$_temp0';
  }

  @override
  String syncDebugNeedsAttention(int count) {
    String _temp0 = intl.Intl.pluralLogic(
      count,
      locale: localeName,
      other: '$count पर ध्यान देना है',
      one: '1 पर ध्यान देना है',
    );
    return '$_temp0';
  }

  @override
  String get outboxWillSend => 'ऑनलाइन होने पर भेजा जाएगा';

  @override
  String get outboxSending => 'भेजा जा रहा है…';

  @override
  String get outboxFailed =>
      'नहीं भेजा गया। फिर से कोशिश करने या हटाने के लिए टैप करें।';

  @override
  String get outboxConflict =>
      'स्कूल के रिकॉर्ड में कुछ और है, और वही मान्य है।';

  @override
  String get outboxTryAgain => 'फिर से कोशिश करें';

  @override
  String get outboxDiscard => 'हटाएँ';

  @override
  String get attentionTitle => 'ध्यान चाहिए';

  @override
  String attentionHeadline(int count) {
    String _temp0 = intl.Intl.pluralLogic(
      count,
      locale: localeName,
      other: '$count बदलाव स्कूल तक नहीं पहुँचे',
      one: '1 बदलाव स्कूल तक नहीं पहुँचा',
    );
    return '$_temp0';
  }

  @override
  String get attentionHeadlineSub =>
      'जब तक आप हटाएँ नहीं, कुछ खोता नहीं। दोबारा कोशिश करें, या छोड़ दें।';

  @override
  String get attentionEmptyTitle => 'सब भेज दिया गया है';

  @override
  String get attentionEmptyBody =>
      'जो बदलाव भेजा नहीं जा सकता, वह यहाँ आपका इंतज़ार करेगा।';

  @override
  String get attentionErrorTitle => 'सूची लोड नहीं हुई';

  @override
  String get attentionErrorBody =>
      'आपके बदलाव अब भी इस फ़ोन में हैं। दोबारा कोशिश करें।';

  @override
  String get attentionNoPermissionBody =>
      'इस फ़ोन में रुके बदलाव देखने के लिए दोबारा साइन इन करें।';

  @override
  String get attentionOffline =>
      'आप ऑफ़लाइन हैं। दोबारा कोशिश करने पर बदलाव ऑनलाइन होते ही भेजा जाएगा।';

  @override
  String get attentionDismiss => 'ठीक है';

  @override
  String get attentionDiscardTitle => 'यह बदलाव हटाएँ?';

  @override
  String get attentionDiscardBody =>
      'यह इस फ़ोन से मिट जाएगा, और स्कूल को कभी नहीं मिलेगा।';

  @override
  String get attentionKeep => 'रहने दें';

  @override
  String get attentionWhyForbidden =>
      'स्कूल इस लॉगिन को यह बदलाव करने नहीं देता।';

  @override
  String get attentionWhyRejected => 'स्कूल ने यह बदलाव स्वीकार नहीं किया।';

  @override
  String get attentionWhyServer =>
      'स्कूल का सर्वर बार-बार विफल रहा। बाद में कोशिश करें।';

  @override
  String get attentionWhyOutranked =>
      'स्कूल के रिकॉर्ड में कुछ और दर्ज है, और वही मान्य है।';

  @override
  String get attentionWhyOther => 'इसे भेजा नहीं जा सका।';

  @override
  String attentionKindAttendance(String name) {
    return '$name की उपस्थिति';
  }

  @override
  String attentionKindRemark(String name) {
    return '$name की टिप्पणी हटाना';
  }

  @override
  String get attentionKindChat => 'एक संदेश';

  @override
  String get attentionKindProgress => 'पाठ की प्रगति';

  @override
  String get attentionKindHomeworkSubmit => 'होमवर्क जमा करना';

  @override
  String get attentionKindHomeworkMark => 'होमवर्क के अंक';

  @override
  String get attentionKindHomeworkCreate => 'नया होमवर्क';

  @override
  String get attentionKindPractice => 'अभ्यास के उत्तर';

  @override
  String get attentionKindCheckpoint => 'पाठ का चेकपॉइंट';

  @override
  String get attentionKindOther => 'इस फ़ोन पर किया गया बदलाव';

  @override
  String attentionAttendanceDetail(String state, String date) {
    return '$date को $state';
  }

  @override
  String attentionOnDate(String date) {
    return '$date के लिए';
  }

  @override
  String attentionBanner(int count) {
    String _temp0 = intl.Intl.pluralLogic(
      count,
      locale: localeName,
      other: '$count बदलावों को आपकी ज़रूरत है',
      one: '1 बदलाव को आपकी ज़रूरत है',
    );
    return '$_temp0';
  }

  @override
  String get attentionBannerAction => 'देखें';

  @override
  String get attentionMenu => 'जिन बदलावों को आपकी ज़रूरत है';

  @override
  String outboxSignOutWarning(int count) {
    String _temp0 = intl.Intl.pluralLogic(
      count,
      locale: localeName,
      other:
          'इस फ़ोन पर $count बदलाव अभी नहीं भेजे गए हैं। साइन आउट करने से ये हट जाएँगे।',
      one:
          'इस फ़ोन पर 1 बदलाव अभी नहीं भेजा गया है। साइन आउट करने से यह हट जाएगा।',
    );
    return '$_temp0';
  }

  @override
  String get schoolStepTitle => 'आपका स्कूल';

  @override
  String get schoolLabel => 'स्कूल कोड';

  @override
  String get schoolHint => 'जैसे greenwood-public';

  @override
  String get schoolHelp =>
      'स्कूल कोड स्कूल के स्वागत SMS और उसकी वेबसाइट के पते में है।';

  @override
  String get continueAction => 'आगे बढ़ें';

  @override
  String get phoneStepTitle => 'आपका मोबाइल नंबर';

  @override
  String get phoneLabel => 'मोबाइल नंबर';

  @override
  String get phoneHelp => 'वही नंबर जो स्कूल के रिकॉर्ड में आपका है।';

  @override
  String get sendCode => 'कोड भेजें';

  @override
  String get changeSchool => 'स्कूल बदलें';

  @override
  String get codeStepTitle => 'कोड डालें';

  @override
  String codeSentTo(String phone) {
    return 'हमने $phone पर 6 अंकों का कोड भेजा है।';
  }

  @override
  String get codeLabel => '6 अंकों का कोड';

  @override
  String get verifyAction => 'साइन इन करें';

  @override
  String resendIn(int seconds) {
    return '$seconds सेकंड में कोड दोबारा भेजें';
  }

  @override
  String get resendNow => 'कोड दोबारा भेजें';

  @override
  String get changeNumber => 'नंबर बदलें';

  @override
  String attemptsLeft(int count) {
    String _temp0 = intl.Intl.pluralLogic(
      count,
      locale: localeName,
      other: '$count प्रयास बाकी',
      one: '1 प्रयास बाकी',
    );
    return '$_temp0';
  }

  @override
  String get errSchoolInvalid =>
      'स्कूल कोड में केवल छोटे अंग्रेज़ी अक्षर, अंक और डैश होते हैं।';

  @override
  String get errSchoolUnknown => 'यह स्कूल नहीं मिला। स्कूल कोड जाँचें।';

  @override
  String get errPhoneInvalid => '10 अंकों का मोबाइल नंबर डालें।';

  @override
  String get errCodeIncomplete => 'कोड के सभी 6 अंक डालें।';

  @override
  String get errWrongCode => 'यह कोड सही नहीं है। SMS देखकर फिर से डालें।';

  @override
  String get errExpired => 'इस कोड का समय खत्म हो गया है। नया कोड मँगाएँ।';

  @override
  String get errTooManyAttempts => 'बहुत बार गलत कोड डाला गया। नया कोड मँगाएँ।';

  @override
  String get errTooManyRequests =>
      'बहुत सारे कोड मँगाए गए। 15 मिनट रुककर फिर कोशिश करें।';

  @override
  String get errOffline =>
      'आप ऑफ़लाइन हैं। इंटरनेट कनेक्शन जाँचकर फिर कोशिश करें।';

  @override
  String get errUnknown =>
      'हमारी ओर से कुछ गड़बड़ हुई। थोड़ी देर में फिर कोशिश करें।';

  @override
  String get passwordStepTitle => 'आपका ईमेल और पासवर्ड';

  @override
  String get usePasswordInstead => 'ईमेल और पासवर्ड से साइन इन करें';

  @override
  String get usePhoneInstead => 'मोबाइल कोड से साइन इन करें';

  @override
  String get emailLabel => 'ईमेल';

  @override
  String get passwordLabel => 'पासवर्ड';

  @override
  String get passwordHelp =>
      'स्कूल का दिया हुआ पासवर्ड, या जो आपने रखा है। भूल गए? स्कूल ऑफ़िस इसे रीसेट कर सकता है।';

  @override
  String get showPassword => 'पासवर्ड दिखाएँ';

  @override
  String get hidePassword => 'पासवर्ड छिपाएँ';

  @override
  String get errEmailInvalid => 'ईमेल पता लिखें, जैसे name@school.in।';

  @override
  String get errPasswordMissing => 'अपना पासवर्ड लिखें।';

  @override
  String get errWrongPassword =>
      'ईमेल या पासवर्ड सही नहीं है। 10 गलत कोशिशों के बाद लॉगिन 15 मिनट के लिए बंद हो जाता है।';

  @override
  String get loading => 'लोड हो रहा है…';

  @override
  String get signOut => 'साइन आउट करें';

  @override
  String get retry => 'फिर कोशिश करें';

  @override
  String get signOutUnsentTitle => 'कुछ बदलाव अभी स्कूल तक नहीं पहुँचे';

  @override
  String signOutUnsentBody(int count) {
    String _temp0 = intl.Intl.pluralLogic(
      count,
      locale: localeName,
      other:
          'इस फ़ोन पर किए गए $count बदलाव अभी भेजे नहीं गए हैं। साइन आउट करने पर वे मिट जाएँगे।',
      one:
          'इस फ़ोन पर किया गया 1 बदलाव अभी भेजा नहीं गया है। साइन आउट करने पर वह मिट जाएगा।',
    );
    return '$_temp0';
  }

  @override
  String get signOutStay => 'साइन इन रहें';

  @override
  String get signOutAnyway => 'फिर भी साइन आउट करें';

  @override
  String get sectionParent => 'अभिभावक';

  @override
  String get sectionStudent => 'छात्र';

  @override
  String get sectionTeacher => 'शिक्षक';

  @override
  String homeArrivesIn(String item) {
    return 'होम स्क्रीन $item में आएगी।';
  }

  @override
  String get selectedChild => 'दिखाया जा रहा है';

  @override
  String get switchChild => 'बच्चा बदलें';

  @override
  String get childrenTitle => 'आपके बच्चे';

  @override
  String get childUnplaced => 'अभी किसी कक्षा में नहीं';

  @override
  String get noChildrenTitle => 'अभी कोई बच्चा जुड़ा नहीं है';

  @override
  String get noChildrenBody =>
      'यह नंबर किसी छात्र से जुड़ा नहीं है। स्कूल ऑफ़िस से आपको अभिभावक के रूप में जोड़ने को कहें।';

  @override
  String get childrenErrorTitle => 'आपके बच्चों की जानकारी नहीं मिल सकी';

  @override
  String get offlineTitle => 'आप ऑफ़लाइन हैं';

  @override
  String get offlineBody => 'कनेक्शन लौटने पर आपके बच्चे यहाँ दिखेंगे।';

  @override
  String get noPermissionTitle => 'यह आपके लिए उपलब्ध नहीं है';

  @override
  String get noPermissionBody =>
      'आपके स्कूल ने इस खाते को यहाँ पहुँच नहीं दी है। स्कूल ऑफ़िस से पूछें।';

  @override
  String get learnTitle => 'कोर्स';

  @override
  String learnFor(String name) {
    return '$name के लिए';
  }

  @override
  String get learnSearchHint => 'कोर्स खोजें';

  @override
  String get learnClassLabel => 'कक्षा';

  @override
  String get learnSubjectLabel => 'विषय';

  @override
  String learnLessons(int count) {
    String _temp0 = intl.Intl.pluralLogic(
      count,
      locale: localeName,
      other: '$count पाठ',
      one: '1 पाठ',
      zero: 'कोई पाठ नहीं',
    );
    return '$_temp0';
  }

  @override
  String get learnOwned => 'खरीदा हुआ';

  @override
  String get learnBrowse => 'कोर्स देखें';

  @override
  String get learnEmptyTitle => 'अभी कोई कोर्स नहीं';

  @override
  String get learnEmptyBody =>
      'स्कूल ने अभी कोई कोर्स प्रकाशित नहीं किया है। नए कोर्स यहाँ दिखेंगे।';

  @override
  String get learnNoMatchTitle => 'कुछ नहीं मिला';

  @override
  String get learnNoMatchBody =>
      'कम शब्द आज़माएँ, या कोई और कक्षा या विषय चुनें।';

  @override
  String get learnClearFilters => 'खोज और फ़िल्टर हटाएँ';

  @override
  String get learnErrorTitle => 'कोर्स लोड नहीं हो सके';

  @override
  String get learnOfflineBody => 'कनेक्शन लौटने पर कोर्स यहाँ दिखेंगे।';

  @override
  String get learnNoPermissionBody =>
      'यह खाता अभी कोर्स नहीं देख सकता। स्कूल कार्यालय से पूछें।';

  @override
  String get myCoursesTitle => 'आपके कोर्स';

  @override
  String get myCoursesEmpty => 'अभी कोई कोर्स नहीं खरीदा गया।';

  @override
  String get myCoursesErrorTitle => 'कोर्स लोड नहीं हो सके';

  @override
  String childCoursesTitle(String name) {
    return '$name के कोर्स';
  }

  @override
  String childCoursesEmpty(String name) {
    return '$name के लिए अभी कोई कोर्स नहीं खरीदा गया।';
  }

  @override
  String get courseErrorTitle => 'यह कोर्स लोड नहीं हो सका';

  @override
  String get courseNotFoundTitle => 'यह कोर्स उपलब्ध नहीं है';

  @override
  String get courseNotFoundBody =>
      'हो सकता है इसे हटा दिया गया हो, या यह आपके स्कूल में उपलब्ध न हो।';

  @override
  String courseBy(String name) {
    return '$name द्वारा';
  }

  @override
  String get coursePrice => 'कीमत';

  @override
  String courseGst(String rate) {
    return 'जीएसटी $rate%';
  }

  @override
  String get courseTotal => 'कुल';

  @override
  String get coursePriceErrorTitle => 'कीमत लोड नहीं हो सकी';

  @override
  String get courseBuy => 'अभी जुड़ें';

  @override
  String courseBuyFor(String name) {
    return '$name के लिए खरीदें';
  }

  @override
  String get courseTotalInclGst => 'कुल, GST सहित';

  @override
  String get learnExploreCourses => 'कोर्स देखें';

  @override
  String learnCourseCount(int count) {
    String _temp0 = intl.Intl.pluralLogic(
      count,
      locale: localeName,
      other: '$count कोर्स',
      one: '1 कोर्स',
    );
    return '$_temp0';
  }

  @override
  String get learnRecommended => 'आपके लिए सुझाए गए';

  @override
  String get learnTagline => 'आपका संपूर्ण शिक्षण मंच';

  @override
  String get lessonTabDoubts => 'सवाल';

  @override
  String get courseSeatUnavailable =>
      'आपने यह कोर्स खरीदा है, पर अभी इसके पाठ नहीं खुल रहे। कृपया सहायता से संपर्क करें, हम इसे ठीक कर देंगे।';

  @override
  String get youStatCourses => 'कोर्स';

  @override
  String get youStatOngoing => 'जारी';

  @override
  String get youStatCompleted => 'पूरे';

  @override
  String get youParentBadge => 'अभिभावक';

  @override
  String get courseTabAbout => 'परिचय';

  @override
  String get courseTabCurriculum => 'पाठ्यक्रम';

  @override
  String get courseTabReviews => 'समीक्षाएँ';

  @override
  String get onbSkip => 'छोड़ें';

  @override
  String get campusTagline => 'Learn. Grow. Lead.';

  @override
  String get campusStudent1Lead => 'कभी भी सीखें,';

  @override
  String get campusStudent1Accent => 'कहीं भी';

  @override
  String get campusStudent1Body =>
      'आपकी कक्षाएँ, गृहकार्य और पाठ, सीधे आपके फ़ोन पर।';

  @override
  String get campusStudent2Lead => 'पाठ जो';

  @override
  String get campusStudent2Accent => 'जीवंत हों';

  @override
  String get campusStudent2Body =>
      'वीडियो पाठ देखें, नोट्स पढ़ें और अटकें तो शिक्षक से पूछें।';

  @override
  String get campusStudent3Lead => 'परीक्षाएँ, परिणाम';

  @override
  String get campusStudent3Accent => 'और पुरस्कार';

  @override
  String get campusStudent3Body =>
      'अपने अंक, प्रगति और हर उपलब्धि एक जगह देखें।';

  @override
  String get campusTeacher1Lead => 'आपकी कक्षा';

  @override
  String get campusTeacher1Accent => 'आपकी जेब में';

  @override
  String get campusTeacher1Body =>
      'समय-सारणी, कक्षाएँ और स्कूल के संदेश, आप जहाँ भी हों।';

  @override
  String get campusTeacher2Lead => 'हाज़िरी और अंक';

  @override
  String get campusTeacher2Accent => 'पलों में';

  @override
  String get campusTeacher2Body =>
      'बिना नेटवर्क के भी हाज़िरी लें - नेटवर्क मिलते ही अपने आप पहुँच जाती है।';

  @override
  String get campusTeacher3Lead => 'हर बच्चे की';

  @override
  String get campusTeacher3Accent => 'प्रगति, साफ़-साफ़';

  @override
  String get campusTeacher3Body =>
      'हर कक्षा का गृहकार्य, परीक्षाएँ और परिणाम एक नज़र में।';

  @override
  String get campusParent1Lead => 'अपने बच्चे के';

  @override
  String get campusParent1Accent => 'स्कूल के दिन से जुड़े रहें';

  @override
  String get campusParent1Body =>
      'हाज़िरी, गृहकार्य और स्कूल के संदेश, उसी पल।';

  @override
  String get campusParent2Lead => 'परिणाम, फ़ीस';

  @override
  String get campusParent2Accent => 'और रिपोर्ट';

  @override
  String get campusParent2Body =>
      'हर बच्चे के अंक, फ़ीस और रिपोर्ट कार्ड एक जगह।';

  @override
  String get campusParent3Lead => 'जानिए आपका';

  @override
  String get campusParent3Accent => 'बच्चा कैसा कर रहा है';

  @override
  String get campusParent3Body =>
      'विषयों और सत्रों की प्रगति, आसान शब्दों में।';

  @override
  String get campusReadyLead => 'शुरू करने के';

  @override
  String get campusReadyAccent => 'लिए तैयार?';

  @override
  String get campusReadyBody => 'स्कूल से मिली जानकारी से साइन इन करें।';

  @override
  String get onbNext => 'आगे';

  @override
  String get onb1Lead => 'कभी भी सीखें,';

  @override
  String get onb1Accent => 'कहीं भी';

  @override
  String get onb1Body =>
      'असली शिक्षकों के पाठ, वीडियो और नोट्स, सीधे आपके फ़ोन पर।';

  @override
  String get onb2Lead => 'दमदार';

  @override
  String get onb2Accent => 'सीखने के साधन';

  @override
  String get onb2Body =>
      'वीडियो पाठ, नोट्स, क्विज़ और शिक्षकों के जवाब, सब एक जगह।';

  @override
  String get onbToolVideo => 'वीडियो पाठ';

  @override
  String get onbToolNotes => 'नोट्स';

  @override
  String get onbToolQuiz => 'क्विज़';

  @override
  String get onbToolDoubts => 'सवाल';

  @override
  String get onb3Lead => 'प्रगति देखें, अभ्यास करें';

  @override
  String get onb3Accent => 'और सफल हों';

  @override
  String get onb3Body => 'अपने बच्चे की प्रगति देखें और रोज़ थोड़ा सीखते रहें।';

  @override
  String get onbReadyLead => 'सीखना';

  @override
  String get onbReadyAccent => 'शुरू करें?';

  @override
  String get onbReadyBody =>
      'पूरे भारत के विद्यार्थियों से जुड़ें और अपने लक्ष्य की ओर अगला कदम बढ़ाएँ।';

  @override
  String get onbSignIn => 'साइन इन';

  @override
  String get authLogin => 'लॉगिन';

  @override
  String get authSignUp => 'साइन अप';

  @override
  String get authWelcomeBack => 'फिर से स्वागत है 👋';

  @override
  String get authCreateLead => 'सीखना शुरू करने के लिए अपना खाता बनाएँ।';

  @override
  String learnPercentDone(int percent) {
    return '$percent% पूरा';
  }

  @override
  String get courseNotForSale =>
      'यह अलग से नहीं बिकता। स्कूल बच्चों को इस कोर्स में जोड़ता है।';

  @override
  String get courseHeld => 'यह कोर्स आपके पास है';

  @override
  String courseHeldBy(String name) {
    return 'यह कोर्स $name के पास है';
  }

  @override
  String get courseLessonsTitle => 'पाठ';

  @override
  String get courseNoLessons => 'इस कोर्स में अभी कोई पाठ नहीं है';

  @override
  String get courseLessonOptional => 'वैकल्पिक';

  @override
  String get courseLessonLocked => 'पिछले पाठ के बाद देखें';

  @override
  String courseProgress(int done, int total) {
    return '$total में से $done पाठ पूरे';
  }

  @override
  String get courseProgressUnknown => 'प्रगति अभी उपलब्ध नहीं';

  @override
  String courseWatched(int minutes) {
    return '$minutes मिनट देखा';
  }

  @override
  String get courseFinished => 'पूरा हुआ';

  @override
  String get courseDiscussion => 'चर्चा';

  @override
  String courseDiscussionArrives(String item) {
    return 'कोर्स की निगरानी वाली चर्चा $item के साथ आएगी।';
  }

  @override
  String get courseDiscussionLater =>
      'कोर्स की निगरानी वाली चर्चा जल्द आ रही है।';

  @override
  String get buyOpening => 'भुगतान खोला जा रहा है…';

  @override
  String get buyConfirming => 'भुगतान की जाँच हो रही है…';

  @override
  String buyPaid(String name) {
    return 'भुगतान हो गया। कोर्स अब $name के पास है।';
  }

  @override
  String get buyPaidSelf => 'भुगतान हो गया। कोर्स अब आपका है।';

  @override
  String buyInvoice(String number) {
    return 'चालान $number';
  }

  @override
  String get buyAwaitingBank =>
      'बैंक ने अभी भुगतान की पुष्टि नहीं की है। पुष्टि होते ही कोर्स खुल जाएगा, और आपसे दोबारा पैसे नहीं लिए जाएँगे।';

  @override
  String get buyCheckAgain => 'फिर से जाँचें';

  @override
  String get buyNotPaid => 'भुगतान पूरा नहीं हुआ। कोई पैसा नहीं कटा।';

  @override
  String get buyFailed =>
      'भुगतान विफल रहा। अगर आपके खाते से पैसा कटा है, तो बैंक उसे लौटा देगा।';

  @override
  String get buyOffline =>
      'आप ऑफ़लाइन हैं। खरीदने के लिए कनेक्शन चाहिए, और कोई पैसा नहीं कटा।';

  @override
  String get buyNotForSale => 'यह कोर्स अब बिक्री के लिए नहीं है।';

  @override
  String get buyAlreadyHeld => 'यह कोर्स पहले ही खरीदा जा चुका है।';

  @override
  String get buyForbidden =>
      'यह खाता कोर्स नहीं खरीद सकता। स्कूल कार्यालय से पूछें।';

  @override
  String get buyNeedsChild =>
      'किसी बच्चे के लिए कोर्स खरीदने के लिए पहले उसे इस खाते से जोड़ें।';

  @override
  String get lessonTitle => 'पाठ';

  @override
  String lessonOf(int number, int total) {
    return '$total में से पाठ $number';
  }

  @override
  String lessonMinutes(int minutes) {
    return '$minutes मिनट';
  }

  @override
  String lessonNext(String title) {
    return 'अगला: $title';
  }

  @override
  String get lessonPlay => 'चलाएँ';

  @override
  String get lessonPause => 'रोकें';

  @override
  String get lessonNotEntitledTitle => 'यह पाठ एक सशुल्क कोर्स का हिस्सा है';

  @override
  String get lessonNotEntitledBody => 'इसे देखने के लिए कोर्स खरीदें।';

  @override
  String get lessonBackToCourse => 'कोर्स पर वापस जाएँ';

  @override
  String get lessonErrorTitle => 'यह पाठ नहीं चल सका';

  @override
  String get lessonOfflineBody => 'कनेक्शन लौटने पर पाठ चलेगा।';

  @override
  String get lessonNoMediaTitle => 'इस पाठ का वीडियो अभी नहीं है';

  @override
  String get lessonNoMediaBody =>
      'शिक्षक ने इसे अभी अपलोड नहीं किया है। अपलोड होते ही यह यहाँ चलेगा।';

  @override
  String get lessonNotVideoTitle => 'अभी ऐप में नहीं चल सकता';

  @override
  String lessonNotVideoBody(String type) {
    return 'ऐप वीडियो पाठ चलाता है। यह $type है।';
  }

  @override
  String get lessonProgressKept =>
      'प्रगति इस फ़ोन पर सहेजी गई है और ऑनलाइन होने पर भेजी जाएगी।';

  @override
  String lessonProgressRefused(String name) {
    return '$name की प्रगति इस फ़ोन पर सहेजी गई है। स्कूल ने अभी इस खाते को इसे दर्ज करने की अनुमति नहीं दी है।';
  }

  @override
  String get lessonComplete => 'पाठ पूरा हुआ';

  @override
  String get taglineParent => 'आपके बच्चे का स्कूल का दिन, एक नज़र में।';

  @override
  String get taglineStudent =>
      'सीखें, अभ्यास करें, और देखें कि आप कितना आगे आए।';

  @override
  String get taglineTeacher => 'आपकी कक्षाएँ, आधे मिनट में।';

  @override
  String signInStep(int number, int total) {
    return 'चरण $number / $total';
  }

  @override
  String get greetingMorning => 'सुप्रभात';

  @override
  String get greetingAfternoon => 'नमस्ते';

  @override
  String get greetingEvening => 'शुभ संध्या';

  @override
  String get parentOf => 'अभिभावक';

  @override
  String get notifications => 'सूचनाएँ';

  @override
  String get account => 'खाता';

  @override
  String get designKit => 'डिज़ाइन किट';

  @override
  String childChosen(String name) {
    return '$name, अभी दिखाया जा रहा है';
  }

  @override
  String childChoose(String name) {
    return '$name को दिखाएँ';
  }

  @override
  String get navHome => 'होम';

  @override
  String get navToday => 'आज';

  @override
  String get navBus => 'बस';

  @override
  String get navFees => 'फ़ीस';

  @override
  String get navLearn => 'सीखें';

  @override
  String get navMessages => 'संदेश';

  @override
  String get navHomework => 'होमवर्क';

  @override
  String get navPractice => 'अभ्यास';

  @override
  String get navClass => 'कक्षा';

  @override
  String get navAttendance => 'हाज़िरी';

  @override
  String get navLibrary => 'लाइब्रेरी';

  @override
  String comingSoonTitle(String feature) {
    return 'जल्द ही: $feature';
  }

  @override
  String comingSoonBody(String item) {
    return 'ऐप का यह हिस्सा बन रहा है, और $item के साथ आएगा। यह भी बाकी ऐप की तरह ऑफ़लाइन चलेगा।';
  }

  @override
  String get comingSoonBodyLater =>
      'ऐप का यह हिस्सा बन रहा है। यह भी बाकी ऐप की तरह ऑफ़लाइन चलेगा।';

  @override
  String get homeLearningTitle => 'पढ़ाई';

  @override
  String get homeShortcutsTitle => 'शॉर्टकट';

  @override
  String get homeTodayTitle => 'आपका दिन';

  @override
  String insightCourseFinished(String name, String course) {
    return '$name ने $course पूरा किया';
  }

  @override
  String insightCourseNotStarted(String name, String course) {
    return '$name ने अभी $course शुरू नहीं किया है';
  }

  @override
  String insightCourseProgress(String name, int percent, String course) {
    return '$name ने $course का $percent% पूरा किया';
  }

  @override
  String insightCourseFinishedSelf(String course) {
    return 'आपने $course पूरा किया';
  }

  @override
  String insightCourseNotStartedSelf(String course) {
    return 'आपने अभी $course शुरू नहीं किया है';
  }

  @override
  String insightCourseProgressSelf(int percent, String course) {
    return 'आपने $course का $percent% पूरा किया';
  }

  @override
  String mirrorStale(String time) {
    return 'रीफ़्रेश नहीं हो सका · अंतिम अपडेट $time';
  }

  @override
  String offlineSince(String time) {
    return 'ऑफ़लाइन · $time तक सहेजी गई जानकारी';
  }

  @override
  String queuedCount(int count) {
    String _temp0 = intl.Intl.pluralLogic(
      count,
      locale: localeName,
      other: '$count भेजने के लिए रुके हैं',
      one: '1 भेजने के लिए रुका है',
    );
    return '$_temp0';
  }

  @override
  String get willSendOnline => 'ऑनलाइन होने पर भेजा जाएगा';

  @override
  String errorReference(String id) {
    return 'संदर्भ $id';
  }

  @override
  String get copyReference => 'संदर्भ कॉपी करें';

  @override
  String get copied => 'कॉपी हो गया';

  @override
  String get nothingWritten =>
      'कुछ भी सहेजा नहीं गया, इसलिए फिर कोशिश करना सुरक्षित है।';

  @override
  String get done => 'हो गया';

  @override
  String percentValue(int value) {
    return '$value प्रतिशत';
  }

  @override
  String deltaUp(String value) {
    return '$value बढ़ा';
  }

  @override
  String deltaDown(String value) {
    return '$value घटा';
  }

  @override
  String get deltaSame => 'कोई बदलाव नहीं';

  @override
  String get dayPresent => 'उपस्थित';

  @override
  String get dayAbsent => 'अनुपस्थित';

  @override
  String get dayLate => 'देर से';

  @override
  String get dayHoliday => 'छुट्टी';

  @override
  String get dayUpcoming => 'अभी नहीं';

  @override
  String get celebrateSkip => 'आगे बढ़ने के लिए कहीं भी टैप करें';

  @override
  String streakDays(int count) {
    String _temp0 = intl.Intl.pluralLogic(
      count,
      locale: localeName,
      other: 'लगातार $count दिन',
      one: 'लगातार 1 दिन',
    );
    return '$_temp0';
  }

  @override
  String get badgeEarned => 'मिल गया';

  @override
  String get badgeLocked => 'अभी नहीं मिला';

  @override
  String get chatYou => 'आप';

  @override
  String get chatToday => 'आज';

  @override
  String get chatYesterday => 'कल';

  @override
  String get chatTyping => 'लिख रहे हैं…';

  @override
  String chatTypingName(String name) {
    return '$name लिख रहे हैं…';
  }

  @override
  String get chatStatusQueued => 'भेजने के लिए रुका है';

  @override
  String get chatStatusSent => 'भेजा गया';

  @override
  String get chatStatusDelivered => 'पहुँच गया';

  @override
  String get chatStatusRead => 'पढ़ लिया गया';

  @override
  String get chatStatusFailed =>
      'नहीं भेजा गया। फिर कोशिश करने के लिए टैप करें।';

  @override
  String get chatEdited => 'संपादित';

  @override
  String get chatWithdrawn => 'यह संदेश वापस ले लिया गया';

  @override
  String chatVoiceNote(String duration) {
    return 'वॉइस संदेश, $duration';
  }

  @override
  String get chatPhoto => 'फ़ोटो';

  @override
  String get chatDocument => 'दस्तावेज़';

  @override
  String chatReplyingTo(String name) {
    return '$name को जवाब';
  }

  @override
  String get chatComposerHint => 'संदेश लिखें';

  @override
  String get chatAttach => 'फ़ाइल जोड़ें';

  @override
  String get chatRecordVoice => 'वॉइस संदेश रिकॉर्ड करें';

  @override
  String get chatSend => 'भेजें';

  @override
  String get chatCancelReply => 'जवाब रद्द करें';

  @override
  String get chatModerated => 'स्कूल की निगरानी में';

  @override
  String get chatModeratedBody => 'शिक्षक और स्कूल ऑफ़िस यह चैट पढ़ सकते हैं।';

  @override
  String get chatAnnouncementTitle => 'केवल घोषणाएँ';

  @override
  String get chatAnnouncementBody =>
      'यहाँ केवल शिक्षक पोस्ट करते हैं। आप पढ़ सकते हैं और प्रतिक्रिया दे सकते हैं।';

  @override
  String chatMembers(int count) {
    String _temp0 = intl.Intl.pluralLogic(
      count,
      locale: localeName,
      other: '$count सदस्य',
      one: '1 सदस्य',
    );
    return '$_temp0';
  }

  @override
  String get chatModerator => 'मॉडरेटर';

  @override
  String get chatPinned => 'पिन किया गया';

  @override
  String get chatMuted => 'म्यूट';

  @override
  String chatUnread(int count) {
    String _temp0 = intl.Intl.pluralLogic(
      count,
      locale: localeName,
      other: '$count नए संदेश',
      one: '1 नया संदेश',
    );
    return '$_temp0';
  }

  @override
  String get chatDraft => 'ड्राफ़्ट';

  @override
  String get chatOpen => 'खोलें';

  @override
  String chatReactions(int count, String emoji) {
    return '$count ने $emoji से प्रतिक्रिया दी';
  }

  @override
  String get dayPartial => 'दिन का कुछ हिस्सा';

  @override
  String get dayUnmarked => 'दर्ज नहीं';

  @override
  String get dayNoSchool => 'स्कूल बंद';

  @override
  String get parentOfflineNothingSaved =>
      'आप ऑफ़लाइन हैं, और यहाँ का कुछ भी अभी इस फ़ोन पर सहेजा नहीं गया है। सिग्नल मिलने पर फिर कोशिश करें।';

  @override
  String get parentComingTitle => 'जल्द ही ऐप में';

  @override
  String get parentComingBody =>
      'आपके स्कूल का सिस्टम अभी यह ऐप के साथ साझा नहीं करता। तब तक स्कूल कार्यालय मदद कर सकता है।';

  @override
  String get parentErrorTitle => 'यह लोड नहीं हो सका';

  @override
  String parentArrivesWith(String item) {
    return '$item के साथ आएगा';
  }

  @override
  String parentForChild(String name) {
    return '$name के लिए';
  }

  @override
  String parentVsExam(String change, String exam) {
    return '$exam से $change';
  }

  @override
  String get parentVsLastMonth => 'पिछले महीने से बदलाव';

  @override
  String parentResultsWas(String exam, String percent) {
    return '$exam में $percent';
  }

  @override
  String parentSinceExam(String exam) {
    return '$exam से बदलाव';
  }

  @override
  String get parentThisMonth => 'इस महीने';

  @override
  String get parentThisWeek => 'इस हफ़्ते';

  @override
  String parentLastMonthWas(String percent) {
    return 'पिछले महीने $percent';
  }

  @override
  String get parentPreviousMonth => 'पिछला महीना';

  @override
  String get parentNextMonth => 'अगला महीना';

  @override
  String get parentAttendanceLabel => 'उपस्थिति · इस हफ़्ते';

  @override
  String get parentAttendanceTitle => 'उपस्थिति';

  @override
  String get parentAttendanceRowSub => 'हर दिन, शिक्षक के नोट के साथ';

  @override
  String parentAttendanceWeekAll(String name) {
    return '$name इस हफ़्ते हर दिन स्कूल में थे';
  }

  @override
  String parentAttendanceWeekMissed(String name, int count) {
    String _temp0 = intl.Intl.pluralLogic(
      count,
      locale: localeName,
      other: '$name इस हफ़्ते $count दिन अनुपस्थित रहे',
      one: '$name इस हफ़्ते 1 दिन अनुपस्थित रहे',
    );
    return '$_temp0';
  }

  @override
  String parentAttendanceWeekPartial(String name, int count) {
    String _temp0 = intl.Intl.pluralLogic(
      count,
      locale: localeName,
      other: '$name इस हफ़्ते $count दिन कुछ समय अनुपस्थित रहे',
      one: '$name इस हफ़्ते एक दिन कुछ समय अनुपस्थित रहे',
    );
    return '$_temp0';
  }

  @override
  String parentAttendanceWeekLate(String name, int count) {
    String _temp0 = intl.Intl.pluralLogic(
      count,
      locale: localeName,
      other: '$name इस हफ़्ते $count बार देर से आए',
      one: '$name इस हफ़्ते एक बार देर से आए',
    );
    return '$_temp0';
  }

  @override
  String get parentAttendanceWeekNone => 'इस हफ़्ते अभी तक हाज़िरी नहीं ली गई';

  @override
  String parentAttendanceDaysMarked(int attended, int marked) {
    return '$marked में से $attended दिन स्कूल में';
  }

  @override
  String parentAttendanceLastWeek(int attended, int marked) {
    return 'पिछले हफ़्ते $marked में से $attended दिन';
  }

  @override
  String parentAttendanceClass(String percent) {
    return 'कक्षा: $percent';
  }

  @override
  String parentResultsClass(String percent) {
    return 'कक्षा का औसत $percent';
  }

  @override
  String parentAttendanceMonth(String percent) {
    return 'इस महीने $percent';
  }

  @override
  String parentAttendanceMonthVs(String percent, String previous) {
    return 'इस महीने $percent (पिछले महीने $previous)';
  }

  @override
  String parentAttendanceNone(String name) {
    return '$name की उपस्थिति अभी नहीं है';
  }

  @override
  String get parentAttendanceNoneSupport =>
      'कक्षा शिक्षक के हाज़िरी लेते ही हर दिन यहाँ दिखेगा।';

  @override
  String get parentAttendanceNotShared =>
      'उपस्थिति इस लॉगिन के साथ साझा नहीं है। स्कूल कार्यालय इसे बदल सकता है।';

  @override
  String get parentAttendanceOffline =>
      'आप ऑफ़लाइन हैं और हाज़िरी अभी इस फ़ोन तक नहीं पहुँची। अगली बार सिग्नल मिलते ही आ जाएगी।';

  @override
  String get parentSeeAttendance => 'उपस्थिति देखें';

  @override
  String get parentDaysAtSchool => 'दिन स्कूल में';

  @override
  String parentAttendanceToNote(String month) {
    return '$month में ध्यान दें';
  }

  @override
  String parentAttendanceAllPresent(String name) {
    return '$name इस महीने हाज़िरी वाले हर दिन उपस्थित थे।';
  }

  @override
  String get parentAttendanceMonthEmpty => 'इस महीने कोई हाज़िरी नहीं ली गई।';

  @override
  String get parentNoNote => 'शिक्षक का कोई नोट नहीं';

  @override
  String get parentAttendanceComparedNote =>
      'आपके बच्चे के अपने पिछले हफ़्तों और महीनों से तुलना। कक्षा का आँकड़ा अभी ऐप के साथ साझा नहीं है।';

  @override
  String parentAttendanceComparedClass(String percent) {
    return 'आपके बच्चे के अपने पिछले हफ़्तों और महीनों से तुलना। इस महीने पूरी कक्षा $percent समय स्कूल में रही।';
  }

  @override
  String get parentFeesLabel => 'फ़ीस';

  @override
  String get parentSeeFees => 'फ़ीस देखें';

  @override
  String parentFeesDue(String amount, String name) {
    return '$name के लिए $amount देना है';
  }

  @override
  String parentFeesOverdue(String amount, String name) {
    return '$name के $amount बकाया हैं';
  }

  @override
  String parentFeesClear(String name) {
    return '$name की फ़ीस पूरी जमा है';
  }

  @override
  String parentFeesOverdueDays(int count) {
    String _temp0 = intl.Intl.pluralLogic(
      count,
      locale: localeName,
      other: 'सबसे पुराना बिल $count दिन देर',
      one: 'सबसे पुराना बिल 1 दिन देर',
    );
    return '$_temp0';
  }

  @override
  String parentFeesDueBy(String date) {
    return 'अगली तारीख़ $date';
  }

  @override
  String get parentFeesNothingOverdue => 'अभी कुछ बकाया नहीं';

  @override
  String parentFeesBills(int count) {
    String _temp0 = intl.Intl.pluralLogic(
      count,
      locale: localeName,
      other: '$count बिल',
      one: '1 बिल',
    );
    return '$_temp0';
  }

  @override
  String parentFeesOwedInAll(String amount) {
    return 'कुल $amount';
  }

  @override
  String parentFeesYear(String collected, String billed, String year) {
    return 'परिवार ने $year के $billed में से $collected जमा किए';
  }

  @override
  String get parentFeesNoneBilled => 'इस साल अभी कोई बिल नहीं बना।';

  @override
  String get parentFeesNotShared =>
      'फ़ीस इस लॉगिन के साथ साझा नहीं है। स्कूल कार्यालय इसे बदल सकता है।';

  @override
  String parentFeesYearLabel(String year) {
    return 'शैक्षणिक वर्ष $year';
  }

  @override
  String get parentFeesFamilyLabel => 'आपका परिवार · देना है';

  @override
  String parentFeesToPay(String amount) {
    return '$amount देना है';
  }

  @override
  String get parentFeesAllPaid => 'सब जमा है';

  @override
  String get parentFeesNothingToPay => 'अभी कुछ देना नहीं है';

  @override
  String parentFeesPaidShare(String collected, String billed, String percent) {
    return 'इस साल $billed में से $collected जमा · $percent';
  }

  @override
  String get parentFeesByChild => 'हर बच्चे की';

  @override
  String get parentFeesChildClear => 'पूरी जमा';

  @override
  String get parentFeesHowPaid =>
      'भुगतान स्कूल के भुगतान साथी से सीधे स्कूल को जाता है। ऐप आपका पैसा कभी नहीं रखता।';

  @override
  String parentFeesFor(String name) {
    return '$name की फ़ीस';
  }

  @override
  String get parentFeesNotYourChild =>
      'यह बच्चा आपके लॉगिन से जुड़ा नहीं है। ग़लत हो तो स्कूल कार्यालय से पूछें।';

  @override
  String get parentToPay => 'देना है';

  @override
  String get parentPaid => 'जमा';

  @override
  String get parentDue => 'देय';

  @override
  String get parentOverdue => 'बकाया';

  @override
  String get parentPartPaid => 'आंशिक जमा';

  @override
  String get parentVoided => 'रद्द';

  @override
  String get parentPending => 'लंबित';

  @override
  String get parentFailed => 'विफल';

  @override
  String get parentRefunded => 'वापस';

  @override
  String get parentBillsTitle => 'बिल';

  @override
  String get parentBillsNone => 'इस साल कोई बिल नहीं';

  @override
  String get parentBillsNoneBody =>
      'स्कूल जब किसी टर्म की फ़ीस का बिल बनाएगा, वह यहाँ दिखेगा।';

  @override
  String get parentBillsComingTitle => 'हर बिल यहाँ दिखेगा';

  @override
  String get parentBillsComingBody =>
      'आपके स्कूल का सिस्टम अभी हर बिल ऐप के साथ साझा नहीं करता। ऊपर का कुल सही है; किसी भी बिल की प्रति स्कूल कार्यालय से मिल सकती है।';

  @override
  String parentBillOwed(String amount, String date) {
    return '$amount, $date तक';
  }

  @override
  String parentBillPaidOf(String amount) {
    return '$amount जमा';
  }

  @override
  String get parentReceiptsTitle => 'रसीदें';

  @override
  String get parentReceiptsNone => 'अभी कोई भुगतान नहीं';

  @override
  String get parentReceiptsNoneBody =>
      'आपका हर भुगतान उसकी रसीद के साथ यहाँ दिखेगा।';

  @override
  String get parentReceiptsComingTitle => 'रसीदें यहाँ दिखेंगी';

  @override
  String get parentReceiptsComingBody =>
      'आपके स्कूल का सिस्टम अभी भुगतान का इतिहास ऐप के साथ साझा नहीं करता। हर रसीद स्कूल भी आपको भेजता है।';

  @override
  String parentReceiptRef(String reference) {
    return 'संदर्भ $reference';
  }

  @override
  String get parentMethodUpi => 'UPI';

  @override
  String get parentMethodCard => 'कार्ड';

  @override
  String get parentMethodNetbanking => 'नेट बैंकिंग';

  @override
  String get parentMethodCash => 'कार्यालय में नकद';

  @override
  String parentPayAmount(String amount) {
    return '$amount भरें';
  }

  @override
  String parentPayDescription(String what, String name) {
    return '$what · $name';
  }

  @override
  String get parentPayInSheet => 'भुगतान विंडो में भुगतान पूरा करें।';

  @override
  String get parentPayConfirming =>
      'स्कूल से पुष्टि हो रही है कि भुगतान पहुँचा…';

  @override
  String parentPayDone(String amount) {
    return '$amount जमा हो गए। रसीद आ रही है।';
  }

  @override
  String get parentPayAwaiting =>
      'आपका बैंक अभी पुष्टि कर रहा है। स्कूल को मिलते ही यहाँ दिखेगा - दोबारा भुगतान न करें।';

  @override
  String get parentPayCheckAgain => 'फिर से देखें';

  @override
  String get parentPayFailed => 'भुगतान नहीं हुआ। कोई पैसा नहीं कटा।';

  @override
  String get parentPayClosed => 'भुगतान से पहले बंद हो गया। कोई पैसा नहीं कटा।';

  @override
  String get parentPayNothingDue => 'इस बच्चे का अभी कुछ देय नहीं है।';

  @override
  String get parentPayNotAllowedTitle => 'ऐप में भुगतान अभी चालू नहीं है';

  @override
  String get parentPayNotAllowedBody =>
      'आपके स्कूल ने अभिभावकों के लिए ऐप में फ़ीस भुगतान चालू नहीं किया है। स्कूल कार्यालय में या स्कूल के भेजे लिंक से भुगतान करें, वह यहाँ दिखेगा।';

  @override
  String get parentPayUnavailableTitle => 'ऐप में भुगतान जल्द आ रहा है';

  @override
  String get parentPayUnavailableBody =>
      'ऊपर की राशि सही है। जब तक यहाँ भुगतान न हो सके, स्कूल कार्यालय में या स्कूल के भेजे लिंक से भुगतान करें।';

  @override
  String get parentPayOffline =>
      'आप ऑफ़लाइन हैं। भुगतान फ़ोन पर रुकता नहीं, इसलिए कुछ नहीं कटा। सिग्नल मिलने पर फिर कोशिश करें।';

  @override
  String get parentPayAlreadyPaid =>
      'यह बिल पहले ही पूरा जमा है, या इसकी बाकी राशि एक ऐसे भुगतान में है जो अभी पूरा नहीं हुआ।';

  @override
  String get parentPayNotPayable =>
      'यह बिल अभी नहीं भरा जा सकता। स्कूल कार्यालय कारण बता सकता है।';

  @override
  String get parentPayNothingCharged => 'कुछ नहीं कटा।';

  @override
  String get parentPaySheetTitle => 'कितना भुगतान करें';

  @override
  String parentPayLeft(String amount) {
    return 'बाकी भुगतान: $amount';
  }

  @override
  String parentPayHeldInProgress(String amount) {
    return '$amount एक ऐसे भुगतान में है जो अभी पूरा नहीं हुआ, इसलिए यहाँ नहीं गिना गया।';
  }

  @override
  String get parentPayAmountLabel => 'राशि';

  @override
  String parentPayAmountHelp(String amount) {
    return '₹1 से $amount तक कोई भी राशि';
  }

  @override
  String get parentPayAmountEmpty => 'राशि लिखें।';

  @override
  String get parentPayAmountMalformed =>
      'रुपये में लिखें, जैसे 1500 या 1500.50।';

  @override
  String get parentPayAmountTooSmall => 'सबसे छोटा भुगतान ₹1 है।';

  @override
  String parentPayAmountTooBig(String amount) {
    return 'यह बाकी $amount से ज़्यादा है।';
  }

  @override
  String parentPayAll(String amount) {
    return 'पूरे $amount भरें';
  }

  @override
  String get parentPayWithUpi => 'UPI से भरें';

  @override
  String parentPayAmountWithUpi(String amount) {
    return 'UPI से $amount भरें';
  }

  @override
  String get parentPayUpiApps =>
      'इस फ़ोन पर GPay, PhonePe, Paytm या कोई भी UPI ऐप खुलेगा। वहाँ अपने UPI PIN से भुगतान स्वीकार करें।';

  @override
  String get parentPayAllInProgress =>
      'इस बिल की बाकी राशि एक ऐसे भुगतान में है जो अभी पूरा नहीं हुआ। अगर वह नहीं होता, तो लगभग आधे घंटे में आप यहाँ फिर से भुगतान कर सकते हैं।';

  @override
  String get parentInProgressTitle => 'जारी भुगतान';

  @override
  String parentInProgressStarted(String time) {
    return '$time पर शुरू';
  }

  @override
  String get parentInProgressNote =>
      'आपके बैंक ने अभी इनकी पुष्टि नहीं की है, इसलिए दोबारा भुगतान न करें। स्कूल को मिलते ही हर भुगतान रसीदों में चला जाएगा; जो भुगतान नहीं होता उसमें कोई पैसा नहीं कटता और वह इस सूची से हट जाता है।';

  @override
  String get parentResultsLabel => 'परिणाम';

  @override
  String parentResultsLabelExam(String exam) {
    return 'परिणाम · $exam';
  }

  @override
  String get parentResultsTitle => 'परिणाम और रिपोर्ट कार्ड';

  @override
  String get parentResultsRowSub => 'हर परीक्षा, हर विषय';

  @override
  String parentResultsScored(String name, String percent, String exam) {
    return '$name ने $exam में $percent पाए';
  }

  @override
  String parentResultsOut(String name, String exam) {
    return '$name के $exam के परिणाम आ गए';
  }

  @override
  String parentResultsNone(String name) {
    return '$name के अभी कोई परिणाम नहीं';
  }

  @override
  String get parentResultsNoneSupport =>
      'स्कूल के प्रकाशित करते ही अंक दिखेंगे।';

  @override
  String get parentResultsEmptyBody =>
      'स्कूल जब किसी परीक्षा के अंक प्रकाशित करेगा, वह हर विषय के रिपोर्ट कार्ड के साथ यहाँ दिखेगी।';

  @override
  String parentResultsBest(String subject, String mark) {
    return '$subject में सबसे अच्छा ($mark)';
  }

  @override
  String parentResultsNeedsSupport(int count) {
    String _temp0 = intl.Intl.pluralLogic(
      count,
      locale: localeName,
      other: '$count विषयों में मदद चाहिए',
      one: '1 विषय में मदद चाहिए',
    );
    return '$_temp0';
  }

  @override
  String parentResultsSubjects(int count) {
    String _temp0 = intl.Intl.pluralLogic(
      count,
      locale: localeName,
      other: '$count विषय',
      one: '1 विषय',
    );
    return '$_temp0';
  }

  @override
  String parentResultsTrend(String values) {
    return 'परीक्षाओं में अंक: $values';
  }

  @override
  String get parentSeeResults => 'रिपोर्ट कार्ड देखें';

  @override
  String get parentResultsNotShared =>
      'परिणाम इस लॉगिन के साथ साझा नहीं हैं। स्कूल कार्यालय इसे बदल सकता है।';

  @override
  String get parentResultsExams => 'परीक्षाएँ';

  @override
  String parentResultsExamSub(int count, String date) {
    String _temp0 = intl.Intl.pluralLogic(
      count,
      locale: localeName,
      other: '$count विषय · $date को प्रकाशित',
      one: '1 विषय · $date को प्रकाशित',
    );
    return '$_temp0';
  }

  @override
  String get parentResultsAcross => 'सभी परीक्षाओं में';

  @override
  String parentResultsUp(String name, String change, String exam) {
    return '$exam से $name $change आगे हैं';
  }

  @override
  String parentResultsDown(String name, String change, String exam) {
    return '$exam से $name $change पीछे हैं';
  }

  @override
  String parentResultsSteady(String name) {
    return '$name स्थिर हैं';
  }

  @override
  String parentResultsRange(String low, String high, int count) {
    return '$count परीक्षाओं में $low से $high के बीच';
  }

  @override
  String get parentReportTitle => 'रिपोर्ट कार्ड';

  @override
  String get parentReportOverall => 'कुल';

  @override
  String parentReportTotal(String marks, String total) {
    return '$total में से $marks अंक';
  }

  @override
  String get parentReportTotalLabel => 'कुल अंक';

  @override
  String parentReportAbsences(int count) {
    String _temp0 = intl.Intl.pluralLogic(
      count,
      locale: localeName,
      other: '$count पेपर में अनुपस्थित',
      one: '1 पेपर में अनुपस्थित',
    );
    return '$_temp0';
  }

  @override
  String get parentReportSubjects => 'विषय';

  @override
  String parentReportSignedOff(String names) {
    return '$names द्वारा स्वीकृत';
  }

  @override
  String parentReportScale(String scale) {
    return '$scale पर ग्रेड';
  }

  @override
  String parentReportPublished(String date) {
    return '$date को प्रकाशित';
  }

  @override
  String get parentReportGoneTitle => 'यह रिपोर्ट कार्ड उपलब्ध नहीं है';

  @override
  String get parentReportGoneBody =>
      'यह किसी और बच्चे का हो सकता है, या स्कूल इसे सुधार रहा है। दोबारा प्रकाशित होते ही वापस आएगा।';

  @override
  String parentMarksOf(String marks, String total) {
    return '$marks / $total';
  }

  @override
  String get parentNotPassed => 'उत्तीर्ण अंक से कम';

  @override
  String parentTeacherRemark(String remark) {
    return '“$remark”';
  }

  @override
  String get parentMessagesLabel => 'संदेश';

  @override
  String get parentMessagesNone => 'सब पढ़ लिया गया है';

  @override
  String get parentMessagesNoneSupport =>
      'शिक्षकों और स्कूल के नए संदेश यहाँ दिखेंगे।';

  @override
  String get parentMessagesSupport => 'आपके बच्चों के शिक्षकों और स्कूल से';

  @override
  String get parentDayLabel => 'आज की समय-सारणी';

  @override
  String parentDayLessons(String name, int count) {
    String _temp0 = intl.Intl.pluralLogic(
      count,
      locale: localeName,
      other: '$count कक्षाएँ',
      one: '1 कक्षा',
    );
    return 'आज $name की $_temp0 हैं';
  }

  @override
  String parentDayHours(String from, String to) {
    return '$from से $to तक';
  }

  @override
  String parentDayStarts(String from, String to, String subject) {
    return '$from से $to तक · शुरुआत $subject से';
  }

  @override
  String parentDayAlso(String title) {
    return 'आज यह भी: $title';
  }

  @override
  String parentDayClosed(String title) {
    return 'आज स्कूल बंद है: $title';
  }

  @override
  String parentDayClosedSupport(String name) {
    return 'आज $name की कोई कक्षा नहीं है।';
  }

  @override
  String parentDayNone(String name) {
    return 'आज $name की कोई कक्षा नहीं';
  }

  @override
  String get parentDayNoneSupport =>
      'आज की समय-सारणी में कुछ नहीं है। हो सकता है स्कूल ने उसे अभी प्रकाशित न किया हो।';

  @override
  String get parentDayNotShared =>
      'समय-सारणी इस लॉगिन के साथ साझा नहीं है। स्कूल कार्यालय इसे बदल सकता है।';

  @override
  String get parentDayOffline =>
      'आज की समय-सारणी के लिए कनेक्शन चाहिए। ऑनलाइन होते ही वह यहाँ दिखेगी।';

  @override
  String get parentOpenMessages => 'संदेश खोलें';

  @override
  String get parentHomeworkLabel => 'गृहकार्य';

  @override
  String parentHomeworkDue(String name, int count) {
    String _temp0 = intl.Intl.pluralLogic(
      count,
      locale: localeName,
      other: '$name के $count गृहकार्य बाकी हैं',
      one: '$name का 1 गृहकार्य बाकी है',
    );
    return '$_temp0';
  }

  @override
  String parentHomeworkNone(String name) {
    return '$name का कोई गृहकार्य बाकी नहीं';
  }

  @override
  String parentHomeworkOverdue(int count) {
    String _temp0 = intl.Intl.pluralLogic(
      count,
      locale: localeName,
      other: '$count की तारीख़ निकल गई',
      one: '1 की तारीख़ निकल गई',
    );
    return '$_temp0';
  }

  @override
  String parentHomeworkNext(String title, String date) {
    return 'अगला: $title, $date';
  }

  @override
  String get parentHomeworkComing => 'पढ़ाई वाले अपडेट के साथ आएगा';

  @override
  String get parentNoticesTitle => 'सूचनाएँ';

  @override
  String get parentNoticesRowSub => 'स्कूल की घोषणाएँ';

  @override
  String get parentNoticesNone => 'अभी कोई सूचना नहीं';

  @override
  String get parentNoticesNoneBody =>
      'स्कूल जब कोई घोषणा करेगा - छुट्टी, बैठक, समय में बदलाव - वह यहाँ दिखेगी।';

  @override
  String get parentNoticesNotShared =>
      'सूचनाएँ इस लॉगिन के साथ साझा नहीं हैं। स्कूल कार्यालय इसे बदल सकता है।';

  @override
  String parentNoticeBy(String author, String time) {
    return '$author · $time';
  }

  @override
  String get parentBusComingTitle => 'लाइव बस ट्रैकिंग आ रही है';

  @override
  String parentBusComingBody(String name) {
    return 'जल्द ही आप यहीं देख पाएँगे कि $name की बस कहाँ है, आपके स्टॉप से कितनी दूर है, और $name कब चढ़े और उतरे।';
  }

  @override
  String get parentBusComingBodyAny =>
      'जल्द ही आप यहीं देख पाएँगे कि आपके बच्चे की बस कहाँ है, आपके स्टॉप से कितनी दूर है, और वे कब चढ़े और उतरे।';

  @override
  String get parentBusWhatYouSee => 'आप क्या देखेंगे';

  @override
  String get parentBusLive => 'नक्शे पर बस, लाइव';

  @override
  String get parentBusLiveSub => 'चलते समय हर कुछ सेकंड में अपडेट';

  @override
  String get parentBusNear => 'आपके स्टॉप से पहले सूचना';

  @override
  String get parentBusNearSub =>
      '\"2 स्टॉप दूर\", ताकि धूप में इंतज़ार न करना पड़े';

  @override
  String get parentBusBoarded => 'चढ़े और उतरे';

  @override
  String get parentBusBoardedSub => 'जब बस में आपके बच्चे का कार्ड पढ़ा जाए';

  @override
  String get parentBusMeanwhile =>
      'तब तक रूट, स्टॉप और समय स्कूल कार्यालय से मिल सकते हैं।';

  @override
  String get parentBusPicture => 'घर से स्कूल जाती हुई एक बस';

  @override
  String studentTodayGreeting(String greeting, String name) {
    return '$greeting, $name';
  }

  @override
  String get studentTodayError => 'आज की जानकारी लोड नहीं हुई';

  @override
  String get studentOfflineBody =>
      'इसके लिए इंटरनेट चाहिए। ऑनलाइन होते ही यह लोड हो जाएगा।';

  @override
  String get studentNoPermissionBody =>
      'छात्र के लॉगिन पर क्या दिखे, यह आपका स्कूल तय करता है। इसके बारे में अपने कक्षा शिक्षक से पूछें।';

  @override
  String get studentNotPupilTitle => 'यह लॉगिन अभी किसी छात्र से जुड़ा नहीं है';

  @override
  String get studentNotPupilBody =>
      'जब आपका स्कूल इस लॉगिन को आपके रिकॉर्ड से जोड़ देगा, तब आपकी समय-सारणी और परिणाम यहाँ दिखेंगे। आपके कोर्स अभी से चलते हैं।';

  @override
  String get studentReadError =>
      'यह लोड नहीं हो सका। कुछ भी बदला नहीं गया - थोड़ी देर में फिर से कोशिश करें।';

  @override
  String get studentComingSoonBody =>
      'ऐप का यह हिस्सा जल्द आ रहा है। यह भी बाकी ऐप की तरह ऑफ़लाइन चलेगा।';

  @override
  String get studentYourDay => 'आपका दिन';

  @override
  String get studentFullWeek => 'पूरा हफ़्ता';

  @override
  String studentDayLabel(String day) {
    return 'आज · $day';
  }

  @override
  String studentNowOn(String subject, String time) {
    return 'अभी $subject चल रहा है, $time तक';
  }

  @override
  String studentNextUp(String subject, String time) {
    return 'अगला $subject है, $time बजे';
  }

  @override
  String studentThenNext(String subject, String time) {
    return 'फिर $time बजे $subject';
  }

  @override
  String studentLessonsLeft(int left, int total) {
    return '$total में से $left कक्षाएँ बाकी';
  }

  @override
  String get studentDayDone => 'आज की सारी कक्षाएँ हो गईं';

  @override
  String get studentNoLessonsToday => 'आज कोई कक्षा नहीं है';

  @override
  String studentNextSchoolDay(String subject, String day, String time) {
    return 'अगली कक्षा: $subject, $day को $time बजे';
  }

  @override
  String studentDayRing(int done, int total) {
    return 'आज $total में से $done कक्षाएँ हो गईं';
  }

  @override
  String get studentLessonUnnamed => 'कक्षा';

  @override
  String get studentNow => 'अभी';

  @override
  String get studentBreak => 'अवकाश';

  @override
  String get studentFreePeriod => 'खाली पीरियड';

  @override
  String get studentTimetableTitle => 'समय-सारणी';

  @override
  String get studentTimetableError => 'आपकी समय-सारणी लोड नहीं हुई';

  @override
  String get studentTimetableEmptyTitle => 'अभी कोई समय-सारणी नहीं';

  @override
  String get studentTimetableEmptyBody =>
      'स्कूल के प्रकाशित करते ही आपकी समय-सारणी यहाँ दिखेगी।';

  @override
  String studentTimetableNoDay(String day) {
    return '$day को कोई कक्षा नहीं';
  }

  @override
  String studentTimetableDay(String day, int count, String from, String to) {
    String _temp0 = intl.Intl.pluralLogic(
      count,
      locale: localeName,
      other: '$count कक्षाएँ',
      one: '1 कक्षा',
    );
    return '$day · $_temp0, $from से $to तक';
  }

  @override
  String get studentHomeworkLabel => 'गृहकार्य · इस हफ़्ते';

  @override
  String studentHomeworkDue(int count) {
    String _temp0 = intl.Intl.pluralLogic(
      count,
      locale: localeName,
      other: '$count गृहकार्य जमा करने हैं',
      one: '1 गृहकार्य जमा करना है',
    );
    return '$_temp0';
  }

  @override
  String studentHomeworkNext(String subject, String title, String due) {
    return 'अगला: $subject · $title, $due';
  }

  @override
  String get studentHomeworkAllDone => 'आपका सारा गृहकार्य पूरा है';

  @override
  String get studentHomeworkNothingDue => 'अगले 7 दिनों में कुछ जमा नहीं करना';

  @override
  String studentHomeworkHandedIn(int done, int total) {
    return '$total में से $done जमा किए';
  }

  @override
  String get studentHomeworkOpen => 'गृहकार्य खोलें';

  @override
  String get studentHomeworkError => 'गृहकार्य लोड नहीं हुआ';

  @override
  String get studentAllDone => 'सब पूरा';

  @override
  String get studentDueToday => 'आज जमा करना है';

  @override
  String get studentDueTomorrow => 'कल जमा करना है';

  @override
  String studentDueOn(String day) {
    return '$day को जमा करना है';
  }

  @override
  String get studentOverdue => 'समय निकल गया';

  @override
  String studentDueTodayCount(int count) {
    return 'आज $count जमा करने हैं';
  }

  @override
  String studentOverdueCount(int count) {
    return '$count की तारीख निकल गई';
  }

  @override
  String get studentStreakLabel => 'पढ़ाई का सिलसिला';

  @override
  String studentStreakSentence(int count) {
    String _temp0 = intl.Intl.pluralLogic(
      count,
      locale: localeName,
      other: 'लगातार $count दिन पढ़ाई',
      one: 'लगातार 1 दिन पढ़ाई',
      zero: 'आज से सिलसिला शुरू करें',
    );
    return '$_temp0';
  }

  @override
  String get studentStreakTodayDone => 'आज का दिन गिना गया - कल फिर मिलते हैं';

  @override
  String get studentStreakKeepGoing => 'सिलसिला बनाए रखने के लिए आज कुछ पढ़ें';

  @override
  String studentStreakBest(int count) {
    return 'आपका सबसे अच्छा: $count दिन';
  }

  @override
  String get studentStreakPersonalBest => 'अब तक का सबसे अच्छा';

  @override
  String studentStreakWeek(int count) {
    return 'पिछले 7 में से $count दिन पढ़ाई की';
  }

  @override
  String studentStreakCelebrateTitle(int count) {
    return 'लगातार $count दिन!';
  }

  @override
  String studentStreakCelebrateBody(int count) {
    return 'आपने लगातार $count दिन कुछ नया सीखा। ऐसे ही आगे बढ़ते रहें!';
  }

  @override
  String get studentResultsTitle => 'परिणाम';

  @override
  String studentResultsLabel(String exam) {
    return 'परिणाम · $exam';
  }

  @override
  String studentResultsOut(String exam) {
    return 'आपके $exam के परिणाम आ गए हैं';
  }

  @override
  String studentStrongest(String subject, String exam) {
    return '$exam में $subject आपका सबसे मज़बूत विषय है';
  }

  @override
  String studentOverallWas(String overall, String previous, String before) {
    return 'कुल $overall · $previous में $before था';
  }

  @override
  String studentOverallOnly(String overall, int count) {
    String _temp0 = intl.Intl.pluralLogic(
      count,
      locale: localeName,
      other: '$count विषयों में कुल $overall',
      one: '1 विषय में कुल $overall',
    );
    return '$_temp0';
  }

  @override
  String get studentSeeResults => 'सभी परिणाम देखें';

  @override
  String get studentResultsEmptyTitle => 'अभी कोई परिणाम नहीं';

  @override
  String get studentResultsEmptyBody =>
      'विभागाध्यक्ष की मंज़ूरी के बाद, जैसे ही शिक्षक परिणाम प्रकाशित करेंगे, वे यहाँ दिखेंगे।';

  @override
  String get studentResultsNoPermissionTitle =>
      'आपके लॉगिन पर अभी परिणाम नहीं खुले हैं';

  @override
  String get studentResultsNoPermissionBody =>
      'छात्र के लॉगिन पर क्या दिखे, यह आपका स्कूल तय करता है। इसके बारे में अपने कक्षा शिक्षक से पूछें।';

  @override
  String get studentResultsError => 'परिणाम लोड नहीं हुए';

  @override
  String studentExamOverall(String exam) {
    return '$exam · कुल';
  }

  @override
  String studentScored(String overall, String exam) {
    return '$exam में आपके कुल $overall आए';
  }

  @override
  String studentVsPrevious(String previous, String before) {
    return '$previous: $before';
  }

  @override
  String studentStrongestLine(String subject) {
    return 'सबसे मज़बूत: $subject';
  }

  @override
  String studentOverallTrend(String values) {
    return 'परीक्षाओं में कुल: $values';
  }

  @override
  String get studentBySubject => 'हर विषय';

  @override
  String studentSubjectTrend(String subject, String values) {
    return 'परीक्षाओं में $subject: $values';
  }

  @override
  String studentNextBand(String points, String grade) {
    return '$points और लाने पर $grade';
  }

  @override
  String get studentTopBand => 'सबसे ऊँचा ग्रेड - ऐसे ही बनाए रखें';

  @override
  String get studentAbsent => 'अनुपस्थित';

  @override
  String get studentAbsentBody => 'इस पेपर के अंक नहीं हैं';

  @override
  String get studentNoGrade => 'ग्रेड नहीं';

  @override
  String studentTeacherSays(String remark) {
    return '“$remark”';
  }

  @override
  String get studentGradeMeaningTitle => 'आपके ग्रेड का मतलब';

  @override
  String get studentGradeMeaningBody =>
      'आपका ग्रेड आपके प्रतिशत से तय होता है, उस पैमाने पर जो परिणाम प्रकाशित होते समय आपके स्कूल में लागू था।';

  @override
  String get studentGradeMeaningError => 'ग्रेड का पैमाना लोड नहीं हुआ';

  @override
  String studentScaleName(String name, int revision) {
    return '$name · संस्करण $revision';
  }

  @override
  String studentGradeRange(String from, String to) {
    return '$from–$to%';
  }

  @override
  String studentGradePoint(String point) {
    return 'ग्रेड पॉइंट $point';
  }

  @override
  String get studentBelowPass => 'पास अंक से कम';

  @override
  String get studentNoticesTitle => 'स्कूल से';

  @override
  String get studentSeeAll => 'सभी देखें';

  @override
  String get studentNoticesEmptyTitle => 'अभी कोई सूचना नहीं';

  @override
  String get studentNoticesEmptyBody =>
      'आपके स्कूल और कक्षा शिक्षक की सूचनाएँ यहाँ दिखेंगी।';

  @override
  String get studentNoticesError => 'सूचनाएँ लोड नहीं हुईं';

  @override
  String studentNoticeFrom(String from, String when) {
    return '$from · $when';
  }

  @override
  String get studentPinned => 'पिन किया गया';

  @override
  String studentPostedToday(String time) {
    return 'आज, $time';
  }

  @override
  String get studentPostedYesterday => 'कल';

  @override
  String get studentClassError => 'आपकी कक्षा की जानकारी लोड नहीं हुई';

  @override
  String get studentClassUnplaced => 'अभी किसी कक्षा में नहीं';

  @override
  String studentClassAdmission(String number) {
    return 'प्रवेश संख्या $number';
  }

  @override
  String get studentClassInsightLabel => 'आपकी कक्षा · हर हफ़्ते';

  @override
  String studentClassWeek(String subjects, String teachers) {
    return '$teachers के साथ $subjects';
  }

  @override
  String studentSubjectsCount(int count) {
    String _temp0 = intl.Intl.pluralLogic(
      count,
      locale: localeName,
      other: '$count विषय',
      one: '1 विषय',
    );
    return '$_temp0';
  }

  @override
  String studentTeachersCount(int count) {
    String _temp0 = intl.Intl.pluralLogic(
      count,
      locale: localeName,
      other: '$count शिक्षकों',
      one: '1 शिक्षक',
    );
    return '$_temp0';
  }

  @override
  String studentLessonsAWeek(int count) {
    String _temp0 = intl.Intl.pluralLogic(
      count,
      locale: localeName,
      other: 'हफ़्ते में $count कक्षाएँ',
      one: 'हफ़्ते में 1 कक्षा',
    );
    return '$_temp0';
  }

  @override
  String studentMostOften(String subject, int count) {
    return 'सबसे ज़्यादा $subject ($count)';
  }

  @override
  String studentSubjectLoad(String subject, int count) {
    return '$subject: हफ़्ते में $count';
  }

  @override
  String get studentTeachersTitle => 'आपके शिक्षक';

  @override
  String get studentTeachersEmpty =>
      'समय-सारणी में नाम आते ही आपके शिक्षक यहाँ दिखेंगे।';

  @override
  String get studentClassAndSchool => 'कक्षा और स्कूल';

  @override
  String get studentRowTimetable => 'पूरा हफ़्ता, पीरियड दर पीरियड';

  @override
  String get studentRowResults => 'हर परीक्षा, हर विषय';

  @override
  String get studentRowNotices => 'आपके स्कूल और कक्षा शिक्षक की ओर से';

  @override
  String get studentClassmatesNote =>
      'सहपाठियों की सूची यहाँ नहीं है: हर छात्र का रिकॉर्ड सिर्फ़ उसका और उसके परिवार का है।';

  @override
  String get studentAskParentTitle => 'यह कोर्स लेने के लिए माता-पिता से कहें';

  @override
  String get studentAskParentBody =>
      'कोर्स माता-पिता या आपका स्कूल खरीदते हैं। उन्हें उनके ऐप में यह कोर्स दिखाएँ।';

  @override
  String get studentBuyCheckFailed =>
      'यह कोर्स कौन खरीद सकता है, इसकी जाँच नहीं हो सकी। कुछ नहीं खरीदा गया - फिर से कोशिश करें।';

  @override
  String get teacherOfflineBody =>
      'फ़ोन के एक बार जुड़ते ही आपकी कक्षाएँ यहाँ दिखेंगी। उसके बाद वे बिना सिग्नल के भी चलती हैं।';

  @override
  String get teacherErrorTitle => 'आपकी कक्षाएँ लोड नहीं हो सकीं';

  @override
  String get teacherErrorBody =>
      'स्कूल के सर्वर ने ठीक से जवाब नहीं दिया। इस फ़ोन पर कुछ नहीं बदला, इसलिए फिर से कोशिश करना सुरक्षित है।';

  @override
  String get teacherNoPermissionBody =>
      'आपकी भूमिका में हाज़िरी या छात्र रिकॉर्ड शामिल नहीं हैं। स्कूल के एडमिन इन्हें आपकी भूमिका में जोड़ सकते हैं।';

  @override
  String get teacherNoSectionsTitle => 'अभी कोई कक्षा नहीं';

  @override
  String get teacherNoSectionsBody =>
      'स्कूल ऑफ़िस जब आपकी पढ़ाई जाने वाली कक्षा में बच्चों को रखेगा, तब आपके सेक्शन यहाँ दिखेंगे।';

  @override
  String get teacherNoStudentsYet => 'आपके सेक्शन में अभी कोई बच्चा नहीं है';

  @override
  String get teacherRegistersLabel => 'हाज़िरी रजिस्टर · आज';

  @override
  String get teacherRegistersAllTaken => 'आज के सभी रजिस्टर ले लिए गए हैं';

  @override
  String teacherRegistersNone(int total) {
    String _temp0 = intl.Intl.pluralLogic(
      total,
      locale: localeName,
      other: 'आपके $total रजिस्टर में से अभी कोई नहीं लिया गया है',
      one: 'आज का रजिस्टर अभी नहीं लिया गया है',
    );
    return '$_temp0';
  }

  @override
  String teacherRegistersSome(int taken, int total) {
    return '$total में से $taken रजिस्टर लिए गए';
  }

  @override
  String teacherRegistersLeft(String sections) {
    return 'अभी लेना बाकी: $sections';
  }

  @override
  String teacherChildrenMarked(int marked, int children) {
    return '$children में से $marked बच्चों की हाज़िरी लगी';
  }

  @override
  String teacherTakeRegister(String section) {
    return '$section का रजिस्टर लें';
  }

  @override
  String get teacherAttendanceLabel => 'हाज़िरी · आज';

  @override
  String teacherAttendanceToday(int percent) {
    return 'आज आपके $percent% बच्चे मौजूद हैं';
  }

  @override
  String teacherAttendanceSoFar(int percent) {
    return 'आज अब तक $percent% मौजूद';
  }

  @override
  String teacherAttendanceLastDay(int percent) {
    return 'पिछले स्कूल दिवस पर $percent% मौजूद थे';
  }

  @override
  String teacherAttendanceAverage(int days, int percent) {
    String _temp0 = intl.Intl.pluralLogic(
      days,
      locale: localeName,
      other: 'पिछले $days स्कूल दिवस: औसतन $percent%',
      one: 'पिछला स्कूल दिवस: $percent%',
    );
    return '$_temp0';
  }

  @override
  String teacherAttendanceTrend(int days, int from, int to) {
    return 'पिछले $days स्कूल दिवसों में कक्षा में मौजूदगी, $from% से $to% तक';
  }

  @override
  String get teacherMarkingLabel => 'होमवर्क · जाँचना है';

  @override
  String teacherMarkingCount(int count) {
    String _temp0 = intl.Intl.pluralLogic(
      count,
      locale: localeName,
      other: 'जाँचने के लिए $count सबमिशन',
      one: 'जाँचने के लिए 1 सबमिशन',
    );
    return '$_temp0';
  }

  @override
  String teacherMarkingAcross(int count) {
    String _temp0 = intl.Intl.pluralLogic(
      count,
      locale: localeName,
      other: '$count होमवर्क में',
      one: '1 होमवर्क में',
    );
    return '$_temp0';
  }

  @override
  String teacherMarkingOldest(String day) {
    return 'सबसे पुराना $day का';
  }

  @override
  String get teacherMarkingNone => 'जाँचने के लिए कुछ बाकी नहीं';

  @override
  String get teacherMarkingOpen => 'जाँचना शुरू करें';

  @override
  String get teacherAlertsTitle => 'ध्यान देने योग्य';

  @override
  String teacherAlertAbsent(String name, int days) {
    return '$name लगातार $days दिन से अनुपस्थित हैं';
  }

  @override
  String teacherAlertSince(String day) {
    return '$day से';
  }

  @override
  String teacherAlertLastIn(String day) {
    return 'आख़िरी बार $day को आए';
  }

  @override
  String teacherAlertFailed(int count) {
    String _temp0 = intl.Intl.pluralLogic(
      count,
      locale: localeName,
      other: '$count हाज़िरी नहीं भेजी गईं',
      one: '1 हाज़िरी नहीं भेजी गई',
    );
    return '$_temp0';
  }

  @override
  String teacherAlertConflict(int count) {
    String _temp0 = intl.Intl.pluralLogic(
      count,
      locale: localeName,
      other: 'स्कूल ने $count बच्चों की अलग हाज़िरी रखी है',
      one: 'स्कूल ने 1 बच्चे की अलग हाज़िरी रखी है',
    );
    return '$_temp0';
  }

  @override
  String get teacherAlertOpenRegister => 'देखने के लिए रजिस्टर खोलें';

  @override
  String get teacherPeriodsTitle => 'आज के आपके पीरियड';

  @override
  String get teacherNoPeriods => 'आज आपकी समय-सारणी में कोई पीरियड नहीं है';

  @override
  String get teacherPeriodNow => 'अभी';

  @override
  String get teacherPeriodCover => 'एवज़ी';

  @override
  String get teacherTimetablePending =>
      'स्कूल की समय-सारणी ऐप तक पहुँचते ही आपके पीरियड यहाँ दिखेंगे।';

  @override
  String get teacherSectionsTitle => 'आपके सेक्शन';

  @override
  String get teacherClassTeacher => 'कक्षा अध्यापक';

  @override
  String teacherStudents(int count) {
    String _temp0 = intl.Intl.pluralLogic(
      count,
      locale: localeName,
      other: '$count बच्चे',
      one: '1 बच्चा',
      zero: 'कोई बच्चा नहीं',
    );
    return '$_temp0';
  }

  @override
  String teacherRoom(String room) {
    return 'कमरा $room';
  }

  @override
  String get teacherRegisterTaken => 'रजिस्टर लिया गया';

  @override
  String teacherRegisterTakenAt(String time) {
    return 'लिया गया · आख़िरी बार $time पर सहेजा';
  }

  @override
  String get teacherRegisterNotTaken => 'नहीं लिया';

  @override
  String teacherRegisterPartial(int marked, int total) {
    return '$total में से $marked की हाज़िरी लगी';
  }

  @override
  String get teacherPillTaken => 'लिया गया';

  @override
  String get teacherPillWaiting => 'भेजना बाकी';

  @override
  String teacherPillPartial(int marked, int total) {
    return '$marked/$total';
  }

  @override
  String get teacherRegisterNew =>
      'अभी नहीं लिया गया। सभी उपस्थित से शुरू होते हैं: जो यहाँ नहीं है, उसे टैप करें।';

  @override
  String get teacherAttendanceTitle => 'हाज़िरी';

  @override
  String get teacherChooseSection => 'सेक्शन';

  @override
  String get teacherDateToday => 'आज';

  @override
  String get teacherDateYesterday => 'कल';

  @override
  String get teacherPreviousDay => 'पिछला दिन';

  @override
  String get teacherNextDay => 'अगला दिन';

  @override
  String teacherPastDayNotice(String day) {
    return 'आप $day का रजिस्टर देख रहे हैं। यहाँ किया गया बदलाव उस दिन को सुधारता है।';
  }

  @override
  String teacherEmptySectionTitle(String section) {
    return '$section में अभी कोई बच्चा नहीं';
  }

  @override
  String get teacherEmptySectionBody =>
      'स्कूल ऑफ़िस जब बच्चों को इस सेक्शन में रखेगा, वे यहाँ दिखेंगे।';

  @override
  String teacherOfTotal(int total) {
    return '$total में से';
  }

  @override
  String teacherSummarySemantics(int present, int absent, int late, int total) {
    return '$total में से $present उपस्थित, $absent अनुपस्थित, $late देर से';
  }

  @override
  String teacherMarksWaiting(int count) {
    String _temp0 = intl.Intl.pluralLogic(
      count,
      locale: localeName,
      other: '$count हाज़िरी ऑनलाइन होने पर भेजी जाएँगी',
      one: '1 हाज़िरी ऑनलाइन होने पर भेजी जाएगी',
    );
    return '$_temp0';
  }

  @override
  String get teacherAllPresent => 'सभी उपस्थित';

  @override
  String get teacherAllAbsent => 'सभी अनुपस्थित';

  @override
  String get teacherUndoChanges => 'बदलाव वापस लें';

  @override
  String teacherSubmitRegister(int count) {
    return 'रजिस्टर जमा करें · $count';
  }

  @override
  String teacherSaveChanges(int count) {
    String _temp0 = intl.Intl.pluralLogic(
      count,
      locale: localeName,
      other: '$count बदलाव सहेजें',
      one: '1 बदलाव सहेजें',
    );
    return '$_temp0';
  }

  @override
  String teacherConfirmTitle(String section) {
    return '$section का रजिस्टर लिया गया';
  }

  @override
  String teacherConfirmBody(int present, int absent, int late) {
    return '$present उपस्थित · $absent अनुपस्थित · $late देर से';
  }

  @override
  String get teacherConfirmSent => 'स्कूल को भेजा गया';

  @override
  String get teacherRowChanged => 'बदला गया · अभी जमा नहीं हुआ';

  @override
  String get teacherRowNotSent =>
      'नहीं भेजा गया। फिर से कोशिश करें, या बदलाव हटा दें।';

  @override
  String get teacherConflictOk => 'समझ गया';

  @override
  String get teacherMarkedByBus => 'बस से · रजिस्टर इसकी पुष्टि करता है';

  @override
  String get teacherMarkedByGate => 'गेट रीडर से · रजिस्टर इसकी पुष्टि करता है';

  @override
  String get teacherHintMarkAbsent => 'अनुपस्थित लगाने के लिए दो बार टैप करें';

  @override
  String get teacherHintMarkPresent => 'उपस्थित लगाने के लिए दो बार टैप करें';

  @override
  String get teacherActionPresent => 'उपस्थित लगाएँ';

  @override
  String get teacherActionAbsent => 'अनुपस्थित लगाएँ';

  @override
  String get teacherActionLate => 'देर से लगाएँ';

  @override
  String get teacherActionRemark => 'टिप्पणी जोड़ें';

  @override
  String get teacherSwipeRemark => 'टिप्पणी';

  @override
  String teacherRemarkFor(String day) {
    return '$day की टिप्पणी';
  }

  @override
  String get teacherRemarkLabel => 'टिप्पणी';

  @override
  String get teacherRemarkHint => 'जैसे: दोपहर में चला गया, दाँत का डॉक्टर';

  @override
  String get teacherRemarkHelp =>
      'रजिस्टर जमा करने पर साथ जाती है। अभिभावक इसके बारे में पूछ सकते हैं, इसलिए केवल तथ्य लिखें।';

  @override
  String get teacherRemarkKept =>
      'पहले से सहेजी गई टिप्पणी तब तक रहती है जब तक आप उसे न हटाएँ।';

  @override
  String get teacherRemarkRemove => 'सहेजी गई टिप्पणी हटाएँ';

  @override
  String get teacherClassTitle => 'कक्षा';

  @override
  String get teacherSearchHint => 'अपने छात्र खोजें';

  @override
  String teacherSearchEmpty(String query) {
    return 'आपकी कक्षाओं में “$query” से मेल खाता कोई बच्चा नहीं';
  }

  @override
  String get teacherSectionGoneTitle => 'यह सेक्शन आपका नहीं है';

  @override
  String get teacherGoneBody =>
      'हो सकता है वे कहीं और चले गए हों, या आपकी पहुँच बदल गई हो। स्कूल ऑफ़िस आपको और बता सकता है।';

  @override
  String get teacherRosterTitle => 'बच्चे';

  @override
  String get teacherEnrolled => 'इस सेक्शन में नामांकित';

  @override
  String teacherCapacity(int capacity) {
    return '$capacity की जगह';
  }

  @override
  String get teacherThisWeek => 'इस हफ़्ते';

  @override
  String teacherLastWeek(int percent) {
    return 'पिछले हफ़्ते $percent%';
  }

  @override
  String get teacherNoMarksLastWeek => 'पिछले हफ़्ते कोई हाज़िरी नहीं';

  @override
  String get teacherNoMarksYet => 'अभी कोई हाज़िरी नहीं लगी';

  @override
  String teacherAttendedShare(int percent, int weeks) {
    return 'पिछले $weeks हफ़्तों में $percent% समय कक्षा में';
  }

  @override
  String get teacherStudentTitle => 'छात्र';

  @override
  String get teacherStudentGoneTitle => 'यह बच्चा आपकी कक्षाओं में नहीं है';

  @override
  String teacherAdmissionNo(String number) {
    return 'प्रवेश $number';
  }

  @override
  String teacherStudentAttendanceLabel(int weeks) {
    return 'हाज़िरी · पिछले $weeks हफ़्ते';
  }

  @override
  String teacherStudentInRoom(int attended, int days) {
    return '$days स्कूल दिवसों में से $attended दिन कक्षा में';
  }

  @override
  String teacherPercentOfDays(int percent) {
    return 'हाज़िरी वाले दिनों का $percent% · नीचे यह हफ़्ता';
  }

  @override
  String get teacherRecentAbsences => 'हाल की अनुपस्थिति और देरी';

  @override
  String get teacherNoAbsences => 'पिछले छह हफ़्तों में न अनुपस्थित, न देर से';

  @override
  String get teacherMedicalNote => 'चिकित्सा नोट';

  @override
  String get teacherCounsellorNote => 'काउंसलर का नोट';

  @override
  String get teacherDetails => 'विवरण';

  @override
  String teacherBorn(int age) {
    return 'जन्म तिथि · $age वर्ष';
  }

  @override
  String get teacherGender => 'लिंग';

  @override
  String get teacherStatus => 'स्थिति';

  @override
  String get teacherStatusEnrolled => 'नामांकित';

  @override
  String get teacherStatusSuspended => 'निलंबित';

  @override
  String get teacherStatusWithdrawn => 'नाम कटा';

  @override
  String get teacherStatusAlumni => 'पूर्व छात्र';

  @override
  String get teacherMaskNote =>
      'आपको वही दिखता है जिसकी आपकी भूमिका अनुमति देती है। कुछ विवरण स्कूल ऑफ़िस के लिए रखे जाते हैं।';

  @override
  String get learnPreviewLabel => 'पूर्वावलोकन:';

  @override
  String get learnComingTitle => 'जल्द आ रहा है';

  @override
  String get learnComingBody =>
      'स्कूल का सिस्टम अभी यह नहीं देता। जैसे ही देगा, यह यहीं अपने आप दिखेगा।';

  @override
  String get learnOfflineGeneric => 'कनेक्शन लौटते ही यह यहाँ दिखेगा।';

  @override
  String learnDueLate(int days) {
    String _temp0 = intl.Intl.pluralLogic(
      days,
      locale: localeName,
      other: '$days दिन देर',
      one: '1 दिन देर',
    );
    return '$_temp0';
  }

  @override
  String learnDueToday(String time) {
    return 'आज $time तक';
  }

  @override
  String learnDueTomorrow(String time) {
    return 'कल $time तक';
  }

  @override
  String learnDueOn(String day) {
    return '$day तक';
  }

  @override
  String learnDueWas(String day) {
    return '$day तक था';
  }

  @override
  String get learnHwQueued => 'जमा · भेजा जाएगा';

  @override
  String get learnHwChecked => 'जाँचा गया';

  @override
  String learnHwMarks(String marks, int max) {
    return '$marks / $max';
  }

  @override
  String get learnHwSubmitted => 'जमा किया';

  @override
  String get learnHwSubmittedLate => 'देर से जमा';

  @override
  String get learnHwReturned => 'फिर से करें';

  @override
  String get learnHwOverdue => 'समय निकल गया';

  @override
  String get learnHwDueToday => 'आज तक';

  @override
  String get learnHwToDo => 'करना है';

  @override
  String learnWhenToday(String time) {
    return 'आज, $time';
  }

  @override
  String learnWhenTomorrow(String time) {
    return 'कल, $time';
  }

  @override
  String learnHwAssignmentOf(String subject) {
    return 'असाइनमेंट · $subject';
  }

  @override
  String learnHwSetBy(String name) {
    return '$name ने दिया';
  }

  @override
  String get learnHwTabSubtitle => 'करना है, जमा किया और जाँचा गया';

  @override
  String get learnHwErrorTitle => 'होमवर्क नहीं खुल सका';

  @override
  String get learnNoStudentTitle => 'इस लॉगिन से कोई छात्र जुड़ा नहीं है';

  @override
  String get learnNoStudentBody =>
      'यह खाता अभी किसी छात्र से जुड़ा नहीं है। स्कूल कार्यालय इसे जोड़ सकता है।';

  @override
  String get learnHwPreview =>
      'नमूना होमवर्क, ताकि आप यह स्क्रीन आज़मा सकें। यहाँ से कुछ भी स्कूल तक नहीं जाता।';

  @override
  String get learnHwComingTitle => 'होमवर्क जल्द ऐप पर आएगा';

  @override
  String get learnHwComingBody =>
      'स्कूल का सिस्टम जैसे ही होमवर्क देगा, शिक्षकों का होमवर्क यहाँ दिखेगा। तब तक यह कक्षा में दिया जाता है।';

  @override
  String learnHwFilterTodo(int count) {
    return 'करना है · $count';
  }

  @override
  String learnHwFilterHandedIn(int count) {
    return 'जमा · $count';
  }

  @override
  String learnHwFilterMarked(int count) {
    return 'जाँचा गया · $count';
  }

  @override
  String get learnHwAllDoneTitle => 'सब पूरा हो गया!';

  @override
  String get learnHwAllDoneBody =>
      'कुछ बाकी नहीं। शिक्षकों का नया होमवर्क यहाँ दिखेगा।';

  @override
  String get learnHwNoneWaitingTitle => 'शिक्षक के पास कुछ बाकी नहीं';

  @override
  String get learnHwNoneWaitingBody =>
      'जमा किया गया काम जाँचे जाने तक यहाँ रहता है।';

  @override
  String get learnHwNoneMarkedTitle => 'अभी कुछ जाँचा नहीं गया';

  @override
  String get learnHwNoneMarkedBody =>
      'अंक और शिक्षकों की टिप्पणियाँ यहाँ दिखेंगी।';

  @override
  String get learnHwWeekLabel => 'होमवर्क · इस सप्ताह';

  @override
  String get learnHwWeekClear => 'इस सप्ताह का सारा काम पूरा है।';

  @override
  String learnHwWeekOnlyLate(int count) {
    String _temp0 = intl.Intl.pluralLogic(
      count,
      locale: localeName,
      other: '$count काम देर से हैं। आज ही जमा करें।',
      one: '1 काम देर से है। आज ही जमा करें।',
    );
    return '$_temp0';
  }

  @override
  String learnHwWeekNext(int count, String subject, String when) {
    String _temp0 = intl.Intl.pluralLogic(
      count,
      locale: localeName,
      other: '$count काम बाकी',
      one: '1 काम बाकी',
    );
    return '$_temp0। अगला $subject, $when।';
  }

  @override
  String learnHwWeekDone(int done, int total) {
    return 'इस सप्ताह $total में से $done जमा';
  }

  @override
  String learnHwWeekLate(int count) {
    String _temp0 = intl.Intl.pluralLogic(
      count,
      locale: localeName,
      other: '$count का समय निकल गया',
      one: '1 का समय निकल गया',
    );
    return '$_temp0';
  }

  @override
  String get learnHwAssignment => 'असाइनमेंट';

  @override
  String get learnHwHomework => 'होमवर्क';

  @override
  String get learnHwNotFoundTitle => 'यह होमवर्क अब यहाँ नहीं है';

  @override
  String get learnHwNotFoundBody =>
      'शायद शिक्षक ने इसे हटा दिया है। सूची को नीचे खींचकर ताज़ा करें।';

  @override
  String learnHwOutOf(int max) {
    return '$max में से';
  }

  @override
  String learnHwSetByOn(String name, String day) {
    return '$name ने $day को दिया';
  }

  @override
  String get learnHwReturnedTitle => 'दोबारा करने के लिए लौटाया गया';

  @override
  String get learnHwHandedInQueued => 'इस फ़ोन पर जमा किया';

  @override
  String learnHwHandedInAt(String day, String time) {
    return '$day, $time को जमा किया';
  }

  @override
  String get learnHwParentNotYet => 'अभी जमा नहीं किया।';

  @override
  String get learnHwResult => 'परिणाम';

  @override
  String learnHwNoteBy(String name) {
    return '$name की ओर से';
  }

  @override
  String get learnHwAttachFailed => 'यह नहीं जुड़ सका। फिर कोशिश करें।';

  @override
  String get learnHwYourAnswer => 'आपका उत्तर';

  @override
  String get learnHwAnswerHint => 'उत्तर लिखें, या अपनी कॉपी की फ़ोटो जोड़ें';

  @override
  String get learnHwTakePhoto => 'फ़ोटो लें';

  @override
  String get learnHwFromGallery => 'गैलरी';

  @override
  String get learnHwAttachFile => 'फ़ाइल जोड़ें';

  @override
  String get learnHwDraftHint =>
      'आपका उत्तर लिखते-लिखते इस फ़ोन पर सहेजा जाता है।';

  @override
  String learnHwDraftSaved(String time) {
    return 'ड्राफ़्ट इस फ़ोन पर $time बजे सहेजा गया';
  }

  @override
  String get learnHwLateNotice =>
      'इसका समय निकल चुका है। शिक्षक देखेंगे कि यह देर से जमा हुआ।';

  @override
  String get learnHwHandIn => 'जमा करें';

  @override
  String get learnHwRemove => 'हटाएँ';

  @override
  String get learnHwTeacherSubtitle => 'दें, इकट्ठा करें और जाँचें';

  @override
  String get learnHwTeacherPreview =>
      'नमूना कक्षाएँ और जमा काम, ताकि आप जाँचना आज़मा सकें। यहाँ से कुछ भी छात्रों तक नहीं जाता।';

  @override
  String get learnHwTeacherComingBody =>
      'स्कूल का सिस्टम जैसे ही देगा, फ़ोन पर होमवर्क देना और जाँचना यहाँ दिखेगा।';

  @override
  String get learnMarkLabel => 'जाँच';

  @override
  String get learnMarkNone => 'जाँचने के लिए कुछ बाकी नहीं।';

  @override
  String get learnMarkNoneSupport => 'नया जमा काम यहाँ आपका इंतज़ार करेगा।';

  @override
  String learnMarkWaiting(int count, String title) {
    String _temp0 = intl.Intl.pluralLogic(
      count,
      locale: localeName,
      other: '$count काम जाँचने हैं',
      one: '1 काम जाँचना है',
    );
    return '$_temp0, सबसे ज़्यादा $title में।';
  }

  @override
  String learnMarkAcross(int count) {
    String _temp0 = intl.Intl.pluralLogic(
      count,
      locale: localeName,
      other: '$count होमवर्क में',
      one: '1 होमवर्क में',
    );
    return '$_temp0';
  }

  @override
  String get learnMarkStart => 'जाँचना शुरू करें';

  @override
  String learnMarkRing(int marked, int total) {
    return '$total में से $marked जमा काम जाँचे गए';
  }

  @override
  String get learnHwSetNew => 'होमवर्क दें';

  @override
  String get learnMarkSection => 'जाँचना है';

  @override
  String get learnHwAllSet => 'आपका दिया सारा काम';

  @override
  String get learnHwTeacherEmptyTitle => 'अभी कोई होमवर्क नहीं दिया';

  @override
  String get learnHwTeacherEmptyBody =>
      'आपकी कक्षाओं का होमवर्क यहाँ दिखेगा, साथ में किसने जमा किया और किसका जाँचा गया।';

  @override
  String learnSetCounts(int marked, int toMark, int missing) {
    return '$marked जाँचे · $toMark बाकी · $missing जमा नहीं';
  }

  @override
  String learnMarkCount(int count) {
    return '$count जाँचें';
  }

  @override
  String get learnMarkTitle => 'जाँच';

  @override
  String learnMarkPosition(int index, int total) {
    return '$total में से $index';
  }

  @override
  String get learnMarkErrorTitle => 'जमा काम नहीं खुल सका';

  @override
  String get learnMarkEmptyTitle => 'अभी कुछ जमा नहीं हुआ';

  @override
  String get learnMarkEmptyBody =>
      'छात्र जैसे-जैसे भेजेंगे, जमा काम उसी क्रम में यहाँ आएगा।';

  @override
  String get learnMarkSayWhy => 'लौटाने से पहले लिखें कि क्या ठीक करना है।';

  @override
  String get learnMarkPhraseWell => 'शाबाश।';

  @override
  String get learnMarkPhraseWorking => 'हल के चरण दिखाएँ।';

  @override
  String get learnMarkPhraseNeat => 'साफ़ और स्पष्ट।';

  @override
  String get learnMarkPhraseCheck => 'उत्तर फिर से जाँचें।';

  @override
  String get learnMarkPhraseSeeMe => 'कक्षा में मुझसे मिलें।';

  @override
  String get learnMarkLate => 'देर से';

  @override
  String get learnMarkCheckedOnly => 'केवल जाँच, अंक नहीं';

  @override
  String get learnMarkGive => 'अंक';

  @override
  String get learnMarkFeedbackHint => 'छात्र के लिए टिप्पणी (वैकल्पिक)';

  @override
  String get learnMarkUpdate => 'बदलें';

  @override
  String get learnMarkSaveNext => 'सहेजें और अगला';

  @override
  String get learnMarkSendBack => 'दोबारा करने को लौटाएँ';

  @override
  String get learnMarkLess => 'एक कम';

  @override
  String get learnMarkMore => 'एक ज़्यादा';

  @override
  String get learnMarkAllDoneTitle => 'सब जाँच लिया';

  @override
  String get learnMarkSomeLeftTitle => 'कुछ अभी जाँचने बाकी';

  @override
  String get learnMarkBack => 'होमवर्क पर वापस';

  @override
  String learnSetDone(String sections) {
    return '$sections के लिए दिया गया। भेजे जाने पर छात्र इसे देखेंगे।';
  }

  @override
  String get learnSetOffline =>
      'कनेक्शन नहीं है। कनेक्शन मिलते ही यह दे दिया जाएगा।';

  @override
  String get learnSetTitle => 'क्या करना है';

  @override
  String get learnSetTitleHint => 'अभ्यास 4.2, प्रश्न 1 से 8';

  @override
  String get learnSetRequired => 'ज़रूरी';

  @override
  String get learnSetSubject => 'विषय';

  @override
  String get learnSetFor => 'किसके लिए';

  @override
  String get learnSetNoSections =>
      'इस फ़ोन पर अभी कोई सेक्शन नहीं। अगले सिंक के साथ आएँगे।';

  @override
  String get learnSetPickSection => 'कम से कम एक सेक्शन चुनें।';

  @override
  String get learnSetDue => 'जमा करने की तारीख़';

  @override
  String get learnSetMarks => 'कुल अंक';

  @override
  String get learnSetNoMarks => 'अंक नहीं';

  @override
  String get learnSetHandIn => 'छात्र जमा करेंगे';

  @override
  String get learnSetFormatText => 'लिखा उत्तर';

  @override
  String get learnSetFormatPhoto => 'फ़ोटो';

  @override
  String get learnSetFormatFile => 'फ़ाइलें';

  @override
  String get learnSetInstructions => 'निर्देश';

  @override
  String get learnSetInstructionsHint => 'अच्छा उत्तर कैसा हो';

  @override
  String get learnPracticeSubtitle => 'रोज़ कुछ मिनट';

  @override
  String get learnPracticeErrorTitle => 'अभ्यास नहीं खुल सका';

  @override
  String get learnPracticePreview =>
      'नमूना अभ्यास, ताकि आप यह स्क्रीन आज़मा सकें। आपकी स्ट्रीक और अंक इसी फ़ोन पर रहते हैं।';

  @override
  String get learnPracticeComingTitle => 'अभ्यास जल्द ऐप पर आएगा';

  @override
  String get learnPracticeComingBody =>
      'स्कूल का सिस्टम जैसे ही देगा, शिक्षकों के अभ्यास-सेट यहाँ दिखेंगे।';

  @override
  String get learnPracticeSuggested => 'आपके लिए सुझाव';

  @override
  String get learnPracticeFromTeachers => 'आपके शिक्षकों से';

  @override
  String get learnPracticeEmptyTitle => 'अभी कोई अभ्यास-सेट नहीं';

  @override
  String get learnPracticeEmptyBody =>
      'शिक्षक जब अभ्यास देंगे, वह यहाँ दिखेगा। रोज़ कुछ मिनट से स्ट्रीक बनती है।';

  @override
  String get learnPracticeBadges => 'बैज';

  @override
  String get learnPracticeStreakLabel => 'आपकी अभ्यास स्ट्रीक';

  @override
  String get learnPracticeStreakStart =>
      'स्ट्रीक शुरू करने के लिए आज अभ्यास करें।';

  @override
  String learnPracticeStreakKept(int days) {
    String _temp0 = intl.Intl.pluralLogic(
      days,
      locale: localeName,
      other: 'लगातार $days दिन। आज का पूरा!',
      one: 'पहला दिन पूरा। कल फिर आइए!',
    );
    return '$_temp0';
  }

  @override
  String learnPracticeStreakKeep(int days) {
    String _temp0 = intl.Intl.pluralLogic(
      days,
      locale: localeName,
      other: 'अपने $days दिन जारी रखने के लिए आज अभ्यास करें।',
      one: '2 दिन बनाने के लिए आज अभ्यास करें।',
    );
    return '$_temp0';
  }

  @override
  String learnPracticeNow(int minutes) {
    return 'अभी अभ्यास करें · $minutes मिनट';
  }

  @override
  String learnPracticeDayDone(String day) {
    return '$day: अभ्यास किया';
  }

  @override
  String learnPracticeDayNot(String day) {
    return '$day: अभ्यास नहीं';
  }

  @override
  String get learnPracticeWeekLabel => 'अभ्यास · इस सप्ताह';

  @override
  String get learnPracticeWeekNone => 'इस सप्ताह अभी कोई सही उत्तर नहीं।';

  @override
  String learnPracticeWeekRight(int count) {
    String _temp0 = intl.Intl.pluralLogic(
      count,
      locale: localeName,
      other: 'इस सप्ताह $count सही उत्तर।',
      one: 'इस सप्ताह 1 सही उत्तर।',
    );
    return '$_temp0';
  }

  @override
  String get learnPracticeWeekHint => 'रोज़ एक छोटा सेट जल्दी असर दिखाता है।';

  @override
  String learnPracticeWeekVs(int count) {
    return 'पिछला सप्ताह: $count';
  }

  @override
  String learnPracticeSize(int count, int minutes) {
    String _temp0 = intl.Intl.pluralLogic(
      count,
      locale: localeName,
      other: '$count प्रश्न',
      one: '1 प्रश्न',
    );
    return '$_temp0 · लगभग $minutes मिनट';
  }

  @override
  String get learnPracticeNew => 'नया';

  @override
  String learnPracticeBest(int percent) {
    return 'सबसे अच्छा $percent प्रतिशत';
  }

  @override
  String get learnPracticeStart => 'शुरू करें';

  @override
  String get learnPracticeAgain => 'फिर से करें';

  @override
  String get learnBadgeFirst => 'पहला सेट';

  @override
  String get learnBadgeStreak3 => 'लगातार 3 दिन';

  @override
  String get learnBadgePerfect => 'पूरे अंक';

  @override
  String get learnBadgeStreak7 => 'लगातार 7 दिन';

  @override
  String get learnPracticeRight => 'सही!';

  @override
  String learnPracticeWrong(String answer) {
    return 'पूरा सही नहीं। उत्तर है $answer।';
  }

  @override
  String get learnPracticePerfect => 'पूरे अंक!';

  @override
  String get learnPracticeGreat => 'बहुत बढ़िया!';

  @override
  String learnPracticeCelebrate(int correct, int total, int streak) {
    String _temp0 = intl.Intl.pluralLogic(
      streak,
      locale: localeName,
      other: 'लगातार $streak दिन।',
      one: 'आपकी स्ट्रीक का पहला दिन।',
      zero: 'ऐसे ही जारी रखें!',
    );
    return '$total में से $correct सही। $_temp0';
  }

  @override
  String learnPracticeStreakGrew(int days) {
    return 'लगातार $days दिन!';
  }

  @override
  String learnPracticeQuestionOf(int index, int total) {
    return 'प्रश्न $index / $total';
  }

  @override
  String get learnPracticeGoneTitle => 'यह सेट अब यहाँ नहीं है';

  @override
  String get learnPracticeGoneBody =>
      'अभी क्या उपलब्ध है, देखने के लिए अभ्यास पर लौटें।';

  @override
  String get learnPracticeSeeScore => 'मेरे अंक देखें';

  @override
  String get learnPracticeNext => 'अगला प्रश्न';

  @override
  String get learnPracticeKept =>
      'उत्तर सहेज लिया गया। पूरा करने पर आपको सही उत्तर दिखेंगे।';

  @override
  String get learnPracticeQueuedTitle => 'इस फ़ोन में सहेजा गया';

  @override
  String get learnPracticeQueuedBody =>
      'अभी सिग्नल नहीं है। ऑनलाइन होते ही आपके उत्तर भेजे और जाँचे जाएँगे, और आपका स्कोर यहाँ दिखेगा।';

  @override
  String get learnPracticeRightAnswer => 'सही उत्तर';

  @override
  String get learnPracticeYourAnswer => 'आपका उत्तर';

  @override
  String learnPracticeScore(int correct, int total) {
    return '$total में से $correct सही';
  }

  @override
  String get learnPracticeFirstGo => 'इस सेट पर आपका पहला प्रयास।';

  @override
  String learnPracticeNewBest(int percent) {
    return 'नया रिकॉर्ड! पहले $percent% था।';
  }

  @override
  String learnPracticeBestWas(int percent) {
    return 'आपका सबसे अच्छा $percent% है।';
  }

  @override
  String get learnPracticeLookAgain => 'इन्हें फिर देखें';

  @override
  String learnPracticeAnswerIs(String answer) {
    return 'उत्तर: $answer';
  }

  @override
  String get learnLibTitle => 'लाइब्रेरी';

  @override
  String get learnLibAll => 'सभी';

  @override
  String get learnLibVideos => 'वीडियो';

  @override
  String get learnLibNotes => 'नोट्स';

  @override
  String get learnLibQuestions => 'प्रश्न बैंक';

  @override
  String get learnLibSearchHint => 'लाइब्रेरी में खोजें';

  @override
  String get learnLibErrorTitle => 'लाइब्रेरी नहीं खुल सकी';

  @override
  String get learnLibOfflineBody =>
      'कनेक्शन लौटते ही लाइब्रेरी यहाँ दिखेगी। सहेजे गए नोट्स बिना सिग्नल भी पढ़े जा सकते हैं।';

  @override
  String get learnLibOfflineSaved =>
      'आप ऑफ़लाइन हैं। इस फ़ोन पर सहेजी सामग्री ऊपर है, पढ़ने के लिए तैयार।';

  @override
  String get learnLibNoMatchTitle => 'कुछ नहीं मिला';

  @override
  String get learnLibNoMatchBody => 'दूसरे शब्द आज़माएँ, या कम फ़िल्टर लगाएँ।';

  @override
  String get learnLibEmptyTitle => 'लाइब्रेरी खाली है';

  @override
  String get learnLibEmptyBody =>
      'शिक्षकों के वीडियो और नोट्स, स्कूल की मंज़ूरी के बाद यहाँ दिखेंगे।';

  @override
  String learnLibSaved(int count) {
    return 'इस फ़ोन पर सहेजे · $count';
  }

  @override
  String learnLibSavedMeta(String size) {
    return 'ऑफ़लाइन पढ़ें · $size';
  }

  @override
  String get learnLibPending => 'समीक्षा बाकी';

  @override
  String get learnLibRejected => 'अस्वीकृत';

  @override
  String get learnLibSavedLabel => 'इस फ़ोन पर सहेजा';

  @override
  String get learnLibAi => 'AI नोट्स';

  @override
  String get learnLibKindVideo => 'वीडियो';

  @override
  String get learnLibKindNotes => 'नोट्स';

  @override
  String get learnLibKindQuestions => 'प्रश्न बैंक';

  @override
  String get learnLibKindPack => 'पैक';

  @override
  String get learnLibKindCheckpoint => 'चेकपॉइंट';

  @override
  String get learnLibItemErrorTitle => 'यह नहीं खुल सका';

  @override
  String get learnLibSaveOffline =>
      'कनेक्शन नहीं है। सहेजने के लिए एक बार कनेक्शन चाहिए।';

  @override
  String get learnLibPremium =>
      'यह एक सशुल्क कोर्स का हिस्सा है। कोर्स में सीट लेने पर यह खुलेगा।';

  @override
  String get learnLibSaveFailed =>
      'सहेजा नहीं जा सका। थोड़ी देर में फिर कोशिश करें।';

  @override
  String get learnLibPremiumPill => 'कोर्स';

  @override
  String learnLibBy(String name) {
    return '$name द्वारा';
  }

  @override
  String learnLibApprovedBy(String name) {
    return 'AI ने बनाया, $name ने जाँचकर मंज़ूर किया';
  }

  @override
  String get learnLibPendingBody =>
      'स्कूल की समीक्षा बाकी है। छात्र और अभिभावक अभी इसे नहीं देख सकते।';

  @override
  String get learnLibRejectedTitle => 'समीक्षा में अस्वीकृत';

  @override
  String get learnLibProgressLabel => 'इस फ़ोन पर';

  @override
  String get learnLibProgressDone => 'पूरा देख लिया।';

  @override
  String learnLibProgressAt(String time) {
    return '$time तक देखा।';
  }

  @override
  String get learnLibNoMedia =>
      'फ़ाइल अभी अपलोड नहीं हुई है, इसलिए खोलने को कुछ नहीं है।';

  @override
  String get learnLibWatch => 'देखें';

  @override
  String get learnLibResume => 'आगे देखें';

  @override
  String get learnLibRead => 'पढ़ें';

  @override
  String get learnLibSaveAndRead => 'सहेजें और पढ़ें';

  @override
  String get learnLibRemove => 'इस फ़ोन से हटाएँ';

  @override
  String get learnLibSaveHint =>
      'सहेजे नोट्स बिना सिग्नल खुलते हैं, जब तक आप उन्हें हटाएँ या साइन आउट न करें।';

  @override
  String get learnLibSearchInside => 'इस पाठ में खोजें';

  @override
  String get learnLibSearchInsideHint => 'शिक्षक का कहा कोई शब्द';

  @override
  String get learnLibSearchNone => 'इस पाठ में कुछ नहीं मिला।';

  @override
  String get learnLibReaderTitle => 'रीडर';

  @override
  String learnLibReaderPages(int count) {
    String _temp0 = intl.Intl.pluralLogic(
      count,
      locale: localeName,
      other: '$count पेज',
      one: '1 पेज',
    );
    return '$_temp0 · इस फ़ोन पर सहेजा';
  }

  @override
  String learnLibReaderPage(int page, int total) {
    return 'पेज $page / $total';
  }

  @override
  String get learnLibNotSavedTitle => 'इस फ़ोन पर सहेजा नहीं गया';

  @override
  String get learnLibNotSavedBody =>
      'लाइब्रेरी से खोलें और यहाँ पढ़ने के लिए सहेजें।';

  @override
  String get learnLibCannotShowTitle => 'यह फ़ोन इसे यहाँ नहीं दिखा सकता';

  @override
  String get learnLibCannotShowBody =>
      'यह सहेजा है, पर ऐप अभी इस तरह की फ़ाइल नहीं खोल सकता।';

  @override
  String get learnLibReaderError => 'पेज नहीं खुल सके';

  @override
  String get learnAgoNow => 'अभी';

  @override
  String learnAgoMinutes(int count) {
    return '$count मि';
  }

  @override
  String learnAgoHours(int count) {
    return '$count घं';
  }

  @override
  String learnAgoDays(int count) {
    return '$count दिन';
  }

  @override
  String get learnDoubtAsk => 'सवाल पूछें';

  @override
  String get learnDoubtAskSubtitle =>
      'शिक्षक कक्षा चैनल में जवाब देंगे। सहपाठी भी इसे देख सकते हैं।';

  @override
  String get learnDoubtErrorTitle => 'सवाल नहीं खुल सके';

  @override
  String learnDoubtOpen(int count) {
    return 'खुले · $count';
  }

  @override
  String learnDoubtAnswered(int count) {
    return 'जवाब मिला · $count';
  }

  @override
  String learnDoubtWaiting(int count) {
    return 'इंतज़ार में समूह · $count';
  }

  @override
  String get learnDoubtNoneOpenTitle => 'कोई खुला सवाल नहीं';

  @override
  String get learnDoubtNoneOpenBody =>
      'कहीं अटके हैं? पूछिए - शिक्षक यहीं जवाब देंगे।';

  @override
  String get learnDoubtNoneOpenStaff =>
      'आपके चैनलों के हर सवाल का जवाब दिया जा चुका है।';

  @override
  String get learnDoubtNoneAnsweredTitle => 'अभी किसी का जवाब नहीं';

  @override
  String get learnDoubtNoneAnsweredBody =>
      'शिक्षक के जवाब देने पर सवाल यहाँ आ जाते हैं।';

  @override
  String get learnDoubtYours => 'आपने पूछा';

  @override
  String get learnDoubtAnsweredPill => 'जवाब मिला';

  @override
  String get learnDoubtOpenPill => 'खुला';

  @override
  String learnGroupTakenOn(String name) {
    return 'अब आप $name का संचालन कर रहे हैं।';
  }

  @override
  String get learnNeedsConnection =>
      'इसके लिए कनेक्शन चाहिए। ऑनलाइन होने पर फिर कोशिश करें।';

  @override
  String get learnGroupTakeOnFailed =>
      'यह नहीं हो सका। शायद किसी और ने ले लिया है।';

  @override
  String get learnGroupNoneWaitingTitle => 'कोई समूह इंतज़ार में नहीं';

  @override
  String get learnGroupNoneWaitingBody =>
      'जब छात्र अध्ययन समूह माँगते हैं, वह शिक्षक के लिए यहाँ इंतज़ार करता है।';

  @override
  String get learnGroupTakeOnHint =>
      'लेने पर आप इसके संचालक बनेंगे। तभी इसमें संदेश शुरू होंगे।';

  @override
  String get learnGroupTakeOn => 'संचालन लें';

  @override
  String get learnDoubtAsked =>
      'पूछ लिया। शिक्षक के जवाब तक यह आपके सवालों में दिखेगा।';

  @override
  String get learnDoubtNowhereTitle => 'अभी कोई कक्षा चैनल नहीं';

  @override
  String get learnDoubtNowhereBody =>
      'सवाल कक्षा चैनल में पूछे जाते हैं। स्कूल आपको उसमें जोड़ता है।';

  @override
  String get learnDoubtHint => 'आप कहाँ अटके हैं? कौन-सा प्रश्न या पेज, बताइए।';

  @override
  String get learnDoubtSend => 'पूछें';

  @override
  String get learnDoubtTitle => 'सवाल';

  @override
  String get learnDoubtGoneTitle => 'यह सवाल अब यहाँ नहीं है';

  @override
  String get learnDoubtGoneBody =>
      'शायद इसे वापस ले लिया गया। बाकी देखने के लिए वापस जाएँ।';

  @override
  String learnGroupModeratedBy(String name) {
    return '$name द्वारा संचालित। शिक्षक और स्कूल कार्यालय इसे पढ़ सकते हैं।';
  }

  @override
  String get learnDoubtNoAnswerYet =>
      'अभी जवाब नहीं आया। शिक्षक को बता दिया गया है।';

  @override
  String get learnGroupReadOnlyTitle => 'आप इसे पढ़ सकते हैं';

  @override
  String get learnGroupReadOnlyBody => 'यहाँ केवल समूह के सदस्य लिखते हैं।';

  @override
  String get learnGroupArchivedTitle => 'यह समूह समाप्त हो गया है';

  @override
  String get learnGroupArchivedBody => 'इसके संदेश पढ़ने के लिए यहीं रहेंगे।';

  @override
  String get learnGroupMessageActions => 'संदेश';

  @override
  String get learnGroupReply => 'जवाब दें';

  @override
  String get learnGroupWithdraw => 'यह संदेश वापस लें';

  @override
  String get learnGroupWithdrawHint =>
      'संचालक के रूप में। जगह रहेगी, शब्द हट जाएँगे।';

  @override
  String get learnGroupWithdrawWhy => 'कारण बताइए। यह रिकॉर्ड में रहता है।';

  @override
  String get learnGroupWithdrawReasonHint => 'उदाहरण: फ़ोन नंबर साझा किया';

  @override
  String get learnGroupWithdrawn => 'संदेश वापस ले लिया गया।';

  @override
  String get learnGroupWithdrawFailed =>
      'वापस नहीं लिया जा सका। फिर कोशिश करें।';

  @override
  String get learnGroupTitle => 'अध्ययन समूह';

  @override
  String get learnGroupErrorTitle => 'समूह नहीं खुल सके';

  @override
  String get learnGroupEmptyTitle => 'अभी कोई संदेश नहीं';

  @override
  String get learnGroupEmptyBody =>
      'नमस्ते कहें, या बताएँ कि आप किस पर काम कर रहे हैं।';

  @override
  String get learnGroupSendFailed => 'एक संदेश नहीं भेजा जा सका।';

  @override
  String get learnGroupRequest => 'अध्ययन समूह माँगें';

  @override
  String get learnGroupNoneTitle => 'अभी कोई समूह नहीं';

  @override
  String get learnGroupNoneBody =>
      'अध्ययन समूहों का संचालन शिक्षक करते हैं। स्कूल से एक माँगें।';

  @override
  String get learnGroupNoneStaff =>
      'जिन समूहों और कक्षा चैनलों में आप हैं, वे यहाँ दिखेंगे।';

  @override
  String get learnGroupClassChannel => 'कक्षा चैनल';

  @override
  String get learnGroupStudyGroup => 'अध्ययन समूह';

  @override
  String get learnGroupWaitingSection => 'शिक्षक का इंतज़ार';

  @override
  String get learnGroupRequestSubtitle =>
      'एक शिक्षक इसे लेकर संचालित करेंगे। तब तक यह खाली रहेगा।';

  @override
  String get learnGroupRequested => 'माँग भेज दी। एक शिक्षक इसे लेंगे।';

  @override
  String get learnGroupRequestFailed =>
      'माँग नहीं भेजी जा सकी। फिर कोशिश करें।';

  @override
  String get learnGroupNoCampus =>
      'अध्ययन समूह आपके कैंपस का होता है, और यह खाता अभी वहाँ किसी कक्षा चैनल में नहीं है।';

  @override
  String get learnGroupName => 'नाम';

  @override
  String get learnGroupNameHint => 'बोर्ड अभ्यास · कक्षा 10';

  @override
  String get learnGroupTopic => 'किसलिए';

  @override
  String get learnGroupTopicHint => 'बोर्ड से पहले सप्ताहांत अभ्यास';

  @override
  String get learnGroupRequestNote =>
      'हर अध्ययन समूह का संचालन एक शिक्षक करते हैं, जो हर संदेश पढ़ सकते हैं।';

  @override
  String get learnGroupRequestSend => 'माँग भेजें';

  @override
  String get learnCoursesErrorTitle => 'कोर्स नहीं खुल सके';

  @override
  String get learnCoursesNoneSelf => 'आप अभी किसी कोर्स में नहीं हैं';

  @override
  String learnCoursesNone(String name) {
    return '$name अभी किसी कोर्स में नहीं है';
  }

  @override
  String get learnCoursesNoneBody =>
      'स्कूल जिन कोर्स में कक्षा को जोड़ता है, और जो आप खरीदते हैं, वे प्रगति के साथ यहाँ दिखेंगे।';

  @override
  String get learnCourseTitle => 'कोर्स';

  @override
  String get learnLessonByLesson => 'पाठ-दर-पाठ';

  @override
  String get learnCourseSoFar => 'अब तक';

  @override
  String get learnCourseAllDone => 'सभी ज़रूरी पाठ पूरे हो गए।';

  @override
  String learnCourseDone(int done, int total) {
    return '$total में से $done ज़रूरी पाठ पूरे।';
  }

  @override
  String learnCourseNext(String title) {
    return 'अगला: $title';
  }

  @override
  String get learnCourseCountsNote =>
      'दूसरे कोर्स में पूरा किया गया पाठ यहाँ भी गिना जाता है।';

  @override
  String get learnStepDone => 'पूरा';

  @override
  String learnStepScored(int percent) {
    return 'पूरा · $percent%';
  }

  @override
  String learnStepStarted(int minutes) {
    return 'शुरू · $minutes मिनट देखा';
  }

  @override
  String get learnStepNotStarted => 'शुरू नहीं';

  @override
  String get learnParentSubtitle => 'होमवर्क, अंक और कोर्स';

  @override
  String get learnParentPreview =>
      'स्कूल का सिस्टम होमवर्क नहीं देता, इसलिए यहाँ का होमवर्क नमूना है। कोर्स असली हैं।';

  @override
  String learnParentHwComing(String name) {
    return 'स्कूल का सिस्टम देते ही $name का होमवर्क यहाँ दिखेगा।';
  }

  @override
  String learnParentHomework(String name) {
    return '$name का होमवर्क';
  }

  @override
  String learnParentCourses(String name) {
    return '$name के कोर्स';
  }

  @override
  String learnParentAllDone(String name) {
    return '$name का कुछ बाकी नहीं। सब पूरा है।';
  }

  @override
  String learnParentOverdue(String name, int count) {
    String _temp0 = intl.Intl.pluralLogic(
      count,
      locale: localeName,
      other: '$name के $count होमवर्क देर से हैं।',
      one: '$name का 1 होमवर्क देर से है।',
    );
    return '$_temp0';
  }

  @override
  String learnParentDue(String name, int count) {
    String _temp0 = intl.Intl.pluralLogic(
      count,
      locale: localeName,
      other: '$name के इस सप्ताह $count होमवर्क बाकी हैं।',
      one: '$name का इस सप्ताह 1 होमवर्क बाकी है।',
      zero: '$name का इस सप्ताह कुछ बाकी नहीं।',
    );
    return '$_temp0';
  }

  @override
  String learnParentNext(String subject, String when) {
    return 'अगला: $subject, $when';
  }

  @override
  String get learnParentScoresLabel => 'होमवर्क के अंक';

  @override
  String learnParentAverage(String name, int percent) {
    return 'जाँचे गए होमवर्क में $name का औसत $percent% रहा।';
  }

  @override
  String learnParentAcross(int count) {
    String _temp0 = intl.Intl.pluralLogic(
      count,
      locale: localeName,
      other: '$count जाँचे गए कामों में',
      one: '1 जाँचे गए काम में',
    );
    return '$_temp0';
  }

  @override
  String get learnParentCoursesLabel => 'कोर्स';

  @override
  String learnParentLessons(String name, int done, int total) {
    return '$name ने $total में से $done ज़रूरी पाठ पूरे किए।';
  }

  @override
  String learnParentCourseCounts(int active, int finished) {
    return '$active जारी · $finished पूरे';
  }

  @override
  String get learnCoursesTab => 'कोर्स';

  @override
  String get learnDoubtsTab => 'सवाल';

  @override
  String get learnGroupsTab => 'समूह';

  @override
  String get learnStudentSubtitle => 'लाइब्रेरी, कोर्स, सवाल और समूह';

  @override
  String get learnTeacherLibrarySubtitle => 'सामग्री, सवाल और अध्ययन समूह';

  @override
  String get taglineLearn =>
      'शिक्षकों के बनाए कोर्स, स्कूल के विद्यार्थियों के लिए।';

  @override
  String get errNameMissing => 'अपना नाम लिखें।';

  @override
  String get nameLabel => 'आपका नाम';

  @override
  String get phoneHelpOpen => 'हम इस नंबर पर 6 अंकों का कोड भेजेंगे।';

  @override
  String get learnSignUpTitle => 'अपना खाता बनाएँ';

  @override
  String get adultConfirm =>
      'मेरी उम्र 18 साल या उससे ज़्यादा है। माता-पिता साइन अप करने के बाद अपने बच्चों को जोड़ते हैं।';

  @override
  String get errAdultOnly =>
      'केवल वयस्क साइन अप करते हैं। माता-पिता साइन अप करने के बाद अपने खाते से बच्चों को जोड़ते हैं।';

  @override
  String get learnBack => 'वापस';

  @override
  String get learnFirstRunTitle => 'अपने बच्चे के लिए सीखना है?';

  @override
  String get learnFirstRunBody =>
      'अपने बच्चे को अपने खाते में जोड़ें। फिर उनके लिए कोर्स खरीदें और होम के ऊपर से उन पर स्विच करें।';

  @override
  String get learnFirstRunAction => 'अपने बच्चे को जोड़ें';

  @override
  String get learnFirstRunLater => 'अभी नहीं';

  @override
  String learnFindCourseFor(String name) {
    return '$name के लिए कोर्स खोजें';
  }

  @override
  String get navExplore => 'खोजें';

  @override
  String get navYou => 'प्रोफ़ाइल';

  @override
  String get learnAppHomeTitle => 'सीखते रहें!';

  @override
  String get learnAppHomeSubtitle => 'जहाँ छोड़ा था, वहीं से शुरू करें।';

  @override
  String get youTitle => 'आप';

  @override
  String get youLanguage => 'भाषा';

  @override
  String get welcomeTitle => 'समझदारी से सीखें, आज ही शुरू करें';

  @override
  String get welcomeBody =>
      'शिक्षकों के बनाए कोर्स, स्कूल के विद्यार्थियों के लिए।';

  @override
  String get welcomeStart => 'शुरू करें';

  @override
  String get learnContinue => 'सीखना जारी रखें';

  @override
  String get learnContinueAction => 'जारी रखें';

  @override
  String get learnForYou => 'आपके लिए कोर्स';

  @override
  String get learnFilterTooltip => 'फ़िल्टर';

  @override
  String get learnAllSubjects => 'सभी';

  @override
  String get learnStartFirst => 'अपना पहला कोर्स खोजें';

  @override
  String get learnStartFirstBody =>
      'कोई विषय चुनें और पाठ शुरू करें। वह यहाँ दिखेगा।';

  @override
  String get learnSeeAll => 'सभी देखें';

  @override
  String get messagesSearchTooltip => 'संदेश खोजें';

  @override
  String get messagesNewChat => 'नई चैट';

  @override
  String get messagesArchived => 'संग्रहीत चैट';

  @override
  String get messagesArchivedEmpty => 'कुछ भी संग्रहीत नहीं है';

  @override
  String get messagesEmptyTitle => 'अभी कोई चैट नहीं';

  @override
  String get messagesEmptyBody =>
      'अचानक टेस्ट वाली कक्षा जैसी शांति है। \"नई चैट\" से शुरू करें।';

  @override
  String get messagesOfflineTitle => 'आप ऑफ़लाइन हैं';

  @override
  String get messagesOfflineBody =>
      'सिग्नल आने पर चैट दिखेंगी। आपके लिखे संदेश इस फ़ोन में सुरक्षित रहते हैं और वापस ऑनलाइन होने पर भेजे जाते हैं।';

  @override
  String get messagesErrorTitle => 'चैट लोड नहीं हुईं';

  @override
  String get messagesErrorBody =>
      'कुछ भी बदला नहीं गया। थोड़ी देर में फिर कोशिश करें।';

  @override
  String get messagesRetry => 'फिर कोशिश करें';

  @override
  String get messagesNoPermissionTitle => 'इस खाते के लिए संदेश चालू नहीं हैं';

  @override
  String get messagesNoPermissionBody =>
      'स्कूल कार्यालय से संदेश की अनुमति माँगें।';

  @override
  String get messagesSavedOffline =>
      'इस फ़ोन में सहेजी चैट दिख रही हैं। ऑनलाइन होने पर नए संदेश आएँगे।';

  @override
  String get messagesNoMessagesYet => 'अभी कोई संदेश नहीं';

  @override
  String messagesYouPrefix(String text) {
    return 'आप: $text';
  }

  @override
  String get messagesPin => 'चैट पिन करें';

  @override
  String get messagesUnpin => 'चैट अनपिन करें';

  @override
  String get messagesMute => 'म्यूट करें';

  @override
  String get messagesUnmute => 'म्यूट हटाएँ';

  @override
  String get messagesMute8h => '8 घंटे के लिए म्यूट';

  @override
  String get messagesMute1w => '1 सप्ताह के लिए म्यूट';

  @override
  String get messagesMuteAlways => 'हमेशा के लिए म्यूट';

  @override
  String get messagesArchive => 'संग्रहीत करें';

  @override
  String get messagesUnarchive => 'चैट में वापस लाएँ';

  @override
  String get messagesObserverNotice =>
      'आप यह चैट पढ़ सकते हैं, लिख नहीं सकते। केवल बातचीत में शामिल लोग लिख सकते हैं।';

  @override
  String get messagesEndedNotice =>
      'इस चैट में आपकी जगह समाप्त हो गई है। पहले का संदेश आप अब भी पढ़ सकते हैं।';

  @override
  String get messagesPendingNotice =>
      'किसी शिक्षक के इसे संभालने का इंतज़ार है। अभी कुछ भेजा नहीं जा सकता।';

  @override
  String get messagesClosedNotice =>
      'यह चैट समाप्त हो गई है। आप इसे अब भी पढ़ सकते हैं।';

  @override
  String get messagesHeld => 'सुबह 7 बजे पहुँचेगा';

  @override
  String get messagesThreadEmptyTitle => 'नमस्ते कहें';

  @override
  String get messagesThreadEmptyBody =>
      'आप जो यहाँ लिखेंगे उसे शिक्षक और स्कूल कार्यालय पढ़ सकते हैं।';

  @override
  String get messagesThreadGoneTitle => 'यह चैट उपलब्ध नहीं है';

  @override
  String get messagesThreadGoneBody =>
      'हो सकता है इसे हटा दिया गया हो, या आप इसका हिस्सा न हों।';

  @override
  String get messagesPinnedBar => 'पिन किया संदेश';

  @override
  String get messagesPinnedMessages => 'पिन किए संदेश';

  @override
  String get messagesReply => 'जवाब दें';

  @override
  String get messagesCopy => 'कॉपी करें';

  @override
  String get messagesCopied => 'कॉपी हो गया';

  @override
  String get messagesEdit => 'बदलें';

  @override
  String get messagesEditing => 'संदेश बदल रहे हैं';

  @override
  String get messagesEditTooLate =>
      'संदेश केवल 15 मिनट तक बदला जा सकता है। इसके बजाय सुधार भेजें।';

  @override
  String get messagesReport => 'रिपोर्ट करें';

  @override
  String get messagesWithdraw => 'वापस लें';

  @override
  String get messagesPinMessage => 'संदेश पिन करें';

  @override
  String get messagesUnpinMessage => 'संदेश अनपिन करें';

  @override
  String get messagesReportTitle => 'इस संदेश की रिपोर्ट करें';

  @override
  String get messagesReportBody =>
      'स्कूल की सुरक्षा टीम इसे देखेगी। भेजने वाले को नहीं बताया जाता कि किसने रिपोर्ट की।';

  @override
  String get messagesReportHint => 'क्या गड़बड़ है? कुछ शब्द';

  @override
  String get messagesReportSend => 'रिपोर्ट भेजें';

  @override
  String get messagesReported => 'रिपोर्ट हो गई। धन्यवाद।';

  @override
  String get messagesWithdrawTitle => 'यह संदेश वापस लें';

  @override
  String get messagesWithdrawBody =>
      'सबको \"यह संदेश वापस ले लिया गया\" दिखेगा। स्कूल रिकॉर्ड रखता है।';

  @override
  String get messagesWithdrawHint => 'क्यों? कुछ शब्द';

  @override
  String get messagesWithdrawn => 'संदेश वापस ले लिया गया';

  @override
  String get messagesAttachPhoto => 'गैलरी से फ़ोटो';

  @override
  String get messagesAttachCamera => 'फ़ोटो खींचें';

  @override
  String get messagesAttachDocument => 'दस्तावेज़';

  @override
  String get messagesNeedsConnection =>
      'फ़ाइल भेजने के लिए इंटरनेट चाहिए। सिग्नल आने पर फिर कोशिश करें।';

  @override
  String get messagesUploading => 'फ़ाइल भेज रहे हैं…';

  @override
  String get messagesTooLarge => 'यह फ़ाइल बहुत बड़ी है।';

  @override
  String get messagesUnsupported =>
      'चैट में इस प्रकार की फ़ाइल नहीं भेजी जा सकती।';

  @override
  String get messagesMicDenied =>
      'वॉइस संदेश के लिए माइक्रोफ़ोन की अनुमति दें।';

  @override
  String get messagesRecording => 'रिकॉर्ड हो रहा है…';

  @override
  String get messagesRecordCancel => 'रिकॉर्डिंग रद्द करें';

  @override
  String get messagesRecordSend => 'वॉइस संदेश भेजें';

  @override
  String get messagesTooLong => 'संदेश बहुत लंबा है। कृपया छोटा करें।';

  @override
  String get messagesActionFailed => 'यह नहीं हो सका। कुछ भी नहीं बदला।';

  @override
  String get messagesNotAllowed => 'आप यहाँ यह नहीं कर सकते।';

  @override
  String get messagesGone => 'वह संदेश अब उपलब्ध नहीं है।';

  @override
  String get messagesAttachmentPending => 'फ़ाइल भेजने की प्रतीक्षा में';

  @override
  String get messagesMembers => 'सदस्य';

  @override
  String get messagesNewTitle => 'नई चैट';

  @override
  String get messagesNewSearchHint => 'नाम से खोजें';

  @override
  String get messagesNewEmptyTitle => 'अभी संदेश भेजने के लिए कोई नहीं';

  @override
  String get messagesNewEmptyBody =>
      'आप किसे संदेश भेज सकते हैं यह स्कूल तय करता है, आमतौर पर शिक्षक। सबकी सुरक्षा के लिए बाकी लोग नहीं दिखाए जाते।';

  @override
  String get messagesNewNoMatch => 'कोई मेल नहीं खाता';

  @override
  String get messagesNewNoMatchBody => 'वर्तनी जाँचें, या खोज हटाएँ।';

  @override
  String get messagesNewOpenFailed => 'वह चैट नहीं खुल सकी।';

  @override
  String get messagesNewPickChild => 'किस बच्चे के बारे में?';

  @override
  String get messagesNewSafety =>
      'यहाँ केवल वही लोग दिखते हैं जिनकी स्कूल अनुमति देता है।';

  @override
  String messagesRelClassTeacher(String child) {
    return '$child के कक्षा शिक्षक';
  }

  @override
  String messagesRelTeacher(String child) {
    return '$child के शिक्षक';
  }

  @override
  String messagesRelGuardian(String child) {
    return '$child के अभिभावक';
  }

  @override
  String messagesRelPupil(String child) {
    return 'छात्र: $child';
  }

  @override
  String get messagesRelColleague => 'सहकर्मी';

  @override
  String get messagesRelYourClassTeacher => 'आपके कक्षा शिक्षक';

  @override
  String get messagesRelYourTeacher => 'आपके शिक्षक';

  @override
  String get messagesSearchTitle => 'संदेश खोजें';

  @override
  String get messagesSearchHint => 'जो पढ़ सकते हैं उसमें खोजें';

  @override
  String get messagesSearchMin => 'कम से कम 2 अक्षर लिखें';

  @override
  String get messagesSearchNone => 'कुछ नहीं मिला';

  @override
  String get messagesSearchNoneBody =>
      'केवल वही संदेश खोजे जाते हैं जो आप पढ़ सकते हैं।';

  @override
  String messagesTabUnread(int count) {
    String _temp0 = intl.Intl.pluralLogic(
      count,
      locale: localeName,
      other: '$count अपठित चैट',
      one: '1 अपठित चैट',
    );
    return '$_temp0';
  }

  @override
  String chatWithdrawnReason(String reason) {
    return 'कारण: $reason';
  }

  @override
  String get messagesEntryEmpty =>
      'उन लोगों से बात करें जिनकी स्कूल अनुमति देता है। कभी भी नई चैट शुरू करें।';

  @override
  String get messagesEntryAllRead => 'सब पढ़ लिया';

  @override
  String get accountNotifications => 'सूचनाएँ';

  @override
  String get notifTitle => 'सूचनाएँ';

  @override
  String get notifIntro =>
      'चुनें कि स्कूल आप तक कैसे पहुँचे। सूचना बस बताती है कि कुछ आपका इंतज़ार कर रहा है - क्या कहा गया, कोई अंक या रकम नहीं। वह सब आप ऐप के अंदर देखते हैं।';

  @override
  String get notifQuietTitle => 'शांत समय';

  @override
  String get notifQuietBody =>
      'स्कूल के समय के बाद की सूचनाएँ रोककर सुबह भेजें। अनुपस्थिति की सूचना, भुगतान की रसीद और बच्चे का साइन-इन हमेशा तुरंत आते हैं।';

  @override
  String get notifChannelPush => 'पुश';

  @override
  String get notifChannelWhatsapp => 'व्हाट्सऐप';

  @override
  String get notifChannelSms => 'एसएमएस';

  @override
  String get notifNeedsPhone =>
      'व्हाट्सऐप और एसएमएस मोबाइल नंबर पर जाते हैं, और आपके खाते में कोई नंबर नहीं है। स्कूल से अपना नंबर जुड़वाएँ।';

  @override
  String get notifNeedsPhoneShort =>
      'व्हाट्सऐप और एसएमएस के लिए खाते में मोबाइल नंबर चाहिए।';

  @override
  String get notifOfflineCopy =>
      'आप ऑफ़लाइन हैं। ये आपके पिछली बार सहेजे गए विकल्प हैं - बदलने के लिए इंटरनेट से जुड़ें।';

  @override
  String get notifSaveFailed =>
      'वह बदलाव सहेजा नहीं जा सका, इसलिए पहले जैसा कर दिया गया।';

  @override
  String get notifNoPermission =>
      'इस लॉगिन के लिए सूचना के विकल्प उपलब्ध नहीं हैं।';

  @override
  String get notifEmptyTitle => 'अभी चुनने को कुछ नहीं';

  @override
  String get notifEmptyBody =>
      'जब स्कूल आपको कुछ भेजेगा, तब आप यहाँ चुनेंगे कि वह आप तक कैसे पहुँचे।';

  @override
  String get notifPermissionOffTitle => 'इस फ़ोन पर सूचनाएँ बंद हैं';

  @override
  String get notifPermissionOffBody =>
      'ऐप बंद होने पर भी स्कूल की बात सुनने के लिए इन्हें चालू करें।';

  @override
  String get notifPermissionBlocked =>
      'अपने फ़ोन की सेटिंग में इस ऐप की सूचनाएँ चालू करें।';

  @override
  String get notifPermissionAllow => 'सूचनाएँ चालू करें';

  @override
  String get notifEventChatMessage => 'संदेश';

  @override
  String get notifEventNotice => 'सूचना-पट';

  @override
  String get notifEventHomework => 'होमवर्क';

  @override
  String get notifEventFeeDue => 'फीस की याद';

  @override
  String get notifEventPaymentReceipt => 'भुगतान की रसीद';

  @override
  String get notifEventAbsenceAlert => 'अनुपस्थिति की सूचना';

  @override
  String get notifEventPupilLogin => 'बच्चे का साइन-इन';

  @override
  String get notifEventPreTripFailed => 'बस की जाँच में कमी';

  @override
  String get pushOpen => 'खोलें';

  @override
  String get pushAllow => 'अनुमति दें';

  @override
  String get pushNotNow => 'अभी नहीं';

  @override
  String get pushExplainerTitle => 'स्कूल की खबर पाना चाहेंगे?';

  @override
  String get pushExplainerBody =>
      'नया संदेश, सूचना या होमवर्क आने पर, फीस देय होने पर, भुगतान पहुँचने पर या बच्चे के अनुपस्थित दर्ज होने पर हम सूचना भेज सकते हैं।';

  @override
  String get pushExplainerPrivacy =>
      'सूचना बस बताती है कि कुछ आपका इंतज़ार कर रहा है। अंक, रकम और लोगों के लिखे संदेश ऐप के अंदर ही रहते हैं। इसे आप कभी भी सूचनाएँ में बदल सकते हैं।';

  @override
  String get pushBannerChatMessage => 'नया संदेश';

  @override
  String get pushBannerNotice => 'स्कूल की नई सूचना';

  @override
  String get pushBannerHomework => 'नया होमवर्क';

  @override
  String get pushBannerFeeDue => 'फीस जल्द देय है';

  @override
  String get pushBannerPaymentReceipt => 'भुगतान मिल गया';

  @override
  String get pushBannerAbsenceAlert => 'अनुपस्थिति की सूचना';

  @override
  String get pushBannerPupilLogin => 'आपके बच्चे ने साइन इन किया';

  @override
  String get pushBannerPreTripFailed => 'एक बस प्री-ट्रिप जाँच में विफल रही';

  @override
  String get buyUnavailable =>
      'भुगतान सेवा ने जवाब नहीं दिया। कोई पैसा नहीं कटा - फिर से कोशिश करें।';

  @override
  String get learnAddChild => 'बच्चा जोड़ें';

  @override
  String get learnAddChildTitle => 'बच्चा जोड़ें';

  @override
  String get learnAddChildBody =>
      'आपका बच्चा आपके खाते में अपनी प्रोफ़ाइल से सीखता है। वह खुद साइन इन नहीं करता।';

  @override
  String learnBoughtFor(String who) {
    return '$who के लिए';
  }

  @override
  String get learnBoughtForLabel => 'किसके लिए खरीदा';

  @override
  String get learnCancel => 'रद्द करें';

  @override
  String learnChildAdded(String name) {
    return '$name जुड़ गया। होम के ऊपर से उन पर जाएँ।';
  }

  @override
  String get learnChildBorn => 'जन्म तिथि';

  @override
  String get learnChildGrade => 'कक्षा';

  @override
  String get learnChildName => 'बच्चे का पूरा नाम';

  @override
  String learnChildren(int count) {
    String _temp0 = intl.Intl.pluralLogic(
      count,
      locale: localeName,
      other: '$count बच्चे',
      one: '1 बच्चा',
    );
    return '$_temp0';
  }

  @override
  String get learnConsentAgree =>
      'मैं इस बच्चे का माता-पिता या अभिभावक हूँ, मैंने यह पढ़ लिया है, और मैं सहमत हूँ।';

  @override
  String get learnConsentChanged =>
      'सहमति का पाठ बदल गया है। नया पाठ पढ़ें और फिर से सहमति दें।';

  @override
  String get learnConsentChildText => 'बच्चे की प्रोफ़ाइल के लिए सहमति';

  @override
  String get learnConsentErrorTitle => 'सहमति का पाठ लोड नहीं हो सका';

  @override
  String learnConsentGiven(String date, String version) {
    return '$date को सहमति दी (संस्करण $version)';
  }

  @override
  String get learnConsentLinkText => 'स्कूल जोड़ने के लिए सहमति';

  @override
  String get learnConsentTexts => 'सहमति के पाठ पढ़ें';

  @override
  String get learnConsentTitle => 'सहमति देने से पहले पढ़ें';

  @override
  String learnConsentVersion(String version) {
    return 'संस्करण $version';
  }

  @override
  String get learnConsentsGiven => 'आपकी दी हुई सहमतियाँ';

  @override
  String get learnConsentsNone =>
      'कोई बच्चे की प्रोफ़ाइल नहीं, इसलिए अभी कोई सहमति नहीं';

  @override
  String get learnCreditNote => 'क्रेडिट नोट';

  @override
  String get learnFamilyTitle => 'परिवार';

  @override
  String get learnFamilyBody =>
      'अपने बच्चे जोड़ें, और होम के ऊपर से उनके रूप में सीखें।';

  @override
  String get learnFamilyEmptyTitle => 'अभी कोई बच्चा नहीं जोड़ा';

  @override
  String get learnFamilyEmptyBody =>
      'बच्चे के लिए कोर्स खरीदने और उसकी प्रगति देखने के लिए उसे जोड़ें।';

  @override
  String get learnFamilyErrorTitle => 'आपका परिवार लोड नहीं हो सका';

  @override
  String get learnFormerChild => 'हटाई गई प्रोफ़ाइल';

  @override
  String get learnGstLine => 'जीएसटी';

  @override
  String get learnInvoiceNumber => 'इनवॉइस नंबर';

  @override
  String get learnLearnerMe => 'मैं';

  @override
  String get learnLearnerSwitch => 'कौन सीख रहा है';

  @override
  String get learnLessonsAfterBuying => 'कोर्स खरीदने के बाद पाठ खुलते हैं।';

  @override
  String get learnLinkCode => 'एक बार का लिंक कोड';

  @override
  String get learnLinkCodeInvalid =>
      'यह कोड मान्य नहीं है। स्कूल से जाँच लें - कोड एक बार चलता है और समाप्त हो जाता है।';

  @override
  String get learnLinkNoProfile => 'यहाँ कोई प्रोफ़ाइल नहीं';

  @override
  String get learnLinkRelationship => 'आप बच्चे के हैं';

  @override
  String get learnLinkRelationshipHint => 'माँ, पिता, अभिभावक';

  @override
  String get learnLinkSchool => 'स्कूल जोड़ें';

  @override
  String get learnLinkSchoolTitle => 'अपने बच्चे का स्कूल जोड़ें';

  @override
  String get learnLinkSchoolBody =>
      'स्कूल कोड और स्कूल की दी हुई पर्ची का एक बार का कोड डालें।';

  @override
  String get learnLinkTooMany =>
      'बहुत सारे गलत कोड। 15 मिनट रुककर फिर कोशिश करें।';

  @override
  String get learnLinkWhichChild => 'यह आपका कौन-सा बच्चा है?';

  @override
  String learnLinked(String school) {
    return '$school से जुड़ गया।';
  }

  @override
  String learnLinkedOn(String date) {
    return '$date को जोड़ा';
  }

  @override
  String get learnNotSentOffline =>
      'आप ऑफ़लाइन हैं। कुछ नहीं भेजा गया - कनेक्ट होने पर फिर कोशिश करें।';

  @override
  String get learnOptional => 'वैकल्पिक';

  @override
  String get learnPaid => 'भुगतान हुआ';

  @override
  String get learnPaidOn => 'भुगतान की तारीख';

  @override
  String get learnPayFailed => 'भुगतान विफल';

  @override
  String get learnPayPending => 'बैंक का इंतज़ार';

  @override
  String get learnPrivacyTitle => 'निजता और सहमति';

  @override
  String get learnPrivacyMenu => 'हम क्या रखते हैं, और आपकी दी हुई सहमतियाँ';

  @override
  String get learnPrivacySeller =>
      'कोर्स बेचने वाले को केवल राशि और आपका बिलिंग राज्य बताया जाता है, कभी नहीं कि किसने खरीदा या रिफ़ंड क्यों माँगा।';

  @override
  String get learnPrivacyChildren =>
      'बच्चे की प्रोफ़ाइल केवल आपकी सहमति से रहती है। सहमति वापस लें तो प्रोफ़ाइल हट जाती है।';

  @override
  String get learnPrivacySchools =>
      'स्कूल जोड़ने पर आप इसी फ़ोन से स्कूल में साइन इन करके अपने बच्चे को देख सकते हैं। आप कभी भी अलग कर सकते हैं।';

  @override
  String get learnPrivacyNoPush => 'यह ऐप सूचनाएँ नहीं भेजता।';

  @override
  String get learnPurchaseTitle => 'खरीद';

  @override
  String get learnPurchaseMissingTitle => 'खरीद नहीं मिली';

  @override
  String get learnPurchaseMissingBody => 'यह खरीद आपके खाते में नहीं है।';

  @override
  String get learnPurchasesTitle => 'खरीदारी';

  @override
  String get learnPurchasesBody =>
      'आपके खरीदे हर कोर्स, उसका इनवॉइस और कोई भी रिफ़ंड।';

  @override
  String get learnPurchasesMenu => 'इनवॉइस और रिफ़ंड';

  @override
  String get learnPurchasesEmptyTitle => 'अभी कुछ नहीं खरीदा';

  @override
  String get learnPurchasesEmptyBody =>
      'आपके या आपके बच्चों के लिए खरीदे कोर्स यहाँ इनवॉइस के साथ दिखेंगे।';

  @override
  String get learnPurchasesErrorTitle => 'आपकी खरीदारी लोड नहीं हो सकी';

  @override
  String get learnRefundTitle => 'पैसा वापसी';

  @override
  String get learnRefundAsk => 'रिफ़ंड माँगें';

  @override
  String get learnRefundConfirmTitle => 'अपना पैसा वापस माँगें?';

  @override
  String learnRefundConfirmBody(String amount, String course) {
    return '$course के $amount उसी तरीके में वापस होंगे जिससे आपने भुगतान किया, और कोर्स चलना बंद हो जाएगा।';
  }

  @override
  String learnRefundOpenNow(int percent) {
    return 'आप अभी पैसा वापस माँग सकते हैं। कोर्स का $percent% देखा गया है।';
  }

  @override
  String learnRefundUntil(String date, int percent) {
    return 'आप $date तक पैसा वापस माँग सकते हैं। कोर्स का $percent% देखा गया है।';
  }

  @override
  String learnRefundPromise(String policy) {
    return 'रिफ़ंड: $policy';
  }

  @override
  String get learnRefundReason => 'आप रिफ़ंड क्यों चाहते हैं?';

  @override
  String get learnRefundReasonHelp =>
      'इसे केवल Realtime Schools पढ़ता है। बेचने वाले को कभी नहीं बताया जाता।';

  @override
  String get learnRefundUnavailable =>
      'भुगतान सेवा ने जवाब नहीं दिया। कुछ नहीं बदला - फिर से कोशिश करें।';

  @override
  String get learnRefundNotPaid =>
      'इस खरीद का भुगतान कभी नहीं हुआ, इसलिए रिफ़ंड के लिए कुछ नहीं है।';

  @override
  String get learnRefundWindowClosed =>
      'इस कोर्स के रिफ़ंड की अवधि खत्म हो गई है।';

  @override
  String get learnRefundWatchedTooMuch =>
      'रिफ़ंड के लिए यह कोर्स बहुत ज़्यादा देखा जा चुका है।';

  @override
  String get learnRefunding => 'रिफ़ंड हो रहा है';

  @override
  String get learnRefundingBody =>
      'आपका रिफ़ंड भुगतान के तरीके पर भेजा जा रहा है।';

  @override
  String get learnRefundOpen => 'रिफ़ंड की समीक्षा हो रही है';

  @override
  String get learnRefundOpenBody =>
      'Realtime Schools आपका अनुरोध देख रहा है और जल्द फ़ैसला करेगा।';

  @override
  String get learnRefunded => 'रिफ़ंड हो गया';

  @override
  String get learnRefundedBody => 'आपका पैसा वापस कर दिया गया।';

  @override
  String get learnRefundDeclined => 'रिफ़ंड अस्वीकार';

  @override
  String get learnRefundDeclinedBody =>
      'Realtime Schools ने तय किया कि इस खरीद का रिफ़ंड नहीं होगा।';

  @override
  String get learnRefundFailed => 'रिफ़ंड विफल';

  @override
  String get learnRefundFailedBody =>
      'रिफ़ंड का भुगतान नहीं हो सका। Realtime Schools आपसे संपर्क करेगा।';

  @override
  String learnSchoolSignIn(String slug) {
    return 'स्कूल में अपने बच्चे को देखने के लिए इसी फ़ोन और स्कूल कोड $slug से साइन इन करें।';
  }

  @override
  String get learnSchoolsTitle => 'जुड़े हुए स्कूल';

  @override
  String get learnSchoolsBody =>
      'स्कूल के दिए कोड से अपने बच्चे का स्कूल जोड़ें।';

  @override
  String get learnSchoolsMenu => 'अपने बच्चे का स्कूल जोड़ें';

  @override
  String get learnSchoolsEmptyTitle => 'कोई स्कूल नहीं जुड़ा';

  @override
  String get learnSchoolsEmptyBody =>
      'अगर आपके बच्चे का स्कूल Realtime Schools इस्तेमाल करता है, तो उससे लिंक कोड माँगें।';

  @override
  String get learnSchoolsErrorTitle => 'आपके जुड़े स्कूल लोड नहीं हो सके';

  @override
  String get learnSeller => 'बेचने वाला';

  @override
  String get learnUnlinkAction => 'अलग करें';

  @override
  String learnUnlinkTitle(String school) {
    return '$school से अलग करें?';
  }

  @override
  String learnUnlinkBody(String child) {
    return 'आप इस स्कूल में $child को नहीं देख पाएँगे। फिर से जोड़ने के लिए स्कूल से नया कोड चाहिए।';
  }

  @override
  String get learnUnlinkConfirm => 'अलग करें';

  @override
  String learnUnlinkedOn(String date) {
    return '$date को अलग किया';
  }

  @override
  String get learnWithdrawAction => 'सहमति वापस लें';

  @override
  String learnWithdrawTitle(String name) {
    return '$name की प्रोफ़ाइल हटाएँ?';
  }

  @override
  String learnWithdrawBody(String name) {
    return 'सहमति वापस लेने से $name की प्रोफ़ाइल और प्रगति इस ऐप से हट जाएगी। उनके लिए खरीदे कोर्स आपकी खरीदारी में रहेंगे।';
  }

  @override
  String get learnWithdrawConfirm => 'वापस लें और हटाएँ';

  @override
  String learnWithdrawn(String name) {
    return '$name की प्रोफ़ाइल हटा दी गई।';
  }

  @override
  String get navShorts => 'शॉर्ट्स';

  @override
  String get shortsEmptyTitle => 'अभी कोई शॉर्ट नहीं';

  @override
  String get shortsEmptyBody =>
      'शिक्षक अपने पहले शॉर्ट्स बना रहे हैं। जल्द ही फिर देखें।';

  @override
  String get shortsErrorTitle => 'शॉर्ट्स लोड नहीं हुए';

  @override
  String get shortsOfflineBody =>
      'शॉर्ट्स के लिए इंटरनेट चाहिए। वापस ऑनलाइन होते ही चलेंगे।';

  @override
  String get shortsViewCourse => 'कोर्स देखें';

  @override
  String get shortsTapUnmute => 'आवाज़ के लिए टैप करें';

  @override
  String get shortsReport => 'शिकायत';

  @override
  String get shortsReportTitle => 'इस शॉर्ट की शिकायत करें';

  @override
  String get shortsReportBody =>
      'बताएँ क्या गलत है। हमारी टीम हर शिकायत देखती है।';

  @override
  String get shortsReportSend => 'शिकायत भेजें';

  @override
  String get shortsReportSent => 'धन्यवाद। हमारी टीम इसे देखेगी।';

  @override
  String get shortsReportAlready =>
      'आप इस शॉर्ट की शिकायत पहले ही कर चुके हैं।';

  @override
  String get shortsReportSignIn => 'शिकायत करने के लिए साइन इन करें।';

  @override
  String get shortsReportFailed => 'शिकायत नहीं गई। फिर कोशिश करें।';

  @override
  String get shortsReasonMisleading => 'भ्रामक';

  @override
  String get shortsReasonInappropriate => 'अनुचित';

  @override
  String get shortsReasonCopyright => 'कॉपीराइट';

  @override
  String get shortsReasonUnsafe => 'बच्चों के लिए असुरक्षित';

  @override
  String get shortsReasonSpam => 'स्पैम';

  @override
  String get shortsReasonOther => 'कुछ और';

  @override
  String get shortsPlayFailed => 'यह शॉर्ट नहीं चल सका।';

  @override
  String get lessonContentMissingTitle => 'यह पाठ अभी तैयार नहीं है';

  @override
  String get lessonContentMissingBody =>
      'शिक्षक ने इसे अभी पूरा नहीं किया है। पूरा होते ही यह यहाँ खुलेगा।';

  @override
  String get lessonTextEmptyTitle => 'अभी कुछ लिखा नहीं गया';

  @override
  String get lessonTextEmptyBody => 'शिक्षक ने यह पाठ अभी नहीं लिखा है।';

  @override
  String lessonReadingTime(int minutes) {
    return '$minutes मिनट में पढ़ें';
  }

  @override
  String get lessonMarkRead => 'मैंने पढ़ लिया';

  @override
  String get lessonFileTitle => 'पढ़ने के लिए एक फ़ाइल';

  @override
  String get lessonFileBody =>
      'यह आपके फ़ोन के व्यूअर में खुलेगी। खोलते ही यह पाठ पूरा माना जाएगा।';

  @override
  String get lessonFileOpen => 'फ़ाइल खोलें';

  @override
  String get quizEmptyTitle => 'अभी कोई प्रश्न नहीं';

  @override
  String get quizEmptyBody =>
      'शिक्षक ने इस क्विज़ में अभी प्रश्न नहीं जोड़े हैं।';

  @override
  String quizPassMark(int pct) {
    return 'पास अंक $pct%';
  }

  @override
  String quizAttemptsLeft(int count) {
    return '$count प्रयास बाकी';
  }

  @override
  String quizBest(int pct) {
    return 'आपका सर्वश्रेष्ठ $pct%';
  }

  @override
  String quizScore(int pct, int earned, int total) {
    return 'आपके $pct% अंक ($total में से $earned)';
  }

  @override
  String get quizPassed => 'पास - यह पाठ पूरा हुआ।';

  @override
  String quizNotPassed(int pct) {
    return 'पास होने के लिए $pct% चाहिए। उत्तर देखें, फिर दोबारा कोशिश करें।';
  }

  @override
  String get quizNoAttempts => 'इस क्विज़ में कोई प्रयास बाकी नहीं।';

  @override
  String get quizSendFailed => 'आपके उत्तर जाँचे नहीं गए';

  @override
  String get quizAnswerAll => 'पहले हर प्रश्न का उत्तर दें।';

  @override
  String get quizSubmit => 'मेरे उत्तर जाँचें';

  @override
  String get quizTryAgain => 'फिर कोशिश करें';

  @override
  String get quizTrue => 'सही';

  @override
  String get quizFalse => 'गलत';

  @override
  String get quizShortHint => 'अपना उत्तर लिखें';

  @override
  String quizAccepted(String answers) {
    return 'उत्तर: $answers';
  }

  @override
  String quizQuestionOf(int index, int count) {
    return 'प्रश्न $index / $count';
  }

  @override
  String get quizRight => 'सही';

  @override
  String get quizWrong => 'सही नहीं';

  @override
  String quizPoints(int count) {
    return '$count अंक';
  }

  @override
  String get quizPickAll => 'सभी सही उत्तर चुनें।';

  @override
  String get quizNeedsAnswer => 'इसका उत्तर दें।';

  @override
  String get assignmentBrief => 'असाइनमेंट';

  @override
  String assignmentSuggestedDays(int count) {
    return '$count दिन';
  }

  @override
  String get assignmentPassed => 'पास - यह पाठ पूरा हुआ।';

  @override
  String assignmentPassedScore(int pct) {
    return '$pct% के साथ पास - यह पाठ पूरा हुआ।';
  }

  @override
  String get assignmentNeedsWork =>
      'सुधार चाहिए - टिप्पणी पढ़ें और फिर से जमा करें।';

  @override
  String get assignmentWaiting => 'जमा हो गया। शिक्षक इसे जाँचेंगे।';

  @override
  String get assignmentYourWork => 'आपका काम';

  @override
  String get assignmentHandInAgainTitle => 'फिर से जमा करें';

  @override
  String get assignmentReplaces => 'जाँच होने तक, नया जमा पिछले को बदल देगा।';

  @override
  String get assignmentWordsHint => 'अपना उत्तर या हल यहाँ लिखें';

  @override
  String get assignmentRemoveFile => 'हटाएँ';

  @override
  String get assignmentAddPhoto => 'फ़ोटो जोड़ें';

  @override
  String get assignmentAddFile => 'PDF जोड़ें';

  @override
  String get assignmentNothing => 'पहले कुछ लिखें या फ़ाइल जोड़ें।';

  @override
  String get assignmentFileType => 'फ़ोटो या PDF जोड़ें।';

  @override
  String get assignmentFileTooBig => 'यह फ़ाइल 20 MB से बड़ी है।';

  @override
  String assignmentTooManyFiles(int count) {
    return 'अधिकतम $count फ़ाइलें।';
  }

  @override
  String get assignmentSendFailed => 'आपका काम जमा नहीं हुआ';

  @override
  String get assignmentHandIn => 'जमा करें';

  @override
  String assignmentRound(int round) {
    return 'जमा $round';
  }

  @override
  String get quizOfflineBody =>
      'आप ऑफ़लाइन हैं। आपके उत्तर यहीं रखे हैं - ऑनलाइन होते ही जाँचें।';

  @override
  String get assignmentOfflineBody =>
      'आप ऑफ़लाइन हैं। आपका काम यहीं रखा है - ऑनलाइन होते ही जमा करें।';

  @override
  String get lessonContentOfflineBody => 'कनेक्शन लौटते ही यह पाठ खुलेगा।';

  @override
  String get communityJustNow => 'अभी';

  @override
  String communityMinutesAgo(int n) {
    return '$n मिनट पहले';
  }

  @override
  String communityHoursAgo(int n) {
    return '$n घंटे पहले';
  }

  @override
  String get communityOffline => 'ऑनलाइन होते ही यह लोड होगा।';

  @override
  String get communityQueued =>
      'इस फ़ोन पर सहेजा गया। ऑनलाइन होते ही पोस्ट होगा।';

  @override
  String get communityFailed => 'नहीं हो सका। थोड़ी देर में फिर कोशिश करें।';

  @override
  String get reviewsTitle => 'समीक्षाएँ';

  @override
  String reviewsCount(int count) {
    return '$count रेटिंग';
  }

  @override
  String get reviewsAll => 'सभी समीक्षाएँ';

  @override
  String get reviewsEmpty =>
      'अभी कोई समीक्षा नहीं। इस कोर्स को खरीदने वाले रेटिंग दे सकते हैं।';

  @override
  String get reviewsNoneLikeThat => 'इन स्टार वाली कोई समीक्षा नहीं।';

  @override
  String get reviewsMore => 'और समीक्षाएँ';

  @override
  String get reviewsError => 'समीक्षाएँ लोड नहीं हुईं';

  @override
  String reviewReplyFrom(String name) {
    return '$name का जवाब';
  }

  @override
  String get reviewEdited => 'संपादित';

  @override
  String get rateCourse => 'इस कोर्स को रेट करें';

  @override
  String rateYours(int stars) {
    return '$stars ★ आपकी रेटिंग';
  }

  @override
  String get rateTitle => 'यह कोर्स कैसा लगा?';

  @override
  String get rateBody => 'आपका पहला नाम और समीक्षा कोर्स पेज पर दिखेंगे।';

  @override
  String get rateWords => 'दूसरे शिक्षार्थियों को बताएँ (वैकल्पिक)';

  @override
  String get ratePost => 'समीक्षा पोस्ट करें';

  @override
  String get rateUpdate => 'बदलाव सहेजें';

  @override
  String get rateRemove => 'समीक्षा हटाएँ';

  @override
  String get rateHidden =>
      'प्लेटफ़ॉर्म ने यह समीक्षा छिपा दी है। आप इसे बदल सकते हैं।';

  @override
  String get rateStar1 => 'खराब';

  @override
  String get rateStar2 => 'ठीक-ठाक';

  @override
  String get rateStar3 => 'अच्छा';

  @override
  String get rateStar4 => 'बहुत अच्छा';

  @override
  String get rateStar5 => 'शानदार';

  @override
  String get doubtsTitle => 'शंकाएँ';

  @override
  String get doubtsCourse => 'पूरा कोर्स';

  @override
  String get doubtsLesson => 'यह पाठ';

  @override
  String get doubtsWaiting => 'प्रतीक्षा में';

  @override
  String get doubtsAnswered => 'जवाब मिला';

  @override
  String get doubtsMine => 'मेरी';

  @override
  String get doubtsEmpty =>
      'अभी कोई शंका नहीं। कुछ समझ नहीं आया? पूछें - शिक्षक देखेंगे।';

  @override
  String get doubtsMore => 'और शंकाएँ';

  @override
  String get doubtsError => 'शंकाएँ लोड नहीं हुईं';

  @override
  String doubtReplies(int count) {
    return '$count जवाब';
  }

  @override
  String doubtAbout(String lesson) {
    return 'पाठ: $lesson';
  }

  @override
  String get doubtAsk => 'शंका पूछें';

  @override
  String get doubtAskBody =>
      'साफ़ लिखें: आपने क्या किया और कहाँ अटके। गणित डॉलर चिह्नों के बीच लिखें, जैसे \$x^2\$।';

  @override
  String get doubtFieldTitle => 'एक पंक्ति में आपका सवाल';

  @override
  String get doubtFieldBody => 'विवरण: आपने क्या किया?';

  @override
  String doubtAboutLesson(String lesson) {
    return 'इस पाठ के बारे में: $lesson';
  }

  @override
  String get doubtTitleShort => 'कम से कम 3 अक्षर लिखें।';

  @override
  String get doubtBodyRequired => 'इसके बारे में कुछ शब्द लिखें।';

  @override
  String get doubtPost => 'शंका पोस्ट करें';

  @override
  String get doubtYou => 'आप';

  @override
  String get doubtTeacher => 'शिक्षक';

  @override
  String get doubtAnswer => 'जवाब';

  @override
  String get doubtMarkAnswer => 'जवाब चुनें';

  @override
  String get doubtUnmark => 'जवाब नहीं';

  @override
  String get doubtReplyHint => 'जवाब लिखें';

  @override
  String get doubtSend => 'जवाब दें';

  @override
  String get doubtNoReplies => 'अभी कोई जवाब नहीं। शिक्षक को बता दिया गया है।';

  @override
  String get doubtHiddenOwn =>
      'प्लेटफ़ॉर्म ने यह शंका हटा दी है। सिर्फ़ आप देख सकते हैं।';

  @override
  String get learnSignInTitle => 'फिर से स्वागत है';

  @override
  String get learnSignInLead =>
      'जिस फ़ोन नंबर से साइन अप किया था, उससे साइन इन करें। हम आपको एक कोड भेजेंगे।';

  @override
  String get welcomeHaveAccount => 'मेरा खाता पहले से है';

  @override
  String get learnHaveAccount => 'पहले से खाता है? साइन इन करें';

  @override
  String get learnNoAccount => 'नए हैं? खाता बनाएँ';

  @override
  String get proofGoogle => 'Google से जारी रखें';

  @override
  String get proofEmail => 'ईमेल से जारी रखें';

  @override
  String get proofOrPhone => 'या अपना मोबाइल नंबर इस्तेमाल करें';

  @override
  String get proofOpeningGoogle => 'Google खुल रहा है';

  @override
  String get proofWaysOff =>
      'Google और ईमेल से साइन इन यहाँ अभी चालू नहीं है। आपका मोबाइल नंबर हमेशा की तरह काम करता है।';

  @override
  String get proofGoogleClosed =>
      'खाता चुनने से पहले Google बंद हो गया। फिर कोशिश करें, या कोई दूसरा तरीका अपनाएँ।';

  @override
  String get proofUnavailable =>
      'ऐप के लिए यह तरीका अभी चालू नहीं है। अपना मोबाइल नंबर इस्तेमाल करें।';

  @override
  String get proofOffline =>
      'आप ऑफ़लाइन हैं। इंटरनेट से जुड़कर फिर कोशिश करें।';

  @override
  String get proofBusy =>
      'इस फ़ोन से बहुत बार कोशिश हुई है। कुछ मिनट रुककर फिर कोशिश करें।';

  @override
  String get proofFailed => 'कुछ गड़बड़ हुई। कृपया फिर कोशिश करें।';

  @override
  String get proofExpired =>
      'हम उस साइन इन की पुष्टि नहीं कर सके। कृपया फिर से शुरू करें।';

  @override
  String get proofDisabled =>
      'यह खाता बंद है। अगर आपको लगता है कि यह गलती है, तो सहायता टीम को लिखें।';

  @override
  String get proofEmailTitle => 'ईमेल से जारी रखें';

  @override
  String get proofEmailLead =>
      'हम आपको एक लिंक ईमेल करेंगे जिससे आप साइन इन हो जाएँगे। पासवर्ड की ज़रूरत नहीं।';

  @override
  String get proofEmailLabel => 'ईमेल पता';

  @override
  String get proofEmailInvalid => 'name@example.com जैसा ईमेल पता डालें।';

  @override
  String get proofSendLink => 'मुझे साइन-इन लिंक ईमेल करें';

  @override
  String get proofSentTitle => 'अपना ईमेल देखें';

  @override
  String proofSentLead(String email) {
    return 'हमने $email पर साइन-इन लिंक भेजा है।';
  }

  @override
  String get proofSentHow =>
      'उस पर टैप करने से आप Learn वेबसाइट पर साइन इन हो जाते हैं। यहाँ ऐप में साइन इन करने के लिए ईमेल से लिंक कॉपी करके नीचे पेस्ट करें।';

  @override
  String get proofPasteLabel => 'साइन-इन लिंक पेस्ट करें';

  @override
  String get proofPasteAction => 'इस लिंक से साइन इन करें';

  @override
  String get proofNotALink =>
      'यह साइन-इन लिंक नहीं है। ईमेल से पूरा लिंक कॉपी करें।';

  @override
  String get proofLinkExpired =>
      'यह लिंक पुराना हो गया है या पहले ही इस्तेमाल हो चुका है। नया लिंक माँगें।';

  @override
  String get proofWrongEmail =>
      'यह लिंक किसी दूसरे ईमेल पर भेजा गया था। इस पते के लिए नया लिंक माँगें।';

  @override
  String get proofResendLink => 'लिंक फिर से भेजें';

  @override
  String proofResendIn(int seconds) {
    return '$seconds सेकंड में फिर भेजें';
  }

  @override
  String get proofOtherEmail => 'दूसरा ईमेल इस्तेमाल करें';

  @override
  String get proofSigningIn => 'आपको साइन इन कर रहे हैं';

  @override
  String get proofNoAccountTitle => 'इस ईमेल से अभी कोई खाता नहीं है';

  @override
  String proofNoAccountLead(String email) {
    return '$email अभी किसी Learn खाते से जुड़ा नहीं है।';
  }

  @override
  String get proofCreate => 'इस ईमेल से खाता बनाएँ';

  @override
  String get proofJoinedWithPhone => 'मैं अपने मोबाइल नंबर से जुड़ा था/थी';

  @override
  String get proofJoinedWithPhoneLead =>
      'एक बार कोड से साइन इन करें और हम यह ईमेल जोड़ देंगे, ताकि अगली बार यह काम करे।';

  @override
  String get proofFinishTitle => 'बस हो गया';

  @override
  String get proofFinishLead => 'आपका नाम और एक पुष्टि, और आपका खाता तैयार है।';

  @override
  String proofContinuingAs(String email) {
    return '$email के रूप में जारी';
  }

  @override
  String get proofCreateAction => 'मेरा खाता बनाएँ';

  @override
  String get proofLinkTitle => 'अपना ईमेल जोड़ने के लिए साइन इन करें';

  @override
  String proofLinkLead(String email) {
    return 'एक बार अपने मोबाइल नंबर से साइन इन करें। हम $email आपके खाते में जोड़ देंगे।';
  }

  @override
  String proofLinkedNot(String email) {
    return 'आप साइन इन हैं, पर $email जोड़ा नहीं जा सका: कोई दूसरा खाता इसे इस्तेमाल करता है।';
  }

  @override
  String get proofTryAnotherWay => 'कोई दूसरा तरीका आज़माएँ';

  @override
  String get learnMenu => 'मेनू';

  @override
  String get shortsLike => 'पसंद करें';

  @override
  String get shortsUnlike => 'पसंद किया';

  @override
  String get shortsLikeSignIn => 'शॉर्ट पसंद करने के लिए साइन इन करें।';

  @override
  String get shortsLikeOffline => 'आप ऑफ़लाइन हैं। पसंद सहेजी नहीं गई।';

  @override
  String get shortsLikeFailed => 'पसंद सहेजी नहीं गई। फिर कोशिश करें।';

  @override
  String get crewDutyTitle => 'बस ड्यूटी';

  @override
  String crewDutyRunning(String code) {
    return 'ट्रिप चल रही है · $code';
  }

  @override
  String crewDutyRoutes(int count) {
    String _temp0 = intl.Intl.pluralLogic(
      count,
      locale: localeName,
      other: 'आज $count रूट',
      one: 'आज 1 रूट',
    );
    return '$_temp0';
  }

  @override
  String get crewOpen => 'खोलें';

  @override
  String get crewWhichWay => 'किस ओर?';

  @override
  String get crewToSchool => 'स्कूल की ओर';

  @override
  String get crewFromSchool => 'घर की ओर';

  @override
  String get crewStart => 'ट्रिप शुरू करें';

  @override
  String get crewCheckTitle => 'शुरू करने से पहले';

  @override
  String get crewCheckLead =>
      'बस पर हर चीज़ जाँचें। कुछ गड़बड़ हो तो बताएँ और आगे बढ़ें।';

  @override
  String get crewCheckOk => 'ठीक';

  @override
  String get crewCheckProblem => 'समस्या';

  @override
  String get crewCheckNoteHint => 'क्या गड़बड़ है? (वैकल्पिक)';

  @override
  String get crewCheckPhotoAdd => 'खाली बस की फ़ोटो (वैकल्पिक)';

  @override
  String get crewCheckPhotoAgain => 'फ़ोटो फिर लें';

  @override
  String get crewCheckProblemNote =>
      'परिवहन डेस्क को बता दिया जाएगा। आप फिर भी यात्रा शुरू कर सकते हैं।';

  @override
  String get crewEnd => 'ट्रिप ख़त्म करें';

  @override
  String get crewEndTitle => 'यह ट्रिप ख़त्म करें?';

  @override
  String get crewEndBody =>
      'बस माता-पिता के नक्शे से हट जाएगी। जो जगहें अभी नहीं भेजी गईं, वे फिर भी जाएँगी।';

  @override
  String get crewKeepGoing => 'जारी रखें';

  @override
  String get crewExplainTitle => 'बस की जगह साझा करें';

  @override
  String get crewExplainBody =>
      'ट्रिप चलने तक स्कूल और बच्चों के माता-पिता देख सकते हैं कि बस कहाँ है। सिर्फ़ ट्रिप शुरू से ट्रिप ख़त्म तक, काम के बाद कभी नहीं।';

  @override
  String get crewAllow => 'लोकेशन की अनुमति दें';

  @override
  String get crewBlocked =>
      'इस ऐप के लिए लोकेशन बंद है। बस की जगह साझा करने के लिए फ़ोन की सेटिंग में इसे चालू करें।';

  @override
  String get crewServiceOff =>
      'फ़ोन की लोकेशन बंद है। बस की जगह साझा करने के लिए इसे चालू करें।';

  @override
  String get crewOpenSettings => 'सेटिंग खोलें';

  @override
  String get crewSharingOn => 'बस की जगह साझा हो रही है';

  @override
  String get crewSharingWaiting => 'फ़ोन की जगह का इंतज़ार…';

  @override
  String get crewNotificationTitle => 'बस की जगह साझा हो रही है';

  @override
  String get crewNotificationText => 'ट्रिप ख़त्म करने तक';

  @override
  String get crewStops => 'स्टॉप';

  @override
  String get crewBoard => 'चढ़ा';

  @override
  String get crewAlight => 'उतरा';

  @override
  String get crewNoPupils => 'यहाँ कोई बच्चा नहीं चढ़ता';

  @override
  String crewQueued(int count) {
    String _temp0 = intl.Intl.pluralLogic(
      count,
      locale: localeName,
      other: '$count बदलाव अभी नहीं भेजे गए। नेटवर्क मिलते ही जाएँगे।',
      one: '1 बदलाव अभी नहीं भेजा गया। नेटवर्क मिलते ही जाएगा।',
    );
    return '$_temp0';
  }

  @override
  String get crewNoRoutesTitle => 'आज कोई बस ड्यूटी नहीं';

  @override
  String get crewNoRoutesBody =>
      'आप किसी रूट पर नहीं हैं। ट्रांसपोर्ट ऑफ़िस आपको रूट पर लगाता है।';

  @override
  String get crewFailedTitle => 'रूट लोड नहीं हो सका';

  @override
  String get crewFailedBody =>
      'कुछ भी बदला नहीं गया। नेटवर्क मिलने पर फिर कोशिश करें।';

  @override
  String get crewOfflineBody =>
      'फ़ोन के एक बार जुड़ते ही बच्चे दिखेंगे। ट्रिप और टैप सहेजे जाते हैं और बाद में भेजे जाते हैं।';

  @override
  String get crewNotYours =>
      'आज यह रूट आपका नहीं है। ट्रांसपोर्ट ऑफ़िस देख सकता है कि इस पर कौन है।';

  @override
  String get crewTryAgain => 'फिर कोशिश करें';

  @override
  String get busLabel => 'बस';

  @override
  String busNoRouteTitle(String name) {
    return '$name किसी बस रूट पर नहीं हैं';
  }

  @override
  String get busNoRouteBody =>
      'जब स्कूल उन्हें किसी रूट पर रखेगा, बस यहाँ दिखेगी।';

  @override
  String get busNotRunningTitle => 'बस अभी सड़क पर नहीं है';

  @override
  String get busNotRunningBody => 'क्रू के ट्रिप शुरू करते ही यहाँ दिखेगी।';

  @override
  String busPickupAt(String stop, String time) {
    return '$stop से पिकअप, $time';
  }

  @override
  String busDropAt(String stop, String time) {
    return '$stop पर ड्रॉप, $time';
  }

  @override
  String get busStartingTitle => 'ट्रिप शुरू हो गई है';

  @override
  String get busStartingBody => 'बस की पहली जगह का इंतज़ार है।';

  @override
  String busMinutes(int minutes) {
    String _temp0 = intl.Intl.pluralLogic(
      minutes,
      locale: localeName,
      other: '$minutes मिनट',
      one: '1 मिनट',
    );
    return '$_temp0';
  }

  @override
  String busToStop(String stop) {
    return '$stop तक';
  }

  @override
  String busToDrop(String stop) {
    return '$stop पर ड्रॉप तक';
  }

  @override
  String busArriving(String stop) {
    return 'अभी $stop पर';
  }

  @override
  String busOnBus(String name) {
    return '$name बस में हैं';
  }

  @override
  String busBoardedAt(String stop, String time) {
    return '$stop पर चढ़े, $time';
  }

  @override
  String busDropped(String name) {
    return '$name को उतार दिया गया';
  }

  @override
  String busDroppedAt(String stop, String time) {
    return '$stop पर, $time';
  }

  @override
  String busAway(String km) {
    return '$km किमी दूर';
  }

  @override
  String busSpeed(String kmh) {
    return '$kmh किमी/घंटा';
  }

  @override
  String busHeard(String time) {
    return '$time पर अपडेट';
  }

  @override
  String get busStale =>
      'कुछ मिनट से कोई जगह नहीं मिली। क्रू का फ़ोन शायद नेटवर्क से बाहर है।';

  @override
  String busReconnecting(String time) {
    return 'फिर से जुड़ रहा है। $time पर मिली जगह दिखा रहा है।';
  }

  @override
  String busRoute(String code) {
    return 'रूट $code';
  }

  @override
  String get busToday => 'आज';

  @override
  String busTodayBoard(String stop) {
    return '$stop पर चढ़े';
  }

  @override
  String busTodayAlight(String stop) {
    return '$stop पर उतरे';
  }

  @override
  String get busNothingToday => 'आज अभी कोई चढ़ना-उतरना नहीं।';

  @override
  String get busErrorTitle => 'बस की जानकारी लोड नहीं हुई';

  @override
  String get busErrorBody => 'कुछ भी बदला नहीं गया। फिर कोशिश करें।';

  @override
  String get busOfflineBody => 'आप ऑफ़लाइन हैं। फ़ोन जुड़ते ही बस यहाँ दिखेगी।';

  @override
  String get busNoPermission =>
      'स्कूल ने इस बच्चे की बस इस खाते के साथ साझा नहीं की है।';

  @override
  String get busRequestsTitle => 'बस को बताएँ';

  @override
  String get busRequestsLead =>
      'बस से न जाने के लिए किसी की अनुमति नहीं चाहिए। नया स्टॉप ट्रांसपोर्ट डेस्क तय करता है।';

  @override
  String get busNotRidingAction => 'बस से नहीं';

  @override
  String get busChangeStopAction => 'स्टॉप बदलें';

  @override
  String busOffMorning(String name) {
    return '$name आज सुबह बस से नहीं जाएगा';
  }

  @override
  String busOffEvening(String name) {
    return '$name आज शाम बस से नहीं जाएगा';
  }

  @override
  String busOffToday(String name) {
    return '$name आज बस से नहीं जाएगा';
  }

  @override
  String get busSessionMorning => 'सुबह';

  @override
  String get busSessionEvening => 'शाम';

  @override
  String get busSessionBoth => 'सुबह और शाम';

  @override
  String get busRidingAfterAll => 'अब बस से जाएगा';

  @override
  String busNotRidingSheetTitle(String name) {
    return '$name बस से नहीं जाएगा';
  }

  @override
  String get busWhichDays => 'कौन से दिन';

  @override
  String get busDayToday => 'आज';

  @override
  String get busDayTomorrow => 'कल';

  @override
  String get busDayChoose => 'तारीखें चुनें';

  @override
  String get busWhichTrips => 'कौन सी यात्रा';

  @override
  String get busReasonOptional => 'कारण (वैकल्पिक)';

  @override
  String get busTellBus => 'बस को बताएँ';

  @override
  String busStopSheetTitle(String name) {
    return '$name के लिए नया स्टॉप';
  }

  @override
  String get busStopRoute => 'रूट';

  @override
  String get busStopStop => 'स्टॉप';

  @override
  String get busStopFromDate => 'एक तारीख से';

  @override
  String get busStopSomeDays => 'कुछ खास दिन';

  @override
  String busStopFirstDay(String date) {
    return 'पहला दिन: $date';
  }

  @override
  String get busStopSend => 'ट्रांसपोर्ट डेस्क को भेजें';

  @override
  String busStopTo(String stop, String code) {
    return '$stop, रूट $code';
  }

  @override
  String busStopFrom(String date) {
    return '$date से';
  }

  @override
  String busStopEvery(String days, String date) {
    return 'हर $days, $date से';
  }

  @override
  String get busStopWaiting => 'लंबित';

  @override
  String get busStopApproved => 'स्वीकृत';

  @override
  String get busStopDeclined => 'अस्वीकृत';

  @override
  String get busStopWithdrawn => 'वापस लिया';

  @override
  String get busStopEnded => 'समाप्त';

  @override
  String get busStopTakeBack => 'वापस लें';

  @override
  String get busStopEnd => 'इसे बंद करें';

  @override
  String get busRequestFailed =>
      'यह नहीं हो सका। कनेक्शन जाँचकर फिर कोशिश करें।';

  @override
  String get crewNotRidingMorning => 'आज सुबह बस से नहीं';

  @override
  String get crewNotRidingEvening => 'आज शाम बस से नहीं';

  @override
  String get crewNotRidingToday => 'आज बस से नहीं';

  @override
  String get notifEventStopChangeDecided => 'बस स्टॉप के बदलाव';

  @override
  String get notifEventPaperDue => 'देय परिवहन दस्तावेज़';

  @override
  String get pushBannerStopChangeDecided =>
      'स्कूल ने स्टॉप बदलने पर निर्णय लिया';

  @override
  String get pushBannerPaperDue => 'बस या चालक दल का दस्तावेज़ देय है';

  @override
  String busPickupTime(String time) {
    return 'पिकअप $time';
  }

  @override
  String busDropTime(String time) {
    return 'ड्रॉप $time';
  }

  @override
  String get parentNpsQuestion =>
      'आप किसी दूसरे अभिभावक को इस ऐप की सिफ़ारिश करने की कितनी संभावना रखते हैं?';

  @override
  String get parentNpsNotNow => 'अभी नहीं';

  @override
  String get parentNpsUnlikely => 'बिल्कुल संभावना नहीं';

  @override
  String get parentNpsLikely => 'बहुत अधिक संभावना';

  @override
  String get parentNpsComment =>
      'हमें कौन सी एक बात बेहतर करनी चाहिए? (वैकल्पिक)';

  @override
  String get parentNpsMayCall => 'इस बारे में आप मुझे फ़ोन कर सकते हैं';

  @override
  String get parentNpsSend => 'भेजें';

  @override
  String get parentNpsThanks =>
      'धन्यवाद - यह सीधे ऐप बनाने वालों तक पहुँचता है।';

  @override
  String get parentNpsFailed => 'यह नहीं हो पाया। फिर से कोशिश करें।';

  @override
  String get kitTitle => 'किताबें और किट';

  @override
  String get kitRowSub => 'क्या मिला, क्या बाकी है, और क्या लौटाना है';

  @override
  String get kitMineTitle => 'मेरा सामान';

  @override
  String get kitMineRowSub => 'आपकी किट, और स्कूल का जो सामान आपके पास है';

  @override
  String get kitNoneTitle => 'स्कूल से अभी कुछ नहीं मिला';

  @override
  String get kitNoneBody =>
      'जब स्कूल किट तय करेगा या कुछ देगा, वह यहाँ दिखेगा।';

  @override
  String get kitNotShared =>
      'स्कूल ने इस लॉगिन के साथ किताबें और किट साझा नहीं की हैं।';

  @override
  String kitReceived(String count) {
    return '$count मिले';
  }

  @override
  String kitPending(String count) {
    return '$count बाकी';
  }

  @override
  String get kitAllReceived => 'सब मिल गया';

  @override
  String kitPendingTotal(String count) {
    return '$count अभी बाकी';
  }

  @override
  String kitCollectedBy(String who, String day) {
    return '$day को $who ने लिया';
  }

  @override
  String get kitCollectorParent => 'अभिभावक';

  @override
  String get kitReturnables => 'वापस करना है';

  @override
  String kitDueOn(String day) {
    return '$day तक लौटाना है';
  }

  @override
  String kitOverdue(String day) {
    return '$day से देरी';
  }

  @override
  String get kitHeld => 'आपको दिया गया';

  @override
  String get kitCharges => 'शुल्क';

  @override
  String kitChargeLine(String qty, String invoice) {
    return '$qty, बिल $invoice पर';
  }

  @override
  String kitChargedTotal(String amount) {
    return 'कुल शुल्क $amount';
  }

  @override
  String get kitFree => 'मुफ़्त';

  @override
  String kitPriceEach(String price) {
    return '$price प्रति';
  }

  @override
  String get kitOpenFees => 'फ़ीस देखें';

  @override
  String get kitOverdueShort => 'देरी';

  @override
  String get readingTitle => 'AI आकलन';

  @override
  String get readingRowSub =>
      'बच्चा कैसा कर रहा है, कक्षा अध्यापक द्वारा जाँचा गया';

  @override
  String readingCheckedBy(String teacher, String date) {
    return 'AI से लिखा गया, $teacher ने $date को जाँचा';
  }

  @override
  String get readingStrengths => 'अच्छा चल रहा है';

  @override
  String get readingNextSteps => 'अगले कदम';

  @override
  String get readingConcerns => 'इन पर काम करना है';

  @override
  String get readingEarlier => 'पहले के आकलन';

  @override
  String get readingNoneTitle => 'अभी कोई आकलन नहीं';

  @override
  String get readingNoneBody =>
      'कक्षा अध्यापक के जाँचने के बाद आकलन यहाँ दिखेगा।';

  @override
  String get readingConsentOffTitle => 'AI आकलन बंद है';

  @override
  String get readingConsentOffBody =>
      'आपके बच्चे की प्रगति के AI आकलन की सहमति लागू नहीं है, इसलिए कोई आकलन नहीं दिखाया जाता। स्कूल ऑफ़िस इसे दर्ज कर सकता है।';

  @override
  String get readingNotShared =>
      'स्कूल ने इस लॉगिन के साथ AI आकलन साझा नहीं किया है।';

  @override
  String get drawerMenu => 'मेनू';

  @override
  String get classAudienceParents => 'अभिभावक';

  @override
  String get classAudiencePupils => 'विद्यार्थी';

  @override
  String get classMessageParents => 'अभिभावकों को संदेश';

  @override
  String get classMessagePupils => 'विद्यार्थियों को संदेश';

  @override
  String classGroupLabel(String section, String audience) {
    return '$section · $audience';
  }

  @override
  String classGroupLine(String audience, String members) {
    return '$audience · $members';
  }

  @override
  String get classRingInRoom => 'आज कक्षा में';

  @override
  String get classRingNotTaken => 'रजिस्टर नहीं लिया';

  @override
  String get classGroupsOffline =>
      'कक्षा समूहों के लिए नेटवर्क चाहिए। नीचे आपके सेक्शन इस फ़ोन में सहेजे हैं।';

  @override
  String get classGroupsError => 'आपके कक्षा समूह नहीं खुल सके।';

  @override
  String get classGroupOpenFailed =>
      'वह कक्षा समूह नहीं खुल सका। फिर कोशिश करें।';

  @override
  String get chatClassGroups => 'कक्षा समूह';

  @override
  String classCardSemantic(String section, String summary) {
    return '$section, $summary। सेक्शन खोलता है।';
  }

  @override
  String classLineToTake(String greeting, int count) {
    String _temp0 = intl.Intl.pluralLogic(
      count,
      locale: localeName,
      other: '$count रजिस्टर लेने बाकी हैं',
      one: '1 रजिस्टर लेना बाकी है',
    );
    return '$greeting - $_temp0';
  }

  @override
  String get classLineAllTaken => 'सारे रजिस्टर हो गए। गोल्ड स्टार आपका!';

  @override
  String get classBubbleUnopened => 'घंटी बजाइए - यह समूह शुरू करें';

  @override
  String get classThreadEmptyTitle => 'पहली बेंच इंतज़ार में है। नमस्ते कहिए!';

  @override
  String get attentionKindExamMarks => 'परीक्षा के अंक';

  @override
  String get examMarksTitle => 'परीक्षा के अंक';

  @override
  String get examMarksCardLabel => 'परीक्षा · अंक भरने हैं';

  @override
  String examMarksWaiting(int count) {
    String _temp0 = intl.Intl.pluralLogic(
      count,
      locale: localeName,
      other: '$count पेपरों के अंक भरने बाकी हैं',
      one: '1 पेपर के अंक भरने बाकी हैं',
    );
    return '$_temp0';
  }

  @override
  String get examMarksAllIn => 'हर खुले पेपर के अंक भर गए हैं';

  @override
  String examMarksChildrenLeft(int count) {
    String _temp0 = intl.Intl.pluralLogic(
      count,
      locale: localeName,
      other: '$count बच्चों के अंक अभी बाकी',
      one: '1 बच्चे के अंक अभी बाकी',
    );
    return '$_temp0';
  }

  @override
  String get examMarksOpen => 'अंक भरें';

  @override
  String examMarksProgress(int entered, int children) {
    return '$children में से $entered भरे';
  }

  @override
  String get examMarksStatusOpen => 'खुला';

  @override
  String get examMarksStatusNotOpen => 'अभी खुला नहीं';

  @override
  String get examMarksStatusSubmitted => 'जमा';

  @override
  String get examMarksStatusSignedOff => 'स्वीकृत';

  @override
  String get examMarksStatusPublished => 'प्रकाशित';

  @override
  String examMarksOutOf(String total) {
    return '$total में से';
  }

  @override
  String examMarksSitsOn(String day) {
    return '$day को परीक्षा';
  }

  @override
  String get examMarksNoneTitle => 'अभी अंक भरने को कोई पेपर नहीं';

  @override
  String get examMarksNoneBody =>
      'आपके पढ़ाए विषयों के पेपर परीक्षा की डेट शीट प्रकाशित होने पर यहाँ दिखेंगे।';

  @override
  String get examMarksNotShared =>
      'आपके स्कूल ने इस लॉगिन को अंक भरने की अनुमति नहीं दी है।';

  @override
  String get examMarksAllSections => 'सभी सेक्शन';

  @override
  String get examMarksAbsent => 'अनुपस्थित';

  @override
  String examMarksFieldLabel(String name) {
    return '$name के अंक';
  }

  @override
  String examMarksAbsentLabel(String name) {
    return '$name अनुपस्थित था';
  }

  @override
  String examMarksOverMax(String total) {
    return 'अधिकतम $total।';
  }

  @override
  String get examMarksNotNumber => 'केवल संख्या, दो दशमलव तक।';

  @override
  String examMarksUnsaved(int count) {
    String _temp0 = intl.Intl.pluralLogic(
      count,
      locale: localeName,
      other: '$count बदलाव बिना सहेजे',
      zero: 'अभी कोई बदलाव नहीं',
    );
    return '$_temp0';
  }

  @override
  String get examMarksSave => 'सहेजें';

  @override
  String examMarksSaved(int count) {
    String _temp0 = intl.Intl.pluralLogic(
      count,
      locale: localeName,
      other: '$count अंक सहेजे गए।',
      one: '1 अंक सहेजा गया।',
    );
    return '$_temp0';
  }

  @override
  String examMarksQueued(int count) {
    String _temp0 = intl.Intl.pluralLogic(
      count,
      locale: localeName,
      other:
          'सिग्नल नहीं है। $count अंक इस फ़ोन पर रखे हैं, ऑनलाइन होते ही भेजे जाएँगे।',
      one:
          'सिग्नल नहीं है। 1 अंक इस फ़ोन पर रखा है, ऑनलाइन होते ही भेजा जाएगा।',
    );
    return '$_temp0';
  }

  @override
  String examMarksWaitingSend(int count) {
    String _temp0 = intl.Intl.pluralLogic(
      count,
      locale: localeName,
      other: '$count अंक इस फ़ोन पर हैं, अभी भेजे नहीं गए',
      one: '1 अंक इस फ़ोन पर है, अभी भेजा नहीं गया',
    );
    return '$_temp0';
  }

  @override
  String examMarksRefused(String reason) {
    return 'स्कूल ने ये अंक नहीं लिए: $reason';
  }

  @override
  String get examMarksRefusedNoReason =>
      'स्कूल ने ये अंक नहीं लिए। कुछ भी बदला नहीं गया।';

  @override
  String get examMarksSaveFailed =>
      'अंक सहेजे नहीं जा सके। कुछ भी बदला नहीं गया। फिर कोशिश करें।';

  @override
  String get examMarksDiscard => 'हटाएँ';

  @override
  String get examMarksLockedSubmitted =>
      'ये अंक जमा हो चुके हैं, इसलिए केवल पढ़े जा सकते हैं। कोई अंक बदलना हो तो परीक्षा कार्यालय से इन्हें दोबारा खुलवाएँ।';

  @override
  String get examMarksLockedPublished =>
      'ये अंक परिवारों के लिए प्रकाशित हैं, इसलिए केवल पढ़े जा सकते हैं।';

  @override
  String get examMarksLockedNotOpen => 'इस पेपर के अंक अभी नहीं खुले हैं।';

  @override
  String get examMarksRowNotYours => 'बदलना आपके हाथ में नहीं';

  @override
  String get examMarksNoRows => 'इस सेक्शन का कोई बच्चा यह पेपर नहीं देता।';

  @override
  String examMarksAdmission(String number) {
    return 'प्रवेश $number';
  }

  @override
  String get examMarksLeaveTitle => 'बिना सहेजे निकलें?';

  @override
  String examMarksLeaveBody(int count) {
    String _temp0 = intl.Intl.pluralLogic(
      count,
      locale: localeName,
      other: '$count बदलाव अभी सहेजे नहीं गए हैं। वे खो जाएँगे।',
      one: '1 बदलाव अभी सहेजा नहीं गया है। वह खो जाएगा।',
    );
    return '$_temp0';
  }

  @override
  String get examMarksLeave => 'निकलें';

  @override
  String get examMarksStay => 'भरते रहें';

  @override
  String get examMarksIncomplete => 'अंक भरें या बच्चे को अनुपस्थित दर्ज करें।';

  @override
  String get examMarksUnsavedShort => 'सहेजा नहीं';

  @override
  String get dateSheetTitle => 'परीक्षा समय-सारणी';

  @override
  String get dateSheetCardLabel => 'परीक्षा · समय-सारणी';

  @override
  String dateSheetCardSentence(String exam, String from, String to) {
    return '$exam: $from से $to';
  }

  @override
  String dateSheetYouTeach(int count) {
    String _temp0 = intl.Intl.pluralLogic(
      count,
      locale: localeName,
      other: 'आपके $count पेपर',
      one: 'आपका 1 पेपर',
    );
    return '$_temp0';
  }

  @override
  String get dateSheetOpen => 'समय-सारणी देखें';

  @override
  String dateSheetWindow(String from, String to) {
    return '$from से $to';
  }

  @override
  String dateSheetMinutes(int minutes) {
    return '$minutes मिनट';
  }

  @override
  String dateSheetHours(int hours) {
    return '$hours घंटे';
  }

  @override
  String dateSheetHoursMinutes(int hours, int minutes) {
    return '$hours घंटे $minutes मिनट';
  }

  @override
  String dateSheetMarks(String marks) {
    return '$marks अंक';
  }

  @override
  String dateSheetPass(String marks) {
    return 'उत्तीर्ण $marks';
  }

  @override
  String get dateSheetNoTime => 'समय बाद में बताया जाएगा';

  @override
  String get dateSheetNoneTitle => 'अभी कोई परीक्षा समय-सारणी नहीं';

  @override
  String get dateSheetTeacherNoneBody =>
      'विद्यालय जब डेट शीट प्रकाशित करेगा, आपके विषयों के पेपर दिन के अनुसार यहाँ दिखेंगे।';

  @override
  String dateSheetPapers(int count) {
    String _temp0 = intl.Intl.pluralLogic(
      count,
      locale: localeName,
      other: '$count पेपर',
      one: '1 पेपर',
    );
    return '$_temp0';
  }

  @override
  String dateSheetChildPapers(String name, int count) {
    String _temp0 = intl.Intl.pluralLogic(
      count,
      locale: localeName,
      other: '$name के $count पेपर',
      one: '$name का 1 पेपर',
    );
    return '$_temp0';
  }

  @override
  String get dateSheetNotShared =>
      'आपके विद्यालय ने इस लॉगिन के साथ परीक्षा समय-सारणी साझा नहीं की है।';

  @override
  String get dateSheetFamilyNoneBody =>
      'विद्यालय जब डेट शीट प्रकाशित करेगा, हर पेपर का दिन, समय और अंक यहाँ दिखेंगे।';

  @override
  String teacherRegistersNext(String sections, int more) {
    String _temp0 = intl.Intl.pluralLogic(
      more,
      locale: localeName,
      other: 'अगला: $sections · $more और',
      zero: 'अगला: $sections',
    );
    return '$_temp0';
  }

  @override
  String get booksTitle => 'लाइब्रेरी की किताबें';

  @override
  String get booksRowSub => 'ली गई किताबें, होल्ड, जुर्माना और वापसी';

  @override
  String get booksNotShared =>
      'स्कूल ने इस लॉगिन के साथ लाइब्रेरी की किताबें साझा नहीं की हैं।';

  @override
  String get booksNoneTitle => 'अभी लाइब्रेरी की कोई किताब नहीं';

  @override
  String get booksNoneBody =>
      'स्कूल की लाइब्रेरी से ली गई किताबें यहाँ दिखेंगी, हर किताब लौटाने की तारीख़ के साथ।';

  @override
  String get booksReady => 'लेने के लिए तैयार';

  @override
  String booksCollectBy(String day) {
    return '$day तक ले लें';
  }

  @override
  String booksExpired(String day) {
    return '$day तक रखी गई थी';
  }

  @override
  String get booksOut => 'ली गई किताबें';

  @override
  String booksDue(String day) {
    return '$day तक लौटानी है';
  }

  @override
  String booksOverdueDays(int days) {
    String _temp0 = intl.Intl.pluralLogic(
      days,
      locale: localeName,
      other: '$days दिन की देरी',
      one: '1 दिन की देरी',
    );
    return '$_temp0';
  }

  @override
  String get booksOverdueShort => 'देरी';

  @override
  String booksRenewed(int count) {
    String _temp0 = intl.Intl.pluralLogic(
      count,
      locale: localeName,
      other: '$count बार बढ़ाई गई',
      one: 'एक बार बढ़ाई गई',
    );
    return '$_temp0';
  }

  @override
  String booksFineLine(String amount) {
    return 'जुर्माना $amount';
  }

  @override
  String get booksWaiting => 'इंतज़ार में';

  @override
  String booksPosition(int place) {
    return 'कतार में $placeवें स्थान पर';
  }

  @override
  String get booksFines => 'बकाया जुर्माना';

  @override
  String booksFinesTotal(String amount) {
    return 'कुल बकाया $amount';
  }

  @override
  String get booksFinesNote => 'स्कूल की लाइब्रेरी डेस्क पर भरें, ऐप में नहीं।';

  @override
  String get booksReturned => 'लौटाई गईं';

  @override
  String booksReturnedOn(String day) {
    return '$day को लौटाई';
  }

  @override
  String get booksLost => 'खोई हुई दर्ज';

  @override
  String get notifEventLibrary => 'लाइब्रेरी की किताबें';

  @override
  String get pushBannerLibrary =>
      'लाइब्रेरी की एक किताब लौटानी है, देर हो गई है, या लेने के लिए तैयार है';
}
