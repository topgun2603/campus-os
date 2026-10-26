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
  String get languageToggle => 'English';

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
  String get loading => 'लोड हो रहा है…';

  @override
  String get signOut => 'साइन आउट करें';

  @override
  String get retry => 'फिर कोशिश करें';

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
  String courseBuy(String amount) {
    return 'खरीदें · $amount';
  }

  @override
  String courseBuyFor(String name, String amount) {
    return '$name के लिए खरीदें · $amount';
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
}
