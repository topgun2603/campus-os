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
}
