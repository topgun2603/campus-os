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
}
