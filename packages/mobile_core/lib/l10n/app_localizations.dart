import 'dart:async';

import 'package:flutter/foundation.dart';
import 'package:flutter/widgets.dart';
import 'package:flutter_localizations/flutter_localizations.dart';
import 'package:intl/intl.dart' as intl;

import 'app_localizations_en.dart';
import 'app_localizations_hi.dart';
import 'app_localizations_ta.dart';

// ignore_for_file: type=lint

/// Callers can lookup localized strings with an instance of AppLocalizations
/// returned by `AppLocalizations.of(context)`.
///
/// Applications need to include `AppLocalizations.delegate()` in their app's
/// `localizationDelegates` list, and the locales they support in the app's
/// `supportedLocales` list. For example:
///
/// ```dart
/// import 'l10n/app_localizations.dart';
///
/// return MaterialApp(
///   localizationsDelegates: AppLocalizations.localizationsDelegates,
///   supportedLocales: AppLocalizations.supportedLocales,
///   home: MyApplicationHome(),
/// );
/// ```
///
/// ## Update pubspec.yaml
///
/// Please make sure to update your pubspec.yaml to include the following
/// packages:
///
/// ```yaml
/// dependencies:
///   # Internationalization support.
///   flutter_localizations:
///     sdk: flutter
///   intl: any # Use the pinned version from flutter_localizations
///
///   # Rest of dependencies
/// ```
///
/// ## iOS Applications
///
/// iOS applications define key application metadata, including supported
/// locales, in an Info.plist file that is built into the application bundle.
/// To configure the locales supported by your app, you’ll need to edit this
/// file.
///
/// First, open your project’s ios/Runner.xcworkspace Xcode workspace file.
/// Then, in the Project Navigator, open the Info.plist file under the Runner
/// project’s Runner folder.
///
/// Next, select the Information Property List item, select Add Item from the
/// Editor menu, then select Localizations from the pop-up menu.
///
/// Select and expand the newly-created Localizations item then, for each
/// locale your application supports, add a new item and select the locale
/// you wish to add from the pop-up menu in the Value field. This list should
/// be consistent with the languages listed in the AppLocalizations.supportedLocales
/// property.
abstract class AppLocalizations {
  AppLocalizations(String locale)
    : localeName = intl.Intl.canonicalizedLocale(locale.toString());

  final String localeName;

  static AppLocalizations of(BuildContext context) {
    return Localizations.of<AppLocalizations>(context, AppLocalizations)!;
  }

  static const LocalizationsDelegate<AppLocalizations> delegate =
      _AppLocalizationsDelegate();

  /// A list of this localizations delegate along with the default localizations
  /// delegates.
  ///
  /// Returns a list of localizations delegates containing this delegate along with
  /// GlobalMaterialLocalizations.delegates.
  ///
  /// Additional delegates can be added by appending to this list in
  /// MaterialApp. This list does not have to be used at all if a custom list
  /// of delegates is preferred or required.
  static const List<LocalizationsDelegate<dynamic>> localizationsDelegates =
      <LocalizationsDelegate<dynamic>>[
        delegate,
        ...GlobalMaterialLocalizations.delegates,
      ];

  /// A list of this localizations delegate's supported locales.
  static const List<Locale> supportedLocales = <Locale>[
    Locale('en'),
    Locale('hi'),
    Locale('ta'),
  ];

  /// No description provided for @signInTitle.
  ///
  /// In en, this message translates to:
  /// **'Sign in'**
  String get signInTitle;

  /// The sync debug screen (/debug/sync): cursors, counts and errors, for support.
  ///
  /// In en, this message translates to:
  /// **'Sync'**
  String get syncDebugTitle;

  /// No description provided for @syncDebugRunning.
  ///
  /// In en, this message translates to:
  /// **'Syncing…'**
  String get syncDebugRunning;

  /// No description provided for @syncDebugIdle.
  ///
  /// In en, this message translates to:
  /// **'Not syncing right now'**
  String get syncDebugIdle;

  /// No description provided for @syncDebugNow.
  ///
  /// In en, this message translates to:
  /// **'Sync now'**
  String get syncDebugNow;

  /// No description provided for @syncDebugNever.
  ///
  /// In en, this message translates to:
  /// **'not yet'**
  String get syncDebugNever;

  /// No description provided for @syncDebugLastComplete.
  ///
  /// In en, this message translates to:
  /// **'Last complete sync: {time}'**
  String syncDebugLastComplete(String time);

  /// No description provided for @syncDebugNextAttempt.
  ///
  /// In en, this message translates to:
  /// **'Next try: {time}'**
  String syncDebugNextAttempt(String time);

  /// No description provided for @syncDebugLastError.
  ///
  /// In en, this message translates to:
  /// **'Last error: {error}'**
  String syncDebugLastError(String error);

  /// No description provided for @syncDebugRows.
  ///
  /// In en, this message translates to:
  /// **'{count, plural, =1{1 row on this phone} other{{count} rows on this phone}}'**
  String syncDebugRows(int count);

  /// No description provided for @syncDebugCursor.
  ///
  /// In en, this message translates to:
  /// **'Cursor {cursor}'**
  String syncDebugCursor(String cursor);

  /// No description provided for @syncDebugNoCursor.
  ///
  /// In en, this message translates to:
  /// **'No cursor yet'**
  String get syncDebugNoCursor;

  /// No description provided for @syncDebugPulledAt.
  ///
  /// In en, this message translates to:
  /// **'Last page: {time}'**
  String syncDebugPulledAt(String time);

  /// No description provided for @syncDebugRestarting.
  ///
  /// In en, this message translates to:
  /// **'Starting over'**
  String get syncDebugRestarting;

  /// No description provided for @syncDebugDenied.
  ///
  /// In en, this message translates to:
  /// **'Not allowed for this account, so nothing is kept'**
  String get syncDebugDenied;

  /// No description provided for @syncDebugOutbox.
  ///
  /// In en, this message translates to:
  /// **'Waiting to send'**
  String get syncDebugOutbox;

  /// No description provided for @syncDebugQueued.
  ///
  /// In en, this message translates to:
  /// **'{count, plural, =0{Nothing waiting} =1{1 change waiting} other{{count} changes waiting}}'**
  String syncDebugQueued(int count);

  /// No description provided for @syncDebugNeedsAttention.
  ///
  /// In en, this message translates to:
  /// **'{count, plural, =1{1 needs attention} other{{count} need attention}}'**
  String syncDebugNeedsAttention(int count);

  /// The marker on anything changed on the phone and not yet sent (S3-MOB-04): a register mark, a message, homework.
  ///
  /// In en, this message translates to:
  /// **'Will send when online'**
  String get outboxWillSend;

  /// No description provided for @outboxSending.
  ///
  /// In en, this message translates to:
  /// **'Sending…'**
  String get outboxSending;

  /// No description provided for @outboxFailed.
  ///
  /// In en, this message translates to:
  /// **'Not sent. Tap to try again or discard.'**
  String get outboxFailed;

  /// No description provided for @outboxConflict.
  ///
  /// In en, this message translates to:
  /// **'The school\'s record shows something else, and that is what stands.'**
  String get outboxConflict;

  /// No description provided for @outboxTryAgain.
  ///
  /// In en, this message translates to:
  /// **'Try again'**
  String get outboxTryAgain;

  /// No description provided for @outboxDiscard.
  ///
  /// In en, this message translates to:
  /// **'Discard'**
  String get outboxDiscard;

  /// No description provided for @attentionTitle.
  ///
  /// In en, this message translates to:
  /// **'Needs attention'**
  String get attentionTitle;

  /// No description provided for @attentionHeadline.
  ///
  /// In en, this message translates to:
  /// **'{count, plural, =1{1 change didn\'t reach the school} other{{count} changes didn\'t reach the school}}'**
  String attentionHeadline(int count);

  /// No description provided for @attentionHeadlineSub.
  ///
  /// In en, this message translates to:
  /// **'Nothing is lost until you discard it. Try again, or let it go.'**
  String get attentionHeadlineSub;

  /// No description provided for @attentionEmptyTitle.
  ///
  /// In en, this message translates to:
  /// **'Everything has been sent'**
  String get attentionEmptyTitle;

  /// No description provided for @attentionEmptyBody.
  ///
  /// In en, this message translates to:
  /// **'A change that cannot be sent waits here for you.'**
  String get attentionEmptyBody;

  /// No description provided for @attentionErrorTitle.
  ///
  /// In en, this message translates to:
  /// **'The list didn\'t load'**
  String get attentionErrorTitle;

  /// No description provided for @attentionErrorBody.
  ///
  /// In en, this message translates to:
  /// **'Your changes are still on this phone. Try again.'**
  String get attentionErrorBody;

  /// No description provided for @attentionNoPermissionBody.
  ///
  /// In en, this message translates to:
  /// **'Sign in again to see the changes waiting on this phone.'**
  String get attentionNoPermissionBody;

  /// No description provided for @attentionOffline.
  ///
  /// In en, this message translates to:
  /// **'You are offline. Trying again sends the change once you are back online.'**
  String get attentionOffline;

  /// No description provided for @attentionDismiss.
  ///
  /// In en, this message translates to:
  /// **'Got it'**
  String get attentionDismiss;

  /// No description provided for @attentionDiscardTitle.
  ///
  /// In en, this message translates to:
  /// **'Discard this change?'**
  String get attentionDiscardTitle;

  /// No description provided for @attentionDiscardBody.
  ///
  /// In en, this message translates to:
  /// **'It is deleted from this phone, and the school never receives it.'**
  String get attentionDiscardBody;

  /// No description provided for @attentionKeep.
  ///
  /// In en, this message translates to:
  /// **'Keep it'**
  String get attentionKeep;

  /// No description provided for @attentionWhyForbidden.
  ///
  /// In en, this message translates to:
  /// **'The school does not let this login make that change.'**
  String get attentionWhyForbidden;

  /// No description provided for @attentionWhyRejected.
  ///
  /// In en, this message translates to:
  /// **'The school refused this change.'**
  String get attentionWhyRejected;

  /// No description provided for @attentionWhyServer.
  ///
  /// In en, this message translates to:
  /// **'The school\'s server kept failing. Try again later.'**
  String get attentionWhyServer;

  /// No description provided for @attentionWhyOutranked.
  ///
  /// In en, this message translates to:
  /// **'The school\'s record shows something else, and that is what stands.'**
  String get attentionWhyOutranked;

  /// No description provided for @attentionWhyOther.
  ///
  /// In en, this message translates to:
  /// **'It could not be sent.'**
  String get attentionWhyOther;

  /// No description provided for @attentionKindAttendance.
  ///
  /// In en, this message translates to:
  /// **'Attendance for {name}'**
  String attentionKindAttendance(String name);

  /// No description provided for @attentionKindRemark.
  ///
  /// In en, this message translates to:
  /// **'Remark removed for {name}'**
  String attentionKindRemark(String name);

  /// No description provided for @attentionKindChat.
  ///
  /// In en, this message translates to:
  /// **'A message'**
  String get attentionKindChat;

  /// No description provided for @attentionKindProgress.
  ///
  /// In en, this message translates to:
  /// **'Lesson progress'**
  String get attentionKindProgress;

  /// No description provided for @attentionKindHomeworkSubmit.
  ///
  /// In en, this message translates to:
  /// **'A homework hand-in'**
  String get attentionKindHomeworkSubmit;

  /// No description provided for @attentionKindHomeworkMark.
  ///
  /// In en, this message translates to:
  /// **'Homework marks'**
  String get attentionKindHomeworkMark;

  /// No description provided for @attentionKindHomeworkCreate.
  ///
  /// In en, this message translates to:
  /// **'New homework'**
  String get attentionKindHomeworkCreate;

  /// No description provided for @attentionKindPractice.
  ///
  /// In en, this message translates to:
  /// **'Practice answers'**
  String get attentionKindPractice;

  /// No description provided for @attentionKindCheckpoint.
  ///
  /// In en, this message translates to:
  /// **'A lesson checkpoint'**
  String get attentionKindCheckpoint;

  /// No description provided for @attentionKindOther.
  ///
  /// In en, this message translates to:
  /// **'A change made on this phone'**
  String get attentionKindOther;

  /// No description provided for @attentionAttendanceDetail.
  ///
  /// In en, this message translates to:
  /// **'{state} on {date}'**
  String attentionAttendanceDetail(String state, String date);

  /// No description provided for @attentionOnDate.
  ///
  /// In en, this message translates to:
  /// **'For {date}'**
  String attentionOnDate(String date);

  /// No description provided for @attentionBanner.
  ///
  /// In en, this message translates to:
  /// **'{count, plural, =1{1 change needs you} other{{count} changes need you}}'**
  String attentionBanner(int count);

  /// No description provided for @attentionBannerAction.
  ///
  /// In en, this message translates to:
  /// **'Review'**
  String get attentionBannerAction;

  /// No description provided for @attentionMenu.
  ///
  /// In en, this message translates to:
  /// **'Changes that need you'**
  String get attentionMenu;

  /// No description provided for @outboxSignOutWarning.
  ///
  /// In en, this message translates to:
  /// **'{count, plural, =1{1 change on this phone has not been sent. Signing out deletes it.} other{{count} changes on this phone have not been sent. Signing out deletes them.}}'**
  String outboxSignOutWarning(int count);

  /// No description provided for @schoolStepTitle.
  ///
  /// In en, this message translates to:
  /// **'Your school'**
  String get schoolStepTitle;

  /// No description provided for @schoolLabel.
  ///
  /// In en, this message translates to:
  /// **'School code'**
  String get schoolLabel;

  /// No description provided for @schoolHint.
  ///
  /// In en, this message translates to:
  /// **'e.g. greenwood-public'**
  String get schoolHint;

  /// No description provided for @schoolHelp.
  ///
  /// In en, this message translates to:
  /// **'The school code is in the school\'s welcome SMS and its website address.'**
  String get schoolHelp;

  /// No description provided for @continueAction.
  ///
  /// In en, this message translates to:
  /// **'Continue'**
  String get continueAction;

  /// No description provided for @phoneStepTitle.
  ///
  /// In en, this message translates to:
  /// **'Your mobile number'**
  String get phoneStepTitle;

  /// No description provided for @phoneLabel.
  ///
  /// In en, this message translates to:
  /// **'Mobile number'**
  String get phoneLabel;

  /// No description provided for @phoneHelp.
  ///
  /// In en, this message translates to:
  /// **'The number the school has on record for you.'**
  String get phoneHelp;

  /// No description provided for @sendCode.
  ///
  /// In en, this message translates to:
  /// **'Send code'**
  String get sendCode;

  /// No description provided for @changeSchool.
  ///
  /// In en, this message translates to:
  /// **'Change school'**
  String get changeSchool;

  /// No description provided for @codeStepTitle.
  ///
  /// In en, this message translates to:
  /// **'Enter the code'**
  String get codeStepTitle;

  /// No description provided for @codeSentTo.
  ///
  /// In en, this message translates to:
  /// **'We sent a 6-digit code to {phone}.'**
  String codeSentTo(String phone);

  /// No description provided for @codeLabel.
  ///
  /// In en, this message translates to:
  /// **'6-digit code'**
  String get codeLabel;

  /// No description provided for @verifyAction.
  ///
  /// In en, this message translates to:
  /// **'Sign in'**
  String get verifyAction;

  /// No description provided for @resendIn.
  ///
  /// In en, this message translates to:
  /// **'Resend code in {seconds}s'**
  String resendIn(int seconds);

  /// No description provided for @resendNow.
  ///
  /// In en, this message translates to:
  /// **'Resend code'**
  String get resendNow;

  /// No description provided for @changeNumber.
  ///
  /// In en, this message translates to:
  /// **'Change number'**
  String get changeNumber;

  /// No description provided for @attemptsLeft.
  ///
  /// In en, this message translates to:
  /// **'{count, plural, =1{1 try left} other{{count} tries left}}'**
  String attemptsLeft(int count);

  /// No description provided for @errSchoolInvalid.
  ///
  /// In en, this message translates to:
  /// **'A school code is lowercase letters, numbers and dashes.'**
  String get errSchoolInvalid;

  /// No description provided for @errSchoolUnknown.
  ///
  /// In en, this message translates to:
  /// **'We could not find that school. Check the school code.'**
  String get errSchoolUnknown;

  /// No description provided for @errPhoneInvalid.
  ///
  /// In en, this message translates to:
  /// **'Enter a 10-digit mobile number.'**
  String get errPhoneInvalid;

  /// No description provided for @errCodeIncomplete.
  ///
  /// In en, this message translates to:
  /// **'Enter all 6 digits of the code.'**
  String get errCodeIncomplete;

  /// No description provided for @errWrongCode.
  ///
  /// In en, this message translates to:
  /// **'That code is not right. Check the SMS and try again.'**
  String get errWrongCode;

  /// No description provided for @errExpired.
  ///
  /// In en, this message translates to:
  /// **'That code has expired. Ask for a new one.'**
  String get errExpired;

  /// No description provided for @errTooManyAttempts.
  ///
  /// In en, this message translates to:
  /// **'Too many wrong tries. Ask for a new code.'**
  String get errTooManyAttempts;

  /// No description provided for @errTooManyRequests.
  ///
  /// In en, this message translates to:
  /// **'Too many codes asked for. Wait 15 minutes and try again.'**
  String get errTooManyRequests;

  /// No description provided for @errOffline.
  ///
  /// In en, this message translates to:
  /// **'You are offline. Check your internet connection and try again.'**
  String get errOffline;

  /// No description provided for @errUnknown.
  ///
  /// In en, this message translates to:
  /// **'Something went wrong on our side. Try again in a moment.'**
  String get errUnknown;

  /// No description provided for @passwordStepTitle.
  ///
  /// In en, this message translates to:
  /// **'Your email and password'**
  String get passwordStepTitle;

  /// No description provided for @usePasswordInstead.
  ///
  /// In en, this message translates to:
  /// **'Sign in with email and password'**
  String get usePasswordInstead;

  /// No description provided for @usePhoneInstead.
  ///
  /// In en, this message translates to:
  /// **'Sign in with a mobile code'**
  String get usePhoneInstead;

  /// No description provided for @emailLabel.
  ///
  /// In en, this message translates to:
  /// **'Email'**
  String get emailLabel;

  /// No description provided for @passwordLabel.
  ///
  /// In en, this message translates to:
  /// **'Password'**
  String get passwordLabel;

  /// No description provided for @passwordHelp.
  ///
  /// In en, this message translates to:
  /// **'The password the school gave you, or the one you set. Forgotten it? The school office can reset it.'**
  String get passwordHelp;

  /// No description provided for @showPassword.
  ///
  /// In en, this message translates to:
  /// **'Show password'**
  String get showPassword;

  /// No description provided for @hidePassword.
  ///
  /// In en, this message translates to:
  /// **'Hide password'**
  String get hidePassword;

  /// No description provided for @errEmailInvalid.
  ///
  /// In en, this message translates to:
  /// **'Enter an email address, like name@school.in.'**
  String get errEmailInvalid;

  /// No description provided for @errPasswordMissing.
  ///
  /// In en, this message translates to:
  /// **'Enter your password.'**
  String get errPasswordMissing;

  /// No description provided for @errWrongPassword.
  ///
  /// In en, this message translates to:
  /// **'That email or password is not right. After 10 wrong tries the login locks for 15 minutes.'**
  String get errWrongPassword;

  /// No description provided for @loading.
  ///
  /// In en, this message translates to:
  /// **'Loading…'**
  String get loading;

  /// No description provided for @signOut.
  ///
  /// In en, this message translates to:
  /// **'Sign out'**
  String get signOut;

  /// No description provided for @retry.
  ///
  /// In en, this message translates to:
  /// **'Try again'**
  String get retry;

  /// No description provided for @signOutUnsentTitle.
  ///
  /// In en, this message translates to:
  /// **'Some changes haven\'t reached the school'**
  String get signOutUnsentTitle;

  /// Sign-out warning when the outbox still holds changes (S3-MOB-19).
  ///
  /// In en, this message translates to:
  /// **'{count, plural, =1{1 change made on this phone has not been sent yet. Signing out deletes it.} other{{count} changes made on this phone have not been sent yet. Signing out deletes them.}}'**
  String signOutUnsentBody(int count);

  /// No description provided for @signOutStay.
  ///
  /// In en, this message translates to:
  /// **'Stay signed in'**
  String get signOutStay;

  /// No description provided for @signOutAnyway.
  ///
  /// In en, this message translates to:
  /// **'Sign out anyway'**
  String get signOutAnyway;

  /// No description provided for @sectionParent.
  ///
  /// In en, this message translates to:
  /// **'Parent'**
  String get sectionParent;

  /// No description provided for @sectionStudent.
  ///
  /// In en, this message translates to:
  /// **'Student'**
  String get sectionStudent;

  /// No description provided for @sectionTeacher.
  ///
  /// In en, this message translates to:
  /// **'Teacher'**
  String get sectionTeacher;

  /// No description provided for @homeArrivesIn.
  ///
  /// In en, this message translates to:
  /// **'The home screen arrives in {item}.'**
  String homeArrivesIn(String item);

  /// No description provided for @selectedChild.
  ///
  /// In en, this message translates to:
  /// **'Showing'**
  String get selectedChild;

  /// No description provided for @switchChild.
  ///
  /// In en, this message translates to:
  /// **'Switch child'**
  String get switchChild;

  /// No description provided for @childrenTitle.
  ///
  /// In en, this message translates to:
  /// **'Your children'**
  String get childrenTitle;

  /// No description provided for @childUnplaced.
  ///
  /// In en, this message translates to:
  /// **'Not placed in a class yet'**
  String get childUnplaced;

  /// No description provided for @noChildrenTitle.
  ///
  /// In en, this message translates to:
  /// **'No children linked yet'**
  String get noChildrenTitle;

  /// No description provided for @noChildrenBody.
  ///
  /// In en, this message translates to:
  /// **'This number is not linked to any pupil. Ask the school office to add you as a guardian.'**
  String get noChildrenBody;

  /// No description provided for @childrenErrorTitle.
  ///
  /// In en, this message translates to:
  /// **'Could not load your children'**
  String get childrenErrorTitle;

  /// No description provided for @offlineTitle.
  ///
  /// In en, this message translates to:
  /// **'You are offline'**
  String get offlineTitle;

  /// No description provided for @offlineBody.
  ///
  /// In en, this message translates to:
  /// **'Your children will show here when the connection is back.'**
  String get offlineBody;

  /// No description provided for @noPermissionTitle.
  ///
  /// In en, this message translates to:
  /// **'Not available to you'**
  String get noPermissionTitle;

  /// No description provided for @noPermissionBody.
  ///
  /// In en, this message translates to:
  /// **'Your school has not given this account access here. Ask the school office.'**
  String get noPermissionBody;

  /// No description provided for @learnTitle.
  ///
  /// In en, this message translates to:
  /// **'Courses'**
  String get learnTitle;

  /// No description provided for @learnFor.
  ///
  /// In en, this message translates to:
  /// **'For {name}'**
  String learnFor(String name);

  /// No description provided for @learnSearchHint.
  ///
  /// In en, this message translates to:
  /// **'Search courses'**
  String get learnSearchHint;

  /// No description provided for @learnClassLabel.
  ///
  /// In en, this message translates to:
  /// **'Class'**
  String get learnClassLabel;

  /// No description provided for @learnSubjectLabel.
  ///
  /// In en, this message translates to:
  /// **'Subject'**
  String get learnSubjectLabel;

  /// No description provided for @learnLessons.
  ///
  /// In en, this message translates to:
  /// **'{count, plural, =0{No lessons} =1{1 lesson} other{{count} lessons}}'**
  String learnLessons(int count);

  /// No description provided for @learnOwned.
  ///
  /// In en, this message translates to:
  /// **'Bought'**
  String get learnOwned;

  /// No description provided for @learnBrowse.
  ///
  /// In en, this message translates to:
  /// **'Browse courses'**
  String get learnBrowse;

  /// No description provided for @learnEmptyTitle.
  ///
  /// In en, this message translates to:
  /// **'No courses yet'**
  String get learnEmptyTitle;

  /// No description provided for @learnEmptyBody.
  ///
  /// In en, this message translates to:
  /// **'The school has not published any courses. New ones appear here.'**
  String get learnEmptyBody;

  /// No description provided for @learnNoMatchTitle.
  ///
  /// In en, this message translates to:
  /// **'Nothing matches'**
  String get learnNoMatchTitle;

  /// No description provided for @learnNoMatchBody.
  ///
  /// In en, this message translates to:
  /// **'Try fewer words, or another class or subject.'**
  String get learnNoMatchBody;

  /// No description provided for @learnClearFilters.
  ///
  /// In en, this message translates to:
  /// **'Clear search and filters'**
  String get learnClearFilters;

  /// No description provided for @learnErrorTitle.
  ///
  /// In en, this message translates to:
  /// **'Could not load the courses'**
  String get learnErrorTitle;

  /// No description provided for @learnOfflineBody.
  ///
  /// In en, this message translates to:
  /// **'Courses will show here when the connection is back.'**
  String get learnOfflineBody;

  /// No description provided for @learnNoPermissionBody.
  ///
  /// In en, this message translates to:
  /// **'Courses are not open to this account yet. Ask the school office.'**
  String get learnNoPermissionBody;

  /// No description provided for @myCoursesTitle.
  ///
  /// In en, this message translates to:
  /// **'Your courses'**
  String get myCoursesTitle;

  /// No description provided for @myCoursesEmpty.
  ///
  /// In en, this message translates to:
  /// **'No courses bought yet.'**
  String get myCoursesEmpty;

  /// No description provided for @myCoursesErrorTitle.
  ///
  /// In en, this message translates to:
  /// **'Could not load courses'**
  String get myCoursesErrorTitle;

  /// No description provided for @childCoursesTitle.
  ///
  /// In en, this message translates to:
  /// **'{name}\'s courses'**
  String childCoursesTitle(String name);

  /// No description provided for @childCoursesEmpty.
  ///
  /// In en, this message translates to:
  /// **'No courses bought for {name} yet.'**
  String childCoursesEmpty(String name);

  /// No description provided for @courseErrorTitle.
  ///
  /// In en, this message translates to:
  /// **'Could not load this course'**
  String get courseErrorTitle;

  /// No description provided for @courseNotFoundTitle.
  ///
  /// In en, this message translates to:
  /// **'This course is not available'**
  String get courseNotFoundTitle;

  /// No description provided for @courseNotFoundBody.
  ///
  /// In en, this message translates to:
  /// **'It may have been taken down, or it is not offered at your school.'**
  String get courseNotFoundBody;

  /// No description provided for @courseBy.
  ///
  /// In en, this message translates to:
  /// **'By {name}'**
  String courseBy(String name);

  /// No description provided for @coursePrice.
  ///
  /// In en, this message translates to:
  /// **'Price'**
  String get coursePrice;

  /// No description provided for @courseGst.
  ///
  /// In en, this message translates to:
  /// **'GST {rate}%'**
  String courseGst(String rate);

  /// No description provided for @courseTotal.
  ///
  /// In en, this message translates to:
  /// **'Total'**
  String get courseTotal;

  /// No description provided for @coursePriceErrorTitle.
  ///
  /// In en, this message translates to:
  /// **'Could not load the price'**
  String get coursePriceErrorTitle;

  /// No description provided for @courseBuy.
  ///
  /// In en, this message translates to:
  /// **'Enroll now'**
  String get courseBuy;

  /// No description provided for @courseBuyFor.
  ///
  /// In en, this message translates to:
  /// **'Buy for {name}'**
  String courseBuyFor(String name);

  /// No description provided for @courseTotalInclGst.
  ///
  /// In en, this message translates to:
  /// **'Total incl. GST'**
  String get courseTotalInclGst;

  /// No description provided for @learnExploreCourses.
  ///
  /// In en, this message translates to:
  /// **'Explore courses'**
  String get learnExploreCourses;

  /// No description provided for @learnCourseCount.
  ///
  /// In en, this message translates to:
  /// **'{count, plural, =1{1 course} other{{count} courses}}'**
  String learnCourseCount(int count);

  /// No description provided for @learnRecommended.
  ///
  /// In en, this message translates to:
  /// **'Recommended for you'**
  String get learnRecommended;

  /// No description provided for @learnTagline.
  ///
  /// In en, this message translates to:
  /// **'Your complete learning platform'**
  String get learnTagline;

  /// No description provided for @lessonTabDoubts.
  ///
  /// In en, this message translates to:
  /// **'Doubts'**
  String get lessonTabDoubts;

  /// No description provided for @courseSeatUnavailable.
  ///
  /// In en, this message translates to:
  /// **'You bought this course, but its lessons can\'t be opened right now. Please contact support and we\'ll put it right.'**
  String get courseSeatUnavailable;

  /// No description provided for @youStatCourses.
  ///
  /// In en, this message translates to:
  /// **'Courses'**
  String get youStatCourses;

  /// No description provided for @youStatOngoing.
  ///
  /// In en, this message translates to:
  /// **'Ongoing'**
  String get youStatOngoing;

  /// No description provided for @youStatCompleted.
  ///
  /// In en, this message translates to:
  /// **'Completed'**
  String get youStatCompleted;

  /// No description provided for @youParentBadge.
  ///
  /// In en, this message translates to:
  /// **'Parent'**
  String get youParentBadge;

  /// No description provided for @courseTabAbout.
  ///
  /// In en, this message translates to:
  /// **'About'**
  String get courseTabAbout;

  /// No description provided for @courseTabCurriculum.
  ///
  /// In en, this message translates to:
  /// **'Curriculum'**
  String get courseTabCurriculum;

  /// No description provided for @courseTabReviews.
  ///
  /// In en, this message translates to:
  /// **'Reviews'**
  String get courseTabReviews;

  /// No description provided for @onbSkip.
  ///
  /// In en, this message translates to:
  /// **'Skip'**
  String get onbSkip;

  /// No description provided for @campusTagline.
  ///
  /// In en, this message translates to:
  /// **'Learn. Grow. Lead.'**
  String get campusTagline;

  /// No description provided for @campusStudent1Lead.
  ///
  /// In en, this message translates to:
  /// **'Learn anytime,'**
  String get campusStudent1Lead;

  /// No description provided for @campusStudent1Accent.
  ///
  /// In en, this message translates to:
  /// **'anywhere'**
  String get campusStudent1Accent;

  /// No description provided for @campusStudent1Body.
  ///
  /// In en, this message translates to:
  /// **'Your classes, homework and lessons from your school, right on your phone.'**
  String get campusStudent1Body;

  /// No description provided for @campusStudent2Lead.
  ///
  /// In en, this message translates to:
  /// **'Lessons that'**
  String get campusStudent2Lead;

  /// No description provided for @campusStudent2Accent.
  ///
  /// In en, this message translates to:
  /// **'come alive'**
  String get campusStudent2Accent;

  /// No description provided for @campusStudent2Body.
  ///
  /// In en, this message translates to:
  /// **'Watch video lessons, read notes and ask your teacher when you are stuck.'**
  String get campusStudent2Body;

  /// No description provided for @campusStudent3Lead.
  ///
  /// In en, this message translates to:
  /// **'Tests, results'**
  String get campusStudent3Lead;

  /// No description provided for @campusStudent3Accent.
  ///
  /// In en, this message translates to:
  /// **'and rewards'**
  String get campusStudent3Accent;

  /// No description provided for @campusStudent3Body.
  ///
  /// In en, this message translates to:
  /// **'See your marks, your progress and every achievement in one place.'**
  String get campusStudent3Body;

  /// No description provided for @campusTeacher1Lead.
  ///
  /// In en, this message translates to:
  /// **'Your classroom'**
  String get campusTeacher1Lead;

  /// No description provided for @campusTeacher1Accent.
  ///
  /// In en, this message translates to:
  /// **'in your pocket'**
  String get campusTeacher1Accent;

  /// No description provided for @campusTeacher1Body.
  ///
  /// In en, this message translates to:
  /// **'Timetable, classes and messages from your school, wherever you are.'**
  String get campusTeacher1Body;

  /// No description provided for @campusTeacher2Lead.
  ///
  /// In en, this message translates to:
  /// **'Attendance and marks'**
  String get campusTeacher2Lead;

  /// No description provided for @campusTeacher2Accent.
  ///
  /// In en, this message translates to:
  /// **'in seconds'**
  String get campusTeacher2Accent;

  /// No description provided for @campusTeacher2Body.
  ///
  /// In en, this message translates to:
  /// **'Take the register even without signal - it sends itself when the phone finds a network.'**
  String get campusTeacher2Body;

  /// No description provided for @campusTeacher3Lead.
  ///
  /// In en, this message translates to:
  /// **'Every child\'s'**
  String get campusTeacher3Lead;

  /// No description provided for @campusTeacher3Accent.
  ///
  /// In en, this message translates to:
  /// **'progress, clearly'**
  String get campusTeacher3Accent;

  /// No description provided for @campusTeacher3Body.
  ///
  /// In en, this message translates to:
  /// **'Homework, tests and results for each class, at a glance.'**
  String get campusTeacher3Body;

  /// No description provided for @campusParent1Lead.
  ///
  /// In en, this message translates to:
  /// **'Stay close to'**
  String get campusParent1Lead;

  /// No description provided for @campusParent1Accent.
  ///
  /// In en, this message translates to:
  /// **'your child\'s school day'**
  String get campusParent1Accent;

  /// No description provided for @campusParent1Body.
  ///
  /// In en, this message translates to:
  /// **'Attendance, homework and messages from the school, the moment they happen.'**
  String get campusParent1Body;

  /// No description provided for @campusParent2Lead.
  ///
  /// In en, this message translates to:
  /// **'Results, fees'**
  String get campusParent2Lead;

  /// No description provided for @campusParent2Accent.
  ///
  /// In en, this message translates to:
  /// **'and reports'**
  String get campusParent2Accent;

  /// No description provided for @campusParent2Body.
  ///
  /// In en, this message translates to:
  /// **'Marks, fees and report cards for every child, in one place.'**
  String get campusParent2Body;

  /// No description provided for @campusParent3Lead.
  ///
  /// In en, this message translates to:
  /// **'Know how your'**
  String get campusParent3Lead;

  /// No description provided for @campusParent3Accent.
  ///
  /// In en, this message translates to:
  /// **'child is doing'**
  String get campusParent3Accent;

  /// No description provided for @campusParent3Body.
  ///
  /// In en, this message translates to:
  /// **'Progress across subjects and terms, explained simply.'**
  String get campusParent3Body;

  /// No description provided for @campusReadyLead.
  ///
  /// In en, this message translates to:
  /// **'Ready to'**
  String get campusReadyLead;

  /// No description provided for @campusReadyAccent.
  ///
  /// In en, this message translates to:
  /// **'get started?'**
  String get campusReadyAccent;

  /// No description provided for @campusReadyBody.
  ///
  /// In en, this message translates to:
  /// **'Sign in with the details your school gave you.'**
  String get campusReadyBody;

  /// No description provided for @onbNext.
  ///
  /// In en, this message translates to:
  /// **'Next'**
  String get onbNext;

  /// No description provided for @onb1Lead.
  ///
  /// In en, this message translates to:
  /// **'Learn anytime,'**
  String get onb1Lead;

  /// No description provided for @onb1Accent.
  ///
  /// In en, this message translates to:
  /// **'anywhere'**
  String get onb1Accent;

  /// No description provided for @onb1Body.
  ///
  /// In en, this message translates to:
  /// **'Lessons, videos and notes from real teachers, right on your phone.'**
  String get onb1Body;

  /// No description provided for @onb2Lead.
  ///
  /// In en, this message translates to:
  /// **'Powerful'**
  String get onb2Lead;

  /// No description provided for @onb2Accent.
  ///
  /// In en, this message translates to:
  /// **'learning tools'**
  String get onb2Accent;

  /// No description provided for @onb2Body.
  ///
  /// In en, this message translates to:
  /// **'Video lessons, notes, quizzes and doubts answered by teachers, all in one place.'**
  String get onb2Body;

  /// No description provided for @onbToolVideo.
  ///
  /// In en, this message translates to:
  /// **'Video lessons'**
  String get onbToolVideo;

  /// No description provided for @onbToolNotes.
  ///
  /// In en, this message translates to:
  /// **'Notes'**
  String get onbToolNotes;

  /// No description provided for @onbToolQuiz.
  ///
  /// In en, this message translates to:
  /// **'Quizzes'**
  String get onbToolQuiz;

  /// No description provided for @onbToolDoubts.
  ///
  /// In en, this message translates to:
  /// **'Doubts'**
  String get onbToolDoubts;

  /// No description provided for @onb3Lead.
  ///
  /// In en, this message translates to:
  /// **'Track, practise'**
  String get onb3Lead;

  /// No description provided for @onb3Accent.
  ///
  /// In en, this message translates to:
  /// **'and succeed'**
  String get onb3Accent;

  /// No description provided for @onb3Body.
  ///
  /// In en, this message translates to:
  /// **'Follow your child\'s progress and keep learning a little every day.'**
  String get onb3Body;

  /// No description provided for @onbReadyLead.
  ///
  /// In en, this message translates to:
  /// **'Ready to'**
  String get onbReadyLead;

  /// No description provided for @onbReadyAccent.
  ///
  /// In en, this message translates to:
  /// **'start learning?'**
  String get onbReadyAccent;

  /// No description provided for @onbReadyBody.
  ///
  /// In en, this message translates to:
  /// **'Join learners across India and take the next step towards your goals.'**
  String get onbReadyBody;

  /// No description provided for @onbSignIn.
  ///
  /// In en, this message translates to:
  /// **'Sign in'**
  String get onbSignIn;

  /// No description provided for @authLogin.
  ///
  /// In en, this message translates to:
  /// **'Login'**
  String get authLogin;

  /// No description provided for @authSignUp.
  ///
  /// In en, this message translates to:
  /// **'Sign up'**
  String get authSignUp;

  /// No description provided for @authWelcomeBack.
  ///
  /// In en, this message translates to:
  /// **'Welcome back 👋'**
  String get authWelcomeBack;

  /// No description provided for @authCreateLead.
  ///
  /// In en, this message translates to:
  /// **'Create your account to start learning.'**
  String get authCreateLead;

  /// No description provided for @learnPercentDone.
  ///
  /// In en, this message translates to:
  /// **'{percent}% completed'**
  String learnPercentDone(int percent);

  /// No description provided for @courseNotForSale.
  ///
  /// In en, this message translates to:
  /// **'Not sold separately. The school puts children on this course.'**
  String get courseNotForSale;

  /// No description provided for @courseHeld.
  ///
  /// In en, this message translates to:
  /// **'You have this course'**
  String get courseHeld;

  /// No description provided for @courseHeldBy.
  ///
  /// In en, this message translates to:
  /// **'{name} has this course'**
  String courseHeldBy(String name);

  /// No description provided for @courseLessonsTitle.
  ///
  /// In en, this message translates to:
  /// **'Lessons'**
  String get courseLessonsTitle;

  /// No description provided for @courseNoLessons.
  ///
  /// In en, this message translates to:
  /// **'This course has no lessons yet'**
  String get courseNoLessons;

  /// No description provided for @courseLessonOptional.
  ///
  /// In en, this message translates to:
  /// **'Optional'**
  String get courseLessonOptional;

  /// No description provided for @courseLessonLocked.
  ///
  /// In en, this message translates to:
  /// **'Best after the lesson before'**
  String get courseLessonLocked;

  /// No description provided for @courseProgress.
  ///
  /// In en, this message translates to:
  /// **'{done} of {total} lessons done'**
  String courseProgress(int done, int total);

  /// No description provided for @courseProgressUnknown.
  ///
  /// In en, this message translates to:
  /// **'Progress not available yet'**
  String get courseProgressUnknown;

  /// No description provided for @courseWatched.
  ///
  /// In en, this message translates to:
  /// **'{minutes} min watched'**
  String courseWatched(int minutes);

  /// No description provided for @courseFinished.
  ///
  /// In en, this message translates to:
  /// **'Finished'**
  String get courseFinished;

  /// No description provided for @courseDiscussion.
  ///
  /// In en, this message translates to:
  /// **'Discussion'**
  String get courseDiscussion;

  /// No description provided for @courseDiscussionArrives.
  ///
  /// In en, this message translates to:
  /// **'The course\'s moderated discussion arrives with {item}.'**
  String courseDiscussionArrives(String item);

  /// No description provided for @courseDiscussionLater.
  ///
  /// In en, this message translates to:
  /// **'The course\'s moderated discussion is on its way.'**
  String get courseDiscussionLater;

  /// No description provided for @buyOpening.
  ///
  /// In en, this message translates to:
  /// **'Opening the payment…'**
  String get buyOpening;

  /// No description provided for @buyConfirming.
  ///
  /// In en, this message translates to:
  /// **'Checking the payment…'**
  String get buyConfirming;

  /// No description provided for @buyPaid.
  ///
  /// In en, this message translates to:
  /// **'Paid. {name} has the course.'**
  String buyPaid(String name);

  /// No description provided for @buyPaidSelf.
  ///
  /// In en, this message translates to:
  /// **'Paid. The course is yours.'**
  String get buyPaidSelf;

  /// No description provided for @buyInvoice.
  ///
  /// In en, this message translates to:
  /// **'Invoice {number}'**
  String buyInvoice(String number);

  /// No description provided for @buyAwaitingBank.
  ///
  /// In en, this message translates to:
  /// **'The bank has not confirmed the payment yet. The course opens as soon as it does, and you will not be charged twice.'**
  String get buyAwaitingBank;

  /// No description provided for @buyCheckAgain.
  ///
  /// In en, this message translates to:
  /// **'Check again'**
  String get buyCheckAgain;

  /// No description provided for @buyNotPaid.
  ///
  /// In en, this message translates to:
  /// **'The payment was not completed. No money was taken.'**
  String get buyNotPaid;

  /// No description provided for @buyFailed.
  ///
  /// In en, this message translates to:
  /// **'The payment failed. If money left your account, the bank returns it.'**
  String get buyFailed;

  /// No description provided for @buyOffline.
  ///
  /// In en, this message translates to:
  /// **'You are offline. Buying needs a connection, and nothing was charged.'**
  String get buyOffline;

  /// No description provided for @buyNotForSale.
  ///
  /// In en, this message translates to:
  /// **'This course is not for sale any more.'**
  String get buyNotForSale;

  /// No description provided for @buyAlreadyHeld.
  ///
  /// In en, this message translates to:
  /// **'This course has already been bought.'**
  String get buyAlreadyHeld;

  /// No description provided for @buyForbidden.
  ///
  /// In en, this message translates to:
  /// **'This account cannot buy courses. Ask the school office.'**
  String get buyForbidden;

  /// No description provided for @buyNeedsChild.
  ///
  /// In en, this message translates to:
  /// **'Link a child to this account to buy a course for them.'**
  String get buyNeedsChild;

  /// No description provided for @lessonTitle.
  ///
  /// In en, this message translates to:
  /// **'Lesson'**
  String get lessonTitle;

  /// No description provided for @lessonOf.
  ///
  /// In en, this message translates to:
  /// **'Lesson {number} of {total}'**
  String lessonOf(int number, int total);

  /// No description provided for @lessonMinutes.
  ///
  /// In en, this message translates to:
  /// **'{minutes} min'**
  String lessonMinutes(int minutes);

  /// No description provided for @lessonNext.
  ///
  /// In en, this message translates to:
  /// **'Next: {title}'**
  String lessonNext(String title);

  /// No description provided for @lessonPlay.
  ///
  /// In en, this message translates to:
  /// **'Play'**
  String get lessonPlay;

  /// No description provided for @lessonPause.
  ///
  /// In en, this message translates to:
  /// **'Pause'**
  String get lessonPause;

  /// No description provided for @lessonNotEntitledTitle.
  ///
  /// In en, this message translates to:
  /// **'This lesson is part of a paid course'**
  String get lessonNotEntitledTitle;

  /// No description provided for @lessonNotEntitledBody.
  ///
  /// In en, this message translates to:
  /// **'Buy the course to watch it.'**
  String get lessonNotEntitledBody;

  /// No description provided for @lessonBackToCourse.
  ///
  /// In en, this message translates to:
  /// **'Back to the course'**
  String get lessonBackToCourse;

  /// No description provided for @lessonErrorTitle.
  ///
  /// In en, this message translates to:
  /// **'Could not play this lesson'**
  String get lessonErrorTitle;

  /// No description provided for @lessonOfflineBody.
  ///
  /// In en, this message translates to:
  /// **'The lesson will play when the connection is back.'**
  String get lessonOfflineBody;

  /// No description provided for @lessonNoMediaTitle.
  ///
  /// In en, this message translates to:
  /// **'No video for this lesson yet'**
  String get lessonNoMediaTitle;

  /// No description provided for @lessonNoMediaBody.
  ///
  /// In en, this message translates to:
  /// **'The teacher has not uploaded it. It will play here once they do.'**
  String get lessonNoMediaBody;

  /// No description provided for @lessonNotVideoTitle.
  ///
  /// In en, this message translates to:
  /// **'Not playable in the app yet'**
  String get lessonNotVideoTitle;

  /// No description provided for @lessonNotVideoBody.
  ///
  /// In en, this message translates to:
  /// **'The app plays video lessons. This one is {type}.'**
  String lessonNotVideoBody(String type);

  /// No description provided for @lessonProgressKept.
  ///
  /// In en, this message translates to:
  /// **'Progress is saved on this phone and sent when you are back online.'**
  String get lessonProgressKept;

  /// No description provided for @lessonProgressRefused.
  ///
  /// In en, this message translates to:
  /// **'{name}\'s progress is saved on this phone. The school has not let this account record it yet.'**
  String lessonProgressRefused(String name);

  /// No description provided for @lessonComplete.
  ///
  /// In en, this message translates to:
  /// **'Lesson complete'**
  String get lessonComplete;

  /// No description provided for @taglineParent.
  ///
  /// In en, this message translates to:
  /// **'Your child\'s school day, at a glance.'**
  String get taglineParent;

  /// No description provided for @taglineStudent.
  ///
  /// In en, this message translates to:
  /// **'Learn, practise, and see how far you\'ve come.'**
  String get taglineStudent;

  /// No description provided for @taglineTeacher.
  ///
  /// In en, this message translates to:
  /// **'Your classes, in half a minute.'**
  String get taglineTeacher;

  /// No description provided for @signInStep.
  ///
  /// In en, this message translates to:
  /// **'Step {number} of {total}'**
  String signInStep(int number, int total);

  /// No description provided for @greetingMorning.
  ///
  /// In en, this message translates to:
  /// **'Good morning'**
  String get greetingMorning;

  /// No description provided for @greetingAfternoon.
  ///
  /// In en, this message translates to:
  /// **'Good afternoon'**
  String get greetingAfternoon;

  /// No description provided for @greetingEvening.
  ///
  /// In en, this message translates to:
  /// **'Good evening'**
  String get greetingEvening;

  /// No description provided for @parentOf.
  ///
  /// In en, this message translates to:
  /// **'Parent of'**
  String get parentOf;

  /// No description provided for @notifications.
  ///
  /// In en, this message translates to:
  /// **'Notifications'**
  String get notifications;

  /// No description provided for @account.
  ///
  /// In en, this message translates to:
  /// **'Account'**
  String get account;

  /// No description provided for @designKit.
  ///
  /// In en, this message translates to:
  /// **'Design kit'**
  String get designKit;

  /// No description provided for @childChosen.
  ///
  /// In en, this message translates to:
  /// **'{name}, showing now'**
  String childChosen(String name);

  /// No description provided for @childChoose.
  ///
  /// In en, this message translates to:
  /// **'Show {name}'**
  String childChoose(String name);

  /// No description provided for @navHome.
  ///
  /// In en, this message translates to:
  /// **'Home'**
  String get navHome;

  /// No description provided for @navToday.
  ///
  /// In en, this message translates to:
  /// **'Today'**
  String get navToday;

  /// No description provided for @navBus.
  ///
  /// In en, this message translates to:
  /// **'Bus'**
  String get navBus;

  /// No description provided for @navFees.
  ///
  /// In en, this message translates to:
  /// **'Fees'**
  String get navFees;

  /// No description provided for @navLearn.
  ///
  /// In en, this message translates to:
  /// **'Learn'**
  String get navLearn;

  /// No description provided for @navMessages.
  ///
  /// In en, this message translates to:
  /// **'Messages'**
  String get navMessages;

  /// No description provided for @navHomework.
  ///
  /// In en, this message translates to:
  /// **'Homework'**
  String get navHomework;

  /// No description provided for @navPractice.
  ///
  /// In en, this message translates to:
  /// **'Practice'**
  String get navPractice;

  /// No description provided for @navClass.
  ///
  /// In en, this message translates to:
  /// **'Class'**
  String get navClass;

  /// No description provided for @navAttendance.
  ///
  /// In en, this message translates to:
  /// **'Attend'**
  String get navAttendance;

  /// No description provided for @navLibrary.
  ///
  /// In en, this message translates to:
  /// **'Library'**
  String get navLibrary;

  /// No description provided for @comingSoonTitle.
  ///
  /// In en, this message translates to:
  /// **'{feature} is on its way'**
  String comingSoonTitle(String feature);

  /// No description provided for @comingSoonBody.
  ///
  /// In en, this message translates to:
  /// **'This part of the app is being built, and arrives with {item}. It will work offline like the rest.'**
  String comingSoonBody(String item);

  /// A release build's coming-soon card: the debug build names the backlog item (comingSoonBody), a school never sees one (S3-MOB-18).
  ///
  /// In en, this message translates to:
  /// **'This part of the app is being built. It will work offline like the rest.'**
  String get comingSoonBodyLater;

  /// No description provided for @homeLearningTitle.
  ///
  /// In en, this message translates to:
  /// **'Learning'**
  String get homeLearningTitle;

  /// No description provided for @homeShortcutsTitle.
  ///
  /// In en, this message translates to:
  /// **'Shortcuts'**
  String get homeShortcutsTitle;

  /// No description provided for @homeTodayTitle.
  ///
  /// In en, this message translates to:
  /// **'Your day'**
  String get homeTodayTitle;

  /// No description provided for @insightCourseFinished.
  ///
  /// In en, this message translates to:
  /// **'{name} finished {course}'**
  String insightCourseFinished(String name, String course);

  /// No description provided for @insightCourseNotStarted.
  ///
  /// In en, this message translates to:
  /// **'{name} has not started {course} yet'**
  String insightCourseNotStarted(String name, String course);

  /// No description provided for @insightCourseProgress.
  ///
  /// In en, this message translates to:
  /// **'{name} is {percent}% through {course}'**
  String insightCourseProgress(String name, int percent, String course);

  /// No description provided for @insightCourseFinishedSelf.
  ///
  /// In en, this message translates to:
  /// **'You finished {course}'**
  String insightCourseFinishedSelf(String course);

  /// No description provided for @insightCourseNotStartedSelf.
  ///
  /// In en, this message translates to:
  /// **'You have not started {course} yet'**
  String insightCourseNotStartedSelf(String course);

  /// No description provided for @insightCourseProgressSelf.
  ///
  /// In en, this message translates to:
  /// **'You are {percent}% through {course}'**
  String insightCourseProgressSelf(int percent, String course);

  /// S3-MOB-27: over a screen drawn from the phone's own copy when the last refresh failed but the network is there.
  ///
  /// In en, this message translates to:
  /// **'Could not refresh. Last updated {time}'**
  String mirrorStale(String time);

  /// No description provided for @offlineSince.
  ///
  /// In en, this message translates to:
  /// **'Offline · showing what was saved at {time}'**
  String offlineSince(String time);

  /// No description provided for @queuedCount.
  ///
  /// In en, this message translates to:
  /// **'{count, plural, =1{1 waiting to send} other{{count} waiting to send}}'**
  String queuedCount(int count);

  /// No description provided for @willSendOnline.
  ///
  /// In en, this message translates to:
  /// **'Will send when online'**
  String get willSendOnline;

  /// No description provided for @errorReference.
  ///
  /// In en, this message translates to:
  /// **'Reference {id}'**
  String errorReference(String id);

  /// No description provided for @copyReference.
  ///
  /// In en, this message translates to:
  /// **'Copy reference'**
  String get copyReference;

  /// No description provided for @copied.
  ///
  /// In en, this message translates to:
  /// **'Copied'**
  String get copied;

  /// No description provided for @nothingWritten.
  ///
  /// In en, this message translates to:
  /// **'Nothing was saved, so it is safe to try again.'**
  String get nothingWritten;

  /// No description provided for @done.
  ///
  /// In en, this message translates to:
  /// **'Done'**
  String get done;

  /// No description provided for @percentValue.
  ///
  /// In en, this message translates to:
  /// **'{value} percent'**
  String percentValue(int value);

  /// No description provided for @deltaUp.
  ///
  /// In en, this message translates to:
  /// **'up {value}'**
  String deltaUp(String value);

  /// No description provided for @deltaDown.
  ///
  /// In en, this message translates to:
  /// **'down {value}'**
  String deltaDown(String value);

  /// No description provided for @deltaSame.
  ///
  /// In en, this message translates to:
  /// **'no change'**
  String get deltaSame;

  /// No description provided for @dayPresent.
  ///
  /// In en, this message translates to:
  /// **'Present'**
  String get dayPresent;

  /// No description provided for @dayAbsent.
  ///
  /// In en, this message translates to:
  /// **'Absent'**
  String get dayAbsent;

  /// No description provided for @dayLate.
  ///
  /// In en, this message translates to:
  /// **'Late'**
  String get dayLate;

  /// No description provided for @dayHoliday.
  ///
  /// In en, this message translates to:
  /// **'Holiday'**
  String get dayHoliday;

  /// No description provided for @dayUpcoming.
  ///
  /// In en, this message translates to:
  /// **'Not yet'**
  String get dayUpcoming;

  /// No description provided for @celebrateSkip.
  ///
  /// In en, this message translates to:
  /// **'Tap anywhere to continue'**
  String get celebrateSkip;

  /// No description provided for @streakDays.
  ///
  /// In en, this message translates to:
  /// **'{count, plural, =1{1-day streak} other{{count}-day streak}}'**
  String streakDays(int count);

  /// No description provided for @badgeEarned.
  ///
  /// In en, this message translates to:
  /// **'Earned'**
  String get badgeEarned;

  /// No description provided for @badgeLocked.
  ///
  /// In en, this message translates to:
  /// **'Not earned yet'**
  String get badgeLocked;

  /// No description provided for @chatYou.
  ///
  /// In en, this message translates to:
  /// **'You'**
  String get chatYou;

  /// No description provided for @chatToday.
  ///
  /// In en, this message translates to:
  /// **'Today'**
  String get chatToday;

  /// No description provided for @chatYesterday.
  ///
  /// In en, this message translates to:
  /// **'Yesterday'**
  String get chatYesterday;

  /// No description provided for @chatTyping.
  ///
  /// In en, this message translates to:
  /// **'typing…'**
  String get chatTyping;

  /// No description provided for @chatTypingName.
  ///
  /// In en, this message translates to:
  /// **'{name} is typing…'**
  String chatTypingName(String name);

  /// No description provided for @chatStatusQueued.
  ///
  /// In en, this message translates to:
  /// **'Waiting to send'**
  String get chatStatusQueued;

  /// No description provided for @chatStatusSent.
  ///
  /// In en, this message translates to:
  /// **'Sent'**
  String get chatStatusSent;

  /// No description provided for @chatStatusDelivered.
  ///
  /// In en, this message translates to:
  /// **'Delivered'**
  String get chatStatusDelivered;

  /// No description provided for @chatStatusRead.
  ///
  /// In en, this message translates to:
  /// **'Read'**
  String get chatStatusRead;

  /// No description provided for @chatStatusFailed.
  ///
  /// In en, this message translates to:
  /// **'Not sent. Tap to try again.'**
  String get chatStatusFailed;

  /// No description provided for @chatEdited.
  ///
  /// In en, this message translates to:
  /// **'edited'**
  String get chatEdited;

  /// No description provided for @chatWithdrawn.
  ///
  /// In en, this message translates to:
  /// **'This message was withdrawn'**
  String get chatWithdrawn;

  /// No description provided for @chatVoiceNote.
  ///
  /// In en, this message translates to:
  /// **'Voice message, {duration}'**
  String chatVoiceNote(String duration);

  /// No description provided for @chatPhoto.
  ///
  /// In en, this message translates to:
  /// **'Photo'**
  String get chatPhoto;

  /// No description provided for @chatDocument.
  ///
  /// In en, this message translates to:
  /// **'Document'**
  String get chatDocument;

  /// No description provided for @chatReplyingTo.
  ///
  /// In en, this message translates to:
  /// **'Replying to {name}'**
  String chatReplyingTo(String name);

  /// No description provided for @chatComposerHint.
  ///
  /// In en, this message translates to:
  /// **'Message'**
  String get chatComposerHint;

  /// No description provided for @chatAttach.
  ///
  /// In en, this message translates to:
  /// **'Attach'**
  String get chatAttach;

  /// No description provided for @chatRecordVoice.
  ///
  /// In en, this message translates to:
  /// **'Record a voice message'**
  String get chatRecordVoice;

  /// No description provided for @chatSend.
  ///
  /// In en, this message translates to:
  /// **'Send'**
  String get chatSend;

  /// No description provided for @chatCancelReply.
  ///
  /// In en, this message translates to:
  /// **'Cancel reply'**
  String get chatCancelReply;

  /// No description provided for @chatModerated.
  ///
  /// In en, this message translates to:
  /// **'Moderated by the school'**
  String get chatModerated;

  /// No description provided for @chatModeratedBody.
  ///
  /// In en, this message translates to:
  /// **'Teachers and the school office can read this chat.'**
  String get chatModeratedBody;

  /// No description provided for @chatAnnouncementTitle.
  ///
  /// In en, this message translates to:
  /// **'Announcements only'**
  String get chatAnnouncementTitle;

  /// No description provided for @chatAnnouncementBody.
  ///
  /// In en, this message translates to:
  /// **'Only teachers post here. You can read and react.'**
  String get chatAnnouncementBody;

  /// No description provided for @chatMembers.
  ///
  /// In en, this message translates to:
  /// **'{count, plural, =1{1 member} other{{count} members}}'**
  String chatMembers(int count);

  /// No description provided for @chatModerator.
  ///
  /// In en, this message translates to:
  /// **'Moderator'**
  String get chatModerator;

  /// No description provided for @chatPinned.
  ///
  /// In en, this message translates to:
  /// **'Pinned'**
  String get chatPinned;

  /// No description provided for @chatMuted.
  ///
  /// In en, this message translates to:
  /// **'Muted'**
  String get chatMuted;

  /// No description provided for @chatUnread.
  ///
  /// In en, this message translates to:
  /// **'{count, plural, =1{1 unread message} other{{count} unread messages}}'**
  String chatUnread(int count);

  /// No description provided for @chatDraft.
  ///
  /// In en, this message translates to:
  /// **'Draft'**
  String get chatDraft;

  /// No description provided for @chatOpen.
  ///
  /// In en, this message translates to:
  /// **'Open'**
  String get chatOpen;

  /// No description provided for @chatReactions.
  ///
  /// In en, this message translates to:
  /// **'{count} reacted with {emoji}'**
  String chatReactions(int count, String emoji);

  /// Attendance calendar (kit): marked by period, present for some and absent for others.
  ///
  /// In en, this message translates to:
  /// **'Part of the day'**
  String get dayPartial;

  /// Attendance calendar (kit): a past school day with no mark. Never the same as present.
  ///
  /// In en, this message translates to:
  /// **'Not marked'**
  String get dayUnmarked;

  /// No description provided for @dayNoSchool.
  ///
  /// In en, this message translates to:
  /// **'No school'**
  String get dayNoSchool;

  /// Parent app (S3-MOB-06): the offline state of a screen fetched from the API with nothing kept from before.
  ///
  /// In en, this message translates to:
  /// **'You\'re offline, and nothing from here was saved on this phone yet. Try again when you have a signal.'**
  String get parentOfflineNothingSaved;

  /// No description provided for @parentComingTitle.
  ///
  /// In en, this message translates to:
  /// **'Coming to the app soon'**
  String get parentComingTitle;

  /// No description provided for @parentComingBody.
  ///
  /// In en, this message translates to:
  /// **'Your school\'s system does not share this with the app yet. The school office can help meanwhile.'**
  String get parentComingBody;

  /// No description provided for @parentErrorTitle.
  ///
  /// In en, this message translates to:
  /// **'This could not be loaded'**
  String get parentErrorTitle;

  /// Debug builds only: the backlog item that brings a coming screen.
  ///
  /// In en, this message translates to:
  /// **'Arrives with {item}'**
  String parentArrivesWith(String item);

  /// No description provided for @parentForChild.
  ///
  /// In en, this message translates to:
  /// **'For {name}'**
  String parentForChild(String name);

  /// No description provided for @parentVsExam.
  ///
  /// In en, this message translates to:
  /// **'{change} since {exam}'**
  String parentVsExam(String change, String exam);

  /// No description provided for @parentVsLastMonth.
  ///
  /// In en, this message translates to:
  /// **'Change since last month'**
  String get parentVsLastMonth;

  /// No description provided for @parentResultsWas.
  ///
  /// In en, this message translates to:
  /// **'{exam} was {percent}'**
  String parentResultsWas(String exam, String percent);

  /// No description provided for @parentSinceExam.
  ///
  /// In en, this message translates to:
  /// **'Change since {exam}'**
  String parentSinceExam(String exam);

  /// No description provided for @parentThisMonth.
  ///
  /// In en, this message translates to:
  /// **'This month'**
  String get parentThisMonth;

  /// No description provided for @parentThisWeek.
  ///
  /// In en, this message translates to:
  /// **'This week'**
  String get parentThisWeek;

  /// No description provided for @parentLastMonthWas.
  ///
  /// In en, this message translates to:
  /// **'last month {percent}'**
  String parentLastMonthWas(String percent);

  /// No description provided for @parentPreviousMonth.
  ///
  /// In en, this message translates to:
  /// **'Previous month'**
  String get parentPreviousMonth;

  /// No description provided for @parentNextMonth.
  ///
  /// In en, this message translates to:
  /// **'Next month'**
  String get parentNextMonth;

  /// No description provided for @parentAttendanceLabel.
  ///
  /// In en, this message translates to:
  /// **'Attendance · this week'**
  String get parentAttendanceLabel;

  /// No description provided for @parentAttendanceTitle.
  ///
  /// In en, this message translates to:
  /// **'Attendance'**
  String get parentAttendanceTitle;

  /// No description provided for @parentAttendanceRowSub.
  ///
  /// In en, this message translates to:
  /// **'Every day, with the teacher\'s notes'**
  String get parentAttendanceRowSub;

  /// No description provided for @parentAttendanceWeekAll.
  ///
  /// In en, this message translates to:
  /// **'{name} was at school every day this week'**
  String parentAttendanceWeekAll(String name);

  /// No description provided for @parentAttendanceWeekMissed.
  ///
  /// In en, this message translates to:
  /// **'{count, plural, =1{{name} missed 1 day this week} other{{name} missed {count} days this week}}'**
  String parentAttendanceWeekMissed(String name, int count);

  /// No description provided for @parentAttendanceWeekPartial.
  ///
  /// In en, this message translates to:
  /// **'{count, plural, =1{{name} missed part of a day this week} other{{name} missed part of {count} days this week}}'**
  String parentAttendanceWeekPartial(String name, int count);

  /// No description provided for @parentAttendanceWeekLate.
  ///
  /// In en, this message translates to:
  /// **'{count, plural, =1{{name} was late once this week} other{{name} was late {count} times this week}}'**
  String parentAttendanceWeekLate(String name, int count);

  /// No description provided for @parentAttendanceWeekNone.
  ///
  /// In en, this message translates to:
  /// **'No register taken yet this week'**
  String get parentAttendanceWeekNone;

  /// No description provided for @parentAttendanceDaysMarked.
  ///
  /// In en, this message translates to:
  /// **'{attended} of {marked} days at school'**
  String parentAttendanceDaysMarked(int attended, int marked);

  /// No description provided for @parentAttendanceLastWeek.
  ///
  /// In en, this message translates to:
  /// **'Last week {attended} of {marked} days'**
  String parentAttendanceLastWeek(int attended, int marked);

  /// No description provided for @parentAttendanceClass.
  ///
  /// In en, this message translates to:
  /// **'Class: {percent}'**
  String parentAttendanceClass(String percent);

  /// No description provided for @parentResultsClass.
  ///
  /// In en, this message translates to:
  /// **'Class average {percent}'**
  String parentResultsClass(String percent);

  /// No description provided for @parentAttendanceMonth.
  ///
  /// In en, this message translates to:
  /// **'{percent} this month'**
  String parentAttendanceMonth(String percent);

  /// No description provided for @parentAttendanceMonthVs.
  ///
  /// In en, this message translates to:
  /// **'{percent} this month (last month {previous})'**
  String parentAttendanceMonthVs(String percent, String previous);

  /// No description provided for @parentAttendanceNone.
  ///
  /// In en, this message translates to:
  /// **'No attendance for {name} yet'**
  String parentAttendanceNone(String name);

  /// No description provided for @parentAttendanceNoneSupport.
  ///
  /// In en, this message translates to:
  /// **'Each day appears here once the class teacher takes the register.'**
  String get parentAttendanceNoneSupport;

  /// No description provided for @parentAttendanceNotShared.
  ///
  /// In en, this message translates to:
  /// **'Attendance is not shared with this login. The school office can change that.'**
  String get parentAttendanceNotShared;

  /// No description provided for @parentAttendanceOffline.
  ///
  /// In en, this message translates to:
  /// **'You\'re offline and the register has not reached this phone yet. It arrives the next time you have a signal.'**
  String get parentAttendanceOffline;

  /// No description provided for @parentSeeAttendance.
  ///
  /// In en, this message translates to:
  /// **'See attendance'**
  String get parentSeeAttendance;

  /// No description provided for @parentDaysAtSchool.
  ///
  /// In en, this message translates to:
  /// **'days at school'**
  String get parentDaysAtSchool;

  /// No description provided for @parentAttendanceToNote.
  ///
  /// In en, this message translates to:
  /// **'To note in {month}'**
  String parentAttendanceToNote(String month);

  /// No description provided for @parentAttendanceAllPresent.
  ///
  /// In en, this message translates to:
  /// **'{name} was present every day marked this month.'**
  String parentAttendanceAllPresent(String name);

  /// No description provided for @parentAttendanceMonthEmpty.
  ///
  /// In en, this message translates to:
  /// **'No register was taken this month.'**
  String get parentAttendanceMonthEmpty;

  /// No description provided for @parentNoNote.
  ///
  /// In en, this message translates to:
  /// **'No note from the teacher'**
  String get parentNoNote;

  /// No description provided for @parentAttendanceComparedNote.
  ///
  /// In en, this message translates to:
  /// **'Compared with your child\'s own earlier weeks and months. The class\'s figure is not shared with the app yet.'**
  String get parentAttendanceComparedNote;

  /// No description provided for @parentAttendanceComparedClass.
  ///
  /// In en, this message translates to:
  /// **'Compared with your child\'s own earlier weeks and months. This month the class as a whole was at school {percent} of the time.'**
  String parentAttendanceComparedClass(String percent);

  /// No description provided for @parentFeesLabel.
  ///
  /// In en, this message translates to:
  /// **'Fees'**
  String get parentFeesLabel;

  /// No description provided for @parentSeeFees.
  ///
  /// In en, this message translates to:
  /// **'See fees'**
  String get parentSeeFees;

  /// No description provided for @parentFeesDue.
  ///
  /// In en, this message translates to:
  /// **'{amount} to pay for {name}'**
  String parentFeesDue(String amount, String name);

  /// No description provided for @parentFeesOverdue.
  ///
  /// In en, this message translates to:
  /// **'{amount} overdue for {name}'**
  String parentFeesOverdue(String amount, String name);

  /// No description provided for @parentFeesClear.
  ///
  /// In en, this message translates to:
  /// **'{name}\'s fees are paid up'**
  String parentFeesClear(String name);

  /// No description provided for @parentFeesOverdueDays.
  ///
  /// In en, this message translates to:
  /// **'{count, plural, =1{Oldest bill 1 day late} other{Oldest bill {count} days late}}'**
  String parentFeesOverdueDays(int count);

  /// No description provided for @parentFeesDueBy.
  ///
  /// In en, this message translates to:
  /// **'Next due {date}'**
  String parentFeesDueBy(String date);

  /// No description provided for @parentFeesNothingOverdue.
  ///
  /// In en, this message translates to:
  /// **'Nothing overdue yet'**
  String get parentFeesNothingOverdue;

  /// No description provided for @parentFeesBills.
  ///
  /// In en, this message translates to:
  /// **'{count, plural, =1{1 bill} other{{count} bills}}'**
  String parentFeesBills(int count);

  /// Beside the part of the fees that is overdue: everything owed, bills not yet due included.
  ///
  /// In en, this message translates to:
  /// **'{amount} in all'**
  String parentFeesOwedInAll(String amount);

  /// No description provided for @parentFeesYear.
  ///
  /// In en, this message translates to:
  /// **'Family has paid {collected} of {billed} for {year}'**
  String parentFeesYear(String collected, String billed, String year);

  /// No description provided for @parentFeesNoneBilled.
  ///
  /// In en, this message translates to:
  /// **'Nothing has been billed this year yet.'**
  String get parentFeesNoneBilled;

  /// No description provided for @parentFeesNotShared.
  ///
  /// In en, this message translates to:
  /// **'Fees are not shared with this login. The school office can change that.'**
  String get parentFeesNotShared;

  /// No description provided for @parentFeesYearLabel.
  ///
  /// In en, this message translates to:
  /// **'Academic year {year}'**
  String parentFeesYearLabel(String year);

  /// No description provided for @parentFeesFamilyLabel.
  ///
  /// In en, this message translates to:
  /// **'Your family · to pay'**
  String get parentFeesFamilyLabel;

  /// No description provided for @parentFeesToPay.
  ///
  /// In en, this message translates to:
  /// **'{amount} to pay'**
  String parentFeesToPay(String amount);

  /// No description provided for @parentFeesAllPaid.
  ///
  /// In en, this message translates to:
  /// **'All paid up'**
  String get parentFeesAllPaid;

  /// No description provided for @parentFeesNothingToPay.
  ///
  /// In en, this message translates to:
  /// **'Nothing to pay right now'**
  String get parentFeesNothingToPay;

  /// No description provided for @parentFeesPaidShare.
  ///
  /// In en, this message translates to:
  /// **'Paid {collected} of {billed} this year · {percent}'**
  String parentFeesPaidShare(String collected, String billed, String percent);

  /// No description provided for @parentFeesByChild.
  ///
  /// In en, this message translates to:
  /// **'By child'**
  String get parentFeesByChild;

  /// No description provided for @parentFeesChildClear.
  ///
  /// In en, this message translates to:
  /// **'Paid up'**
  String get parentFeesChildClear;

  /// No description provided for @parentFeesHowPaid.
  ///
  /// In en, this message translates to:
  /// **'Payments go through the school\'s payment partner, straight to the school. The app never holds your money.'**
  String get parentFeesHowPaid;

  /// No description provided for @parentFeesFor.
  ///
  /// In en, this message translates to:
  /// **'{name}\'s fees'**
  String parentFeesFor(String name);

  /// No description provided for @parentFeesNotYourChild.
  ///
  /// In en, this message translates to:
  /// **'This child is not linked to your login. Ask the school office if that is wrong.'**
  String get parentFeesNotYourChild;

  /// No description provided for @parentToPay.
  ///
  /// In en, this message translates to:
  /// **'To pay'**
  String get parentToPay;

  /// No description provided for @parentPaid.
  ///
  /// In en, this message translates to:
  /// **'Paid'**
  String get parentPaid;

  /// No description provided for @parentDue.
  ///
  /// In en, this message translates to:
  /// **'Due'**
  String get parentDue;

  /// No description provided for @parentOverdue.
  ///
  /// In en, this message translates to:
  /// **'Overdue'**
  String get parentOverdue;

  /// No description provided for @parentPartPaid.
  ///
  /// In en, this message translates to:
  /// **'Part paid'**
  String get parentPartPaid;

  /// No description provided for @parentVoided.
  ///
  /// In en, this message translates to:
  /// **'Cancelled'**
  String get parentVoided;

  /// No description provided for @parentPending.
  ///
  /// In en, this message translates to:
  /// **'Pending'**
  String get parentPending;

  /// No description provided for @parentFailed.
  ///
  /// In en, this message translates to:
  /// **'Failed'**
  String get parentFailed;

  /// No description provided for @parentRefunded.
  ///
  /// In en, this message translates to:
  /// **'Refunded'**
  String get parentRefunded;

  /// No description provided for @parentBillsTitle.
  ///
  /// In en, this message translates to:
  /// **'Bills'**
  String get parentBillsTitle;

  /// No description provided for @parentBillsNone.
  ///
  /// In en, this message translates to:
  /// **'No bills this year'**
  String get parentBillsNone;

  /// No description provided for @parentBillsNoneBody.
  ///
  /// In en, this message translates to:
  /// **'When the school bills a term\'s fees, the bill appears here.'**
  String get parentBillsNoneBody;

  /// No description provided for @parentBillsComingTitle.
  ///
  /// In en, this message translates to:
  /// **'Each bill will be listed here'**
  String get parentBillsComingTitle;

  /// No description provided for @parentBillsComingBody.
  ///
  /// In en, this message translates to:
  /// **'Your school\'s system does not share each bill with the app yet. The total above is up to date; the school office can give you a copy of any bill.'**
  String get parentBillsComingBody;

  /// No description provided for @parentBillOwed.
  ///
  /// In en, this message translates to:
  /// **'{amount} due {date}'**
  String parentBillOwed(String amount, String date);

  /// No description provided for @parentBillPaidOf.
  ///
  /// In en, this message translates to:
  /// **'{amount} paid'**
  String parentBillPaidOf(String amount);

  /// No description provided for @parentReceiptsTitle.
  ///
  /// In en, this message translates to:
  /// **'Receipts'**
  String get parentReceiptsTitle;

  /// No description provided for @parentReceiptsNone.
  ///
  /// In en, this message translates to:
  /// **'No payments yet'**
  String get parentReceiptsNone;

  /// No description provided for @parentReceiptsNoneBody.
  ///
  /// In en, this message translates to:
  /// **'Every payment you make appears here with its receipt.'**
  String get parentReceiptsNoneBody;

  /// No description provided for @parentReceiptsComingTitle.
  ///
  /// In en, this message translates to:
  /// **'Receipts will be listed here'**
  String get parentReceiptsComingTitle;

  /// No description provided for @parentReceiptsComingBody.
  ///
  /// In en, this message translates to:
  /// **'Your school\'s system does not share payment history with the app yet. Every receipt is also sent to you by the school.'**
  String get parentReceiptsComingBody;

  /// No description provided for @parentReceiptRef.
  ///
  /// In en, this message translates to:
  /// **'Ref {reference}'**
  String parentReceiptRef(String reference);

  /// No description provided for @parentMethodUpi.
  ///
  /// In en, this message translates to:
  /// **'UPI'**
  String get parentMethodUpi;

  /// No description provided for @parentMethodCard.
  ///
  /// In en, this message translates to:
  /// **'Card'**
  String get parentMethodCard;

  /// No description provided for @parentMethodNetbanking.
  ///
  /// In en, this message translates to:
  /// **'Net banking'**
  String get parentMethodNetbanking;

  /// No description provided for @parentMethodCash.
  ///
  /// In en, this message translates to:
  /// **'Cash at the office'**
  String get parentMethodCash;

  /// No description provided for @parentPayAmount.
  ///
  /// In en, this message translates to:
  /// **'Pay {amount}'**
  String parentPayAmount(String amount);

  /// What the payment partner's sheet says is being paid for.
  ///
  /// In en, this message translates to:
  /// **'{what} · {name}'**
  String parentPayDescription(String what, String name);

  /// No description provided for @parentPayInSheet.
  ///
  /// In en, this message translates to:
  /// **'Finish paying in the payment window.'**
  String get parentPayInSheet;

  /// No description provided for @parentPayConfirming.
  ///
  /// In en, this message translates to:
  /// **'Checking with the school that the payment arrived…'**
  String get parentPayConfirming;

  /// No description provided for @parentPayDone.
  ///
  /// In en, this message translates to:
  /// **'{amount} paid. The receipt is on its way.'**
  String parentPayDone(String amount);

  /// No description provided for @parentPayAwaiting.
  ///
  /// In en, this message translates to:
  /// **'Your bank is still confirming. It shows here as soon as the school receives it - no need to pay again.'**
  String get parentPayAwaiting;

  /// No description provided for @parentPayCheckAgain.
  ///
  /// In en, this message translates to:
  /// **'Check again'**
  String get parentPayCheckAgain;

  /// No description provided for @parentPayFailed.
  ///
  /// In en, this message translates to:
  /// **'The payment did not go through. No money was taken.'**
  String get parentPayFailed;

  /// No description provided for @parentPayClosed.
  ///
  /// In en, this message translates to:
  /// **'Payment closed before paying. No money was taken.'**
  String get parentPayClosed;

  /// No description provided for @parentPayNothingDue.
  ///
  /// In en, this message translates to:
  /// **'Nothing is due for this child right now.'**
  String get parentPayNothingDue;

  /// No description provided for @parentPayNotAllowedTitle.
  ///
  /// In en, this message translates to:
  /// **'Paying in the app is not switched on yet'**
  String get parentPayNotAllowedTitle;

  /// No description provided for @parentPayNotAllowedBody.
  ///
  /// In en, this message translates to:
  /// **'Your school has not turned on fee payments for parents in the app. Pay at the school office, or with the link the school sends, and it shows here.'**
  String get parentPayNotAllowedBody;

  /// No description provided for @parentPayUnavailableTitle.
  ///
  /// In en, this message translates to:
  /// **'Paying in the app is coming soon'**
  String get parentPayUnavailableTitle;

  /// No description provided for @parentPayUnavailableBody.
  ///
  /// In en, this message translates to:
  /// **'The amount above is up to date. Until you can pay here, pay at the school office or with the link the school sends.'**
  String get parentPayUnavailableBody;

  /// No description provided for @parentPayOffline.
  ///
  /// In en, this message translates to:
  /// **'You\'re offline. Payments never wait on the phone, so nothing was charged. Try again with a signal.'**
  String get parentPayOffline;

  /// No description provided for @parentPayAlreadyPaid.
  ///
  /// In en, this message translates to:
  /// **'This bill is already paid in full, or the rest of it is in a payment still in progress.'**
  String get parentPayAlreadyPaid;

  /// No description provided for @parentPayNotPayable.
  ///
  /// In en, this message translates to:
  /// **'This bill cannot be paid right now. The school office can tell you why.'**
  String get parentPayNotPayable;

  /// No description provided for @parentPayNothingCharged.
  ///
  /// In en, this message translates to:
  /// **'Nothing was charged.'**
  String get parentPayNothingCharged;

  /// No description provided for @parentPaySheetTitle.
  ///
  /// In en, this message translates to:
  /// **'How much to pay'**
  String get parentPaySheetTitle;

  /// No description provided for @parentPayLeft.
  ///
  /// In en, this message translates to:
  /// **'Left to pay: {amount}'**
  String parentPayLeft(String amount);

  /// No description provided for @parentPayHeldInProgress.
  ///
  /// In en, this message translates to:
  /// **'{amount} is already in a payment still in progress, so it is not counted here.'**
  String parentPayHeldInProgress(String amount);

  /// No description provided for @parentPayAmountLabel.
  ///
  /// In en, this message translates to:
  /// **'Amount'**
  String get parentPayAmountLabel;

  /// No description provided for @parentPayAmountHelp.
  ///
  /// In en, this message translates to:
  /// **'Any amount from ₹1 to {amount}'**
  String parentPayAmountHelp(String amount);

  /// No description provided for @parentPayAmountEmpty.
  ///
  /// In en, this message translates to:
  /// **'Enter an amount.'**
  String get parentPayAmountEmpty;

  /// No description provided for @parentPayAmountMalformed.
  ///
  /// In en, this message translates to:
  /// **'Enter rupees, like 1500 or 1500.50.'**
  String get parentPayAmountMalformed;

  /// No description provided for @parentPayAmountTooSmall.
  ///
  /// In en, this message translates to:
  /// **'The smallest payment is ₹1.'**
  String get parentPayAmountTooSmall;

  /// No description provided for @parentPayAmountTooBig.
  ///
  /// In en, this message translates to:
  /// **'That is more than the {amount} left to pay.'**
  String parentPayAmountTooBig(String amount);

  /// No description provided for @parentPayAll.
  ///
  /// In en, this message translates to:
  /// **'Pay all {amount}'**
  String parentPayAll(String amount);

  /// No description provided for @parentPayWithUpi.
  ///
  /// In en, this message translates to:
  /// **'Pay with UPI'**
  String get parentPayWithUpi;

  /// No description provided for @parentPayAmountWithUpi.
  ///
  /// In en, this message translates to:
  /// **'Pay {amount} with UPI'**
  String parentPayAmountWithUpi(String amount);

  /// No description provided for @parentPayUpiApps.
  ///
  /// In en, this message translates to:
  /// **'Opens GPay, PhonePe, Paytm or any UPI app on this phone. You approve the payment there with your UPI PIN.'**
  String get parentPayUpiApps;

  /// No description provided for @parentPayAllInProgress.
  ///
  /// In en, this message translates to:
  /// **'The rest of this bill is in a payment still in progress. If it does not go through, you can pay here again in about half an hour.'**
  String get parentPayAllInProgress;

  /// No description provided for @parentInProgressTitle.
  ///
  /// In en, this message translates to:
  /// **'In progress'**
  String get parentInProgressTitle;

  /// No description provided for @parentInProgressStarted.
  ///
  /// In en, this message translates to:
  /// **'Started {time}'**
  String parentInProgressStarted(String time);

  /// No description provided for @parentInProgressNote.
  ///
  /// In en, this message translates to:
  /// **'Your bank has not confirmed these yet, so there is no need to pay again. Each moves to Receipts when the school receives it; one that does not go through takes no money and leaves this list.'**
  String get parentInProgressNote;

  /// No description provided for @parentResultsLabel.
  ///
  /// In en, this message translates to:
  /// **'Results'**
  String get parentResultsLabel;

  /// No description provided for @parentResultsLabelExam.
  ///
  /// In en, this message translates to:
  /// **'Results · {exam}'**
  String parentResultsLabelExam(String exam);

  /// No description provided for @parentResultsTitle.
  ///
  /// In en, this message translates to:
  /// **'Results and report cards'**
  String get parentResultsTitle;

  /// No description provided for @parentResultsRowSub.
  ///
  /// In en, this message translates to:
  /// **'Every exam, subject by subject'**
  String get parentResultsRowSub;

  /// No description provided for @parentResultsScored.
  ///
  /// In en, this message translates to:
  /// **'{name} scored {percent} in {exam}'**
  String parentResultsScored(String name, String percent, String exam);

  /// No description provided for @parentResultsOut.
  ///
  /// In en, this message translates to:
  /// **'{name}\'s {exam} results are out'**
  String parentResultsOut(String name, String exam);

  /// No description provided for @parentResultsNone.
  ///
  /// In en, this message translates to:
  /// **'No results for {name} yet'**
  String parentResultsNone(String name);

  /// No description provided for @parentResultsNoneSupport.
  ///
  /// In en, this message translates to:
  /// **'Marks appear once the school publishes them.'**
  String get parentResultsNoneSupport;

  /// No description provided for @parentResultsEmptyBody.
  ///
  /// In en, this message translates to:
  /// **'When the school publishes an exam\'s marks, it appears here with a report card for each subject.'**
  String get parentResultsEmptyBody;

  /// No description provided for @parentResultsBest.
  ///
  /// In en, this message translates to:
  /// **'Strongest in {subject} ({mark})'**
  String parentResultsBest(String subject, String mark);

  /// No description provided for @parentResultsNeedsSupport.
  ///
  /// In en, this message translates to:
  /// **'{count, plural, =1{Needs support in 1 subject} other{Needs support in {count} subjects}}'**
  String parentResultsNeedsSupport(int count);

  /// No description provided for @parentResultsSubjects.
  ///
  /// In en, this message translates to:
  /// **'{count, plural, =1{1 subject} other{{count} subjects}}'**
  String parentResultsSubjects(int count);

  /// No description provided for @parentResultsTrend.
  ///
  /// In en, this message translates to:
  /// **'Scores across exams: {values}'**
  String parentResultsTrend(String values);

  /// No description provided for @parentSeeResults.
  ///
  /// In en, this message translates to:
  /// **'See report card'**
  String get parentSeeResults;

  /// No description provided for @parentResultsNotShared.
  ///
  /// In en, this message translates to:
  /// **'Results are not shared with this login. The school office can change that.'**
  String get parentResultsNotShared;

  /// No description provided for @parentResultsExams.
  ///
  /// In en, this message translates to:
  /// **'Exams'**
  String get parentResultsExams;

  /// No description provided for @parentResultsExamSub.
  ///
  /// In en, this message translates to:
  /// **'{count, plural, =1{1 subject · published {date}} other{{count} subjects · published {date}}}'**
  String parentResultsExamSub(int count, String date);

  /// No description provided for @parentResultsAcross.
  ///
  /// In en, this message translates to:
  /// **'Across exams'**
  String get parentResultsAcross;

  /// No description provided for @parentResultsUp.
  ///
  /// In en, this message translates to:
  /// **'{name} is up {change} since {exam}'**
  String parentResultsUp(String name, String change, String exam);

  /// No description provided for @parentResultsDown.
  ///
  /// In en, this message translates to:
  /// **'{name} is down {change} since {exam}'**
  String parentResultsDown(String name, String change, String exam);

  /// No description provided for @parentResultsSteady.
  ///
  /// In en, this message translates to:
  /// **'{name} is holding steady'**
  String parentResultsSteady(String name);

  /// No description provided for @parentResultsRange.
  ///
  /// In en, this message translates to:
  /// **'Between {low} and {high} over {count} exams'**
  String parentResultsRange(String low, String high, int count);

  /// No description provided for @parentReportTitle.
  ///
  /// In en, this message translates to:
  /// **'Report card'**
  String get parentReportTitle;

  /// No description provided for @parentReportOverall.
  ///
  /// In en, this message translates to:
  /// **'Overall'**
  String get parentReportOverall;

  /// No description provided for @parentReportTotal.
  ///
  /// In en, this message translates to:
  /// **'{marks} of {total} marks'**
  String parentReportTotal(String marks, String total);

  /// Under the marks scored out of the total on a report card (S4-MOB-48).
  ///
  /// In en, this message translates to:
  /// **'Total marks'**
  String get parentReportTotalLabel;

  /// No description provided for @parentReportAbsences.
  ///
  /// In en, this message translates to:
  /// **'{count, plural, =1{absent for 1 paper} other{absent for {count} papers}}'**
  String parentReportAbsences(int count);

  /// No description provided for @parentReportSubjects.
  ///
  /// In en, this message translates to:
  /// **'Subjects'**
  String get parentReportSubjects;

  /// No description provided for @parentReportSignedOff.
  ///
  /// In en, this message translates to:
  /// **'Signed off by {names}'**
  String parentReportSignedOff(String names);

  /// No description provided for @parentReportScale.
  ///
  /// In en, this message translates to:
  /// **'Graded on {scale}'**
  String parentReportScale(String scale);

  /// No description provided for @parentReportPublished.
  ///
  /// In en, this message translates to:
  /// **'Published {date}'**
  String parentReportPublished(String date);

  /// No description provided for @parentReportGoneTitle.
  ///
  /// In en, this message translates to:
  /// **'This report card is not available'**
  String get parentReportGoneTitle;

  /// No description provided for @parentReportGoneBody.
  ///
  /// In en, this message translates to:
  /// **'It may be for another child, or the school is correcting it. It comes back once it is published again.'**
  String get parentReportGoneBody;

  /// No description provided for @parentMarksOf.
  ///
  /// In en, this message translates to:
  /// **'{marks} / {total}'**
  String parentMarksOf(String marks, String total);

  /// No description provided for @parentNotPassed.
  ///
  /// In en, this message translates to:
  /// **'Below the pass mark'**
  String get parentNotPassed;

  /// No description provided for @parentTeacherRemark.
  ///
  /// In en, this message translates to:
  /// **'“{remark}”'**
  String parentTeacherRemark(String remark);

  /// No description provided for @parentMessagesLabel.
  ///
  /// In en, this message translates to:
  /// **'Messages'**
  String get parentMessagesLabel;

  /// No description provided for @parentMessagesNone.
  ///
  /// In en, this message translates to:
  /// **'You\'re all caught up'**
  String get parentMessagesNone;

  /// No description provided for @parentMessagesNoneSupport.
  ///
  /// In en, this message translates to:
  /// **'New messages from teachers and the school appear here.'**
  String get parentMessagesNoneSupport;

  /// No description provided for @parentMessagesSupport.
  ///
  /// In en, this message translates to:
  /// **'From your children\'s teachers and the school'**
  String get parentMessagesSupport;

  /// No description provided for @parentDayLabel.
  ///
  /// In en, this message translates to:
  /// **'Today\'s timetable'**
  String get parentDayLabel;

  /// No description provided for @parentDayLessons.
  ///
  /// In en, this message translates to:
  /// **'{name} has {count, plural, =1{1 lesson} other{{count} lessons}} today'**
  String parentDayLessons(String name, int count);

  /// No description provided for @parentDayHours.
  ///
  /// In en, this message translates to:
  /// **'{from} to {to}'**
  String parentDayHours(String from, String to);

  /// No description provided for @parentDayStarts.
  ///
  /// In en, this message translates to:
  /// **'{from} to {to} · starts with {subject}'**
  String parentDayStarts(String from, String to, String subject);

  /// No description provided for @parentDayAlso.
  ///
  /// In en, this message translates to:
  /// **'Also today: {title}'**
  String parentDayAlso(String title);

  /// No description provided for @parentDayClosed.
  ///
  /// In en, this message translates to:
  /// **'No school today: {title}'**
  String parentDayClosed(String title);

  /// No description provided for @parentDayClosedSupport.
  ///
  /// In en, this message translates to:
  /// **'{name} has no lessons today.'**
  String parentDayClosedSupport(String name);

  /// No description provided for @parentDayNone.
  ///
  /// In en, this message translates to:
  /// **'No lessons for {name} today'**
  String parentDayNone(String name);

  /// No description provided for @parentDayNoneSupport.
  ///
  /// In en, this message translates to:
  /// **'Nothing is on the timetable for today. The school may not have published it yet.'**
  String get parentDayNoneSupport;

  /// No description provided for @parentDayNotShared.
  ///
  /// In en, this message translates to:
  /// **'The timetable is not shared with this login. The school office can change that.'**
  String get parentDayNotShared;

  /// No description provided for @parentDayOffline.
  ///
  /// In en, this message translates to:
  /// **'Today\'s timetable needs a connection. It will show here once you are back online.'**
  String get parentDayOffline;

  /// No description provided for @parentOpenMessages.
  ///
  /// In en, this message translates to:
  /// **'Open messages'**
  String get parentOpenMessages;

  /// No description provided for @parentHomeworkLabel.
  ///
  /// In en, this message translates to:
  /// **'Homework'**
  String get parentHomeworkLabel;

  /// No description provided for @parentHomeworkDue.
  ///
  /// In en, this message translates to:
  /// **'{count, plural, =1{{name} has 1 piece of homework due} other{{name} has {count} pieces of homework due}}'**
  String parentHomeworkDue(String name, int count);

  /// No description provided for @parentHomeworkNone.
  ///
  /// In en, this message translates to:
  /// **'{name} has no homework due'**
  String parentHomeworkNone(String name);

  /// No description provided for @parentHomeworkOverdue.
  ///
  /// In en, this message translates to:
  /// **'{count, plural, =1{1 past its date} other{{count} past their date}}'**
  String parentHomeworkOverdue(int count);

  /// No description provided for @parentHomeworkNext.
  ///
  /// In en, this message translates to:
  /// **'Next: {title}, {date}'**
  String parentHomeworkNext(String title, String date);

  /// No description provided for @parentHomeworkComing.
  ///
  /// In en, this message translates to:
  /// **'Arrives with the learning update'**
  String get parentHomeworkComing;

  /// No description provided for @parentNoticesTitle.
  ///
  /// In en, this message translates to:
  /// **'Notices'**
  String get parentNoticesTitle;

  /// No description provided for @parentNoticesRowSub.
  ///
  /// In en, this message translates to:
  /// **'Announcements from the school'**
  String get parentNoticesRowSub;

  /// No description provided for @parentNoticesNone.
  ///
  /// In en, this message translates to:
  /// **'No notices yet'**
  String get parentNoticesNone;

  /// No description provided for @parentNoticesNoneBody.
  ///
  /// In en, this message translates to:
  /// **'When the school posts an announcement - a holiday, a meeting, a change of timing - it appears here.'**
  String get parentNoticesNoneBody;

  /// No description provided for @parentNoticesNotShared.
  ///
  /// In en, this message translates to:
  /// **'Notices are not shared with this login. The school office can change that.'**
  String get parentNoticesNotShared;

  /// No description provided for @parentNoticeBy.
  ///
  /// In en, this message translates to:
  /// **'{author} · {time}'**
  String parentNoticeBy(String author, String time);

  /// No description provided for @parentBusComingTitle.
  ///
  /// In en, this message translates to:
  /// **'Live bus tracking is on its way'**
  String get parentBusComingTitle;

  /// No description provided for @parentBusComingBody.
  ///
  /// In en, this message translates to:
  /// **'Soon you will see where {name}\'s bus is, how far it is from your stop, and when {name} gets on and off - right here.'**
  String parentBusComingBody(String name);

  /// No description provided for @parentBusComingBodyAny.
  ///
  /// In en, this message translates to:
  /// **'Soon you will see where your child\'s bus is, how far it is from your stop, and when they get on and off - right here.'**
  String get parentBusComingBodyAny;

  /// No description provided for @parentBusWhatYouSee.
  ///
  /// In en, this message translates to:
  /// **'What you will see'**
  String get parentBusWhatYouSee;

  /// No description provided for @parentBusLive.
  ///
  /// In en, this message translates to:
  /// **'The bus on a map, live'**
  String get parentBusLive;

  /// No description provided for @parentBusLiveSub.
  ///
  /// In en, this message translates to:
  /// **'Updated every few seconds while it runs'**
  String get parentBusLiveSub;

  /// No description provided for @parentBusNear.
  ///
  /// In en, this message translates to:
  /// **'A nudge before your stop'**
  String get parentBusNear;

  /// No description provided for @parentBusNearSub.
  ///
  /// In en, this message translates to:
  /// **'\"2 stops away\", so nobody waits in the sun'**
  String get parentBusNearSub;

  /// No description provided for @parentBusBoarded.
  ///
  /// In en, this message translates to:
  /// **'Boarded and dropped'**
  String get parentBusBoarded;

  /// No description provided for @parentBusBoardedSub.
  ///
  /// In en, this message translates to:
  /// **'When your child\'s card is read on the bus'**
  String get parentBusBoardedSub;

  /// No description provided for @parentBusMeanwhile.
  ///
  /// In en, this message translates to:
  /// **'Until then, the school office has the route, the stops and the timings.'**
  String get parentBusMeanwhile;

  /// No description provided for @parentBusPicture.
  ///
  /// In en, this message translates to:
  /// **'A bus on its way from home to school'**
  String get parentBusPicture;

  /// No description provided for @studentTodayGreeting.
  ///
  /// In en, this message translates to:
  /// **'{greeting}, {name}'**
  String studentTodayGreeting(String greeting, String name);

  /// No description provided for @studentTodayError.
  ///
  /// In en, this message translates to:
  /// **'Today didn\'t load'**
  String get studentTodayError;

  /// No description provided for @studentOfflineBody.
  ///
  /// In en, this message translates to:
  /// **'This needs the internet. It loads as soon as you\'re back online.'**
  String get studentOfflineBody;

  /// No description provided for @studentNoPermissionBody.
  ///
  /// In en, this message translates to:
  /// **'Your school decides what a pupil\'s login can show. Ask your class teacher about it.'**
  String get studentNoPermissionBody;

  /// No description provided for @studentNotPupilTitle.
  ///
  /// In en, this message translates to:
  /// **'This login isn\'t linked to a pupil yet'**
  String get studentNotPupilTitle;

  /// No description provided for @studentNotPupilBody.
  ///
  /// In en, this message translates to:
  /// **'Your timetable and results appear here once your school links this login to your record. Your courses already work.'**
  String get studentNotPupilBody;

  /// No description provided for @studentReadError.
  ///
  /// In en, this message translates to:
  /// **'We couldn\'t load this. Nothing was changed - try again in a moment.'**
  String get studentReadError;

  /// No description provided for @studentComingSoonBody.
  ///
  /// In en, this message translates to:
  /// **'This part of the app is coming soon. It will work offline like the rest.'**
  String get studentComingSoonBody;

  /// No description provided for @studentYourDay.
  ///
  /// In en, this message translates to:
  /// **'Your day'**
  String get studentYourDay;

  /// No description provided for @studentFullWeek.
  ///
  /// In en, this message translates to:
  /// **'Full week'**
  String get studentFullWeek;

  /// No description provided for @studentDayLabel.
  ///
  /// In en, this message translates to:
  /// **'Today · {day}'**
  String studentDayLabel(String day);

  /// No description provided for @studentNowOn.
  ///
  /// In en, this message translates to:
  /// **'{subject} is on now, until {time}'**
  String studentNowOn(String subject, String time);

  /// No description provided for @studentNextUp.
  ///
  /// In en, this message translates to:
  /// **'{subject} is next, at {time}'**
  String studentNextUp(String subject, String time);

  /// No description provided for @studentThenNext.
  ///
  /// In en, this message translates to:
  /// **'then {subject} at {time}'**
  String studentThenNext(String subject, String time);

  /// No description provided for @studentLessonsLeft.
  ///
  /// In en, this message translates to:
  /// **'{left} of {total} lessons to go'**
  String studentLessonsLeft(int left, int total);

  /// No description provided for @studentDayDone.
  ///
  /// In en, this message translates to:
  /// **'That\'s all your lessons for today'**
  String get studentDayDone;

  /// No description provided for @studentNoLessonsToday.
  ///
  /// In en, this message translates to:
  /// **'No lessons today'**
  String get studentNoLessonsToday;

  /// No description provided for @studentNextSchoolDay.
  ///
  /// In en, this message translates to:
  /// **'Next: {subject}, {day} at {time}'**
  String studentNextSchoolDay(String subject, String day, String time);

  /// No description provided for @studentDayRing.
  ///
  /// In en, this message translates to:
  /// **'{done} of {total} lessons done today'**
  String studentDayRing(int done, int total);

  /// No description provided for @studentLessonUnnamed.
  ///
  /// In en, this message translates to:
  /// **'Lesson'**
  String get studentLessonUnnamed;

  /// No description provided for @studentNow.
  ///
  /// In en, this message translates to:
  /// **'Now'**
  String get studentNow;

  /// No description provided for @studentBreak.
  ///
  /// In en, this message translates to:
  /// **'Break'**
  String get studentBreak;

  /// No description provided for @studentFreePeriod.
  ///
  /// In en, this message translates to:
  /// **'Free period'**
  String get studentFreePeriod;

  /// No description provided for @studentTimetableTitle.
  ///
  /// In en, this message translates to:
  /// **'Timetable'**
  String get studentTimetableTitle;

  /// No description provided for @studentTimetableError.
  ///
  /// In en, this message translates to:
  /// **'Your timetable didn\'t load'**
  String get studentTimetableError;

  /// No description provided for @studentTimetableEmptyTitle.
  ///
  /// In en, this message translates to:
  /// **'No timetable yet'**
  String get studentTimetableEmptyTitle;

  /// No description provided for @studentTimetableEmptyBody.
  ///
  /// In en, this message translates to:
  /// **'Your timetable appears here once your school publishes it.'**
  String get studentTimetableEmptyBody;

  /// No description provided for @studentTimetableNoDay.
  ///
  /// In en, this message translates to:
  /// **'No lessons on {day}'**
  String studentTimetableNoDay(String day);

  /// No description provided for @studentTimetableDay.
  ///
  /// In en, this message translates to:
  /// **'{day} · {count, plural, =1{1 lesson} other{{count} lessons}}, {from} to {to}'**
  String studentTimetableDay(String day, int count, String from, String to);

  /// No description provided for @studentHomeworkLabel.
  ///
  /// In en, this message translates to:
  /// **'Homework · this week'**
  String get studentHomeworkLabel;

  /// No description provided for @studentHomeworkDue.
  ///
  /// In en, this message translates to:
  /// **'{count, plural, =1{1 piece of homework to hand in} other{{count} pieces of homework to hand in}}'**
  String studentHomeworkDue(int count);

  /// No description provided for @studentHomeworkNext.
  ///
  /// In en, this message translates to:
  /// **'Next: {subject} · {title}, {due}'**
  String studentHomeworkNext(String subject, String title, String due);

  /// No description provided for @studentHomeworkAllDone.
  ///
  /// In en, this message translates to:
  /// **'You\'re all caught up on homework'**
  String get studentHomeworkAllDone;

  /// No description provided for @studentHomeworkNothingDue.
  ///
  /// In en, this message translates to:
  /// **'Nothing due in the next 7 days'**
  String get studentHomeworkNothingDue;

  /// No description provided for @studentHomeworkHandedIn.
  ///
  /// In en, this message translates to:
  /// **'{done} of {total} handed in'**
  String studentHomeworkHandedIn(int done, int total);

  /// No description provided for @studentHomeworkOpen.
  ///
  /// In en, this message translates to:
  /// **'Open homework'**
  String get studentHomeworkOpen;

  /// No description provided for @studentHomeworkError.
  ///
  /// In en, this message translates to:
  /// **'Homework didn\'t load'**
  String get studentHomeworkError;

  /// No description provided for @studentAllDone.
  ///
  /// In en, this message translates to:
  /// **'All done'**
  String get studentAllDone;

  /// No description provided for @studentDueToday.
  ///
  /// In en, this message translates to:
  /// **'due today'**
  String get studentDueToday;

  /// No description provided for @studentDueTomorrow.
  ///
  /// In en, this message translates to:
  /// **'due tomorrow'**
  String get studentDueTomorrow;

  /// No description provided for @studentDueOn.
  ///
  /// In en, this message translates to:
  /// **'due {day}'**
  String studentDueOn(String day);

  /// No description provided for @studentOverdue.
  ///
  /// In en, this message translates to:
  /// **'overdue'**
  String get studentOverdue;

  /// No description provided for @studentDueTodayCount.
  ///
  /// In en, this message translates to:
  /// **'{count} due today'**
  String studentDueTodayCount(int count);

  /// No description provided for @studentOverdueCount.
  ///
  /// In en, this message translates to:
  /// **'{count} overdue'**
  String studentOverdueCount(int count);

  /// No description provided for @studentStreakLabel.
  ///
  /// In en, this message translates to:
  /// **'Learning streak'**
  String get studentStreakLabel;

  /// No description provided for @studentStreakSentence.
  ///
  /// In en, this message translates to:
  /// **'{count, plural, =0{Start a streak today} =1{1 day of learning in a row} other{{count} days of learning in a row}}'**
  String studentStreakSentence(int count);

  /// No description provided for @studentStreakTodayDone.
  ///
  /// In en, this message translates to:
  /// **'Today counts - see you tomorrow'**
  String get studentStreakTodayDone;

  /// No description provided for @studentStreakKeepGoing.
  ///
  /// In en, this message translates to:
  /// **'Learn something today to keep it going'**
  String get studentStreakKeepGoing;

  /// No description provided for @studentStreakBest.
  ///
  /// In en, this message translates to:
  /// **'your best: {count} days'**
  String studentStreakBest(int count);

  /// No description provided for @studentStreakPersonalBest.
  ///
  /// In en, this message translates to:
  /// **'Your best yet'**
  String get studentStreakPersonalBest;

  /// No description provided for @studentStreakWeek.
  ///
  /// In en, this message translates to:
  /// **'Learned on {count} of the last 7 days'**
  String studentStreakWeek(int count);

  /// No description provided for @studentStreakCelebrateTitle.
  ///
  /// In en, this message translates to:
  /// **'{count}-day streak!'**
  String studentStreakCelebrateTitle(int count);

  /// No description provided for @studentStreakCelebrateBody.
  ///
  /// In en, this message translates to:
  /// **'You\'ve learned something every day for {count} days. Keep it up!'**
  String studentStreakCelebrateBody(int count);

  /// No description provided for @studentResultsTitle.
  ///
  /// In en, this message translates to:
  /// **'Results'**
  String get studentResultsTitle;

  /// No description provided for @studentResultsLabel.
  ///
  /// In en, this message translates to:
  /// **'Results · {exam}'**
  String studentResultsLabel(String exam);

  /// No description provided for @studentResultsOut.
  ///
  /// In en, this message translates to:
  /// **'Your {exam} results are out'**
  String studentResultsOut(String exam);

  /// No description provided for @studentStrongest.
  ///
  /// In en, this message translates to:
  /// **'{subject} is your strongest subject in {exam}'**
  String studentStrongest(String subject, String exam);

  /// No description provided for @studentOverallWas.
  ///
  /// In en, this message translates to:
  /// **'Overall {overall} · {previous} was {before}'**
  String studentOverallWas(String overall, String previous, String before);

  /// No description provided for @studentOverallOnly.
  ///
  /// In en, this message translates to:
  /// **'{count, plural, =1{Overall {overall} in 1 subject} other{Overall {overall} across {count} subjects}}'**
  String studentOverallOnly(String overall, int count);

  /// No description provided for @studentSeeResults.
  ///
  /// In en, this message translates to:
  /// **'See all results'**
  String get studentSeeResults;

  /// No description provided for @studentResultsEmptyTitle.
  ///
  /// In en, this message translates to:
  /// **'No results yet'**
  String get studentResultsEmptyTitle;

  /// No description provided for @studentResultsEmptyBody.
  ///
  /// In en, this message translates to:
  /// **'Results appear here once your teachers publish them, after the head of department signs them off.'**
  String get studentResultsEmptyBody;

  /// No description provided for @studentResultsNoPermissionTitle.
  ///
  /// In en, this message translates to:
  /// **'Results aren\'t open to your login yet'**
  String get studentResultsNoPermissionTitle;

  /// No description provided for @studentResultsNoPermissionBody.
  ///
  /// In en, this message translates to:
  /// **'Your school decides what a pupil\'s login can show. Ask your class teacher about it.'**
  String get studentResultsNoPermissionBody;

  /// No description provided for @studentResultsError.
  ///
  /// In en, this message translates to:
  /// **'Results didn\'t load'**
  String get studentResultsError;

  /// No description provided for @studentExamOverall.
  ///
  /// In en, this message translates to:
  /// **'{exam} · overall'**
  String studentExamOverall(String exam);

  /// No description provided for @studentScored.
  ///
  /// In en, this message translates to:
  /// **'You scored {overall} overall in {exam}'**
  String studentScored(String overall, String exam);

  /// No description provided for @studentVsPrevious.
  ///
  /// In en, this message translates to:
  /// **'{previous}: {before}'**
  String studentVsPrevious(String previous, String before);

  /// No description provided for @studentStrongestLine.
  ///
  /// In en, this message translates to:
  /// **'strongest: {subject}'**
  String studentStrongestLine(String subject);

  /// No description provided for @studentOverallTrend.
  ///
  /// In en, this message translates to:
  /// **'Overall across exams: {values}'**
  String studentOverallTrend(String values);

  /// No description provided for @studentBySubject.
  ///
  /// In en, this message translates to:
  /// **'Subject by subject'**
  String get studentBySubject;

  /// No description provided for @studentSubjectTrend.
  ///
  /// In en, this message translates to:
  /// **'{subject} across exams: {values}'**
  String studentSubjectTrend(String subject, String values);

  /// No description provided for @studentNextBand.
  ///
  /// In en, this message translates to:
  /// **'{points} more reaches {grade}'**
  String studentNextBand(String points, String grade);

  /// No description provided for @studentTopBand.
  ///
  /// In en, this message translates to:
  /// **'Top grade - keep it up'**
  String get studentTopBand;

  /// No description provided for @studentAbsent.
  ///
  /// In en, this message translates to:
  /// **'Absent'**
  String get studentAbsent;

  /// No description provided for @studentAbsentBody.
  ///
  /// In en, this message translates to:
  /// **'No marks for this paper'**
  String get studentAbsentBody;

  /// No description provided for @studentNoGrade.
  ///
  /// In en, this message translates to:
  /// **'No grade'**
  String get studentNoGrade;

  /// No description provided for @studentTeacherSays.
  ///
  /// In en, this message translates to:
  /// **'“{remark}”'**
  String studentTeacherSays(String remark);

  /// No description provided for @studentGradeMeaningTitle.
  ///
  /// In en, this message translates to:
  /// **'What your grade means'**
  String get studentGradeMeaningTitle;

  /// No description provided for @studentGradeMeaningBody.
  ///
  /// In en, this message translates to:
  /// **'Your grade comes from your percentage, on the scale your school used when these results were published.'**
  String get studentGradeMeaningBody;

  /// No description provided for @studentGradeMeaningError.
  ///
  /// In en, this message translates to:
  /// **'The grade scale didn\'t load'**
  String get studentGradeMeaningError;

  /// No description provided for @studentScaleName.
  ///
  /// In en, this message translates to:
  /// **'{name} · revision {revision}'**
  String studentScaleName(String name, int revision);

  /// No description provided for @studentGradeRange.
  ///
  /// In en, this message translates to:
  /// **'{from}–{to}%'**
  String studentGradeRange(String from, String to);

  /// No description provided for @studentGradePoint.
  ///
  /// In en, this message translates to:
  /// **'grade point {point}'**
  String studentGradePoint(String point);

  /// No description provided for @studentBelowPass.
  ///
  /// In en, this message translates to:
  /// **'below the pass mark'**
  String get studentBelowPass;

  /// No description provided for @studentNoticesTitle.
  ///
  /// In en, this message translates to:
  /// **'From school'**
  String get studentNoticesTitle;

  /// No description provided for @studentSeeAll.
  ///
  /// In en, this message translates to:
  /// **'See all'**
  String get studentSeeAll;

  /// No description provided for @studentNoticesEmptyTitle.
  ///
  /// In en, this message translates to:
  /// **'No notices right now'**
  String get studentNoticesEmptyTitle;

  /// No description provided for @studentNoticesEmptyBody.
  ///
  /// In en, this message translates to:
  /// **'Notices from your school and class teacher appear here.'**
  String get studentNoticesEmptyBody;

  /// No description provided for @studentNoticesError.
  ///
  /// In en, this message translates to:
  /// **'Notices didn\'t load'**
  String get studentNoticesError;

  /// No description provided for @studentNoticeFrom.
  ///
  /// In en, this message translates to:
  /// **'{from} · {when}'**
  String studentNoticeFrom(String from, String when);

  /// No description provided for @studentPinned.
  ///
  /// In en, this message translates to:
  /// **'Pinned'**
  String get studentPinned;

  /// No description provided for @studentPostedToday.
  ///
  /// In en, this message translates to:
  /// **'Today, {time}'**
  String studentPostedToday(String time);

  /// No description provided for @studentPostedYesterday.
  ///
  /// In en, this message translates to:
  /// **'Yesterday'**
  String get studentPostedYesterday;

  /// No description provided for @studentClassError.
  ///
  /// In en, this message translates to:
  /// **'Your class didn\'t load'**
  String get studentClassError;

  /// No description provided for @studentClassUnplaced.
  ///
  /// In en, this message translates to:
  /// **'Not placed in a class yet'**
  String get studentClassUnplaced;

  /// No description provided for @studentClassAdmission.
  ///
  /// In en, this message translates to:
  /// **'Admission no. {number}'**
  String studentClassAdmission(String number);

  /// No description provided for @studentClassInsightLabel.
  ///
  /// In en, this message translates to:
  /// **'Your class · each week'**
  String get studentClassInsightLabel;

  /// No description provided for @studentClassWeek.
  ///
  /// In en, this message translates to:
  /// **'{subjects} with {teachers}'**
  String studentClassWeek(String subjects, String teachers);

  /// No description provided for @studentSubjectsCount.
  ///
  /// In en, this message translates to:
  /// **'{count, plural, =1{1 subject} other{{count} subjects}}'**
  String studentSubjectsCount(int count);

  /// No description provided for @studentTeachersCount.
  ///
  /// In en, this message translates to:
  /// **'{count, plural, =1{1 teacher} other{{count} teachers}}'**
  String studentTeachersCount(int count);

  /// No description provided for @studentLessonsAWeek.
  ///
  /// In en, this message translates to:
  /// **'{count, plural, =1{1 lesson a week} other{{count} lessons a week}}'**
  String studentLessonsAWeek(int count);

  /// No description provided for @studentMostOften.
  ///
  /// In en, this message translates to:
  /// **'most often {subject} ({count})'**
  String studentMostOften(String subject, int count);

  /// No description provided for @studentSubjectLoad.
  ///
  /// In en, this message translates to:
  /// **'{subject}: {count} a week'**
  String studentSubjectLoad(String subject, int count);

  /// No description provided for @studentTeachersTitle.
  ///
  /// In en, this message translates to:
  /// **'Your teachers'**
  String get studentTeachersTitle;

  /// No description provided for @studentTeachersEmpty.
  ///
  /// In en, this message translates to:
  /// **'Your teachers appear here once the timetable names them.'**
  String get studentTeachersEmpty;

  /// No description provided for @studentClassAndSchool.
  ///
  /// In en, this message translates to:
  /// **'Class and school'**
  String get studentClassAndSchool;

  /// No description provided for @studentRowTimetable.
  ///
  /// In en, this message translates to:
  /// **'The whole week, period by period'**
  String get studentRowTimetable;

  /// No description provided for @studentRowResults.
  ///
  /// In en, this message translates to:
  /// **'Every exam, subject by subject'**
  String get studentRowResults;

  /// No description provided for @studentRowNotices.
  ///
  /// In en, this message translates to:
  /// **'From your school and class teacher'**
  String get studentRowNotices;

  /// No description provided for @studentClassmatesNote.
  ///
  /// In en, this message translates to:
  /// **'Classmates aren\'t listed here: each pupil\'s record is private to them and their family.'**
  String get studentClassmatesNote;

  /// No description provided for @studentAskParentTitle.
  ///
  /// In en, this message translates to:
  /// **'Ask a parent to get this course'**
  String get studentAskParentTitle;

  /// No description provided for @studentAskParentBody.
  ///
  /// In en, this message translates to:
  /// **'Courses are bought by a parent or your school. Show them this course in their app.'**
  String get studentAskParentBody;

  /// No description provided for @studentBuyCheckFailed.
  ///
  /// In en, this message translates to:
  /// **'We couldn\'t check who can buy this course. Nothing was bought - try again.'**
  String get studentBuyCheckFailed;

  /// S3-MOB-08, the teacher app. Offline with nothing on the phone yet.
  ///
  /// In en, this message translates to:
  /// **'Your classes show here once the phone has connected once. After that they work without a signal.'**
  String get teacherOfflineBody;

  /// No description provided for @teacherErrorTitle.
  ///
  /// In en, this message translates to:
  /// **'Could not load your classes'**
  String get teacherErrorTitle;

  /// No description provided for @teacherErrorBody.
  ///
  /// In en, this message translates to:
  /// **'The school\'s server did not answer properly. Nothing on this phone was changed, so it is safe to try again.'**
  String get teacherErrorBody;

  /// No description provided for @teacherNoPermissionBody.
  ///
  /// In en, this message translates to:
  /// **'Your role does not include attendance or student records. The school\'s admin can add them to your role.'**
  String get teacherNoPermissionBody;

  /// No description provided for @teacherNoSectionsTitle.
  ///
  /// In en, this message translates to:
  /// **'No classes yet'**
  String get teacherNoSectionsTitle;

  /// No description provided for @teacherNoSectionsBody.
  ///
  /// In en, this message translates to:
  /// **'Your sections appear here once the school office places children in a class you teach.'**
  String get teacherNoSectionsBody;

  /// No description provided for @teacherNoStudentsYet.
  ///
  /// In en, this message translates to:
  /// **'Your sections have no children yet'**
  String get teacherNoStudentsYet;

  /// No description provided for @teacherRegistersLabel.
  ///
  /// In en, this message translates to:
  /// **'Registers · today'**
  String get teacherRegistersLabel;

  /// No description provided for @teacherRegistersAllTaken.
  ///
  /// In en, this message translates to:
  /// **'Every register is taken for today'**
  String get teacherRegistersAllTaken;

  /// No description provided for @teacherRegistersNone.
  ///
  /// In en, this message translates to:
  /// **'{total, plural, =1{Today\'s register is not taken yet} other{None of your {total} registers is taken yet}}'**
  String teacherRegistersNone(int total);

  /// No description provided for @teacherRegistersSome.
  ///
  /// In en, this message translates to:
  /// **'{taken} of {total} registers taken'**
  String teacherRegistersSome(int taken, int total);

  /// No description provided for @teacherRegistersLeft.
  ///
  /// In en, this message translates to:
  /// **'Still to take: {sections}'**
  String teacherRegistersLeft(String sections);

  /// No description provided for @teacherChildrenMarked.
  ///
  /// In en, this message translates to:
  /// **'{marked} of {children} children marked'**
  String teacherChildrenMarked(int marked, int children);

  /// No description provided for @teacherTakeRegister.
  ///
  /// In en, this message translates to:
  /// **'Take {section}\'s register'**
  String teacherTakeRegister(String section);

  /// No description provided for @teacherAttendanceLabel.
  ///
  /// In en, this message translates to:
  /// **'Attendance · today'**
  String get teacherAttendanceLabel;

  /// No description provided for @teacherAttendanceToday.
  ///
  /// In en, this message translates to:
  /// **'{percent}% of your children are in today'**
  String teacherAttendanceToday(int percent);

  /// No description provided for @teacherAttendanceSoFar.
  ///
  /// In en, this message translates to:
  /// **'{percent}% in so far today'**
  String teacherAttendanceSoFar(int percent);

  /// No description provided for @teacherAttendanceLastDay.
  ///
  /// In en, this message translates to:
  /// **'{percent}% were in on the last school day'**
  String teacherAttendanceLastDay(int percent);

  /// No description provided for @teacherAttendanceAverage.
  ///
  /// In en, this message translates to:
  /// **'{days, plural, =1{The school day before: {percent}%} other{Last {days} school days: {percent}% on average}}'**
  String teacherAttendanceAverage(int days, int percent);

  /// No description provided for @teacherAttendanceTrend.
  ///
  /// In en, this message translates to:
  /// **'In the room over the last {days} school days, from {from}% to {to}%'**
  String teacherAttendanceTrend(int days, int from, int to);

  /// No description provided for @teacherMarkingLabel.
  ///
  /// In en, this message translates to:
  /// **'Homework · to mark'**
  String get teacherMarkingLabel;

  /// No description provided for @teacherMarkingCount.
  ///
  /// In en, this message translates to:
  /// **'{count, plural, =1{1 submission to mark} other{{count} submissions to mark}}'**
  String teacherMarkingCount(int count);

  /// No description provided for @teacherMarkingAcross.
  ///
  /// In en, this message translates to:
  /// **'{count, plural, =1{1 piece of homework} other{{count} pieces of homework}}'**
  String teacherMarkingAcross(int count);

  /// No description provided for @teacherMarkingOldest.
  ///
  /// In en, this message translates to:
  /// **'oldest from {day}'**
  String teacherMarkingOldest(String day);

  /// No description provided for @teacherMarkingNone.
  ///
  /// In en, this message translates to:
  /// **'Nothing waiting to be marked'**
  String get teacherMarkingNone;

  /// No description provided for @teacherMarkingOpen.
  ///
  /// In en, this message translates to:
  /// **'Start marking'**
  String get teacherMarkingOpen;

  /// No description provided for @teacherAlertsTitle.
  ///
  /// In en, this message translates to:
  /// **'Needs a look'**
  String get teacherAlertsTitle;

  /// No description provided for @teacherAlertAbsent.
  ///
  /// In en, this message translates to:
  /// **'{name} has been absent {days} days running'**
  String teacherAlertAbsent(String name, int days);

  /// No description provided for @teacherAlertSince.
  ///
  /// In en, this message translates to:
  /// **'since {day}'**
  String teacherAlertSince(String day);

  /// No description provided for @teacherAlertLastIn.
  ///
  /// In en, this message translates to:
  /// **'last in on {day}'**
  String teacherAlertLastIn(String day);

  /// No description provided for @teacherAlertFailed.
  ///
  /// In en, this message translates to:
  /// **'{count, plural, =1{1 mark was not sent} other{{count} marks were not sent}}'**
  String teacherAlertFailed(int count);

  /// No description provided for @teacherAlertConflict.
  ///
  /// In en, this message translates to:
  /// **'{count, plural, =1{The school kept a different mark for 1 child} other{The school kept different marks for {count} children}}'**
  String teacherAlertConflict(int count);

  /// No description provided for @teacherAlertOpenRegister.
  ///
  /// In en, this message translates to:
  /// **'Open the register to see it'**
  String get teacherAlertOpenRegister;

  /// No description provided for @teacherPeriodsTitle.
  ///
  /// In en, this message translates to:
  /// **'Your periods today'**
  String get teacherPeriodsTitle;

  /// No description provided for @teacherNoPeriods.
  ///
  /// In en, this message translates to:
  /// **'No lessons on your timetable today'**
  String get teacherNoPeriods;

  /// No description provided for @teacherPeriodNow.
  ///
  /// In en, this message translates to:
  /// **'Now'**
  String get teacherPeriodNow;

  /// No description provided for @teacherPeriodCover.
  ///
  /// In en, this message translates to:
  /// **'Cover'**
  String get teacherPeriodCover;

  /// No description provided for @teacherTimetablePending.
  ///
  /// In en, this message translates to:
  /// **'Your periods will show here once the school\'s timetable reaches the app.'**
  String get teacherTimetablePending;

  /// No description provided for @teacherSectionsTitle.
  ///
  /// In en, this message translates to:
  /// **'Your sections'**
  String get teacherSectionsTitle;

  /// No description provided for @teacherClassTeacher.
  ///
  /// In en, this message translates to:
  /// **'Class teacher'**
  String get teacherClassTeacher;

  /// No description provided for @teacherStudents.
  ///
  /// In en, this message translates to:
  /// **'{count, plural, =0{No children} =1{1 child} other{{count} children}}'**
  String teacherStudents(int count);

  /// No description provided for @teacherRoom.
  ///
  /// In en, this message translates to:
  /// **'Room {room}'**
  String teacherRoom(String room);

  /// No description provided for @teacherRegisterTaken.
  ///
  /// In en, this message translates to:
  /// **'Register taken'**
  String get teacherRegisterTaken;

  /// No description provided for @teacherRegisterTakenAt.
  ///
  /// In en, this message translates to:
  /// **'Taken · last saved at {time}'**
  String teacherRegisterTakenAt(String time);

  /// No description provided for @teacherRegisterNotTaken.
  ///
  /// In en, this message translates to:
  /// **'Not taken'**
  String get teacherRegisterNotTaken;

  /// No description provided for @teacherRegisterPartial.
  ///
  /// In en, this message translates to:
  /// **'{marked} of {total} marked'**
  String teacherRegisterPartial(int marked, int total);

  /// No description provided for @teacherPillTaken.
  ///
  /// In en, this message translates to:
  /// **'Taken'**
  String get teacherPillTaken;

  /// No description provided for @teacherPillWaiting.
  ///
  /// In en, this message translates to:
  /// **'To send'**
  String get teacherPillWaiting;

  /// No description provided for @teacherPillPartial.
  ///
  /// In en, this message translates to:
  /// **'{marked}/{total}'**
  String teacherPillPartial(int marked, int total);

  /// No description provided for @teacherRegisterNew.
  ///
  /// In en, this message translates to:
  /// **'Not taken yet. Everyone starts present: tap anyone who is not here.'**
  String get teacherRegisterNew;

  /// No description provided for @teacherAttendanceTitle.
  ///
  /// In en, this message translates to:
  /// **'Attendance'**
  String get teacherAttendanceTitle;

  /// No description provided for @teacherChooseSection.
  ///
  /// In en, this message translates to:
  /// **'Section'**
  String get teacherChooseSection;

  /// No description provided for @teacherDateToday.
  ///
  /// In en, this message translates to:
  /// **'Today'**
  String get teacherDateToday;

  /// No description provided for @teacherDateYesterday.
  ///
  /// In en, this message translates to:
  /// **'Yesterday'**
  String get teacherDateYesterday;

  /// No description provided for @teacherPreviousDay.
  ///
  /// In en, this message translates to:
  /// **'Previous day'**
  String get teacherPreviousDay;

  /// No description provided for @teacherNextDay.
  ///
  /// In en, this message translates to:
  /// **'Next day'**
  String get teacherNextDay;

  /// No description provided for @teacherPastDayNotice.
  ///
  /// In en, this message translates to:
  /// **'You are looking at the register for {day}. A change here corrects that day.'**
  String teacherPastDayNotice(String day);

  /// No description provided for @teacherEmptySectionTitle.
  ///
  /// In en, this message translates to:
  /// **'No children in {section} yet'**
  String teacherEmptySectionTitle(String section);

  /// No description provided for @teacherEmptySectionBody.
  ///
  /// In en, this message translates to:
  /// **'Children appear here once the school office places them in this section.'**
  String get teacherEmptySectionBody;

  /// No description provided for @teacherOfTotal.
  ///
  /// In en, this message translates to:
  /// **'of {total}'**
  String teacherOfTotal(int total);

  /// No description provided for @teacherSummarySemantics.
  ///
  /// In en, this message translates to:
  /// **'{present} present, {absent} absent, {late} late, of {total}'**
  String teacherSummarySemantics(int present, int absent, int late, int total);

  /// No description provided for @teacherMarksWaiting.
  ///
  /// In en, this message translates to:
  /// **'{count, plural, =1{1 mark will send when online} other{{count} marks will send when online}}'**
  String teacherMarksWaiting(int count);

  /// No description provided for @teacherAllPresent.
  ///
  /// In en, this message translates to:
  /// **'All present'**
  String get teacherAllPresent;

  /// No description provided for @teacherAllAbsent.
  ///
  /// In en, this message translates to:
  /// **'All absent'**
  String get teacherAllAbsent;

  /// No description provided for @teacherUndoChanges.
  ///
  /// In en, this message translates to:
  /// **'Undo changes'**
  String get teacherUndoChanges;

  /// No description provided for @teacherSubmitRegister.
  ///
  /// In en, this message translates to:
  /// **'Submit register · {count}'**
  String teacherSubmitRegister(int count);

  /// No description provided for @teacherSaveChanges.
  ///
  /// In en, this message translates to:
  /// **'{count, plural, =1{Save 1 change} other{Save {count} changes}}'**
  String teacherSaveChanges(int count);

  /// No description provided for @teacherConfirmTitle.
  ///
  /// In en, this message translates to:
  /// **'Register taken for {section}'**
  String teacherConfirmTitle(String section);

  /// No description provided for @teacherConfirmBody.
  ///
  /// In en, this message translates to:
  /// **'{present} present · {absent} absent · {late} late'**
  String teacherConfirmBody(int present, int absent, int late);

  /// No description provided for @teacherConfirmSent.
  ///
  /// In en, this message translates to:
  /// **'Sent to the school'**
  String get teacherConfirmSent;

  /// No description provided for @teacherRowChanged.
  ///
  /// In en, this message translates to:
  /// **'Changed · not submitted yet'**
  String get teacherRowChanged;

  /// No description provided for @teacherRowNotSent.
  ///
  /// In en, this message translates to:
  /// **'Not sent. Try again, or discard the change.'**
  String get teacherRowNotSent;

  /// No description provided for @teacherConflictOk.
  ///
  /// In en, this message translates to:
  /// **'Got it'**
  String get teacherConflictOk;

  /// No description provided for @teacherMarkedByBus.
  ///
  /// In en, this message translates to:
  /// **'From the bus · the register confirms it'**
  String get teacherMarkedByBus;

  /// No description provided for @teacherMarkedByGate.
  ///
  /// In en, this message translates to:
  /// **'From the gate reader · the register confirms it'**
  String get teacherMarkedByGate;

  /// No description provided for @teacherHintMarkAbsent.
  ///
  /// In en, this message translates to:
  /// **'Double tap to mark absent'**
  String get teacherHintMarkAbsent;

  /// No description provided for @teacherHintMarkPresent.
  ///
  /// In en, this message translates to:
  /// **'Double tap to mark present'**
  String get teacherHintMarkPresent;

  /// No description provided for @teacherActionPresent.
  ///
  /// In en, this message translates to:
  /// **'Mark present'**
  String get teacherActionPresent;

  /// No description provided for @teacherActionAbsent.
  ///
  /// In en, this message translates to:
  /// **'Mark absent'**
  String get teacherActionAbsent;

  /// No description provided for @teacherActionLate.
  ///
  /// In en, this message translates to:
  /// **'Mark late'**
  String get teacherActionLate;

  /// No description provided for @teacherActionRemark.
  ///
  /// In en, this message translates to:
  /// **'Add a remark'**
  String get teacherActionRemark;

  /// No description provided for @teacherSwipeRemark.
  ///
  /// In en, this message translates to:
  /// **'Remark'**
  String get teacherSwipeRemark;

  /// No description provided for @teacherRemarkFor.
  ///
  /// In en, this message translates to:
  /// **'Remark for {day}'**
  String teacherRemarkFor(String day);

  /// No description provided for @teacherRemarkLabel.
  ///
  /// In en, this message translates to:
  /// **'Remark'**
  String get teacherRemarkLabel;

  /// No description provided for @teacherRemarkHint.
  ///
  /// In en, this message translates to:
  /// **'e.g. Left at noon, dentist'**
  String get teacherRemarkHint;

  /// No description provided for @teacherRemarkHelp.
  ///
  /// In en, this message translates to:
  /// **'Goes with the register when you submit. Parents may ask about it, so keep it to the facts.'**
  String get teacherRemarkHelp;

  /// No description provided for @teacherRemarkKept.
  ///
  /// In en, this message translates to:
  /// **'A remark already saved stays unless you remove it.'**
  String get teacherRemarkKept;

  /// No description provided for @teacherRemarkRemove.
  ///
  /// In en, this message translates to:
  /// **'Remove the saved remark'**
  String get teacherRemarkRemove;

  /// No description provided for @teacherClassTitle.
  ///
  /// In en, this message translates to:
  /// **'Class'**
  String get teacherClassTitle;

  /// No description provided for @teacherSearchHint.
  ///
  /// In en, this message translates to:
  /// **'Search your students'**
  String get teacherSearchHint;

  /// No description provided for @teacherSearchEmpty.
  ///
  /// In en, this message translates to:
  /// **'No child in your classes matches “{query}”'**
  String teacherSearchEmpty(String query);

  /// No description provided for @teacherSectionGoneTitle.
  ///
  /// In en, this message translates to:
  /// **'This section is not one of yours'**
  String get teacherSectionGoneTitle;

  /// No description provided for @teacherGoneBody.
  ///
  /// In en, this message translates to:
  /// **'They may have moved, or your access changed. The school office can tell you more.'**
  String get teacherGoneBody;

  /// No description provided for @teacherRosterTitle.
  ///
  /// In en, this message translates to:
  /// **'Children'**
  String get teacherRosterTitle;

  /// No description provided for @teacherEnrolled.
  ///
  /// In en, this message translates to:
  /// **'Enrolled in this section'**
  String get teacherEnrolled;

  /// No description provided for @teacherCapacity.
  ///
  /// In en, this message translates to:
  /// **'Room for {capacity}'**
  String teacherCapacity(int capacity);

  /// No description provided for @teacherThisWeek.
  ///
  /// In en, this message translates to:
  /// **'This week'**
  String get teacherThisWeek;

  /// No description provided for @teacherLastWeek.
  ///
  /// In en, this message translates to:
  /// **'Last week {percent}%'**
  String teacherLastWeek(int percent);

  /// No description provided for @teacherNoMarksLastWeek.
  ///
  /// In en, this message translates to:
  /// **'No marks last week'**
  String get teacherNoMarksLastWeek;

  /// No description provided for @teacherNoMarksYet.
  ///
  /// In en, this message translates to:
  /// **'No attendance marked yet'**
  String get teacherNoMarksYet;

  /// No description provided for @teacherAttendedShare.
  ///
  /// In en, this message translates to:
  /// **'in the room {percent}% of the time over the last {weeks} weeks'**
  String teacherAttendedShare(int percent, int weeks);

  /// No description provided for @teacherStudentTitle.
  ///
  /// In en, this message translates to:
  /// **'Student'**
  String get teacherStudentTitle;

  /// No description provided for @teacherStudentGoneTitle.
  ///
  /// In en, this message translates to:
  /// **'This child is not in your classes'**
  String get teacherStudentGoneTitle;

  /// No description provided for @teacherAdmissionNo.
  ///
  /// In en, this message translates to:
  /// **'Adm. {number}'**
  String teacherAdmissionNo(String number);

  /// No description provided for @teacherStudentAttendanceLabel.
  ///
  /// In en, this message translates to:
  /// **'Attendance · last {weeks} weeks'**
  String teacherStudentAttendanceLabel(int weeks);

  /// No description provided for @teacherStudentInRoom.
  ///
  /// In en, this message translates to:
  /// **'In the room {attended} of {days} school days'**
  String teacherStudentInRoom(int attended, int days);

  /// No description provided for @teacherPercentOfDays.
  ///
  /// In en, this message translates to:
  /// **'{percent}% of the days marked · this week below'**
  String teacherPercentOfDays(int percent);

  /// No description provided for @teacherRecentAbsences.
  ///
  /// In en, this message translates to:
  /// **'Recent absences and late days'**
  String get teacherRecentAbsences;

  /// No description provided for @teacherNoAbsences.
  ///
  /// In en, this message translates to:
  /// **'Not absent or late in the last six weeks'**
  String get teacherNoAbsences;

  /// No description provided for @teacherMedicalNote.
  ///
  /// In en, this message translates to:
  /// **'Medical note'**
  String get teacherMedicalNote;

  /// No description provided for @teacherCounsellorNote.
  ///
  /// In en, this message translates to:
  /// **'Counsellor\'s note'**
  String get teacherCounsellorNote;

  /// No description provided for @teacherDetails.
  ///
  /// In en, this message translates to:
  /// **'Details'**
  String get teacherDetails;

  /// No description provided for @teacherBorn.
  ///
  /// In en, this message translates to:
  /// **'Date of birth · {age} years old'**
  String teacherBorn(int age);

  /// No description provided for @teacherGender.
  ///
  /// In en, this message translates to:
  /// **'Gender'**
  String get teacherGender;

  /// No description provided for @teacherStatus.
  ///
  /// In en, this message translates to:
  /// **'Status'**
  String get teacherStatus;

  /// No description provided for @teacherStatusEnrolled.
  ///
  /// In en, this message translates to:
  /// **'Enrolled'**
  String get teacherStatusEnrolled;

  /// No description provided for @teacherStatusSuspended.
  ///
  /// In en, this message translates to:
  /// **'Suspended'**
  String get teacherStatusSuspended;

  /// No description provided for @teacherStatusWithdrawn.
  ///
  /// In en, this message translates to:
  /// **'Withdrawn'**
  String get teacherStatusWithdrawn;

  /// No description provided for @teacherStatusAlumni.
  ///
  /// In en, this message translates to:
  /// **'Alumni'**
  String get teacherStatusAlumni;

  /// No description provided for @teacherMaskNote.
  ///
  /// In en, this message translates to:
  /// **'You see what your role allows. Some details are kept for the school office.'**
  String get teacherMaskNote;

  /// No description provided for @learnPreviewLabel.
  ///
  /// In en, this message translates to:
  /// **'Preview:'**
  String get learnPreviewLabel;

  /// No description provided for @learnComingTitle.
  ///
  /// In en, this message translates to:
  /// **'Coming soon'**
  String get learnComingTitle;

  /// No description provided for @learnComingBody.
  ///
  /// In en, this message translates to:
  /// **'The school\'s system does not offer this yet. It will appear here on its own when it does.'**
  String get learnComingBody;

  /// No description provided for @learnOfflineGeneric.
  ///
  /// In en, this message translates to:
  /// **'This will show here when the connection is back.'**
  String get learnOfflineGeneric;

  /// No description provided for @learnDueLate.
  ///
  /// In en, this message translates to:
  /// **'{days, plural, =1{1 day late} other{{days} days late}}'**
  String learnDueLate(int days);

  /// No description provided for @learnDueToday.
  ///
  /// In en, this message translates to:
  /// **'Due today, {time}'**
  String learnDueToday(String time);

  /// No description provided for @learnDueTomorrow.
  ///
  /// In en, this message translates to:
  /// **'Due tomorrow, {time}'**
  String learnDueTomorrow(String time);

  /// No description provided for @learnDueOn.
  ///
  /// In en, this message translates to:
  /// **'Due {day}'**
  String learnDueOn(String day);

  /// No description provided for @learnDueWas.
  ///
  /// In en, this message translates to:
  /// **'Was due {day}'**
  String learnDueWas(String day);

  /// No description provided for @learnHwQueued.
  ///
  /// In en, this message translates to:
  /// **'Handed in · will send'**
  String get learnHwQueued;

  /// No description provided for @learnHwChecked.
  ///
  /// In en, this message translates to:
  /// **'Checked'**
  String get learnHwChecked;

  /// No description provided for @learnHwMarks.
  ///
  /// In en, this message translates to:
  /// **'{marks} / {max}'**
  String learnHwMarks(String marks, int max);

  /// No description provided for @learnHwSubmitted.
  ///
  /// In en, this message translates to:
  /// **'Handed in'**
  String get learnHwSubmitted;

  /// No description provided for @learnHwSubmittedLate.
  ///
  /// In en, this message translates to:
  /// **'Handed in late'**
  String get learnHwSubmittedLate;

  /// No description provided for @learnHwReturned.
  ///
  /// In en, this message translates to:
  /// **'Redo'**
  String get learnHwReturned;

  /// No description provided for @learnHwOverdue.
  ///
  /// In en, this message translates to:
  /// **'Overdue'**
  String get learnHwOverdue;

  /// No description provided for @learnHwDueToday.
  ///
  /// In en, this message translates to:
  /// **'Due today'**
  String get learnHwDueToday;

  /// No description provided for @learnHwToDo.
  ///
  /// In en, this message translates to:
  /// **'To do'**
  String get learnHwToDo;

  /// No description provided for @learnWhenToday.
  ///
  /// In en, this message translates to:
  /// **'today, {time}'**
  String learnWhenToday(String time);

  /// No description provided for @learnWhenTomorrow.
  ///
  /// In en, this message translates to:
  /// **'tomorrow, {time}'**
  String learnWhenTomorrow(String time);

  /// No description provided for @learnHwAssignmentOf.
  ///
  /// In en, this message translates to:
  /// **'Assignment · {subject}'**
  String learnHwAssignmentOf(String subject);

  /// No description provided for @learnHwSetBy.
  ///
  /// In en, this message translates to:
  /// **'Set by {name}'**
  String learnHwSetBy(String name);

  /// No description provided for @learnHwTabSubtitle.
  ///
  /// In en, this message translates to:
  /// **'Due, handed in and marked'**
  String get learnHwTabSubtitle;

  /// No description provided for @learnHwErrorTitle.
  ///
  /// In en, this message translates to:
  /// **'Could not load the homework'**
  String get learnHwErrorTitle;

  /// No description provided for @learnNoStudentTitle.
  ///
  /// In en, this message translates to:
  /// **'No student record on this login'**
  String get learnNoStudentTitle;

  /// No description provided for @learnNoStudentBody.
  ///
  /// In en, this message translates to:
  /// **'This account is not linked to a student yet. The school office can link it.'**
  String get learnNoStudentBody;

  /// No description provided for @learnHwPreview.
  ///
  /// In en, this message translates to:
  /// **'sample homework, so you can try this screen. Nothing here reaches the school.'**
  String get learnHwPreview;

  /// No description provided for @learnHwComingTitle.
  ///
  /// In en, this message translates to:
  /// **'Homework is coming to the app'**
  String get learnHwComingTitle;

  /// No description provided for @learnHwComingBody.
  ///
  /// In en, this message translates to:
  /// **'Homework from your teachers will appear here as soon as the school\'s system offers it. Until then it is shared in class.'**
  String get learnHwComingBody;

  /// No description provided for @learnHwFilterTodo.
  ///
  /// In en, this message translates to:
  /// **'To do · {count}'**
  String learnHwFilterTodo(int count);

  /// No description provided for @learnHwFilterHandedIn.
  ///
  /// In en, this message translates to:
  /// **'Handed in · {count}'**
  String learnHwFilterHandedIn(int count);

  /// No description provided for @learnHwFilterMarked.
  ///
  /// In en, this message translates to:
  /// **'Marked · {count}'**
  String learnHwFilterMarked(int count);

  /// No description provided for @learnHwAllDoneTitle.
  ///
  /// In en, this message translates to:
  /// **'All caught up!'**
  String get learnHwAllDoneTitle;

  /// No description provided for @learnHwAllDoneBody.
  ///
  /// In en, this message translates to:
  /// **'Nothing left to do. New homework from your teachers will appear here.'**
  String get learnHwAllDoneBody;

  /// No description provided for @learnHwNoneWaitingTitle.
  ///
  /// In en, this message translates to:
  /// **'Nothing waiting for a teacher'**
  String get learnHwNoneWaitingTitle;

  /// No description provided for @learnHwNoneWaitingBody.
  ///
  /// In en, this message translates to:
  /// **'Work you hand in waits here until it is marked.'**
  String get learnHwNoneWaitingBody;

  /// No description provided for @learnHwNoneMarkedTitle.
  ///
  /// In en, this message translates to:
  /// **'Nothing marked yet'**
  String get learnHwNoneMarkedTitle;

  /// No description provided for @learnHwNoneMarkedBody.
  ///
  /// In en, this message translates to:
  /// **'Marks and your teachers\' notes will show here.'**
  String get learnHwNoneMarkedBody;

  /// No description provided for @learnHwWeekLabel.
  ///
  /// In en, this message translates to:
  /// **'Homework · this week'**
  String get learnHwWeekLabel;

  /// No description provided for @learnHwWeekClear.
  ///
  /// In en, this message translates to:
  /// **'You are all caught up this week.'**
  String get learnHwWeekClear;

  /// No description provided for @learnHwWeekOnlyLate.
  ///
  /// In en, this message translates to:
  /// **'{count, plural, =1{1 piece is late. Hand it in today.} other{{count} pieces are late. Hand them in today.}}'**
  String learnHwWeekOnlyLate(int count);

  /// No description provided for @learnHwWeekNext.
  ///
  /// In en, this message translates to:
  /// **'{count, plural, =1{1 piece due} other{{count} pieces due}}. Next is {subject}, {when}.'**
  String learnHwWeekNext(int count, String subject, String when);

  /// No description provided for @learnHwWeekDone.
  ///
  /// In en, this message translates to:
  /// **'{done} of {total} this week handed in'**
  String learnHwWeekDone(int done, int total);

  /// No description provided for @learnHwWeekLate.
  ///
  /// In en, this message translates to:
  /// **'{count, plural, =1{1 is overdue} other{{count} are overdue}}'**
  String learnHwWeekLate(int count);

  /// No description provided for @learnHwAssignment.
  ///
  /// In en, this message translates to:
  /// **'Assignment'**
  String get learnHwAssignment;

  /// No description provided for @learnHwHomework.
  ///
  /// In en, this message translates to:
  /// **'Homework'**
  String get learnHwHomework;

  /// No description provided for @learnHwNotFoundTitle.
  ///
  /// In en, this message translates to:
  /// **'This homework is not here any more'**
  String get learnHwNotFoundTitle;

  /// No description provided for @learnHwNotFoundBody.
  ///
  /// In en, this message translates to:
  /// **'The teacher may have taken it down. Pull down on the list to refresh it.'**
  String get learnHwNotFoundBody;

  /// No description provided for @learnHwOutOf.
  ///
  /// In en, this message translates to:
  /// **'Out of {max}'**
  String learnHwOutOf(int max);

  /// No description provided for @learnHwSetByOn.
  ///
  /// In en, this message translates to:
  /// **'Set by {name} on {day}'**
  String learnHwSetByOn(String name, String day);

  /// No description provided for @learnHwReturnedTitle.
  ///
  /// In en, this message translates to:
  /// **'Sent back to do again'**
  String get learnHwReturnedTitle;

  /// No description provided for @learnHwHandedInQueued.
  ///
  /// In en, this message translates to:
  /// **'Handed in on this phone'**
  String get learnHwHandedInQueued;

  /// No description provided for @learnHwHandedInAt.
  ///
  /// In en, this message translates to:
  /// **'Handed in {day}, {time}'**
  String learnHwHandedInAt(String day, String time);

  /// No description provided for @learnHwParentNotYet.
  ///
  /// In en, this message translates to:
  /// **'Not handed in yet.'**
  String get learnHwParentNotYet;

  /// No description provided for @learnHwResult.
  ///
  /// In en, this message translates to:
  /// **'Result'**
  String get learnHwResult;

  /// No description provided for @learnHwNoteBy.
  ///
  /// In en, this message translates to:
  /// **'From {name}'**
  String learnHwNoteBy(String name);

  /// No description provided for @learnHwAttachFailed.
  ///
  /// In en, this message translates to:
  /// **'Could not attach that. Try again.'**
  String get learnHwAttachFailed;

  /// No description provided for @learnHwYourAnswer.
  ///
  /// In en, this message translates to:
  /// **'Your answer'**
  String get learnHwYourAnswer;

  /// No description provided for @learnHwAnswerHint.
  ///
  /// In en, this message translates to:
  /// **'Type your answer, or add photos of your notebook'**
  String get learnHwAnswerHint;

  /// No description provided for @learnHwTakePhoto.
  ///
  /// In en, this message translates to:
  /// **'Take a photo'**
  String get learnHwTakePhoto;

  /// No description provided for @learnHwFromGallery.
  ///
  /// In en, this message translates to:
  /// **'Gallery'**
  String get learnHwFromGallery;

  /// No description provided for @learnHwAttachFile.
  ///
  /// In en, this message translates to:
  /// **'Attach a file'**
  String get learnHwAttachFile;

  /// No description provided for @learnHwDraftHint.
  ///
  /// In en, this message translates to:
  /// **'Your answer is saved on this phone as you go.'**
  String get learnHwDraftHint;

  /// No description provided for @learnHwDraftSaved.
  ///
  /// In en, this message translates to:
  /// **'Draft saved on this phone at {time}'**
  String learnHwDraftSaved(String time);

  /// No description provided for @learnHwLateNotice.
  ///
  /// In en, this message translates to:
  /// **'This is past its due date. Your teacher will see it was handed in late.'**
  String get learnHwLateNotice;

  /// No description provided for @learnHwHandIn.
  ///
  /// In en, this message translates to:
  /// **'Hand in'**
  String get learnHwHandIn;

  /// No description provided for @learnHwRemove.
  ///
  /// In en, this message translates to:
  /// **'Remove'**
  String get learnHwRemove;

  /// No description provided for @learnHwTeacherSubtitle.
  ///
  /// In en, this message translates to:
  /// **'Set, collect and mark'**
  String get learnHwTeacherSubtitle;

  /// No description provided for @learnHwTeacherPreview.
  ///
  /// In en, this message translates to:
  /// **'sample classes and hand-ins, so you can try marking. Nothing here reaches pupils.'**
  String get learnHwTeacherPreview;

  /// No description provided for @learnHwTeacherComingBody.
  ///
  /// In en, this message translates to:
  /// **'Setting and marking homework on the phone will appear here as soon as the school\'s system offers it.'**
  String get learnHwTeacherComingBody;

  /// No description provided for @learnMarkLabel.
  ///
  /// In en, this message translates to:
  /// **'Marking'**
  String get learnMarkLabel;

  /// No description provided for @learnMarkNone.
  ///
  /// In en, this message translates to:
  /// **'Nothing waiting to be marked.'**
  String get learnMarkNone;

  /// No description provided for @learnMarkNoneSupport.
  ///
  /// In en, this message translates to:
  /// **'New hand-ins will wait here for you.'**
  String get learnMarkNoneSupport;

  /// No description provided for @learnMarkWaiting.
  ///
  /// In en, this message translates to:
  /// **'{count, plural, =1{1 hand-in to mark} other{{count} hand-ins to mark}}, most on {title}.'**
  String learnMarkWaiting(int count, String title);

  /// No description provided for @learnMarkAcross.
  ///
  /// In en, this message translates to:
  /// **'{count, plural, =1{On 1 piece of homework} other{Across {count} pieces of homework}}'**
  String learnMarkAcross(int count);

  /// No description provided for @learnMarkStart.
  ///
  /// In en, this message translates to:
  /// **'Start marking'**
  String get learnMarkStart;

  /// No description provided for @learnMarkRing.
  ///
  /// In en, this message translates to:
  /// **'{marked} of {total} hand-ins marked'**
  String learnMarkRing(int marked, int total);

  /// No description provided for @learnHwSetNew.
  ///
  /// In en, this message translates to:
  /// **'Set homework'**
  String get learnHwSetNew;

  /// No description provided for @learnMarkSection.
  ///
  /// In en, this message translates to:
  /// **'To mark'**
  String get learnMarkSection;

  /// No description provided for @learnHwAllSet.
  ///
  /// In en, this message translates to:
  /// **'Everything you set'**
  String get learnHwAllSet;

  /// No description provided for @learnHwTeacherEmptyTitle.
  ///
  /// In en, this message translates to:
  /// **'No homework set yet'**
  String get learnHwTeacherEmptyTitle;

  /// No description provided for @learnHwTeacherEmptyBody.
  ///
  /// In en, this message translates to:
  /// **'Homework you set for your sections appears here, with who handed in and who is marked.'**
  String get learnHwTeacherEmptyBody;

  /// No description provided for @learnSetCounts.
  ///
  /// In en, this message translates to:
  /// **'{marked} marked · {toMark} to mark · {missing} not in'**
  String learnSetCounts(int marked, int toMark, int missing);

  /// No description provided for @learnMarkCount.
  ///
  /// In en, this message translates to:
  /// **'Mark {count}'**
  String learnMarkCount(int count);

  /// No description provided for @learnMarkTitle.
  ///
  /// In en, this message translates to:
  /// **'Marking'**
  String get learnMarkTitle;

  /// No description provided for @learnMarkPosition.
  ///
  /// In en, this message translates to:
  /// **'{index} of {total}'**
  String learnMarkPosition(int index, int total);

  /// No description provided for @learnMarkErrorTitle.
  ///
  /// In en, this message translates to:
  /// **'Could not load the hand-ins'**
  String get learnMarkErrorTitle;

  /// No description provided for @learnMarkEmptyTitle.
  ///
  /// In en, this message translates to:
  /// **'Nothing handed in yet'**
  String get learnMarkEmptyTitle;

  /// No description provided for @learnMarkEmptyBody.
  ///
  /// In en, this message translates to:
  /// **'Hand-ins arrive here as pupils send them, in the order they come.'**
  String get learnMarkEmptyBody;

  /// No description provided for @learnMarkSayWhy.
  ///
  /// In en, this message translates to:
  /// **'Write what to fix before sending it back.'**
  String get learnMarkSayWhy;

  /// No description provided for @learnMarkPhraseWell.
  ///
  /// In en, this message translates to:
  /// **'Well done.'**
  String get learnMarkPhraseWell;

  /// No description provided for @learnMarkPhraseWorking.
  ///
  /// In en, this message translates to:
  /// **'Show your working.'**
  String get learnMarkPhraseWorking;

  /// No description provided for @learnMarkPhraseNeat.
  ///
  /// In en, this message translates to:
  /// **'Neat and clear.'**
  String get learnMarkPhraseNeat;

  /// No description provided for @learnMarkPhraseCheck.
  ///
  /// In en, this message translates to:
  /// **'Check your answer again.'**
  String get learnMarkPhraseCheck;

  /// No description provided for @learnMarkPhraseSeeMe.
  ///
  /// In en, this message translates to:
  /// **'See me in class.'**
  String get learnMarkPhraseSeeMe;

  /// No description provided for @learnMarkLate.
  ///
  /// In en, this message translates to:
  /// **'Late'**
  String get learnMarkLate;

  /// No description provided for @learnMarkCheckedOnly.
  ///
  /// In en, this message translates to:
  /// **'Checked, not scored'**
  String get learnMarkCheckedOnly;

  /// No description provided for @learnMarkGive.
  ///
  /// In en, this message translates to:
  /// **'Marks'**
  String get learnMarkGive;

  /// No description provided for @learnMarkFeedbackHint.
  ///
  /// In en, this message translates to:
  /// **'A note for the pupil (optional)'**
  String get learnMarkFeedbackHint;

  /// No description provided for @learnMarkUpdate.
  ///
  /// In en, this message translates to:
  /// **'Update'**
  String get learnMarkUpdate;

  /// No description provided for @learnMarkSaveNext.
  ///
  /// In en, this message translates to:
  /// **'Save and next'**
  String get learnMarkSaveNext;

  /// No description provided for @learnMarkSendBack.
  ///
  /// In en, this message translates to:
  /// **'Send back to redo'**
  String get learnMarkSendBack;

  /// No description provided for @learnMarkLess.
  ///
  /// In en, this message translates to:
  /// **'One less'**
  String get learnMarkLess;

  /// No description provided for @learnMarkMore.
  ///
  /// In en, this message translates to:
  /// **'One more'**
  String get learnMarkMore;

  /// No description provided for @learnMarkAllDoneTitle.
  ///
  /// In en, this message translates to:
  /// **'All marked'**
  String get learnMarkAllDoneTitle;

  /// No description provided for @learnMarkSomeLeftTitle.
  ///
  /// In en, this message translates to:
  /// **'Some still to mark'**
  String get learnMarkSomeLeftTitle;

  /// No description provided for @learnMarkBack.
  ///
  /// In en, this message translates to:
  /// **'Back to homework'**
  String get learnMarkBack;

  /// No description provided for @learnSetDone.
  ///
  /// In en, this message translates to:
  /// **'Set for {sections}. Pupils see it once it is sent.'**
  String learnSetDone(String sections);

  /// No description provided for @learnSetOffline.
  ///
  /// In en, this message translates to:
  /// **'No connection. It will be set as soon as there is one.'**
  String get learnSetOffline;

  /// No description provided for @learnSetTitle.
  ///
  /// In en, this message translates to:
  /// **'What to do'**
  String get learnSetTitle;

  /// No description provided for @learnSetTitleHint.
  ///
  /// In en, this message translates to:
  /// **'Exercise 4.2, questions 1 to 8'**
  String get learnSetTitleHint;

  /// No description provided for @learnSetRequired.
  ///
  /// In en, this message translates to:
  /// **'Needed'**
  String get learnSetRequired;

  /// No description provided for @learnSetSubject.
  ///
  /// In en, this message translates to:
  /// **'Subject'**
  String get learnSetSubject;

  /// No description provided for @learnSetFor.
  ///
  /// In en, this message translates to:
  /// **'For'**
  String get learnSetFor;

  /// No description provided for @learnSetNoSections.
  ///
  /// In en, this message translates to:
  /// **'No sections on this phone yet. They arrive with the next sync.'**
  String get learnSetNoSections;

  /// No description provided for @learnSetPickSection.
  ///
  /// In en, this message translates to:
  /// **'Pick at least one section.'**
  String get learnSetPickSection;

  /// No description provided for @learnSetDue.
  ///
  /// In en, this message translates to:
  /// **'Due'**
  String get learnSetDue;

  /// No description provided for @learnSetMarks.
  ///
  /// In en, this message translates to:
  /// **'Out of'**
  String get learnSetMarks;

  /// No description provided for @learnSetNoMarks.
  ///
  /// In en, this message translates to:
  /// **'No marks'**
  String get learnSetNoMarks;

  /// No description provided for @learnSetHandIn.
  ///
  /// In en, this message translates to:
  /// **'Pupils hand in'**
  String get learnSetHandIn;

  /// No description provided for @learnSetFormatText.
  ///
  /// In en, this message translates to:
  /// **'Typed answer'**
  String get learnSetFormatText;

  /// No description provided for @learnSetFormatPhoto.
  ///
  /// In en, this message translates to:
  /// **'Photos'**
  String get learnSetFormatPhoto;

  /// No description provided for @learnSetFormatFile.
  ///
  /// In en, this message translates to:
  /// **'Files'**
  String get learnSetFormatFile;

  /// No description provided for @learnSetInstructions.
  ///
  /// In en, this message translates to:
  /// **'Instructions'**
  String get learnSetInstructions;

  /// No description provided for @learnSetInstructionsHint.
  ///
  /// In en, this message translates to:
  /// **'What a good answer looks like'**
  String get learnSetInstructionsHint;

  /// No description provided for @learnPracticeSubtitle.
  ///
  /// In en, this message translates to:
  /// **'A few minutes a day'**
  String get learnPracticeSubtitle;

  /// No description provided for @learnPracticeErrorTitle.
  ///
  /// In en, this message translates to:
  /// **'Could not load practice'**
  String get learnPracticeErrorTitle;

  /// No description provided for @learnPracticePreview.
  ///
  /// In en, this message translates to:
  /// **'sample practice sets, so you can try this screen. Your streak and scores stay on this phone.'**
  String get learnPracticePreview;

  /// No description provided for @learnPracticeComingTitle.
  ///
  /// In en, this message translates to:
  /// **'Practice is coming to the app'**
  String get learnPracticeComingTitle;

  /// No description provided for @learnPracticeComingBody.
  ///
  /// In en, this message translates to:
  /// **'Practice sets from your teachers will appear here as soon as the school\'s system offers them.'**
  String get learnPracticeComingBody;

  /// No description provided for @learnPracticeSuggested.
  ///
  /// In en, this message translates to:
  /// **'Suggested for you'**
  String get learnPracticeSuggested;

  /// No description provided for @learnPracticeFromTeachers.
  ///
  /// In en, this message translates to:
  /// **'From your teachers'**
  String get learnPracticeFromTeachers;

  /// No description provided for @learnPracticeEmptyTitle.
  ///
  /// In en, this message translates to:
  /// **'No practice sets yet'**
  String get learnPracticeEmptyTitle;

  /// No description provided for @learnPracticeEmptyBody.
  ///
  /// In en, this message translates to:
  /// **'When your teachers share practice, it appears here. A few minutes a day builds a streak.'**
  String get learnPracticeEmptyBody;

  /// No description provided for @learnPracticeBadges.
  ///
  /// In en, this message translates to:
  /// **'Badges'**
  String get learnPracticeBadges;

  /// No description provided for @learnPracticeStreakLabel.
  ///
  /// In en, this message translates to:
  /// **'Your practice streak'**
  String get learnPracticeStreakLabel;

  /// No description provided for @learnPracticeStreakStart.
  ///
  /// In en, this message translates to:
  /// **'Practise today to start a streak.'**
  String get learnPracticeStreakStart;

  /// No description provided for @learnPracticeStreakKept.
  ///
  /// In en, this message translates to:
  /// **'{days, plural, =1{Day 1 done. Come back tomorrow!} other{{days} days in a row. Kept for today!}}'**
  String learnPracticeStreakKept(int days);

  /// No description provided for @learnPracticeStreakKeep.
  ///
  /// In en, this message translates to:
  /// **'{days, plural, =1{Practise today to make it 2 days.} other{Practise today to keep your {days} days going.}}'**
  String learnPracticeStreakKeep(int days);

  /// No description provided for @learnPracticeNow.
  ///
  /// In en, this message translates to:
  /// **'Practise now · {minutes} min'**
  String learnPracticeNow(int minutes);

  /// No description provided for @learnPracticeDayDone.
  ///
  /// In en, this message translates to:
  /// **'{day}: practised'**
  String learnPracticeDayDone(String day);

  /// No description provided for @learnPracticeDayNot.
  ///
  /// In en, this message translates to:
  /// **'{day}: no practice'**
  String learnPracticeDayNot(String day);

  /// No description provided for @learnPracticeWeekLabel.
  ///
  /// In en, this message translates to:
  /// **'Practice · this week'**
  String get learnPracticeWeekLabel;

  /// No description provided for @learnPracticeWeekNone.
  ///
  /// In en, this message translates to:
  /// **'No right answers yet this week.'**
  String get learnPracticeWeekNone;

  /// No description provided for @learnPracticeWeekRight.
  ///
  /// In en, this message translates to:
  /// **'{count, plural, =1{1 right answer this week.} other{{count} right answers this week.}}'**
  String learnPracticeWeekRight(int count);

  /// No description provided for @learnPracticeWeekHint.
  ///
  /// In en, this message translates to:
  /// **'One short set a day adds up fast.'**
  String get learnPracticeWeekHint;

  /// No description provided for @learnPracticeWeekVs.
  ///
  /// In en, this message translates to:
  /// **'Last week: {count}'**
  String learnPracticeWeekVs(int count);

  /// No description provided for @learnPracticeSize.
  ///
  /// In en, this message translates to:
  /// **'{count, plural, =1{1 question} other{{count} questions}} · about {minutes} min'**
  String learnPracticeSize(int count, int minutes);

  /// No description provided for @learnPracticeNew.
  ///
  /// In en, this message translates to:
  /// **'New'**
  String get learnPracticeNew;

  /// No description provided for @learnPracticeBest.
  ///
  /// In en, this message translates to:
  /// **'Best score {percent} percent'**
  String learnPracticeBest(int percent);

  /// No description provided for @learnPracticeStart.
  ///
  /// In en, this message translates to:
  /// **'Start'**
  String get learnPracticeStart;

  /// No description provided for @learnPracticeAgain.
  ///
  /// In en, this message translates to:
  /// **'Try again'**
  String get learnPracticeAgain;

  /// No description provided for @learnBadgeFirst.
  ///
  /// In en, this message translates to:
  /// **'First set'**
  String get learnBadgeFirst;

  /// No description provided for @learnBadgeStreak3.
  ///
  /// In en, this message translates to:
  /// **'3 days in a row'**
  String get learnBadgeStreak3;

  /// No description provided for @learnBadgePerfect.
  ///
  /// In en, this message translates to:
  /// **'Perfect score'**
  String get learnBadgePerfect;

  /// No description provided for @learnBadgeStreak7.
  ///
  /// In en, this message translates to:
  /// **'7 days in a row'**
  String get learnBadgeStreak7;

  /// No description provided for @learnPracticeRight.
  ///
  /// In en, this message translates to:
  /// **'Right!'**
  String get learnPracticeRight;

  /// No description provided for @learnPracticeWrong.
  ///
  /// In en, this message translates to:
  /// **'Not quite. The answer is {answer}.'**
  String learnPracticeWrong(String answer);

  /// No description provided for @learnPracticePerfect.
  ///
  /// In en, this message translates to:
  /// **'Perfect score!'**
  String get learnPracticePerfect;

  /// No description provided for @learnPracticeGreat.
  ///
  /// In en, this message translates to:
  /// **'Great work!'**
  String get learnPracticeGreat;

  /// No description provided for @learnPracticeCelebrate.
  ///
  /// In en, this message translates to:
  /// **'{correct} of {total} right. {streak, plural, =0{Keep going!} =1{Day 1 of your streak.} other{{streak} days in a row.}}'**
  String learnPracticeCelebrate(int correct, int total, int streak);

  /// No description provided for @learnPracticeStreakGrew.
  ///
  /// In en, this message translates to:
  /// **'{days} days in a row!'**
  String learnPracticeStreakGrew(int days);

  /// No description provided for @learnPracticeQuestionOf.
  ///
  /// In en, this message translates to:
  /// **'Question {index} of {total}'**
  String learnPracticeQuestionOf(int index, int total);

  /// No description provided for @learnPracticeGoneTitle.
  ///
  /// In en, this message translates to:
  /// **'This set is not here any more'**
  String get learnPracticeGoneTitle;

  /// No description provided for @learnPracticeGoneBody.
  ///
  /// In en, this message translates to:
  /// **'Go back to Practice to see what is there now.'**
  String get learnPracticeGoneBody;

  /// No description provided for @learnPracticeSeeScore.
  ///
  /// In en, this message translates to:
  /// **'See my score'**
  String get learnPracticeSeeScore;

  /// No description provided for @learnPracticeNext.
  ///
  /// In en, this message translates to:
  /// **'Next question'**
  String get learnPracticeNext;

  /// No description provided for @learnPracticeKept.
  ///
  /// In en, this message translates to:
  /// **'Answer saved. You will see what was right when you finish.'**
  String get learnPracticeKept;

  /// No description provided for @learnPracticeQueuedTitle.
  ///
  /// In en, this message translates to:
  /// **'Saved on this phone'**
  String get learnPracticeQueuedTitle;

  /// No description provided for @learnPracticeQueuedBody.
  ///
  /// In en, this message translates to:
  /// **'There is no signal right now. Your answers will be sent and marked as soon as you are back online, and your score will be here then.'**
  String get learnPracticeQueuedBody;

  /// No description provided for @learnPracticeRightAnswer.
  ///
  /// In en, this message translates to:
  /// **'the right answer'**
  String get learnPracticeRightAnswer;

  /// No description provided for @learnPracticeYourAnswer.
  ///
  /// In en, this message translates to:
  /// **'your answer'**
  String get learnPracticeYourAnswer;

  /// No description provided for @learnPracticeScore.
  ///
  /// In en, this message translates to:
  /// **'{correct} of {total} right'**
  String learnPracticeScore(int correct, int total);

  /// No description provided for @learnPracticeFirstGo.
  ///
  /// In en, this message translates to:
  /// **'Your first go at this set.'**
  String get learnPracticeFirstGo;

  /// No description provided for @learnPracticeNewBest.
  ///
  /// In en, this message translates to:
  /// **'A new best! Before, it was {percent}%.'**
  String learnPracticeNewBest(int percent);

  /// No description provided for @learnPracticeBestWas.
  ///
  /// In en, this message translates to:
  /// **'Your best is {percent}%.'**
  String learnPracticeBestWas(int percent);

  /// No description provided for @learnPracticeLookAgain.
  ///
  /// In en, this message translates to:
  /// **'Worth another look'**
  String get learnPracticeLookAgain;

  /// No description provided for @learnPracticeAnswerIs.
  ///
  /// In en, this message translates to:
  /// **'Answer: {answer}'**
  String learnPracticeAnswerIs(String answer);

  /// No description provided for @learnLibTitle.
  ///
  /// In en, this message translates to:
  /// **'Library'**
  String get learnLibTitle;

  /// No description provided for @learnLibAll.
  ///
  /// In en, this message translates to:
  /// **'All'**
  String get learnLibAll;

  /// No description provided for @learnLibVideos.
  ///
  /// In en, this message translates to:
  /// **'Videos'**
  String get learnLibVideos;

  /// No description provided for @learnLibNotes.
  ///
  /// In en, this message translates to:
  /// **'Notes'**
  String get learnLibNotes;

  /// No description provided for @learnLibQuestions.
  ///
  /// In en, this message translates to:
  /// **'Question banks'**
  String get learnLibQuestions;

  /// No description provided for @learnLibSearchHint.
  ///
  /// In en, this message translates to:
  /// **'Search the library'**
  String get learnLibSearchHint;

  /// No description provided for @learnLibErrorTitle.
  ///
  /// In en, this message translates to:
  /// **'Could not load the library'**
  String get learnLibErrorTitle;

  /// No description provided for @learnLibOfflineBody.
  ///
  /// In en, this message translates to:
  /// **'The library will show here when the connection is back. Notes you save can be read with no signal.'**
  String get learnLibOfflineBody;

  /// No description provided for @learnLibOfflineSaved.
  ///
  /// In en, this message translates to:
  /// **'You are offline. What is saved on this phone is above, ready to read.'**
  String get learnLibOfflineSaved;

  /// No description provided for @learnLibNoMatchTitle.
  ///
  /// In en, this message translates to:
  /// **'Nothing matches'**
  String get learnLibNoMatchTitle;

  /// No description provided for @learnLibNoMatchBody.
  ///
  /// In en, this message translates to:
  /// **'Try other words, or fewer filters.'**
  String get learnLibNoMatchBody;

  /// No description provided for @learnLibEmptyTitle.
  ///
  /// In en, this message translates to:
  /// **'The library is empty'**
  String get learnLibEmptyTitle;

  /// No description provided for @learnLibEmptyBody.
  ///
  /// In en, this message translates to:
  /// **'Videos and notes from teachers appear here once the school approves them.'**
  String get learnLibEmptyBody;

  /// No description provided for @learnLibSaved.
  ///
  /// In en, this message translates to:
  /// **'Saved on this phone · {count}'**
  String learnLibSaved(int count);

  /// No description provided for @learnLibSavedMeta.
  ///
  /// In en, this message translates to:
  /// **'Reads offline · {size}'**
  String learnLibSavedMeta(String size);

  /// No description provided for @learnLibPending.
  ///
  /// In en, this message translates to:
  /// **'Awaiting review'**
  String get learnLibPending;

  /// No description provided for @learnLibRejected.
  ///
  /// In en, this message translates to:
  /// **'Turned down'**
  String get learnLibRejected;

  /// No description provided for @learnLibSavedLabel.
  ///
  /// In en, this message translates to:
  /// **'Saved on this phone'**
  String get learnLibSavedLabel;

  /// No description provided for @learnLibAi.
  ///
  /// In en, this message translates to:
  /// **'AI notes'**
  String get learnLibAi;

  /// No description provided for @learnLibKindVideo.
  ///
  /// In en, this message translates to:
  /// **'Video'**
  String get learnLibKindVideo;

  /// No description provided for @learnLibKindNotes.
  ///
  /// In en, this message translates to:
  /// **'Notes'**
  String get learnLibKindNotes;

  /// No description provided for @learnLibKindQuestions.
  ///
  /// In en, this message translates to:
  /// **'Question bank'**
  String get learnLibKindQuestions;

  /// No description provided for @learnLibKindPack.
  ///
  /// In en, this message translates to:
  /// **'Pack'**
  String get learnLibKindPack;

  /// No description provided for @learnLibKindCheckpoint.
  ///
  /// In en, this message translates to:
  /// **'Checkpoint'**
  String get learnLibKindCheckpoint;

  /// No description provided for @learnLibItemErrorTitle.
  ///
  /// In en, this message translates to:
  /// **'Could not open this'**
  String get learnLibItemErrorTitle;

  /// No description provided for @learnLibSaveOffline.
  ///
  /// In en, this message translates to:
  /// **'No connection. Saving needs one, just once.'**
  String get learnLibSaveOffline;

  /// No description provided for @learnLibPremium.
  ///
  /// In en, this message translates to:
  /// **'This is part of a paid course. A seat on the course opens it.'**
  String get learnLibPremium;

  /// No description provided for @learnLibSaveFailed.
  ///
  /// In en, this message translates to:
  /// **'Could not save it. Try again in a moment.'**
  String get learnLibSaveFailed;

  /// No description provided for @learnLibPremiumPill.
  ///
  /// In en, this message translates to:
  /// **'Course'**
  String get learnLibPremiumPill;

  /// No description provided for @learnLibBy.
  ///
  /// In en, this message translates to:
  /// **'By {name}'**
  String learnLibBy(String name);

  /// No description provided for @learnLibApprovedBy.
  ///
  /// In en, this message translates to:
  /// **'Made by AI, checked and approved by {name}'**
  String learnLibApprovedBy(String name);

  /// No description provided for @learnLibPendingBody.
  ///
  /// In en, this message translates to:
  /// **'Waiting for the school to review it. Pupils and parents cannot see it yet.'**
  String get learnLibPendingBody;

  /// No description provided for @learnLibRejectedTitle.
  ///
  /// In en, this message translates to:
  /// **'Turned down in review'**
  String get learnLibRejectedTitle;

  /// No description provided for @learnLibProgressLabel.
  ///
  /// In en, this message translates to:
  /// **'On this phone'**
  String get learnLibProgressLabel;

  /// No description provided for @learnLibProgressDone.
  ///
  /// In en, this message translates to:
  /// **'Watched to the end.'**
  String get learnLibProgressDone;

  /// No description provided for @learnLibProgressAt.
  ///
  /// In en, this message translates to:
  /// **'Watched up to {time}.'**
  String learnLibProgressAt(String time);

  /// No description provided for @learnLibNoMedia.
  ///
  /// In en, this message translates to:
  /// **'The file has not been uploaded yet, so there is nothing to open.'**
  String get learnLibNoMedia;

  /// No description provided for @learnLibWatch.
  ///
  /// In en, this message translates to:
  /// **'Watch'**
  String get learnLibWatch;

  /// No description provided for @learnLibResume.
  ///
  /// In en, this message translates to:
  /// **'Carry on watching'**
  String get learnLibResume;

  /// No description provided for @learnLibRead.
  ///
  /// In en, this message translates to:
  /// **'Read'**
  String get learnLibRead;

  /// No description provided for @learnLibSaveAndRead.
  ///
  /// In en, this message translates to:
  /// **'Save and read'**
  String get learnLibSaveAndRead;

  /// No description provided for @learnLibRemove.
  ///
  /// In en, this message translates to:
  /// **'Remove from this phone'**
  String get learnLibRemove;

  /// No description provided for @learnLibSaveHint.
  ///
  /// In en, this message translates to:
  /// **'Saved notes open with no signal, until you remove them or sign out.'**
  String get learnLibSaveHint;

  /// No description provided for @learnLibSearchInside.
  ///
  /// In en, this message translates to:
  /// **'Search inside this lesson'**
  String get learnLibSearchInside;

  /// No description provided for @learnLibSearchInsideHint.
  ///
  /// In en, this message translates to:
  /// **'A word the teacher said'**
  String get learnLibSearchInsideHint;

  /// No description provided for @learnLibSearchNone.
  ///
  /// In en, this message translates to:
  /// **'Nothing in this lesson matches.'**
  String get learnLibSearchNone;

  /// No description provided for @learnLibReaderTitle.
  ///
  /// In en, this message translates to:
  /// **'Reader'**
  String get learnLibReaderTitle;

  /// No description provided for @learnLibReaderPages.
  ///
  /// In en, this message translates to:
  /// **'{count, plural, =1{1 page} other{{count} pages}} · saved on this phone'**
  String learnLibReaderPages(int count);

  /// No description provided for @learnLibReaderPage.
  ///
  /// In en, this message translates to:
  /// **'Page {page} of {total}'**
  String learnLibReaderPage(int page, int total);

  /// No description provided for @learnLibNotSavedTitle.
  ///
  /// In en, this message translates to:
  /// **'Not saved on this phone'**
  String get learnLibNotSavedTitle;

  /// No description provided for @learnLibNotSavedBody.
  ///
  /// In en, this message translates to:
  /// **'Open it from the library and save it to read here.'**
  String get learnLibNotSavedBody;

  /// No description provided for @learnLibCannotShowTitle.
  ///
  /// In en, this message translates to:
  /// **'This phone cannot show it here'**
  String get learnLibCannotShowTitle;

  /// No description provided for @learnLibCannotShowBody.
  ///
  /// In en, this message translates to:
  /// **'It is saved, but it is not a kind of file the app can open yet.'**
  String get learnLibCannotShowBody;

  /// No description provided for @learnLibReaderError.
  ///
  /// In en, this message translates to:
  /// **'Could not open the pages'**
  String get learnLibReaderError;

  /// No description provided for @learnAgoNow.
  ///
  /// In en, this message translates to:
  /// **'now'**
  String get learnAgoNow;

  /// No description provided for @learnAgoMinutes.
  ///
  /// In en, this message translates to:
  /// **'{count} m'**
  String learnAgoMinutes(int count);

  /// No description provided for @learnAgoHours.
  ///
  /// In en, this message translates to:
  /// **'{count} h'**
  String learnAgoHours(int count);

  /// No description provided for @learnAgoDays.
  ///
  /// In en, this message translates to:
  /// **'{count} d'**
  String learnAgoDays(int count);

  /// No description provided for @learnDoubtAsk.
  ///
  /// In en, this message translates to:
  /// **'Ask a doubt'**
  String get learnDoubtAsk;

  /// No description provided for @learnDoubtAskSubtitle.
  ///
  /// In en, this message translates to:
  /// **'Your teacher answers in the class channel. Classmates can see it too.'**
  String get learnDoubtAskSubtitle;

  /// No description provided for @learnDoubtErrorTitle.
  ///
  /// In en, this message translates to:
  /// **'Could not load the doubts'**
  String get learnDoubtErrorTitle;

  /// No description provided for @learnDoubtOpen.
  ///
  /// In en, this message translates to:
  /// **'Open · {count}'**
  String learnDoubtOpen(int count);

  /// No description provided for @learnDoubtAnswered.
  ///
  /// In en, this message translates to:
  /// **'Answered · {count}'**
  String learnDoubtAnswered(int count);

  /// No description provided for @learnDoubtWaiting.
  ///
  /// In en, this message translates to:
  /// **'Waiting groups · {count}'**
  String learnDoubtWaiting(int count);

  /// No description provided for @learnDoubtNoneOpenTitle.
  ///
  /// In en, this message translates to:
  /// **'No open doubts'**
  String get learnDoubtNoneOpenTitle;

  /// No description provided for @learnDoubtNoneOpenBody.
  ///
  /// In en, this message translates to:
  /// **'Stuck on something? Ask - your teacher answers here.'**
  String get learnDoubtNoneOpenBody;

  /// No description provided for @learnDoubtNoneOpenStaff.
  ///
  /// In en, this message translates to:
  /// **'Every doubt in your channels has an answer.'**
  String get learnDoubtNoneOpenStaff;

  /// No description provided for @learnDoubtNoneAnsweredTitle.
  ///
  /// In en, this message translates to:
  /// **'Nothing answered yet'**
  String get learnDoubtNoneAnsweredTitle;

  /// No description provided for @learnDoubtNoneAnsweredBody.
  ///
  /// In en, this message translates to:
  /// **'Doubts move here once a teacher has replied.'**
  String get learnDoubtNoneAnsweredBody;

  /// No description provided for @learnDoubtYours.
  ///
  /// In en, this message translates to:
  /// **'You asked'**
  String get learnDoubtYours;

  /// No description provided for @learnDoubtAnsweredPill.
  ///
  /// In en, this message translates to:
  /// **'Answered'**
  String get learnDoubtAnsweredPill;

  /// No description provided for @learnDoubtOpenPill.
  ///
  /// In en, this message translates to:
  /// **'Open'**
  String get learnDoubtOpenPill;

  /// No description provided for @learnGroupTakenOn.
  ///
  /// In en, this message translates to:
  /// **'You are now moderating {name}.'**
  String learnGroupTakenOn(String name);

  /// No description provided for @learnNeedsConnection.
  ///
  /// In en, this message translates to:
  /// **'This needs a connection. Try again when you are back online.'**
  String get learnNeedsConnection;

  /// No description provided for @learnGroupTakeOnFailed.
  ///
  /// In en, this message translates to:
  /// **'Could not take it on. Someone may have already.'**
  String get learnGroupTakeOnFailed;

  /// No description provided for @learnGroupNoneWaitingTitle.
  ///
  /// In en, this message translates to:
  /// **'No groups waiting'**
  String get learnGroupNoneWaitingTitle;

  /// No description provided for @learnGroupNoneWaitingBody.
  ///
  /// In en, this message translates to:
  /// **'When pupils ask for a study group, it waits here for a teacher.'**
  String get learnGroupNoneWaitingBody;

  /// No description provided for @learnGroupTakeOnHint.
  ///
  /// In en, this message translates to:
  /// **'Taking it on seats you as its moderator. It opens for messages then.'**
  String get learnGroupTakeOnHint;

  /// No description provided for @learnGroupTakeOn.
  ///
  /// In en, this message translates to:
  /// **'Take it on'**
  String get learnGroupTakeOn;

  /// No description provided for @learnDoubtAsked.
  ///
  /// In en, this message translates to:
  /// **'Asked. It shows in your doubts until a teacher answers.'**
  String get learnDoubtAsked;

  /// No description provided for @learnDoubtNowhereTitle.
  ///
  /// In en, this message translates to:
  /// **'No class channel yet'**
  String get learnDoubtNowhereTitle;

  /// No description provided for @learnDoubtNowhereBody.
  ///
  /// In en, this message translates to:
  /// **'Doubts are asked in your class channel. The school adds you to it.'**
  String get learnDoubtNowhereBody;

  /// No description provided for @learnDoubtHint.
  ///
  /// In en, this message translates to:
  /// **'What are you stuck on? Say which question or page.'**
  String get learnDoubtHint;

  /// No description provided for @learnDoubtSend.
  ///
  /// In en, this message translates to:
  /// **'Ask'**
  String get learnDoubtSend;

  /// No description provided for @learnDoubtTitle.
  ///
  /// In en, this message translates to:
  /// **'Doubt'**
  String get learnDoubtTitle;

  /// No description provided for @learnDoubtGoneTitle.
  ///
  /// In en, this message translates to:
  /// **'This doubt is not here any more'**
  String get learnDoubtGoneTitle;

  /// No description provided for @learnDoubtGoneBody.
  ///
  /// In en, this message translates to:
  /// **'It may have been taken back. Go back to see the others.'**
  String get learnDoubtGoneBody;

  /// No description provided for @learnGroupModeratedBy.
  ///
  /// In en, this message translates to:
  /// **'Moderated by {name}. Teachers and the school office can read this.'**
  String learnGroupModeratedBy(String name);

  /// No description provided for @learnDoubtNoAnswerYet.
  ///
  /// In en, this message translates to:
  /// **'No answer yet. Your teacher has been told.'**
  String get learnDoubtNoAnswerYet;

  /// No description provided for @learnGroupReadOnlyTitle.
  ///
  /// In en, this message translates to:
  /// **'You can read this'**
  String get learnGroupReadOnlyTitle;

  /// No description provided for @learnGroupReadOnlyBody.
  ///
  /// In en, this message translates to:
  /// **'Only members of this group post here.'**
  String get learnGroupReadOnlyBody;

  /// No description provided for @learnGroupArchivedTitle.
  ///
  /// In en, this message translates to:
  /// **'This group has ended'**
  String get learnGroupArchivedTitle;

  /// No description provided for @learnGroupArchivedBody.
  ///
  /// In en, this message translates to:
  /// **'Its messages stay here to read.'**
  String get learnGroupArchivedBody;

  /// No description provided for @learnGroupMessageActions.
  ///
  /// In en, this message translates to:
  /// **'Message'**
  String get learnGroupMessageActions;

  /// No description provided for @learnGroupReply.
  ///
  /// In en, this message translates to:
  /// **'Reply'**
  String get learnGroupReply;

  /// No description provided for @learnGroupWithdraw.
  ///
  /// In en, this message translates to:
  /// **'Take back this message'**
  String get learnGroupWithdraw;

  /// No description provided for @learnGroupWithdrawHint.
  ///
  /// In en, this message translates to:
  /// **'As the moderator. Its place stays, its words go.'**
  String get learnGroupWithdrawHint;

  /// No description provided for @learnGroupWithdrawWhy.
  ///
  /// In en, this message translates to:
  /// **'Say why. It is kept with the record.'**
  String get learnGroupWithdrawWhy;

  /// No description provided for @learnGroupWithdrawReasonHint.
  ///
  /// In en, this message translates to:
  /// **'For example: shared a phone number'**
  String get learnGroupWithdrawReasonHint;

  /// No description provided for @learnGroupWithdrawn.
  ///
  /// In en, this message translates to:
  /// **'Message taken back.'**
  String get learnGroupWithdrawn;

  /// No description provided for @learnGroupWithdrawFailed.
  ///
  /// In en, this message translates to:
  /// **'Could not take it back. Try again.'**
  String get learnGroupWithdrawFailed;

  /// No description provided for @learnGroupTitle.
  ///
  /// In en, this message translates to:
  /// **'Study group'**
  String get learnGroupTitle;

  /// No description provided for @learnGroupErrorTitle.
  ///
  /// In en, this message translates to:
  /// **'Could not load the groups'**
  String get learnGroupErrorTitle;

  /// No description provided for @learnGroupEmptyTitle.
  ///
  /// In en, this message translates to:
  /// **'No messages yet'**
  String get learnGroupEmptyTitle;

  /// No description provided for @learnGroupEmptyBody.
  ///
  /// In en, this message translates to:
  /// **'Say hello, or share what you are working on.'**
  String get learnGroupEmptyBody;

  /// No description provided for @learnGroupSendFailed.
  ///
  /// In en, this message translates to:
  /// **'A message did not send.'**
  String get learnGroupSendFailed;

  /// No description provided for @learnGroupRequest.
  ///
  /// In en, this message translates to:
  /// **'Ask for a study group'**
  String get learnGroupRequest;

  /// No description provided for @learnGroupNoneTitle.
  ///
  /// In en, this message translates to:
  /// **'No groups yet'**
  String get learnGroupNoneTitle;

  /// No description provided for @learnGroupNoneBody.
  ///
  /// In en, this message translates to:
  /// **'Study groups are moderated by a teacher. Ask the school for one.'**
  String get learnGroupNoneBody;

  /// No description provided for @learnGroupNoneStaff.
  ///
  /// In en, this message translates to:
  /// **'Groups and class channels you are part of appear here.'**
  String get learnGroupNoneStaff;

  /// No description provided for @learnGroupClassChannel.
  ///
  /// In en, this message translates to:
  /// **'Class channel'**
  String get learnGroupClassChannel;

  /// No description provided for @learnGroupStudyGroup.
  ///
  /// In en, this message translates to:
  /// **'Study group'**
  String get learnGroupStudyGroup;

  /// No description provided for @learnGroupWaitingSection.
  ///
  /// In en, this message translates to:
  /// **'Waiting for a teacher'**
  String get learnGroupWaitingSection;

  /// No description provided for @learnGroupRequestSubtitle.
  ///
  /// In en, this message translates to:
  /// **'A teacher takes it on and moderates it. Until then it stays empty.'**
  String get learnGroupRequestSubtitle;

  /// No description provided for @learnGroupRequested.
  ///
  /// In en, this message translates to:
  /// **'Asked. A teacher will take it on.'**
  String get learnGroupRequested;

  /// No description provided for @learnGroupRequestFailed.
  ///
  /// In en, this message translates to:
  /// **'Could not ask for it. Try again.'**
  String get learnGroupRequestFailed;

  /// No description provided for @learnGroupNoCampus.
  ///
  /// In en, this message translates to:
  /// **'A study group belongs to your campus, and this account is not in a class channel there yet.'**
  String get learnGroupNoCampus;

  /// No description provided for @learnGroupName.
  ///
  /// In en, this message translates to:
  /// **'Name'**
  String get learnGroupName;

  /// No description provided for @learnGroupNameHint.
  ///
  /// In en, this message translates to:
  /// **'Board practice · Class 10'**
  String get learnGroupNameHint;

  /// No description provided for @learnGroupTopic.
  ///
  /// In en, this message translates to:
  /// **'What it is for'**
  String get learnGroupTopic;

  /// No description provided for @learnGroupTopicHint.
  ///
  /// In en, this message translates to:
  /// **'Weekend practice before the boards'**
  String get learnGroupTopicHint;

  /// No description provided for @learnGroupRequestNote.
  ///
  /// In en, this message translates to:
  /// **'Every study group is moderated by a teacher, who can read every message.'**
  String get learnGroupRequestNote;

  /// No description provided for @learnGroupRequestSend.
  ///
  /// In en, this message translates to:
  /// **'Send the request'**
  String get learnGroupRequestSend;

  /// No description provided for @learnCoursesErrorTitle.
  ///
  /// In en, this message translates to:
  /// **'Could not load the courses'**
  String get learnCoursesErrorTitle;

  /// No description provided for @learnCoursesNoneSelf.
  ///
  /// In en, this message translates to:
  /// **'You are not on a course yet'**
  String get learnCoursesNoneSelf;

  /// No description provided for @learnCoursesNone.
  ///
  /// In en, this message translates to:
  /// **'{name} is not on a course yet'**
  String learnCoursesNone(String name);

  /// No description provided for @learnCoursesNoneBody.
  ///
  /// In en, this message translates to:
  /// **'Courses the school enrols the class on, and any you buy, appear here with their progress.'**
  String get learnCoursesNoneBody;

  /// No description provided for @learnCourseTitle.
  ///
  /// In en, this message translates to:
  /// **'Course'**
  String get learnCourseTitle;

  /// No description provided for @learnLessonByLesson.
  ///
  /// In en, this message translates to:
  /// **'Lesson by lesson'**
  String get learnLessonByLesson;

  /// No description provided for @learnCourseSoFar.
  ///
  /// In en, this message translates to:
  /// **'So far'**
  String get learnCourseSoFar;

  /// No description provided for @learnCourseAllDone.
  ///
  /// In en, this message translates to:
  /// **'Every required lesson is done.'**
  String get learnCourseAllDone;

  /// No description provided for @learnCourseDone.
  ///
  /// In en, this message translates to:
  /// **'{done} of {total} required lessons done.'**
  String learnCourseDone(int done, int total);

  /// No description provided for @learnCourseNext.
  ///
  /// In en, this message translates to:
  /// **'Next: {title}'**
  String learnCourseNext(String title);

  /// No description provided for @learnCourseCountsNote.
  ///
  /// In en, this message translates to:
  /// **'A lesson finished in another course counts here too.'**
  String get learnCourseCountsNote;

  /// No description provided for @learnStepDone.
  ///
  /// In en, this message translates to:
  /// **'Done'**
  String get learnStepDone;

  /// No description provided for @learnStepScored.
  ///
  /// In en, this message translates to:
  /// **'Done · {percent}%'**
  String learnStepScored(int percent);

  /// No description provided for @learnStepStarted.
  ///
  /// In en, this message translates to:
  /// **'Started · {minutes} min watched'**
  String learnStepStarted(int minutes);

  /// No description provided for @learnStepNotStarted.
  ///
  /// In en, this message translates to:
  /// **'Not started'**
  String get learnStepNotStarted;

  /// No description provided for @learnParentSubtitle.
  ///
  /// In en, this message translates to:
  /// **'Homework, scores and courses'**
  String get learnParentSubtitle;

  /// No description provided for @learnParentPreview.
  ///
  /// In en, this message translates to:
  /// **'the homework here is sample data while the school\'s system does not offer it. The courses are real.'**
  String get learnParentPreview;

  /// No description provided for @learnParentHwComing.
  ///
  /// In en, this message translates to:
  /// **'{name}\'s homework will show here as soon as the school\'s system offers it.'**
  String learnParentHwComing(String name);

  /// No description provided for @learnParentHomework.
  ///
  /// In en, this message translates to:
  /// **'{name}\'s homework'**
  String learnParentHomework(String name);

  /// No description provided for @learnParentCourses.
  ///
  /// In en, this message translates to:
  /// **'{name}\'s courses'**
  String learnParentCourses(String name);

  /// No description provided for @learnParentAllDone.
  ///
  /// In en, this message translates to:
  /// **'{name} has nothing due. All caught up.'**
  String learnParentAllDone(String name);

  /// No description provided for @learnParentOverdue.
  ///
  /// In en, this message translates to:
  /// **'{count, plural, =1{{name} has 1 piece of homework overdue.} other{{name} has {count} pieces of homework overdue.}}'**
  String learnParentOverdue(String name, int count);

  /// No description provided for @learnParentDue.
  ///
  /// In en, this message translates to:
  /// **'{count, plural, =0{{name} has nothing due this week.} =1{{name} has 1 piece of homework due this week.} other{{name} has {count} pieces of homework due this week.}}'**
  String learnParentDue(String name, int count);

  /// No description provided for @learnParentNext.
  ///
  /// In en, this message translates to:
  /// **'Next: {subject}, {when}'**
  String learnParentNext(String subject, String when);

  /// No description provided for @learnParentScoresLabel.
  ///
  /// In en, this message translates to:
  /// **'Homework scores'**
  String get learnParentScoresLabel;

  /// No description provided for @learnParentAverage.
  ///
  /// In en, this message translates to:
  /// **'{name} averaged {percent}% on marked homework.'**
  String learnParentAverage(String name, int percent);

  /// No description provided for @learnParentAcross.
  ///
  /// In en, this message translates to:
  /// **'{count, plural, =1{Across 1 marked piece} other{Across {count} marked pieces}}'**
  String learnParentAcross(int count);

  /// No description provided for @learnParentCoursesLabel.
  ///
  /// In en, this message translates to:
  /// **'Courses'**
  String get learnParentCoursesLabel;

  /// No description provided for @learnParentLessons.
  ///
  /// In en, this message translates to:
  /// **'{name} has done {done} of {total} required lessons.'**
  String learnParentLessons(String name, int done, int total);

  /// No description provided for @learnParentCourseCounts.
  ///
  /// In en, this message translates to:
  /// **'{active} in progress · {finished} finished'**
  String learnParentCourseCounts(int active, int finished);

  /// No description provided for @learnCoursesTab.
  ///
  /// In en, this message translates to:
  /// **'Courses'**
  String get learnCoursesTab;

  /// No description provided for @learnDoubtsTab.
  ///
  /// In en, this message translates to:
  /// **'Doubts'**
  String get learnDoubtsTab;

  /// No description provided for @learnGroupsTab.
  ///
  /// In en, this message translates to:
  /// **'Groups'**
  String get learnGroupsTab;

  /// No description provided for @learnStudentSubtitle.
  ///
  /// In en, this message translates to:
  /// **'Library, courses, doubts and groups'**
  String get learnStudentSubtitle;

  /// No description provided for @learnTeacherLibrarySubtitle.
  ///
  /// In en, this message translates to:
  /// **'Content, doubts and study groups'**
  String get learnTeacherLibrarySubtitle;

  /// No description provided for @taglineLearn.
  ///
  /// In en, this message translates to:
  /// **'Courses by teachers, for school students.'**
  String get taglineLearn;

  /// No description provided for @errNameMissing.
  ///
  /// In en, this message translates to:
  /// **'Enter your name.'**
  String get errNameMissing;

  /// No description provided for @nameLabel.
  ///
  /// In en, this message translates to:
  /// **'Your name'**
  String get nameLabel;

  /// No description provided for @phoneHelpOpen.
  ///
  /// In en, this message translates to:
  /// **'We will text a 6-digit code to this number.'**
  String get phoneHelpOpen;

  /// No description provided for @learnSignUpTitle.
  ///
  /// In en, this message translates to:
  /// **'Create your account'**
  String get learnSignUpTitle;

  /// No description provided for @adultConfirm.
  ///
  /// In en, this message translates to:
  /// **'I am 18 or older. Parents add their children after signing up.'**
  String get adultConfirm;

  /// No description provided for @errAdultOnly.
  ///
  /// In en, this message translates to:
  /// **'Only adults sign up. A parent adds their children from their own account after signing up.'**
  String get errAdultOnly;

  /// No description provided for @learnBack.
  ///
  /// In en, this message translates to:
  /// **'Back'**
  String get learnBack;

  /// No description provided for @learnFirstRunTitle.
  ///
  /// In en, this message translates to:
  /// **'Learning for your child?'**
  String get learnFirstRunTitle;

  /// No description provided for @learnFirstRunBody.
  ///
  /// In en, this message translates to:
  /// **'Add your child to your account. Then buy a course for them and switch to them at the top of Home.'**
  String get learnFirstRunBody;

  /// No description provided for @learnFirstRunAction.
  ///
  /// In en, this message translates to:
  /// **'Add your child'**
  String get learnFirstRunAction;

  /// No description provided for @learnFirstRunLater.
  ///
  /// In en, this message translates to:
  /// **'Not now'**
  String get learnFirstRunLater;

  /// No description provided for @learnFindCourseFor.
  ///
  /// In en, this message translates to:
  /// **'Find a course for {name}'**
  String learnFindCourseFor(String name);

  /// No description provided for @navExplore.
  ///
  /// In en, this message translates to:
  /// **'Explore'**
  String get navExplore;

  /// No description provided for @navYou.
  ///
  /// In en, this message translates to:
  /// **'Profile'**
  String get navYou;

  /// No description provided for @learnAppHomeTitle.
  ///
  /// In en, this message translates to:
  /// **'Keep learning!'**
  String get learnAppHomeTitle;

  /// No description provided for @learnAppHomeSubtitle.
  ///
  /// In en, this message translates to:
  /// **'Pick up where you left off.'**
  String get learnAppHomeSubtitle;

  /// No description provided for @youTitle.
  ///
  /// In en, this message translates to:
  /// **'You'**
  String get youTitle;

  /// No description provided for @youLanguage.
  ///
  /// In en, this message translates to:
  /// **'Language'**
  String get youLanguage;

  /// No description provided for @welcomeTitle.
  ///
  /// In en, this message translates to:
  /// **'Learn smarter, start learning today'**
  String get welcomeTitle;

  /// No description provided for @welcomeBody.
  ///
  /// In en, this message translates to:
  /// **'Courses by teachers, made for school students.'**
  String get welcomeBody;

  /// No description provided for @welcomeStart.
  ///
  /// In en, this message translates to:
  /// **'Get started'**
  String get welcomeStart;

  /// No description provided for @learnContinue.
  ///
  /// In en, this message translates to:
  /// **'Continue learning'**
  String get learnContinue;

  /// No description provided for @learnContinueAction.
  ///
  /// In en, this message translates to:
  /// **'Continue'**
  String get learnContinueAction;

  /// No description provided for @learnForYou.
  ///
  /// In en, this message translates to:
  /// **'Courses for you'**
  String get learnForYou;

  /// No description provided for @learnFilterTooltip.
  ///
  /// In en, this message translates to:
  /// **'Filters'**
  String get learnFilterTooltip;

  /// No description provided for @learnAllSubjects.
  ///
  /// In en, this message translates to:
  /// **'All'**
  String get learnAllSubjects;

  /// No description provided for @learnStartFirst.
  ///
  /// In en, this message translates to:
  /// **'Find your first course'**
  String get learnStartFirst;

  /// No description provided for @learnStartFirstBody.
  ///
  /// In en, this message translates to:
  /// **'Pick a subject and start a lesson. It shows up here.'**
  String get learnStartFirstBody;

  /// No description provided for @learnSeeAll.
  ///
  /// In en, this message translates to:
  /// **'See all'**
  String get learnSeeAll;

  /// No description provided for @messagesSearchTooltip.
  ///
  /// In en, this message translates to:
  /// **'Search messages'**
  String get messagesSearchTooltip;

  /// No description provided for @messagesNewChat.
  ///
  /// In en, this message translates to:
  /// **'New chat'**
  String get messagesNewChat;

  /// No description provided for @messagesArchived.
  ///
  /// In en, this message translates to:
  /// **'Archived chats'**
  String get messagesArchived;

  /// No description provided for @messagesArchivedEmpty.
  ///
  /// In en, this message translates to:
  /// **'Nothing archived'**
  String get messagesArchivedEmpty;

  /// No description provided for @messagesEmptyTitle.
  ///
  /// In en, this message translates to:
  /// **'No chats yet'**
  String get messagesEmptyTitle;

  /// No description provided for @messagesEmptyBody.
  ///
  /// In en, this message translates to:
  /// **'Quiet as a classroom during a surprise test. Start one with New chat.'**
  String get messagesEmptyBody;

  /// No description provided for @messagesOfflineTitle.
  ///
  /// In en, this message translates to:
  /// **'You\'re offline'**
  String get messagesOfflineTitle;

  /// No description provided for @messagesOfflineBody.
  ///
  /// In en, this message translates to:
  /// **'Chats will show when you have signal. Messages you write are saved on this phone and sent when you\'re back.'**
  String get messagesOfflineBody;

  /// No description provided for @messagesErrorTitle.
  ///
  /// In en, this message translates to:
  /// **'Chats didn\'t load'**
  String get messagesErrorTitle;

  /// No description provided for @messagesErrorBody.
  ///
  /// In en, this message translates to:
  /// **'Nothing was changed. Try again in a moment.'**
  String get messagesErrorBody;

  /// No description provided for @messagesRetry.
  ///
  /// In en, this message translates to:
  /// **'Try again'**
  String get messagesRetry;

  /// No description provided for @messagesNoPermissionTitle.
  ///
  /// In en, this message translates to:
  /// **'Messages aren\'t switched on for this account'**
  String get messagesNoPermissionTitle;

  /// No description provided for @messagesNoPermissionBody.
  ///
  /// In en, this message translates to:
  /// **'Ask the school office to give you access to Messages.'**
  String get messagesNoPermissionBody;

  /// No description provided for @messagesSavedOffline.
  ///
  /// In en, this message translates to:
  /// **'Showing chats saved on this phone. New messages arrive when you\'re back online.'**
  String get messagesSavedOffline;

  /// No description provided for @messagesNoMessagesYet.
  ///
  /// In en, this message translates to:
  /// **'No messages yet'**
  String get messagesNoMessagesYet;

  /// No description provided for @messagesYouPrefix.
  ///
  /// In en, this message translates to:
  /// **'You: {text}'**
  String messagesYouPrefix(String text);

  /// No description provided for @messagesPin.
  ///
  /// In en, this message translates to:
  /// **'Pin chat'**
  String get messagesPin;

  /// No description provided for @messagesUnpin.
  ///
  /// In en, this message translates to:
  /// **'Unpin chat'**
  String get messagesUnpin;

  /// No description provided for @messagesMute.
  ///
  /// In en, this message translates to:
  /// **'Mute'**
  String get messagesMute;

  /// No description provided for @messagesUnmute.
  ///
  /// In en, this message translates to:
  /// **'Unmute'**
  String get messagesUnmute;

  /// No description provided for @messagesMute8h.
  ///
  /// In en, this message translates to:
  /// **'Mute for 8 hours'**
  String get messagesMute8h;

  /// No description provided for @messagesMute1w.
  ///
  /// In en, this message translates to:
  /// **'Mute for 1 week'**
  String get messagesMute1w;

  /// No description provided for @messagesMuteAlways.
  ///
  /// In en, this message translates to:
  /// **'Mute always'**
  String get messagesMuteAlways;

  /// No description provided for @messagesArchive.
  ///
  /// In en, this message translates to:
  /// **'Archive'**
  String get messagesArchive;

  /// No description provided for @messagesUnarchive.
  ///
  /// In en, this message translates to:
  /// **'Move back to chats'**
  String get messagesUnarchive;

  /// No description provided for @messagesObserverNotice.
  ///
  /// In en, this message translates to:
  /// **'You can read this chat but not write in it. Only the people in the conversation can.'**
  String get messagesObserverNotice;

  /// No description provided for @messagesEndedNotice.
  ///
  /// In en, this message translates to:
  /// **'Your place in this chat has ended. You can still read what came before.'**
  String get messagesEndedNotice;

  /// No description provided for @messagesPendingNotice.
  ///
  /// In en, this message translates to:
  /// **'Waiting for a teacher to take this chat on. Nothing can be sent yet.'**
  String get messagesPendingNotice;

  /// No description provided for @messagesClosedNotice.
  ///
  /// In en, this message translates to:
  /// **'This chat is finished. You can still read it.'**
  String get messagesClosedNotice;

  /// No description provided for @messagesHeld.
  ///
  /// In en, this message translates to:
  /// **'Will be delivered at 7 AM'**
  String get messagesHeld;

  /// No description provided for @messagesThreadEmptyTitle.
  ///
  /// In en, this message translates to:
  /// **'Say hello'**
  String get messagesThreadEmptyTitle;

  /// No description provided for @messagesThreadEmptyBody.
  ///
  /// In en, this message translates to:
  /// **'What you write here can be read by the teachers and the school office.'**
  String get messagesThreadEmptyBody;

  /// No description provided for @messagesThreadGoneTitle.
  ///
  /// In en, this message translates to:
  /// **'This chat isn\'t available'**
  String get messagesThreadGoneTitle;

  /// No description provided for @messagesThreadGoneBody.
  ///
  /// In en, this message translates to:
  /// **'It may have been removed, or you may not be part of it.'**
  String get messagesThreadGoneBody;

  /// No description provided for @messagesPinnedBar.
  ///
  /// In en, this message translates to:
  /// **'Pinned message'**
  String get messagesPinnedBar;

  /// No description provided for @messagesPinnedMessages.
  ///
  /// In en, this message translates to:
  /// **'Pinned messages'**
  String get messagesPinnedMessages;

  /// No description provided for @messagesReply.
  ///
  /// In en, this message translates to:
  /// **'Reply'**
  String get messagesReply;

  /// No description provided for @messagesCopy.
  ///
  /// In en, this message translates to:
  /// **'Copy'**
  String get messagesCopy;

  /// No description provided for @messagesCopied.
  ///
  /// In en, this message translates to:
  /// **'Copied'**
  String get messagesCopied;

  /// No description provided for @messagesEdit.
  ///
  /// In en, this message translates to:
  /// **'Edit'**
  String get messagesEdit;

  /// No description provided for @messagesEditing.
  ///
  /// In en, this message translates to:
  /// **'Editing message'**
  String get messagesEditing;

  /// No description provided for @messagesEditTooLate.
  ///
  /// In en, this message translates to:
  /// **'You can only edit for 15 minutes. Send a correction instead.'**
  String get messagesEditTooLate;

  /// No description provided for @messagesReport.
  ///
  /// In en, this message translates to:
  /// **'Report'**
  String get messagesReport;

  /// No description provided for @messagesWithdraw.
  ///
  /// In en, this message translates to:
  /// **'Withdraw'**
  String get messagesWithdraw;

  /// No description provided for @messagesPinMessage.
  ///
  /// In en, this message translates to:
  /// **'Pin message'**
  String get messagesPinMessage;

  /// No description provided for @messagesUnpinMessage.
  ///
  /// In en, this message translates to:
  /// **'Unpin message'**
  String get messagesUnpinMessage;

  /// No description provided for @messagesReportTitle.
  ///
  /// In en, this message translates to:
  /// **'Report this message'**
  String get messagesReportTitle;

  /// No description provided for @messagesReportBody.
  ///
  /// In en, this message translates to:
  /// **'The school\'s safeguarding team will look at it. The sender isn\'t told who reported.'**
  String get messagesReportBody;

  /// No description provided for @messagesReportHint.
  ///
  /// In en, this message translates to:
  /// **'What\'s wrong? A few words'**
  String get messagesReportHint;

  /// No description provided for @messagesReportSend.
  ///
  /// In en, this message translates to:
  /// **'Send report'**
  String get messagesReportSend;

  /// No description provided for @messagesReported.
  ///
  /// In en, this message translates to:
  /// **'Reported. Thank you.'**
  String get messagesReported;

  /// No description provided for @messagesWithdrawTitle.
  ///
  /// In en, this message translates to:
  /// **'Withdraw this message'**
  String get messagesWithdrawTitle;

  /// No description provided for @messagesWithdrawBody.
  ///
  /// In en, this message translates to:
  /// **'Everyone will see \"This message was withdrawn\". The school keeps a record.'**
  String get messagesWithdrawBody;

  /// No description provided for @messagesWithdrawHint.
  ///
  /// In en, this message translates to:
  /// **'Why? A few words'**
  String get messagesWithdrawHint;

  /// No description provided for @messagesWithdrawn.
  ///
  /// In en, this message translates to:
  /// **'Message withdrawn'**
  String get messagesWithdrawn;

  /// No description provided for @messagesAttachPhoto.
  ///
  /// In en, this message translates to:
  /// **'Photo from gallery'**
  String get messagesAttachPhoto;

  /// No description provided for @messagesAttachCamera.
  ///
  /// In en, this message translates to:
  /// **'Take a photo'**
  String get messagesAttachCamera;

  /// No description provided for @messagesAttachDocument.
  ///
  /// In en, this message translates to:
  /// **'Document'**
  String get messagesAttachDocument;

  /// No description provided for @messagesNeedsConnection.
  ///
  /// In en, this message translates to:
  /// **'Files need a connection to send. Try again when you have signal.'**
  String get messagesNeedsConnection;

  /// No description provided for @messagesUploading.
  ///
  /// In en, this message translates to:
  /// **'Sending file…'**
  String get messagesUploading;

  /// No description provided for @messagesTooLarge.
  ///
  /// In en, this message translates to:
  /// **'That file is too large.'**
  String get messagesTooLarge;

  /// No description provided for @messagesUnsupported.
  ///
  /// In en, this message translates to:
  /// **'Chat can\'t carry that kind of file.'**
  String get messagesUnsupported;

  /// No description provided for @messagesMicDenied.
  ///
  /// In en, this message translates to:
  /// **'Allow the microphone to record voice messages.'**
  String get messagesMicDenied;

  /// No description provided for @messagesRecording.
  ///
  /// In en, this message translates to:
  /// **'Recording…'**
  String get messagesRecording;

  /// No description provided for @messagesRecordCancel.
  ///
  /// In en, this message translates to:
  /// **'Cancel recording'**
  String get messagesRecordCancel;

  /// No description provided for @messagesRecordSend.
  ///
  /// In en, this message translates to:
  /// **'Send voice message'**
  String get messagesRecordSend;

  /// No description provided for @messagesTooLong.
  ///
  /// In en, this message translates to:
  /// **'That message is too long. Please shorten it.'**
  String get messagesTooLong;

  /// No description provided for @messagesActionFailed.
  ///
  /// In en, this message translates to:
  /// **'That didn\'t work. Nothing was changed.'**
  String get messagesActionFailed;

  /// No description provided for @messagesNotAllowed.
  ///
  /// In en, this message translates to:
  /// **'You can\'t do that here.'**
  String get messagesNotAllowed;

  /// No description provided for @messagesGone.
  ///
  /// In en, this message translates to:
  /// **'That message is no longer available.'**
  String get messagesGone;

  /// No description provided for @messagesAttachmentPending.
  ///
  /// In en, this message translates to:
  /// **'File waiting to send'**
  String get messagesAttachmentPending;

  /// No description provided for @messagesMembers.
  ///
  /// In en, this message translates to:
  /// **'Members'**
  String get messagesMembers;

  /// No description provided for @messagesNewTitle.
  ///
  /// In en, this message translates to:
  /// **'New chat'**
  String get messagesNewTitle;

  /// No description provided for @messagesNewSearchHint.
  ///
  /// In en, this message translates to:
  /// **'Search by name'**
  String get messagesNewSearchHint;

  /// No description provided for @messagesNewEmptyTitle.
  ///
  /// In en, this message translates to:
  /// **'No one to message yet'**
  String get messagesNewEmptyTitle;

  /// No description provided for @messagesNewEmptyBody.
  ///
  /// In en, this message translates to:
  /// **'The school decides who you can message, usually the teachers. Others aren\'t offered, to keep everyone safe.'**
  String get messagesNewEmptyBody;

  /// No description provided for @messagesNewNoMatch.
  ///
  /// In en, this message translates to:
  /// **'No one matches'**
  String get messagesNewNoMatch;

  /// No description provided for @messagesNewNoMatchBody.
  ///
  /// In en, this message translates to:
  /// **'Check the spelling, or clear the search.'**
  String get messagesNewNoMatchBody;

  /// No description provided for @messagesNewOpenFailed.
  ///
  /// In en, this message translates to:
  /// **'Couldn\'t open that chat.'**
  String get messagesNewOpenFailed;

  /// No description provided for @messagesNewPickChild.
  ///
  /// In en, this message translates to:
  /// **'About which child?'**
  String get messagesNewPickChild;

  /// No description provided for @messagesNewSafety.
  ///
  /// In en, this message translates to:
  /// **'Only people the school allows are shown here.'**
  String get messagesNewSafety;

  /// No description provided for @messagesRelClassTeacher.
  ///
  /// In en, this message translates to:
  /// **'{child}\'s class teacher'**
  String messagesRelClassTeacher(String child);

  /// No description provided for @messagesRelTeacher.
  ///
  /// In en, this message translates to:
  /// **'{child}\'s teacher'**
  String messagesRelTeacher(String child);

  /// No description provided for @messagesRelGuardian.
  ///
  /// In en, this message translates to:
  /// **'{child}\'s parent'**
  String messagesRelGuardian(String child);

  /// No description provided for @messagesRelPupil.
  ///
  /// In en, this message translates to:
  /// **'Student: {child}'**
  String messagesRelPupil(String child);

  /// No description provided for @messagesRelColleague.
  ///
  /// In en, this message translates to:
  /// **'Colleague'**
  String get messagesRelColleague;

  /// No description provided for @messagesRelYourClassTeacher.
  ///
  /// In en, this message translates to:
  /// **'Your class teacher'**
  String get messagesRelYourClassTeacher;

  /// No description provided for @messagesRelYourTeacher.
  ///
  /// In en, this message translates to:
  /// **'Your teacher'**
  String get messagesRelYourTeacher;

  /// No description provided for @messagesSearchTitle.
  ///
  /// In en, this message translates to:
  /// **'Search messages'**
  String get messagesSearchTitle;

  /// No description provided for @messagesSearchHint.
  ///
  /// In en, this message translates to:
  /// **'Search what you can read'**
  String get messagesSearchHint;

  /// No description provided for @messagesSearchMin.
  ///
  /// In en, this message translates to:
  /// **'Type at least 2 letters'**
  String get messagesSearchMin;

  /// No description provided for @messagesSearchNone.
  ///
  /// In en, this message translates to:
  /// **'Nothing found'**
  String get messagesSearchNone;

  /// No description provided for @messagesSearchNoneBody.
  ///
  /// In en, this message translates to:
  /// **'Only messages you can read are searched.'**
  String get messagesSearchNoneBody;

  /// No description provided for @messagesTabUnread.
  ///
  /// In en, this message translates to:
  /// **'{count, plural, =1{1 unread chat} other{{count} unread chats}}'**
  String messagesTabUnread(int count);

  /// No description provided for @chatWithdrawnReason.
  ///
  /// In en, this message translates to:
  /// **'Reason: {reason}'**
  String chatWithdrawnReason(String reason);

  /// No description provided for @messagesEntryEmpty.
  ///
  /// In en, this message translates to:
  /// **'Chat with the people your school allows. Start one any time.'**
  String get messagesEntryEmpty;

  /// No description provided for @messagesEntryAllRead.
  ///
  /// In en, this message translates to:
  /// **'All caught up'**
  String get messagesEntryAllRead;

  /// No description provided for @accountNotifications.
  ///
  /// In en, this message translates to:
  /// **'Notifications'**
  String get accountNotifications;

  /// No description provided for @notifTitle.
  ///
  /// In en, this message translates to:
  /// **'Notifications'**
  String get notifTitle;

  /// No description provided for @notifIntro.
  ///
  /// In en, this message translates to:
  /// **'Choose how the school reaches you. A notification only says that something is waiting - never what was said, a mark or an amount. You see those inside the app.'**
  String get notifIntro;

  /// No description provided for @notifQuietTitle.
  ///
  /// In en, this message translates to:
  /// **'Quiet hours'**
  String get notifQuietTitle;

  /// No description provided for @notifQuietBody.
  ///
  /// In en, this message translates to:
  /// **'Hold alerts outside the school day and bring them in the morning. Absence alerts, payment receipts and child sign-ins always come straight away.'**
  String get notifQuietBody;

  /// No description provided for @notifChannelPush.
  ///
  /// In en, this message translates to:
  /// **'Push'**
  String get notifChannelPush;

  /// No description provided for @notifChannelWhatsapp.
  ///
  /// In en, this message translates to:
  /// **'WhatsApp'**
  String get notifChannelWhatsapp;

  /// No description provided for @notifChannelSms.
  ///
  /// In en, this message translates to:
  /// **'SMS'**
  String get notifChannelSms;

  /// No description provided for @notifNeedsPhone.
  ///
  /// In en, this message translates to:
  /// **'WhatsApp and SMS go to a mobile number, and your account has none. Ask the school to add yours.'**
  String get notifNeedsPhone;

  /// No description provided for @notifNeedsPhoneShort.
  ///
  /// In en, this message translates to:
  /// **'WhatsApp and SMS need a mobile number on your account.'**
  String get notifNeedsPhoneShort;

  /// No description provided for @notifOfflineCopy.
  ///
  /// In en, this message translates to:
  /// **'You are offline. These are your last saved choices - connect to change them.'**
  String get notifOfflineCopy;

  /// No description provided for @notifSaveFailed.
  ///
  /// In en, this message translates to:
  /// **'That change could not be saved, so it was put back.'**
  String get notifSaveFailed;

  /// No description provided for @notifNoPermission.
  ///
  /// In en, this message translates to:
  /// **'Notification choices are not available to this login.'**
  String get notifNoPermission;

  /// No description provided for @notifEmptyTitle.
  ///
  /// In en, this message translates to:
  /// **'Nothing to choose yet'**
  String get notifEmptyTitle;

  /// No description provided for @notifEmptyBody.
  ///
  /// In en, this message translates to:
  /// **'When the school sends you something, you will choose how it reaches you here.'**
  String get notifEmptyBody;

  /// No description provided for @notifPermissionOffTitle.
  ///
  /// In en, this message translates to:
  /// **'Notifications are off on this phone'**
  String get notifPermissionOffTitle;

  /// No description provided for @notifPermissionOffBody.
  ///
  /// In en, this message translates to:
  /// **'Allow them to hear from the school when the app is closed.'**
  String get notifPermissionOffBody;

  /// No description provided for @notifPermissionBlocked.
  ///
  /// In en, this message translates to:
  /// **'Turn notifications on for this app in your phone\'s Settings.'**
  String get notifPermissionBlocked;

  /// No description provided for @notifPermissionAllow.
  ///
  /// In en, this message translates to:
  /// **'Allow notifications'**
  String get notifPermissionAllow;

  /// No description provided for @notifEventChatMessage.
  ///
  /// In en, this message translates to:
  /// **'Messages'**
  String get notifEventChatMessage;

  /// No description provided for @notifEventNotice.
  ///
  /// In en, this message translates to:
  /// **'Notices'**
  String get notifEventNotice;

  /// No description provided for @notifEventHomework.
  ///
  /// In en, this message translates to:
  /// **'Homework'**
  String get notifEventHomework;

  /// No description provided for @notifEventFeeDue.
  ///
  /// In en, this message translates to:
  /// **'Fee reminders'**
  String get notifEventFeeDue;

  /// No description provided for @notifEventPaymentReceipt.
  ///
  /// In en, this message translates to:
  /// **'Payment receipts'**
  String get notifEventPaymentReceipt;

  /// No description provided for @notifEventAbsenceAlert.
  ///
  /// In en, this message translates to:
  /// **'Absence alerts'**
  String get notifEventAbsenceAlert;

  /// No description provided for @notifEventPupilLogin.
  ///
  /// In en, this message translates to:
  /// **'Child sign-ins'**
  String get notifEventPupilLogin;

  /// No description provided for @notifEventPreTripFailed.
  ///
  /// In en, this message translates to:
  /// **'Failed bus checks'**
  String get notifEventPreTripFailed;

  /// No description provided for @pushOpen.
  ///
  /// In en, this message translates to:
  /// **'Open'**
  String get pushOpen;

  /// No description provided for @pushAllow.
  ///
  /// In en, this message translates to:
  /// **'Allow'**
  String get pushAllow;

  /// No description provided for @pushNotNow.
  ///
  /// In en, this message translates to:
  /// **'Not now'**
  String get pushNotNow;

  /// No description provided for @pushExplainerTitle.
  ///
  /// In en, this message translates to:
  /// **'Hear from the school?'**
  String get pushExplainerTitle;

  /// No description provided for @pushExplainerBody.
  ///
  /// In en, this message translates to:
  /// **'We can send a notification when there is a new message, notice or homework, a fee is due, a payment arrives, or your child is marked absent.'**
  String get pushExplainerBody;

  /// No description provided for @pushExplainerPrivacy.
  ///
  /// In en, this message translates to:
  /// **'A notification only says that something is waiting. Marks, amounts and what people wrote stay inside the app. You can change this any time in Notifications.'**
  String get pushExplainerPrivacy;

  /// No description provided for @pushBannerChatMessage.
  ///
  /// In en, this message translates to:
  /// **'New message'**
  String get pushBannerChatMessage;

  /// No description provided for @pushBannerNotice.
  ///
  /// In en, this message translates to:
  /// **'New notice from the school'**
  String get pushBannerNotice;

  /// No description provided for @pushBannerHomework.
  ///
  /// In en, this message translates to:
  /// **'New homework'**
  String get pushBannerHomework;

  /// No description provided for @pushBannerFeeDue.
  ///
  /// In en, this message translates to:
  /// **'A fee is due soon'**
  String get pushBannerFeeDue;

  /// No description provided for @pushBannerPaymentReceipt.
  ///
  /// In en, this message translates to:
  /// **'Payment received'**
  String get pushBannerPaymentReceipt;

  /// No description provided for @pushBannerAbsenceAlert.
  ///
  /// In en, this message translates to:
  /// **'Absence alert'**
  String get pushBannerAbsenceAlert;

  /// No description provided for @pushBannerPupilLogin.
  ///
  /// In en, this message translates to:
  /// **'Your child signed in'**
  String get pushBannerPupilLogin;

  /// No description provided for @pushBannerPreTripFailed.
  ///
  /// In en, this message translates to:
  /// **'A bus failed its pre-trip check'**
  String get pushBannerPreTripFailed;

  /// No description provided for @buyUnavailable.
  ///
  /// In en, this message translates to:
  /// **'The payment service did not answer. Nothing was charged - try again.'**
  String get buyUnavailable;

  /// No description provided for @learnAddChild.
  ///
  /// In en, this message translates to:
  /// **'Add a child'**
  String get learnAddChild;

  /// No description provided for @learnAddChildTitle.
  ///
  /// In en, this message translates to:
  /// **'Add a child'**
  String get learnAddChildTitle;

  /// No description provided for @learnAddChildBody.
  ///
  /// In en, this message translates to:
  /// **'Your child learns under their own profile on your account. They do not sign in themselves.'**
  String get learnAddChildBody;

  /// No description provided for @learnBoughtFor.
  ///
  /// In en, this message translates to:
  /// **'For {who}'**
  String learnBoughtFor(String who);

  /// No description provided for @learnBoughtForLabel.
  ///
  /// In en, this message translates to:
  /// **'Bought for'**
  String get learnBoughtForLabel;

  /// No description provided for @learnCancel.
  ///
  /// In en, this message translates to:
  /// **'Cancel'**
  String get learnCancel;

  /// No description provided for @learnChildAdded.
  ///
  /// In en, this message translates to:
  /// **'{name} is added. Switch to them at the top of Home.'**
  String learnChildAdded(String name);

  /// No description provided for @learnChildBorn.
  ///
  /// In en, this message translates to:
  /// **'Date of birth'**
  String get learnChildBorn;

  /// No description provided for @learnChildGrade.
  ///
  /// In en, this message translates to:
  /// **'Class or grade'**
  String get learnChildGrade;

  /// No description provided for @learnChildName.
  ///
  /// In en, this message translates to:
  /// **'Child\'s full name'**
  String get learnChildName;

  /// No description provided for @learnChildren.
  ///
  /// In en, this message translates to:
  /// **'{count, plural, =1{1 child} other{{count} children}}'**
  String learnChildren(int count);

  /// No description provided for @learnConsentAgree.
  ///
  /// In en, this message translates to:
  /// **'I am this child\'s parent or guardian, I have read this, and I agree.'**
  String get learnConsentAgree;

  /// No description provided for @learnConsentChanged.
  ///
  /// In en, this message translates to:
  /// **'The consent text was updated. Read the new one and agree again.'**
  String get learnConsentChanged;

  /// No description provided for @learnConsentChildText.
  ///
  /// In en, this message translates to:
  /// **'Consent for a child\'s profile'**
  String get learnConsentChildText;

  /// No description provided for @learnConsentErrorTitle.
  ///
  /// In en, this message translates to:
  /// **'The consent text could not be loaded'**
  String get learnConsentErrorTitle;

  /// No description provided for @learnConsentGiven.
  ///
  /// In en, this message translates to:
  /// **'Consent given on {date} (version {version})'**
  String learnConsentGiven(String date, String version);

  /// No description provided for @learnConsentLinkText.
  ///
  /// In en, this message translates to:
  /// **'Consent for linking a school'**
  String get learnConsentLinkText;

  /// No description provided for @learnConsentTexts.
  ///
  /// In en, this message translates to:
  /// **'Read the consent texts'**
  String get learnConsentTexts;

  /// No description provided for @learnConsentTitle.
  ///
  /// In en, this message translates to:
  /// **'Please read before you agree'**
  String get learnConsentTitle;

  /// No description provided for @learnConsentVersion.
  ///
  /// In en, this message translates to:
  /// **'Version {version}'**
  String learnConsentVersion(String version);

  /// No description provided for @learnConsentsGiven.
  ///
  /// In en, this message translates to:
  /// **'Consents you gave'**
  String get learnConsentsGiven;

  /// No description provided for @learnConsentsNone.
  ///
  /// In en, this message translates to:
  /// **'No child profiles, so no consents yet'**
  String get learnConsentsNone;

  /// No description provided for @learnCreditNote.
  ///
  /// In en, this message translates to:
  /// **'Credit note'**
  String get learnCreditNote;

  /// No description provided for @learnFamilyTitle.
  ///
  /// In en, this message translates to:
  /// **'Family'**
  String get learnFamilyTitle;

  /// No description provided for @learnFamilyBody.
  ///
  /// In en, this message translates to:
  /// **'Add your children, and learn as them from the top of Home.'**
  String get learnFamilyBody;

  /// No description provided for @learnFamilyEmptyTitle.
  ///
  /// In en, this message translates to:
  /// **'No children added yet'**
  String get learnFamilyEmptyTitle;

  /// No description provided for @learnFamilyEmptyBody.
  ///
  /// In en, this message translates to:
  /// **'Add a child to buy courses for them and follow their progress.'**
  String get learnFamilyEmptyBody;

  /// No description provided for @learnFamilyErrorTitle.
  ///
  /// In en, this message translates to:
  /// **'Your family could not be loaded'**
  String get learnFamilyErrorTitle;

  /// No description provided for @learnFormerChild.
  ///
  /// In en, this message translates to:
  /// **'A removed profile'**
  String get learnFormerChild;

  /// No description provided for @learnGstLine.
  ///
  /// In en, this message translates to:
  /// **'GST'**
  String get learnGstLine;

  /// No description provided for @learnInvoiceNumber.
  ///
  /// In en, this message translates to:
  /// **'Invoice number'**
  String get learnInvoiceNumber;

  /// No description provided for @learnLearnerMe.
  ///
  /// In en, this message translates to:
  /// **'Me'**
  String get learnLearnerMe;

  /// No description provided for @learnLearnerSwitch.
  ///
  /// In en, this message translates to:
  /// **'Who is learning'**
  String get learnLearnerSwitch;

  /// No description provided for @learnLessonsAfterBuying.
  ///
  /// In en, this message translates to:
  /// **'The lessons open once the course is bought.'**
  String get learnLessonsAfterBuying;

  /// No description provided for @learnLinkCode.
  ///
  /// In en, this message translates to:
  /// **'One-time link code'**
  String get learnLinkCode;

  /// No description provided for @learnLinkCodeInvalid.
  ///
  /// In en, this message translates to:
  /// **'That code is not valid. Check it with the school - codes work once and expire.'**
  String get learnLinkCodeInvalid;

  /// No description provided for @learnLinkNoProfile.
  ///
  /// In en, this message translates to:
  /// **'No profile here'**
  String get learnLinkNoProfile;

  /// No description provided for @learnLinkRelationship.
  ///
  /// In en, this message translates to:
  /// **'You are the child\'s'**
  String get learnLinkRelationship;

  /// No description provided for @learnLinkRelationshipHint.
  ///
  /// In en, this message translates to:
  /// **'Mother, Father, Guardian'**
  String get learnLinkRelationshipHint;

  /// No description provided for @learnLinkSchool.
  ///
  /// In en, this message translates to:
  /// **'Link a school'**
  String get learnLinkSchool;

  /// No description provided for @learnLinkSchoolTitle.
  ///
  /// In en, this message translates to:
  /// **'Link your child\'s school'**
  String get learnLinkSchoolTitle;

  /// No description provided for @learnLinkSchoolBody.
  ///
  /// In en, this message translates to:
  /// **'Enter the school code and the one-time code from the slip the school gave you.'**
  String get learnLinkSchoolBody;

  /// No description provided for @learnLinkTooMany.
  ///
  /// In en, this message translates to:
  /// **'Too many wrong codes. Wait 15 minutes and try again.'**
  String get learnLinkTooMany;

  /// No description provided for @learnLinkWhichChild.
  ///
  /// In en, this message translates to:
  /// **'Which of your children is this?'**
  String get learnLinkWhichChild;

  /// No description provided for @learnLinked.
  ///
  /// In en, this message translates to:
  /// **'Linked to {school}.'**
  String learnLinked(String school);

  /// No description provided for @learnLinkedOn.
  ///
  /// In en, this message translates to:
  /// **'Linked on {date}'**
  String learnLinkedOn(String date);

  /// No description provided for @learnNotSentOffline.
  ///
  /// In en, this message translates to:
  /// **'You are offline. Nothing was sent - try again when you are connected.'**
  String get learnNotSentOffline;

  /// No description provided for @learnOptional.
  ///
  /// In en, this message translates to:
  /// **'Optional'**
  String get learnOptional;

  /// No description provided for @learnPaid.
  ///
  /// In en, this message translates to:
  /// **'Paid'**
  String get learnPaid;

  /// No description provided for @learnPaidOn.
  ///
  /// In en, this message translates to:
  /// **'Paid on'**
  String get learnPaidOn;

  /// No description provided for @learnPayFailed.
  ///
  /// In en, this message translates to:
  /// **'Payment failed'**
  String get learnPayFailed;

  /// No description provided for @learnPayPending.
  ///
  /// In en, this message translates to:
  /// **'Waiting for the bank'**
  String get learnPayPending;

  /// No description provided for @learnPrivacyTitle.
  ///
  /// In en, this message translates to:
  /// **'Privacy and consent'**
  String get learnPrivacyTitle;

  /// No description provided for @learnPrivacyMenu.
  ///
  /// In en, this message translates to:
  /// **'What we keep, and the consents you gave'**
  String get learnPrivacyMenu;

  /// No description provided for @learnPrivacySeller.
  ///
  /// In en, this message translates to:
  /// **'A course\'s seller is told the amount and your billing state, never who bought it or why a refund was asked for.'**
  String get learnPrivacySeller;

  /// No description provided for @learnPrivacyChildren.
  ///
  /// In en, this message translates to:
  /// **'A child\'s profile exists only with your consent. Withdraw it and the profile is removed.'**
  String get learnPrivacyChildren;

  /// No description provided for @learnPrivacySchools.
  ///
  /// In en, this message translates to:
  /// **'Linking a school lets you see your child there by signing in to the school with this phone. You can unlink at any time.'**
  String get learnPrivacySchools;

  /// No description provided for @learnPrivacyNoPush.
  ///
  /// In en, this message translates to:
  /// **'This app does not send notifications.'**
  String get learnPrivacyNoPush;

  /// No description provided for @learnPurchaseTitle.
  ///
  /// In en, this message translates to:
  /// **'Purchase'**
  String get learnPurchaseTitle;

  /// No description provided for @learnPurchaseMissingTitle.
  ///
  /// In en, this message translates to:
  /// **'Purchase not found'**
  String get learnPurchaseMissingTitle;

  /// No description provided for @learnPurchaseMissingBody.
  ///
  /// In en, this message translates to:
  /// **'This purchase is not on your account.'**
  String get learnPurchaseMissingBody;

  /// No description provided for @learnPurchasesTitle.
  ///
  /// In en, this message translates to:
  /// **'Purchases'**
  String get learnPurchasesTitle;

  /// No description provided for @learnPurchasesBody.
  ///
  /// In en, this message translates to:
  /// **'Every course you bought, its invoice and any refund.'**
  String get learnPurchasesBody;

  /// No description provided for @learnPurchasesMenu.
  ///
  /// In en, this message translates to:
  /// **'Invoices and refunds'**
  String get learnPurchasesMenu;

  /// No description provided for @learnPurchasesEmptyTitle.
  ///
  /// In en, this message translates to:
  /// **'Nothing bought yet'**
  String get learnPurchasesEmptyTitle;

  /// No description provided for @learnPurchasesEmptyBody.
  ///
  /// In en, this message translates to:
  /// **'Courses you buy, for you or your children, appear here with their invoices.'**
  String get learnPurchasesEmptyBody;

  /// No description provided for @learnPurchasesErrorTitle.
  ///
  /// In en, this message translates to:
  /// **'Your purchases could not be loaded'**
  String get learnPurchasesErrorTitle;

  /// No description provided for @learnRefundTitle.
  ///
  /// In en, this message translates to:
  /// **'Money back'**
  String get learnRefundTitle;

  /// No description provided for @learnRefundAsk.
  ///
  /// In en, this message translates to:
  /// **'Ask for a refund'**
  String get learnRefundAsk;

  /// No description provided for @learnRefundConfirmTitle.
  ///
  /// In en, this message translates to:
  /// **'Ask for your money back?'**
  String get learnRefundConfirmTitle;

  /// No description provided for @learnRefundConfirmBody.
  ///
  /// In en, this message translates to:
  /// **'{amount} for {course} is refunded to the way you paid, and the course stops playing.'**
  String learnRefundConfirmBody(String amount, String course);

  /// No description provided for @learnRefundOpenNow.
  ///
  /// In en, this message translates to:
  /// **'You can ask for your money back now. {percent}% of the course is watched.'**
  String learnRefundOpenNow(int percent);

  /// No description provided for @learnRefundUntil.
  ///
  /// In en, this message translates to:
  /// **'You can ask for your money back until {date}. {percent}% of the course is watched.'**
  String learnRefundUntil(String date, int percent);

  /// No description provided for @learnRefundPromise.
  ///
  /// In en, this message translates to:
  /// **'Refunds: {policy}'**
  String learnRefundPromise(String policy);

  /// No description provided for @learnRefundReason.
  ///
  /// In en, this message translates to:
  /// **'Why do you want a refund?'**
  String get learnRefundReason;

  /// No description provided for @learnRefundReasonHelp.
  ///
  /// In en, this message translates to:
  /// **'Only Realtime Schools reads this. The seller is never told.'**
  String get learnRefundReasonHelp;

  /// No description provided for @learnRefundUnavailable.
  ///
  /// In en, this message translates to:
  /// **'The payment service did not answer. Nothing changed - try again.'**
  String get learnRefundUnavailable;

  /// No description provided for @learnRefundNotPaid.
  ///
  /// In en, this message translates to:
  /// **'This purchase was never paid for, so there is nothing to refund.'**
  String get learnRefundNotPaid;

  /// No description provided for @learnRefundWindowClosed.
  ///
  /// In en, this message translates to:
  /// **'The refund window for this course has closed.'**
  String get learnRefundWindowClosed;

  /// No description provided for @learnRefundWatchedTooMuch.
  ///
  /// In en, this message translates to:
  /// **'Too much of this course has been watched for a refund.'**
  String get learnRefundWatchedTooMuch;

  /// No description provided for @learnRefunding.
  ///
  /// In en, this message translates to:
  /// **'Refunding'**
  String get learnRefunding;

  /// No description provided for @learnRefundingBody.
  ///
  /// In en, this message translates to:
  /// **'Your refund is on its way to the way you paid.'**
  String get learnRefundingBody;

  /// No description provided for @learnRefundOpen.
  ///
  /// In en, this message translates to:
  /// **'Refund being reviewed'**
  String get learnRefundOpen;

  /// No description provided for @learnRefundOpenBody.
  ///
  /// In en, this message translates to:
  /// **'Realtime Schools is looking at your request and will decide soon.'**
  String get learnRefundOpenBody;

  /// No description provided for @learnRefunded.
  ///
  /// In en, this message translates to:
  /// **'Refunded'**
  String get learnRefunded;

  /// No description provided for @learnRefundedBody.
  ///
  /// In en, this message translates to:
  /// **'Your money was refunded.'**
  String get learnRefundedBody;

  /// No description provided for @learnRefundDeclined.
  ///
  /// In en, this message translates to:
  /// **'Refund declined'**
  String get learnRefundDeclined;

  /// No description provided for @learnRefundDeclinedBody.
  ///
  /// In en, this message translates to:
  /// **'Realtime Schools decided this purchase is not refunded.'**
  String get learnRefundDeclinedBody;

  /// No description provided for @learnRefundFailed.
  ///
  /// In en, this message translates to:
  /// **'Refund failed'**
  String get learnRefundFailed;

  /// No description provided for @learnRefundFailedBody.
  ///
  /// In en, this message translates to:
  /// **'The refund could not be paid out. Realtime Schools will contact you.'**
  String get learnRefundFailedBody;

  /// No description provided for @learnSchoolSignIn.
  ///
  /// In en, this message translates to:
  /// **'Sign in to the school with this phone and the school code {slug} to see your child there.'**
  String learnSchoolSignIn(String slug);

  /// No description provided for @learnSchoolsTitle.
  ///
  /// In en, this message translates to:
  /// **'Linked schools'**
  String get learnSchoolsTitle;

  /// No description provided for @learnSchoolsBody.
  ///
  /// In en, this message translates to:
  /// **'Link your child\'s school with the code it gave you.'**
  String get learnSchoolsBody;

  /// No description provided for @learnSchoolsMenu.
  ///
  /// In en, this message translates to:
  /// **'Link your child\'s school'**
  String get learnSchoolsMenu;

  /// No description provided for @learnSchoolsEmptyTitle.
  ///
  /// In en, this message translates to:
  /// **'No schools linked'**
  String get learnSchoolsEmptyTitle;

  /// No description provided for @learnSchoolsEmptyBody.
  ///
  /// In en, this message translates to:
  /// **'If your child\'s school uses Realtime Schools, ask it for a link code.'**
  String get learnSchoolsEmptyBody;

  /// No description provided for @learnSchoolsErrorTitle.
  ///
  /// In en, this message translates to:
  /// **'Your linked schools could not be loaded'**
  String get learnSchoolsErrorTitle;

  /// No description provided for @learnSeller.
  ///
  /// In en, this message translates to:
  /// **'Sold by'**
  String get learnSeller;

  /// No description provided for @learnUnlinkAction.
  ///
  /// In en, this message translates to:
  /// **'Unlink'**
  String get learnUnlinkAction;

  /// No description provided for @learnUnlinkTitle.
  ///
  /// In en, this message translates to:
  /// **'Unlink {school}?'**
  String learnUnlinkTitle(String school);

  /// No description provided for @learnUnlinkBody.
  ///
  /// In en, this message translates to:
  /// **'You will no longer see {child} at this school. Linking again needs a new code from the school.'**
  String learnUnlinkBody(String child);

  /// No description provided for @learnUnlinkConfirm.
  ///
  /// In en, this message translates to:
  /// **'Unlink'**
  String get learnUnlinkConfirm;

  /// No description provided for @learnUnlinkedOn.
  ///
  /// In en, this message translates to:
  /// **'Unlinked on {date}'**
  String learnUnlinkedOn(String date);

  /// No description provided for @learnWithdrawAction.
  ///
  /// In en, this message translates to:
  /// **'Withdraw consent'**
  String get learnWithdrawAction;

  /// No description provided for @learnWithdrawTitle.
  ///
  /// In en, this message translates to:
  /// **'Remove {name}\'s profile?'**
  String learnWithdrawTitle(String name);

  /// No description provided for @learnWithdrawBody.
  ///
  /// In en, this message translates to:
  /// **'Withdrawing consent removes {name}\'s profile and their progress from this app. Courses bought for them stay on your purchases.'**
  String learnWithdrawBody(String name);

  /// No description provided for @learnWithdrawConfirm.
  ///
  /// In en, this message translates to:
  /// **'Withdraw and remove'**
  String get learnWithdrawConfirm;

  /// No description provided for @learnWithdrawn.
  ///
  /// In en, this message translates to:
  /// **'{name}\'s profile was removed.'**
  String learnWithdrawn(String name);

  /// No description provided for @navShorts.
  ///
  /// In en, this message translates to:
  /// **'Shorts'**
  String get navShorts;

  /// No description provided for @shortsEmptyTitle.
  ///
  /// In en, this message translates to:
  /// **'No shorts yet'**
  String get shortsEmptyTitle;

  /// No description provided for @shortsEmptyBody.
  ///
  /// In en, this message translates to:
  /// **'Teachers are recording their first shorts. Check back soon.'**
  String get shortsEmptyBody;

  /// No description provided for @shortsErrorTitle.
  ///
  /// In en, this message translates to:
  /// **'Shorts did not load'**
  String get shortsErrorTitle;

  /// No description provided for @shortsOfflineBody.
  ///
  /// In en, this message translates to:
  /// **'Shorts need a connection. They play as soon as you are back online.'**
  String get shortsOfflineBody;

  /// No description provided for @shortsViewCourse.
  ///
  /// In en, this message translates to:
  /// **'View course'**
  String get shortsViewCourse;

  /// No description provided for @shortsTapUnmute.
  ///
  /// In en, this message translates to:
  /// **'Tap for sound'**
  String get shortsTapUnmute;

  /// No description provided for @shortsReport.
  ///
  /// In en, this message translates to:
  /// **'Report'**
  String get shortsReport;

  /// No description provided for @shortsReportTitle.
  ///
  /// In en, this message translates to:
  /// **'Report this short'**
  String get shortsReportTitle;

  /// No description provided for @shortsReportBody.
  ///
  /// In en, this message translates to:
  /// **'Tell us what is wrong. Our team reviews every report.'**
  String get shortsReportBody;

  /// No description provided for @shortsReportSend.
  ///
  /// In en, this message translates to:
  /// **'Send report'**
  String get shortsReportSend;

  /// No description provided for @shortsReportSent.
  ///
  /// In en, this message translates to:
  /// **'Thank you. Our team will look at it.'**
  String get shortsReportSent;

  /// No description provided for @shortsReportAlready.
  ///
  /// In en, this message translates to:
  /// **'You have already reported this short.'**
  String get shortsReportAlready;

  /// No description provided for @shortsReportSignIn.
  ///
  /// In en, this message translates to:
  /// **'Sign in to report a short.'**
  String get shortsReportSignIn;

  /// No description provided for @shortsReportFailed.
  ///
  /// In en, this message translates to:
  /// **'The report did not go through. Try again.'**
  String get shortsReportFailed;

  /// No description provided for @shortsReasonMisleading.
  ///
  /// In en, this message translates to:
  /// **'Misleading'**
  String get shortsReasonMisleading;

  /// No description provided for @shortsReasonInappropriate.
  ///
  /// In en, this message translates to:
  /// **'Inappropriate'**
  String get shortsReasonInappropriate;

  /// No description provided for @shortsReasonCopyright.
  ///
  /// In en, this message translates to:
  /// **'Copyright'**
  String get shortsReasonCopyright;

  /// No description provided for @shortsReasonUnsafe.
  ///
  /// In en, this message translates to:
  /// **'Unsafe for children'**
  String get shortsReasonUnsafe;

  /// No description provided for @shortsReasonSpam.
  ///
  /// In en, this message translates to:
  /// **'Spam'**
  String get shortsReasonSpam;

  /// No description provided for @shortsReasonOther.
  ///
  /// In en, this message translates to:
  /// **'Something else'**
  String get shortsReasonOther;

  /// No description provided for @shortsPlayFailed.
  ///
  /// In en, this message translates to:
  /// **'This short could not play.'**
  String get shortsPlayFailed;

  /// No description provided for @lessonContentMissingTitle.
  ///
  /// In en, this message translates to:
  /// **'This lesson is not ready yet'**
  String get lessonContentMissingTitle;

  /// No description provided for @lessonContentMissingBody.
  ///
  /// In en, this message translates to:
  /// **'The teacher has not finished it. It will open here once they do.'**
  String get lessonContentMissingBody;

  /// No description provided for @lessonTextEmptyTitle.
  ///
  /// In en, this message translates to:
  /// **'Nothing written yet'**
  String get lessonTextEmptyTitle;

  /// No description provided for @lessonTextEmptyBody.
  ///
  /// In en, this message translates to:
  /// **'The teacher has not written this lesson yet.'**
  String get lessonTextEmptyBody;

  /// No description provided for @lessonReadingTime.
  ///
  /// In en, this message translates to:
  /// **'{minutes} min read'**
  String lessonReadingTime(int minutes);

  /// No description provided for @lessonMarkRead.
  ///
  /// In en, this message translates to:
  /// **'I\'ve finished reading'**
  String get lessonMarkRead;

  /// No description provided for @lessonFileTitle.
  ///
  /// In en, this message translates to:
  /// **'A file to read'**
  String get lessonFileTitle;

  /// No description provided for @lessonFileBody.
  ///
  /// In en, this message translates to:
  /// **'It opens in your phone\'s viewer. Opening it marks this lesson done.'**
  String get lessonFileBody;

  /// No description provided for @lessonFileOpen.
  ///
  /// In en, this message translates to:
  /// **'Open the file'**
  String get lessonFileOpen;

  /// No description provided for @quizEmptyTitle.
  ///
  /// In en, this message translates to:
  /// **'No questions yet'**
  String get quizEmptyTitle;

  /// No description provided for @quizEmptyBody.
  ///
  /// In en, this message translates to:
  /// **'The teacher has not added questions to this quiz.'**
  String get quizEmptyBody;

  /// No description provided for @quizPassMark.
  ///
  /// In en, this message translates to:
  /// **'Pass mark {pct}%'**
  String quizPassMark(int pct);

  /// No description provided for @quizAttemptsLeft.
  ///
  /// In en, this message translates to:
  /// **'{count, plural, =1{1 attempt left} other{{count} attempts left}}'**
  String quizAttemptsLeft(int count);

  /// No description provided for @quizBest.
  ///
  /// In en, this message translates to:
  /// **'Your best {pct}%'**
  String quizBest(int pct);

  /// No description provided for @quizScore.
  ///
  /// In en, this message translates to:
  /// **'You scored {pct}% ({earned} of {total})'**
  String quizScore(int pct, int earned, int total);

  /// No description provided for @quizPassed.
  ///
  /// In en, this message translates to:
  /// **'Passed - this lesson is done.'**
  String get quizPassed;

  /// No description provided for @quizNotPassed.
  ///
  /// In en, this message translates to:
  /// **'You need {pct}% to pass. Look at the answers, then try again.'**
  String quizNotPassed(int pct);

  /// No description provided for @quizNoAttempts.
  ///
  /// In en, this message translates to:
  /// **'No attempts left on this quiz.'**
  String get quizNoAttempts;

  /// No description provided for @quizSendFailed.
  ///
  /// In en, this message translates to:
  /// **'Your answers were not checked'**
  String get quizSendFailed;

  /// No description provided for @quizAnswerAll.
  ///
  /// In en, this message translates to:
  /// **'Answer every question first.'**
  String get quizAnswerAll;

  /// No description provided for @quizSubmit.
  ///
  /// In en, this message translates to:
  /// **'Check my answers'**
  String get quizSubmit;

  /// No description provided for @quizTryAgain.
  ///
  /// In en, this message translates to:
  /// **'Try again'**
  String get quizTryAgain;

  /// No description provided for @quizTrue.
  ///
  /// In en, this message translates to:
  /// **'True'**
  String get quizTrue;

  /// No description provided for @quizFalse.
  ///
  /// In en, this message translates to:
  /// **'False'**
  String get quizFalse;

  /// No description provided for @quizShortHint.
  ///
  /// In en, this message translates to:
  /// **'Type your answer'**
  String get quizShortHint;

  /// No description provided for @quizAccepted.
  ///
  /// In en, this message translates to:
  /// **'Answer: {answers}'**
  String quizAccepted(String answers);

  /// No description provided for @quizQuestionOf.
  ///
  /// In en, this message translates to:
  /// **'Question {index} of {count}'**
  String quizQuestionOf(int index, int count);

  /// No description provided for @quizRight.
  ///
  /// In en, this message translates to:
  /// **'Right'**
  String get quizRight;

  /// No description provided for @quizWrong.
  ///
  /// In en, this message translates to:
  /// **'Not quite'**
  String get quizWrong;

  /// No description provided for @quizPoints.
  ///
  /// In en, this message translates to:
  /// **'{count, plural, =1{1 point} other{{count} points}}'**
  String quizPoints(int count);

  /// No description provided for @quizPickAll.
  ///
  /// In en, this message translates to:
  /// **'Pick every right answer.'**
  String get quizPickAll;

  /// No description provided for @quizNeedsAnswer.
  ///
  /// In en, this message translates to:
  /// **'Answer this one.'**
  String get quizNeedsAnswer;

  /// No description provided for @assignmentBrief.
  ///
  /// In en, this message translates to:
  /// **'Assignment'**
  String get assignmentBrief;

  /// No description provided for @assignmentSuggestedDays.
  ///
  /// In en, this message translates to:
  /// **'{count, plural, =1{1 day} other{{count} days}}'**
  String assignmentSuggestedDays(int count);

  /// No description provided for @assignmentPassed.
  ///
  /// In en, this message translates to:
  /// **'Passed - this lesson is done.'**
  String get assignmentPassed;

  /// No description provided for @assignmentPassedScore.
  ///
  /// In en, this message translates to:
  /// **'Passed with {pct}% - this lesson is done.'**
  String assignmentPassedScore(int pct);

  /// No description provided for @assignmentNeedsWork.
  ///
  /// In en, this message translates to:
  /// **'Needs work - read the feedback and hand in again.'**
  String get assignmentNeedsWork;

  /// No description provided for @assignmentWaiting.
  ///
  /// In en, this message translates to:
  /// **'Handed in. Your teacher will review it.'**
  String get assignmentWaiting;

  /// No description provided for @assignmentYourWork.
  ///
  /// In en, this message translates to:
  /// **'Your work'**
  String get assignmentYourWork;

  /// No description provided for @assignmentHandInAgainTitle.
  ///
  /// In en, this message translates to:
  /// **'Hand in again'**
  String get assignmentHandInAgainTitle;

  /// No description provided for @assignmentReplaces.
  ///
  /// In en, this message translates to:
  /// **'Until it is reviewed, a new hand-in replaces the last one.'**
  String get assignmentReplaces;

  /// No description provided for @assignmentWordsHint.
  ///
  /// In en, this message translates to:
  /// **'Write your answer or working here'**
  String get assignmentWordsHint;

  /// No description provided for @assignmentRemoveFile.
  ///
  /// In en, this message translates to:
  /// **'Remove'**
  String get assignmentRemoveFile;

  /// No description provided for @assignmentAddPhoto.
  ///
  /// In en, this message translates to:
  /// **'Add a photo'**
  String get assignmentAddPhoto;

  /// No description provided for @assignmentAddFile.
  ///
  /// In en, this message translates to:
  /// **'Add a PDF'**
  String get assignmentAddFile;

  /// No description provided for @assignmentNothing.
  ///
  /// In en, this message translates to:
  /// **'Write something or add a file first.'**
  String get assignmentNothing;

  /// No description provided for @assignmentFileType.
  ///
  /// In en, this message translates to:
  /// **'Add a photo or a PDF.'**
  String get assignmentFileType;

  /// No description provided for @assignmentFileTooBig.
  ///
  /// In en, this message translates to:
  /// **'That file is over 20 MB.'**
  String get assignmentFileTooBig;

  /// No description provided for @assignmentTooManyFiles.
  ///
  /// In en, this message translates to:
  /// **'Up to {count} files.'**
  String assignmentTooManyFiles(int count);

  /// No description provided for @assignmentSendFailed.
  ///
  /// In en, this message translates to:
  /// **'Your work was not handed in'**
  String get assignmentSendFailed;

  /// No description provided for @assignmentHandIn.
  ///
  /// In en, this message translates to:
  /// **'Hand in'**
  String get assignmentHandIn;

  /// No description provided for @assignmentRound.
  ///
  /// In en, this message translates to:
  /// **'Hand-in {round}'**
  String assignmentRound(int round);

  /// No description provided for @quizOfflineBody.
  ///
  /// In en, this message translates to:
  /// **'You are offline. Your answers are kept here - check them when you are back online.'**
  String get quizOfflineBody;

  /// No description provided for @assignmentOfflineBody.
  ///
  /// In en, this message translates to:
  /// **'You are offline. Your work is kept here - hand it in when you are back online.'**
  String get assignmentOfflineBody;

  /// No description provided for @lessonContentOfflineBody.
  ///
  /// In en, this message translates to:
  /// **'This lesson opens when the connection is back.'**
  String get lessonContentOfflineBody;

  /// No description provided for @communityJustNow.
  ///
  /// In en, this message translates to:
  /// **'just now'**
  String get communityJustNow;

  /// No description provided for @communityMinutesAgo.
  ///
  /// In en, this message translates to:
  /// **'{n} min ago'**
  String communityMinutesAgo(int n);

  /// No description provided for @communityHoursAgo.
  ///
  /// In en, this message translates to:
  /// **'{n} h ago'**
  String communityHoursAgo(int n);

  /// No description provided for @communityOffline.
  ///
  /// In en, this message translates to:
  /// **'This will load when you are back online.'**
  String get communityOffline;

  /// No description provided for @communityQueued.
  ///
  /// In en, this message translates to:
  /// **'Saved on this phone. It will post when you are back online.'**
  String get communityQueued;

  /// No description provided for @communityFailed.
  ///
  /// In en, this message translates to:
  /// **'That did not go through. Try again in a moment.'**
  String get communityFailed;

  /// No description provided for @reviewsTitle.
  ///
  /// In en, this message translates to:
  /// **'Reviews'**
  String get reviewsTitle;

  /// No description provided for @reviewsCount.
  ///
  /// In en, this message translates to:
  /// **'{count, plural, =1{1 rating} other{{count} ratings}}'**
  String reviewsCount(int count);

  /// No description provided for @reviewsAll.
  ///
  /// In en, this message translates to:
  /// **'All reviews'**
  String get reviewsAll;

  /// No description provided for @reviewsEmpty.
  ///
  /// In en, this message translates to:
  /// **'No reviews yet. Learners who buy this course can rate it.'**
  String get reviewsEmpty;

  /// No description provided for @reviewsNoneLikeThat.
  ///
  /// In en, this message translates to:
  /// **'No reviews with those stars.'**
  String get reviewsNoneLikeThat;

  /// No description provided for @reviewsMore.
  ///
  /// In en, this message translates to:
  /// **'Show more reviews'**
  String get reviewsMore;

  /// No description provided for @reviewsError.
  ///
  /// In en, this message translates to:
  /// **'The reviews did not load'**
  String get reviewsError;

  /// No description provided for @reviewReplyFrom.
  ///
  /// In en, this message translates to:
  /// **'Reply from {name}'**
  String reviewReplyFrom(String name);

  /// No description provided for @reviewEdited.
  ///
  /// In en, this message translates to:
  /// **'edited'**
  String get reviewEdited;

  /// No description provided for @rateCourse.
  ///
  /// In en, this message translates to:
  /// **'Rate this course'**
  String get rateCourse;

  /// No description provided for @rateYours.
  ///
  /// In en, this message translates to:
  /// **'{stars} ★ Your rating'**
  String rateYours(int stars);

  /// No description provided for @rateTitle.
  ///
  /// In en, this message translates to:
  /// **'How was this course?'**
  String get rateTitle;

  /// No description provided for @rateBody.
  ///
  /// In en, this message translates to:
  /// **'Your first name and your review are shown on the course page.'**
  String get rateBody;

  /// No description provided for @rateWords.
  ///
  /// In en, this message translates to:
  /// **'Tell other learners about it (optional)'**
  String get rateWords;

  /// No description provided for @ratePost.
  ///
  /// In en, this message translates to:
  /// **'Post review'**
  String get ratePost;

  /// No description provided for @rateUpdate.
  ///
  /// In en, this message translates to:
  /// **'Save changes'**
  String get rateUpdate;

  /// No description provided for @rateRemove.
  ///
  /// In en, this message translates to:
  /// **'Remove review'**
  String get rateRemove;

  /// No description provided for @rateHidden.
  ///
  /// In en, this message translates to:
  /// **'The platform has hidden this review. You can edit it.'**
  String get rateHidden;

  /// No description provided for @rateStar1.
  ///
  /// In en, this message translates to:
  /// **'Poor'**
  String get rateStar1;

  /// No description provided for @rateStar2.
  ///
  /// In en, this message translates to:
  /// **'Fair'**
  String get rateStar2;

  /// No description provided for @rateStar3.
  ///
  /// In en, this message translates to:
  /// **'Good'**
  String get rateStar3;

  /// No description provided for @rateStar4.
  ///
  /// In en, this message translates to:
  /// **'Very good'**
  String get rateStar4;

  /// No description provided for @rateStar5.
  ///
  /// In en, this message translates to:
  /// **'Excellent'**
  String get rateStar5;

  /// No description provided for @doubtsTitle.
  ///
  /// In en, this message translates to:
  /// **'Doubts'**
  String get doubtsTitle;

  /// No description provided for @doubtsCourse.
  ///
  /// In en, this message translates to:
  /// **'Whole course'**
  String get doubtsCourse;

  /// No description provided for @doubtsLesson.
  ///
  /// In en, this message translates to:
  /// **'This lesson'**
  String get doubtsLesson;

  /// No description provided for @doubtsWaiting.
  ///
  /// In en, this message translates to:
  /// **'Waiting'**
  String get doubtsWaiting;

  /// No description provided for @doubtsAnswered.
  ///
  /// In en, this message translates to:
  /// **'Answered'**
  String get doubtsAnswered;

  /// No description provided for @doubtsMine.
  ///
  /// In en, this message translates to:
  /// **'Mine'**
  String get doubtsMine;

  /// No description provided for @doubtsEmpty.
  ///
  /// In en, this message translates to:
  /// **'No doubts here yet. Stuck on something? Ask - your teacher will see it.'**
  String get doubtsEmpty;

  /// No description provided for @doubtsMore.
  ///
  /// In en, this message translates to:
  /// **'Show more doubts'**
  String get doubtsMore;

  /// No description provided for @doubtsError.
  ///
  /// In en, this message translates to:
  /// **'The doubts did not load'**
  String get doubtsError;

  /// No description provided for @doubtReplies.
  ///
  /// In en, this message translates to:
  /// **'{count, plural, =0{No replies yet} =1{1 reply} other{{count} replies}}'**
  String doubtReplies(int count);

  /// No description provided for @doubtAbout.
  ///
  /// In en, this message translates to:
  /// **'About: {lesson}'**
  String doubtAbout(String lesson);

  /// No description provided for @doubtAsk.
  ///
  /// In en, this message translates to:
  /// **'Ask a doubt'**
  String get doubtAsk;

  /// No description provided for @doubtAskBody.
  ///
  /// In en, this message translates to:
  /// **'Be specific: what you tried, and where you got stuck. Maths between dollar signs works, like \$x^2\$.'**
  String get doubtAskBody;

  /// No description provided for @doubtFieldTitle.
  ///
  /// In en, this message translates to:
  /// **'Your question in one line'**
  String get doubtFieldTitle;

  /// No description provided for @doubtFieldBody.
  ///
  /// In en, this message translates to:
  /// **'Details: what did you try?'**
  String get doubtFieldBody;

  /// No description provided for @doubtAboutLesson.
  ///
  /// In en, this message translates to:
  /// **'About this lesson: {lesson}'**
  String doubtAboutLesson(String lesson);

  /// No description provided for @doubtTitleShort.
  ///
  /// In en, this message translates to:
  /// **'Write at least 3 characters.'**
  String get doubtTitleShort;

  /// No description provided for @doubtBodyRequired.
  ///
  /// In en, this message translates to:
  /// **'Add a few words about it.'**
  String get doubtBodyRequired;

  /// No description provided for @doubtPost.
  ///
  /// In en, this message translates to:
  /// **'Post doubt'**
  String get doubtPost;

  /// No description provided for @doubtYou.
  ///
  /// In en, this message translates to:
  /// **'You'**
  String get doubtYou;

  /// No description provided for @doubtTeacher.
  ///
  /// In en, this message translates to:
  /// **'Teacher'**
  String get doubtTeacher;

  /// No description provided for @doubtAnswer.
  ///
  /// In en, this message translates to:
  /// **'Answer'**
  String get doubtAnswer;

  /// No description provided for @doubtMarkAnswer.
  ///
  /// In en, this message translates to:
  /// **'Mark as answer'**
  String get doubtMarkAnswer;

  /// No description provided for @doubtUnmark.
  ///
  /// In en, this message translates to:
  /// **'Not the answer'**
  String get doubtUnmark;

  /// No description provided for @doubtReplyHint.
  ///
  /// In en, this message translates to:
  /// **'Write a reply'**
  String get doubtReplyHint;

  /// No description provided for @doubtSend.
  ///
  /// In en, this message translates to:
  /// **'Reply'**
  String get doubtSend;

  /// No description provided for @doubtNoReplies.
  ///
  /// In en, this message translates to:
  /// **'No replies yet. Your teacher has been told.'**
  String get doubtNoReplies;

  /// No description provided for @doubtHiddenOwn.
  ///
  /// In en, this message translates to:
  /// **'The platform took this doubt down. Only you can see it.'**
  String get doubtHiddenOwn;

  /// No description provided for @learnSignInTitle.
  ///
  /// In en, this message translates to:
  /// **'Welcome back'**
  String get learnSignInTitle;

  /// No description provided for @learnSignInLead.
  ///
  /// In en, this message translates to:
  /// **'Sign in with the phone number you signed up with. We will text you a code.'**
  String get learnSignInLead;

  /// No description provided for @welcomeHaveAccount.
  ///
  /// In en, this message translates to:
  /// **'I already have an account'**
  String get welcomeHaveAccount;

  /// No description provided for @learnHaveAccount.
  ///
  /// In en, this message translates to:
  /// **'Already have an account? Sign in'**
  String get learnHaveAccount;

  /// No description provided for @learnNoAccount.
  ///
  /// In en, this message translates to:
  /// **'New here? Create an account'**
  String get learnNoAccount;

  /// No description provided for @proofGoogle.
  ///
  /// In en, this message translates to:
  /// **'Continue with Google'**
  String get proofGoogle;

  /// No description provided for @proofEmail.
  ///
  /// In en, this message translates to:
  /// **'Continue with email'**
  String get proofEmail;

  /// No description provided for @proofOrPhone.
  ///
  /// In en, this message translates to:
  /// **'or use your mobile number'**
  String get proofOrPhone;

  /// No description provided for @proofOpeningGoogle.
  ///
  /// In en, this message translates to:
  /// **'Opening Google'**
  String get proofOpeningGoogle;

  /// No description provided for @proofWaysOff.
  ///
  /// In en, this message translates to:
  /// **'Google and email sign-in are not switched on here yet. Your mobile number works as always.'**
  String get proofWaysOff;

  /// No description provided for @proofGoogleClosed.
  ///
  /// In en, this message translates to:
  /// **'Google closed before you chose an account. Try again, or use another way.'**
  String get proofGoogleClosed;

  /// No description provided for @proofUnavailable.
  ///
  /// In en, this message translates to:
  /// **'This way in is not switched on for the app yet. Use your mobile number.'**
  String get proofUnavailable;

  /// No description provided for @proofOffline.
  ///
  /// In en, this message translates to:
  /// **'You are offline. Connect to the internet and try again.'**
  String get proofOffline;

  /// No description provided for @proofBusy.
  ///
  /// In en, this message translates to:
  /// **'Too many tries from this phone. Wait a few minutes and try again.'**
  String get proofBusy;

  /// No description provided for @proofFailed.
  ///
  /// In en, this message translates to:
  /// **'Something went wrong. Please try again.'**
  String get proofFailed;

  /// No description provided for @proofExpired.
  ///
  /// In en, this message translates to:
  /// **'We could not confirm that sign-in. Please start again.'**
  String get proofExpired;

  /// No description provided for @proofDisabled.
  ///
  /// In en, this message translates to:
  /// **'This account is closed. Write to support if you think that is a mistake.'**
  String get proofDisabled;

  /// No description provided for @proofEmailTitle.
  ///
  /// In en, this message translates to:
  /// **'Continue with email'**
  String get proofEmailTitle;

  /// No description provided for @proofEmailLead.
  ///
  /// In en, this message translates to:
  /// **'We will email you a link that signs you in. No password needed.'**
  String get proofEmailLead;

  /// No description provided for @proofEmailLabel.
  ///
  /// In en, this message translates to:
  /// **'Email address'**
  String get proofEmailLabel;

  /// No description provided for @proofEmailInvalid.
  ///
  /// In en, this message translates to:
  /// **'Enter an email address like name@example.com.'**
  String get proofEmailInvalid;

  /// No description provided for @proofSendLink.
  ///
  /// In en, this message translates to:
  /// **'Email me a sign-in link'**
  String get proofSendLink;

  /// No description provided for @proofSentTitle.
  ///
  /// In en, this message translates to:
  /// **'Check your email'**
  String get proofSentTitle;

  /// No description provided for @proofSentLead.
  ///
  /// In en, this message translates to:
  /// **'We sent a sign-in link to {email}.'**
  String proofSentLead(String email);

  /// No description provided for @proofSentHow.
  ///
  /// In en, this message translates to:
  /// **'Tapping it signs you in on the Learn website. To sign in here in the app, copy the link from the email and paste it below.'**
  String get proofSentHow;

  /// No description provided for @proofPasteLabel.
  ///
  /// In en, this message translates to:
  /// **'Paste the sign-in link'**
  String get proofPasteLabel;

  /// No description provided for @proofPasteAction.
  ///
  /// In en, this message translates to:
  /// **'Sign in with this link'**
  String get proofPasteAction;

  /// No description provided for @proofNotALink.
  ///
  /// In en, this message translates to:
  /// **'That is not a sign-in link. Copy the whole link from the email.'**
  String get proofNotALink;

  /// No description provided for @proofLinkExpired.
  ///
  /// In en, this message translates to:
  /// **'This link has expired or was already used. Ask for a new one.'**
  String get proofLinkExpired;

  /// No description provided for @proofWrongEmail.
  ///
  /// In en, this message translates to:
  /// **'This link was sent to a different email. Ask for a new one for this address.'**
  String get proofWrongEmail;

  /// No description provided for @proofResendLink.
  ///
  /// In en, this message translates to:
  /// **'Send the link again'**
  String get proofResendLink;

  /// No description provided for @proofResendIn.
  ///
  /// In en, this message translates to:
  /// **'Send again in {seconds}s'**
  String proofResendIn(int seconds);

  /// No description provided for @proofOtherEmail.
  ///
  /// In en, this message translates to:
  /// **'Use a different email'**
  String get proofOtherEmail;

  /// No description provided for @proofSigningIn.
  ///
  /// In en, this message translates to:
  /// **'Signing you in'**
  String get proofSigningIn;

  /// No description provided for @proofNoAccountTitle.
  ///
  /// In en, this message translates to:
  /// **'No account with this email yet'**
  String get proofNoAccountTitle;

  /// No description provided for @proofNoAccountLead.
  ///
  /// In en, this message translates to:
  /// **'{email} is not on a Learn account yet.'**
  String proofNoAccountLead(String email);

  /// No description provided for @proofCreate.
  ///
  /// In en, this message translates to:
  /// **'Create an account with this email'**
  String get proofCreate;

  /// No description provided for @proofJoinedWithPhone.
  ///
  /// In en, this message translates to:
  /// **'I joined with my mobile number'**
  String get proofJoinedWithPhone;

  /// No description provided for @proofJoinedWithPhoneLead.
  ///
  /// In en, this message translates to:
  /// **'Sign in with a code once and we add this email, so it works next time.'**
  String get proofJoinedWithPhoneLead;

  /// No description provided for @proofFinishTitle.
  ///
  /// In en, this message translates to:
  /// **'Almost done'**
  String get proofFinishTitle;

  /// No description provided for @proofFinishLead.
  ///
  /// In en, this message translates to:
  /// **'Your name and one confirmation, and your account is ready.'**
  String get proofFinishLead;

  /// No description provided for @proofContinuingAs.
  ///
  /// In en, this message translates to:
  /// **'Continuing as {email}'**
  String proofContinuingAs(String email);

  /// No description provided for @proofCreateAction.
  ///
  /// In en, this message translates to:
  /// **'Create my account'**
  String get proofCreateAction;

  /// No description provided for @proofLinkTitle.
  ///
  /// In en, this message translates to:
  /// **'Sign in to add your email'**
  String get proofLinkTitle;

  /// No description provided for @proofLinkLead.
  ///
  /// In en, this message translates to:
  /// **'Sign in with your mobile number once. We will add {email} to your account.'**
  String proofLinkLead(String email);

  /// No description provided for @proofLinkedNot.
  ///
  /// In en, this message translates to:
  /// **'You are signed in, but {email} could not be added: another account already uses it.'**
  String proofLinkedNot(String email);

  /// No description provided for @proofTryAnotherWay.
  ///
  /// In en, this message translates to:
  /// **'Try another way'**
  String get proofTryAnotherWay;

  /// No description provided for @learnMenu.
  ///
  /// In en, this message translates to:
  /// **'Menu'**
  String get learnMenu;

  /// No description provided for @shortsLike.
  ///
  /// In en, this message translates to:
  /// **'Like'**
  String get shortsLike;

  /// No description provided for @shortsUnlike.
  ///
  /// In en, this message translates to:
  /// **'Liked'**
  String get shortsUnlike;

  /// No description provided for @shortsLikeSignIn.
  ///
  /// In en, this message translates to:
  /// **'Sign in to like a short.'**
  String get shortsLikeSignIn;

  /// No description provided for @shortsLikeOffline.
  ///
  /// In en, this message translates to:
  /// **'You are offline. The like was not saved.'**
  String get shortsLikeOffline;

  /// No description provided for @shortsLikeFailed.
  ///
  /// In en, this message translates to:
  /// **'The like did not save. Try again.'**
  String get shortsLikeFailed;

  /// No description provided for @crewDutyTitle.
  ///
  /// In en, this message translates to:
  /// **'Bus duty'**
  String get crewDutyTitle;

  /// No description provided for @crewDutyRunning.
  ///
  /// In en, this message translates to:
  /// **'Trip running · {code}'**
  String crewDutyRunning(String code);

  /// No description provided for @crewDutyRoutes.
  ///
  /// In en, this message translates to:
  /// **'{count, plural, =1{1 route today} other{{count} routes today}}'**
  String crewDutyRoutes(int count);

  /// No description provided for @crewOpen.
  ///
  /// In en, this message translates to:
  /// **'Open'**
  String get crewOpen;

  /// No description provided for @crewWhichWay.
  ///
  /// In en, this message translates to:
  /// **'Which way?'**
  String get crewWhichWay;

  /// No description provided for @crewToSchool.
  ///
  /// In en, this message translates to:
  /// **'To school'**
  String get crewToSchool;

  /// No description provided for @crewFromSchool.
  ///
  /// In en, this message translates to:
  /// **'Home'**
  String get crewFromSchool;

  /// No description provided for @crewStart.
  ///
  /// In en, this message translates to:
  /// **'Start trip'**
  String get crewStart;

  /// No description provided for @crewCheckTitle.
  ///
  /// In en, this message translates to:
  /// **'Before you start'**
  String get crewCheckTitle;

  /// No description provided for @crewCheckLead.
  ///
  /// In en, this message translates to:
  /// **'Check each one on the bus. If something is wrong, say so and carry on.'**
  String get crewCheckLead;

  /// No description provided for @crewCheckOk.
  ///
  /// In en, this message translates to:
  /// **'OK'**
  String get crewCheckOk;

  /// No description provided for @crewCheckProblem.
  ///
  /// In en, this message translates to:
  /// **'Problem'**
  String get crewCheckProblem;

  /// No description provided for @crewCheckNoteHint.
  ///
  /// In en, this message translates to:
  /// **'What is wrong? (optional)'**
  String get crewCheckNoteHint;

  /// No description provided for @crewCheckPhotoAdd.
  ///
  /// In en, this message translates to:
  /// **'Photo of the empty bus (optional)'**
  String get crewCheckPhotoAdd;

  /// No description provided for @crewCheckPhotoAgain.
  ///
  /// In en, this message translates to:
  /// **'Take the photo again'**
  String get crewCheckPhotoAgain;

  /// No description provided for @crewCheckProblemNote.
  ///
  /// In en, this message translates to:
  /// **'The transport desk is told. You can still start the trip.'**
  String get crewCheckProblemNote;

  /// No description provided for @crewEnd.
  ///
  /// In en, this message translates to:
  /// **'End trip'**
  String get crewEnd;

  /// No description provided for @crewEndTitle.
  ///
  /// In en, this message translates to:
  /// **'End this trip?'**
  String get crewEndTitle;

  /// No description provided for @crewEndBody.
  ///
  /// In en, this message translates to:
  /// **'The bus leaves the parents\' map. Positions not sent yet still go.'**
  String get crewEndBody;

  /// No description provided for @crewKeepGoing.
  ///
  /// In en, this message translates to:
  /// **'Keep going'**
  String get crewKeepGoing;

  /// No description provided for @crewExplainTitle.
  ///
  /// In en, this message translates to:
  /// **'Share where the bus is'**
  String get crewExplainTitle;

  /// No description provided for @crewExplainBody.
  ///
  /// In en, this message translates to:
  /// **'While a trip runs, the school and the pupils\' parents see where the bus is. Only between Start trip and End trip, never after work.'**
  String get crewExplainBody;

  /// No description provided for @crewAllow.
  ///
  /// In en, this message translates to:
  /// **'Allow location'**
  String get crewAllow;

  /// No description provided for @crewBlocked.
  ///
  /// In en, this message translates to:
  /// **'Location is turned off for this app. Turn it on in the phone\'s settings to share the bus.'**
  String get crewBlocked;

  /// No description provided for @crewServiceOff.
  ///
  /// In en, this message translates to:
  /// **'The phone\'s location is switched off. Turn it on to share the bus.'**
  String get crewServiceOff;

  /// No description provided for @crewOpenSettings.
  ///
  /// In en, this message translates to:
  /// **'Open settings'**
  String get crewOpenSettings;

  /// No description provided for @crewSharingOn.
  ///
  /// In en, this message translates to:
  /// **'Sharing the bus\'s position'**
  String get crewSharingOn;

  /// No description provided for @crewSharingWaiting.
  ///
  /// In en, this message translates to:
  /// **'Waiting for the phone\'s position…'**
  String get crewSharingWaiting;

  /// No description provided for @crewNotificationTitle.
  ///
  /// In en, this message translates to:
  /// **'Sharing the bus\'s position'**
  String get crewNotificationTitle;

  /// No description provided for @crewNotificationText.
  ///
  /// In en, this message translates to:
  /// **'Until you end the trip'**
  String get crewNotificationText;

  /// No description provided for @crewStops.
  ///
  /// In en, this message translates to:
  /// **'Stops'**
  String get crewStops;

  /// No description provided for @crewBoard.
  ///
  /// In en, this message translates to:
  /// **'Boarded'**
  String get crewBoard;

  /// No description provided for @crewAlight.
  ///
  /// In en, this message translates to:
  /// **'Dropped'**
  String get crewAlight;

  /// No description provided for @crewNoPupils.
  ///
  /// In en, this message translates to:
  /// **'No pupils board here'**
  String get crewNoPupils;

  /// No description provided for @crewQueued.
  ///
  /// In en, this message translates to:
  /// **'{count, plural, =1{1 change not sent yet. It goes when there is signal.} other{{count} changes not sent yet. They go when there is signal.}}'**
  String crewQueued(int count);

  /// No description provided for @crewNoRoutesTitle.
  ///
  /// In en, this message translates to:
  /// **'No bus duty today'**
  String get crewNoRoutesTitle;

  /// No description provided for @crewNoRoutesBody.
  ///
  /// In en, this message translates to:
  /// **'You are not on a route. The transport office puts you on one.'**
  String get crewNoRoutesBody;

  /// No description provided for @crewFailedTitle.
  ///
  /// In en, this message translates to:
  /// **'Could not load the route'**
  String get crewFailedTitle;

  /// No description provided for @crewFailedBody.
  ///
  /// In en, this message translates to:
  /// **'Nothing was changed. Try again when the phone has signal.'**
  String get crewFailedBody;

  /// No description provided for @crewOfflineBody.
  ///
  /// In en, this message translates to:
  /// **'The pupils show once the phone has connected. A trip and its taps are kept and sent later.'**
  String get crewOfflineBody;

  /// No description provided for @crewNotYours.
  ///
  /// In en, this message translates to:
  /// **'This route is not yours today. The transport office can check who crews it.'**
  String get crewNotYours;

  /// No description provided for @crewTryAgain.
  ///
  /// In en, this message translates to:
  /// **'Try again'**
  String get crewTryAgain;

  /// No description provided for @busLabel.
  ///
  /// In en, this message translates to:
  /// **'Bus'**
  String get busLabel;

  /// No description provided for @busNoRouteTitle.
  ///
  /// In en, this message translates to:
  /// **'{name} is not on a bus route'**
  String busNoRouteTitle(String name);

  /// No description provided for @busNoRouteBody.
  ///
  /// In en, this message translates to:
  /// **'When the school puts them on a route, the bus shows here.'**
  String get busNoRouteBody;

  /// No description provided for @busNotRunningTitle.
  ///
  /// In en, this message translates to:
  /// **'The bus is not on the road'**
  String get busNotRunningTitle;

  /// No description provided for @busNotRunningBody.
  ///
  /// In en, this message translates to:
  /// **'It shows here once the crew starts the trip.'**
  String get busNotRunningBody;

  /// No description provided for @busPickupAt.
  ///
  /// In en, this message translates to:
  /// **'Pickup at {stop}, {time}'**
  String busPickupAt(String stop, String time);

  /// No description provided for @busDropAt.
  ///
  /// In en, this message translates to:
  /// **'Drop at {stop}, {time}'**
  String busDropAt(String stop, String time);

  /// No description provided for @busStartingTitle.
  ///
  /// In en, this message translates to:
  /// **'The trip has started'**
  String get busStartingTitle;

  /// No description provided for @busStartingBody.
  ///
  /// In en, this message translates to:
  /// **'Waiting for the bus\'s first position.'**
  String get busStartingBody;

  /// No description provided for @busMinutes.
  ///
  /// In en, this message translates to:
  /// **'{minutes, plural, =1{1 min} other{{minutes} min}}'**
  String busMinutes(int minutes);

  /// No description provided for @busToStop.
  ///
  /// In en, this message translates to:
  /// **'to {stop}'**
  String busToStop(String stop);

  /// No description provided for @busToDrop.
  ///
  /// In en, this message translates to:
  /// **'to drop at {stop}'**
  String busToDrop(String stop);

  /// No description provided for @busArriving.
  ///
  /// In en, this message translates to:
  /// **'At {stop} now'**
  String busArriving(String stop);

  /// No description provided for @busOnBus.
  ///
  /// In en, this message translates to:
  /// **'{name} is on the bus'**
  String busOnBus(String name);

  /// No description provided for @busBoardedAt.
  ///
  /// In en, this message translates to:
  /// **'Boarded at {stop}, {time}'**
  String busBoardedAt(String stop, String time);

  /// No description provided for @busDropped.
  ///
  /// In en, this message translates to:
  /// **'{name} was dropped'**
  String busDropped(String name);

  /// No description provided for @busDroppedAt.
  ///
  /// In en, this message translates to:
  /// **'At {stop}, {time}'**
  String busDroppedAt(String stop, String time);

  /// No description provided for @busAway.
  ///
  /// In en, this message translates to:
  /// **'{km} km away'**
  String busAway(String km);

  /// No description provided for @busSpeed.
  ///
  /// In en, this message translates to:
  /// **'{kmh} km/h'**
  String busSpeed(String kmh);

  /// No description provided for @busHeard.
  ///
  /// In en, this message translates to:
  /// **'Updated {time}'**
  String busHeard(String time);

  /// No description provided for @busStale.
  ///
  /// In en, this message translates to:
  /// **'No position for a few minutes. The crew’s phone may be out of signal.'**
  String get busStale;

  /// No description provided for @busReconnecting.
  ///
  /// In en, this message translates to:
  /// **'Reconnecting. Showing what was last heard at {time}.'**
  String busReconnecting(String time);

  /// No description provided for @busRoute.
  ///
  /// In en, this message translates to:
  /// **'Route {code}'**
  String busRoute(String code);

  /// No description provided for @busToday.
  ///
  /// In en, this message translates to:
  /// **'Today'**
  String get busToday;

  /// No description provided for @busTodayBoard.
  ///
  /// In en, this message translates to:
  /// **'Boarded at {stop}'**
  String busTodayBoard(String stop);

  /// No description provided for @busTodayAlight.
  ///
  /// In en, this message translates to:
  /// **'Dropped at {stop}'**
  String busTodayAlight(String stop);

  /// No description provided for @busNothingToday.
  ///
  /// In en, this message translates to:
  /// **'No boardings yet today.'**
  String get busNothingToday;

  /// No description provided for @busErrorTitle.
  ///
  /// In en, this message translates to:
  /// **'Could not load the bus'**
  String get busErrorTitle;

  /// No description provided for @busErrorBody.
  ///
  /// In en, this message translates to:
  /// **'Nothing was changed. Try again.'**
  String get busErrorBody;

  /// No description provided for @busOfflineBody.
  ///
  /// In en, this message translates to:
  /// **'You are offline. The bus shows here when the phone connects.'**
  String get busOfflineBody;

  /// No description provided for @busNoPermission.
  ///
  /// In en, this message translates to:
  /// **'The school has not shared this child’s bus with this account.'**
  String get busNoPermission;

  /// No description provided for @busRequestsTitle.
  ///
  /// In en, this message translates to:
  /// **'Tell the bus'**
  String get busRequestsTitle;

  /// No description provided for @busRequestsLead.
  ///
  /// In en, this message translates to:
  /// **'Not riding needs nobody’s say-so. A new stop goes to the transport desk.'**
  String get busRequestsLead;

  /// No description provided for @busNotRidingAction.
  ///
  /// In en, this message translates to:
  /// **'Not riding'**
  String get busNotRidingAction;

  /// No description provided for @busChangeStopAction.
  ///
  /// In en, this message translates to:
  /// **'Change stop'**
  String get busChangeStopAction;

  /// No description provided for @busOffMorning.
  ///
  /// In en, this message translates to:
  /// **'{name} is not riding this morning'**
  String busOffMorning(String name);

  /// No description provided for @busOffEvening.
  ///
  /// In en, this message translates to:
  /// **'{name} is not riding this evening'**
  String busOffEvening(String name);

  /// No description provided for @busOffToday.
  ///
  /// In en, this message translates to:
  /// **'{name} is not riding today'**
  String busOffToday(String name);

  /// No description provided for @busSessionMorning.
  ///
  /// In en, this message translates to:
  /// **'Morning'**
  String get busSessionMorning;

  /// No description provided for @busSessionEvening.
  ///
  /// In en, this message translates to:
  /// **'Evening'**
  String get busSessionEvening;

  /// No description provided for @busSessionBoth.
  ///
  /// In en, this message translates to:
  /// **'Morning and evening'**
  String get busSessionBoth;

  /// No description provided for @busRidingAfterAll.
  ///
  /// In en, this message translates to:
  /// **'Riding after all'**
  String get busRidingAfterAll;

  /// No description provided for @busNotRidingSheetTitle.
  ///
  /// In en, this message translates to:
  /// **'{name} will not ride'**
  String busNotRidingSheetTitle(String name);

  /// No description provided for @busWhichDays.
  ///
  /// In en, this message translates to:
  /// **'Which days'**
  String get busWhichDays;

  /// No description provided for @busDayToday.
  ///
  /// In en, this message translates to:
  /// **'Today'**
  String get busDayToday;

  /// No description provided for @busDayTomorrow.
  ///
  /// In en, this message translates to:
  /// **'Tomorrow'**
  String get busDayTomorrow;

  /// No description provided for @busDayChoose.
  ///
  /// In en, this message translates to:
  /// **'Choose dates'**
  String get busDayChoose;

  /// No description provided for @busWhichTrips.
  ///
  /// In en, this message translates to:
  /// **'Which trips'**
  String get busWhichTrips;

  /// No description provided for @busReasonOptional.
  ///
  /// In en, this message translates to:
  /// **'Reason (optional)'**
  String get busReasonOptional;

  /// No description provided for @busTellBus.
  ///
  /// In en, this message translates to:
  /// **'Tell the bus'**
  String get busTellBus;

  /// No description provided for @busStopSheetTitle.
  ///
  /// In en, this message translates to:
  /// **'A new stop for {name}'**
  String busStopSheetTitle(String name);

  /// No description provided for @busStopRoute.
  ///
  /// In en, this message translates to:
  /// **'Route'**
  String get busStopRoute;

  /// No description provided for @busStopStop.
  ///
  /// In en, this message translates to:
  /// **'Stop'**
  String get busStopStop;

  /// No description provided for @busStopFromDate.
  ///
  /// In en, this message translates to:
  /// **'From a date'**
  String get busStopFromDate;

  /// No description provided for @busStopSomeDays.
  ///
  /// In en, this message translates to:
  /// **'On certain days'**
  String get busStopSomeDays;

  /// No description provided for @busStopFirstDay.
  ///
  /// In en, this message translates to:
  /// **'First day: {date}'**
  String busStopFirstDay(String date);

  /// No description provided for @busStopSend.
  ///
  /// In en, this message translates to:
  /// **'Send to the transport desk'**
  String get busStopSend;

  /// No description provided for @busStopTo.
  ///
  /// In en, this message translates to:
  /// **'{stop}, route {code}'**
  String busStopTo(String stop, String code);

  /// No description provided for @busStopFrom.
  ///
  /// In en, this message translates to:
  /// **'From {date}'**
  String busStopFrom(String date);

  /// No description provided for @busStopEvery.
  ///
  /// In en, this message translates to:
  /// **'Every {days}, from {date}'**
  String busStopEvery(String days, String date);

  /// No description provided for @busStopWaiting.
  ///
  /// In en, this message translates to:
  /// **'Waiting'**
  String get busStopWaiting;

  /// No description provided for @busStopApproved.
  ///
  /// In en, this message translates to:
  /// **'Approved'**
  String get busStopApproved;

  /// No description provided for @busStopDeclined.
  ///
  /// In en, this message translates to:
  /// **'Declined'**
  String get busStopDeclined;

  /// No description provided for @busStopWithdrawn.
  ///
  /// In en, this message translates to:
  /// **'Taken back'**
  String get busStopWithdrawn;

  /// No description provided for @busStopEnded.
  ///
  /// In en, this message translates to:
  /// **'Ended'**
  String get busStopEnded;

  /// No description provided for @busStopTakeBack.
  ///
  /// In en, this message translates to:
  /// **'Take back'**
  String get busStopTakeBack;

  /// No description provided for @busStopEnd.
  ///
  /// In en, this message translates to:
  /// **'Stop this'**
  String get busStopEnd;

  /// No description provided for @busRequestFailed.
  ///
  /// In en, this message translates to:
  /// **'That did not go through. Check your connection and try again.'**
  String get busRequestFailed;

  /// No description provided for @crewNotRidingMorning.
  ///
  /// In en, this message translates to:
  /// **'Not riding this morning'**
  String get crewNotRidingMorning;

  /// No description provided for @crewNotRidingEvening.
  ///
  /// In en, this message translates to:
  /// **'Not riding this evening'**
  String get crewNotRidingEvening;

  /// No description provided for @crewNotRidingToday.
  ///
  /// In en, this message translates to:
  /// **'Not riding today'**
  String get crewNotRidingToday;

  /// No description provided for @notifEventStopChangeDecided.
  ///
  /// In en, this message translates to:
  /// **'Bus stop changes'**
  String get notifEventStopChangeDecided;

  /// No description provided for @notifEventPaperDue.
  ///
  /// In en, this message translates to:
  /// **'Transport papers due'**
  String get notifEventPaperDue;

  /// No description provided for @pushBannerStopChangeDecided.
  ///
  /// In en, this message translates to:
  /// **'The school decided your stop change'**
  String get pushBannerStopChangeDecided;

  /// No description provided for @pushBannerPaperDue.
  ///
  /// In en, this message translates to:
  /// **'A bus or crew paper needs renewing'**
  String get pushBannerPaperDue;

  /// No description provided for @busPickupTime.
  ///
  /// In en, this message translates to:
  /// **'Pickup {time}'**
  String busPickupTime(String time);

  /// No description provided for @busDropTime.
  ///
  /// In en, this message translates to:
  /// **'Drop {time}'**
  String busDropTime(String time);

  /// No description provided for @parentNpsQuestion.
  ///
  /// In en, this message translates to:
  /// **'How likely are you to recommend this app to another parent?'**
  String get parentNpsQuestion;

  /// No description provided for @parentNpsNotNow.
  ///
  /// In en, this message translates to:
  /// **'Not now'**
  String get parentNpsNotNow;

  /// No description provided for @parentNpsUnlikely.
  ///
  /// In en, this message translates to:
  /// **'Not at all likely'**
  String get parentNpsUnlikely;

  /// No description provided for @parentNpsLikely.
  ///
  /// In en, this message translates to:
  /// **'Extremely likely'**
  String get parentNpsLikely;

  /// No description provided for @parentNpsComment.
  ///
  /// In en, this message translates to:
  /// **'What is the one thing we should do better? (optional)'**
  String get parentNpsComment;

  /// No description provided for @parentNpsMayCall.
  ///
  /// In en, this message translates to:
  /// **'You may call me about this'**
  String get parentNpsMayCall;

  /// No description provided for @parentNpsSend.
  ///
  /// In en, this message translates to:
  /// **'Send'**
  String get parentNpsSend;

  /// No description provided for @parentNpsThanks.
  ///
  /// In en, this message translates to:
  /// **'Thank you - that goes straight to the people who build the app.'**
  String get parentNpsThanks;

  /// No description provided for @parentNpsFailed.
  ///
  /// In en, this message translates to:
  /// **'That did not go through. Try again.'**
  String get parentNpsFailed;

  /// No description provided for @kitTitle.
  ///
  /// In en, this message translates to:
  /// **'Books and kit'**
  String get kitTitle;

  /// No description provided for @kitRowSub.
  ///
  /// In en, this message translates to:
  /// **'Received, still to come, and what goes back'**
  String get kitRowSub;

  /// No description provided for @kitMineTitle.
  ///
  /// In en, this message translates to:
  /// **'My items'**
  String get kitMineTitle;

  /// No description provided for @kitMineRowSub.
  ///
  /// In en, this message translates to:
  /// **'Your kit, and what you hold from the school'**
  String get kitMineRowSub;

  /// No description provided for @kitNoneTitle.
  ///
  /// In en, this message translates to:
  /// **'Nothing from the school yet'**
  String get kitNoneTitle;

  /// No description provided for @kitNoneBody.
  ///
  /// In en, this message translates to:
  /// **'When the school sets a kit or hands something over, it appears here.'**
  String get kitNoneBody;

  /// No description provided for @kitNotShared.
  ///
  /// In en, this message translates to:
  /// **'The school has not shared books and kit with this login.'**
  String get kitNotShared;

  /// No description provided for @kitReceived.
  ///
  /// In en, this message translates to:
  /// **'Received {count}'**
  String kitReceived(String count);

  /// No description provided for @kitPending.
  ///
  /// In en, this message translates to:
  /// **'{count} to come'**
  String kitPending(String count);

  /// No description provided for @kitAllReceived.
  ///
  /// In en, this message translates to:
  /// **'All received'**
  String get kitAllReceived;

  /// No description provided for @kitPendingTotal.
  ///
  /// In en, this message translates to:
  /// **'{count} still to come'**
  String kitPendingTotal(String count);

  /// No description provided for @kitCollectedBy.
  ///
  /// In en, this message translates to:
  /// **'Collected by {who} on {day}'**
  String kitCollectedBy(String who, String day);

  /// No description provided for @kitCollectorParent.
  ///
  /// In en, this message translates to:
  /// **'a parent'**
  String get kitCollectorParent;

  /// No description provided for @kitReturnables.
  ///
  /// In en, this message translates to:
  /// **'To bring back'**
  String get kitReturnables;

  /// No description provided for @kitDueOn.
  ///
  /// In en, this message translates to:
  /// **'Due back {day}'**
  String kitDueOn(String day);

  /// No description provided for @kitOverdue.
  ///
  /// In en, this message translates to:
  /// **'Overdue since {day}'**
  String kitOverdue(String day);

  /// No description provided for @kitHeld.
  ///
  /// In en, this message translates to:
  /// **'Given to you'**
  String get kitHeld;

  /// No description provided for @kitCharges.
  ///
  /// In en, this message translates to:
  /// **'Charged'**
  String get kitCharges;

  /// No description provided for @kitChargeLine.
  ///
  /// In en, this message translates to:
  /// **'{qty} on invoice {invoice}'**
  String kitChargeLine(String qty, String invoice);

  /// No description provided for @kitChargedTotal.
  ///
  /// In en, this message translates to:
  /// **'Total charged {amount}'**
  String kitChargedTotal(String amount);

  /// No description provided for @kitFree.
  ///
  /// In en, this message translates to:
  /// **'Free'**
  String get kitFree;

  /// No description provided for @kitPriceEach.
  ///
  /// In en, this message translates to:
  /// **'{price} each'**
  String kitPriceEach(String price);

  /// No description provided for @kitOpenFees.
  ///
  /// In en, this message translates to:
  /// **'See fees'**
  String get kitOpenFees;

  /// No description provided for @kitOverdueShort.
  ///
  /// In en, this message translates to:
  /// **'Overdue'**
  String get kitOverdueShort;

  /// No description provided for @readingTitle.
  ///
  /// In en, this message translates to:
  /// **'AI reading'**
  String get readingTitle;

  /// No description provided for @readingRowSub.
  ///
  /// In en, this message translates to:
  /// **'How they are doing, checked by the class teacher'**
  String get readingRowSub;

  /// No description provided for @readingCheckedBy.
  ///
  /// In en, this message translates to:
  /// **'Written with AI, checked by {teacher} on {date}'**
  String readingCheckedBy(String teacher, String date);

  /// No description provided for @readingStrengths.
  ///
  /// In en, this message translates to:
  /// **'Going well'**
  String get readingStrengths;

  /// No description provided for @readingNextSteps.
  ///
  /// In en, this message translates to:
  /// **'Next steps'**
  String get readingNextSteps;

  /// No description provided for @readingConcerns.
  ///
  /// In en, this message translates to:
  /// **'To work on'**
  String get readingConcerns;

  /// No description provided for @readingEarlier.
  ///
  /// In en, this message translates to:
  /// **'Earlier readings'**
  String get readingEarlier;

  /// No description provided for @readingNoneTitle.
  ///
  /// In en, this message translates to:
  /// **'No reading yet'**
  String get readingNoneTitle;

  /// No description provided for @readingNoneBody.
  ///
  /// In en, this message translates to:
  /// **'A reading appears here after the class teacher has checked it.'**
  String get readingNoneBody;

  /// No description provided for @readingConsentOffTitle.
  ///
  /// In en, this message translates to:
  /// **'AI readings are off'**
  String get readingConsentOffTitle;

  /// No description provided for @readingConsentOffBody.
  ///
  /// In en, this message translates to:
  /// **'Consent to AI reading of your child’s progress is not in force, so no reading is shown. The school office can record it.'**
  String get readingConsentOffBody;

  /// No description provided for @readingNotShared.
  ///
  /// In en, this message translates to:
  /// **'The school has not shared AI readings with this login.'**
  String get readingNotShared;

  /// No description provided for @drawerMenu.
  ///
  /// In en, this message translates to:
  /// **'Menu'**
  String get drawerMenu;

  /// No description provided for @classAudienceParents.
  ///
  /// In en, this message translates to:
  /// **'Parents'**
  String get classAudienceParents;

  /// No description provided for @classAudiencePupils.
  ///
  /// In en, this message translates to:
  /// **'Pupils'**
  String get classAudiencePupils;

  /// No description provided for @classMessageParents.
  ///
  /// In en, this message translates to:
  /// **'Message parents'**
  String get classMessageParents;

  /// No description provided for @classMessagePupils.
  ///
  /// In en, this message translates to:
  /// **'Message pupils'**
  String get classMessagePupils;

  /// No description provided for @classGroupLabel.
  ///
  /// In en, this message translates to:
  /// **'{section} · {audience}'**
  String classGroupLabel(String section, String audience);

  /// No description provided for @classGroupLine.
  ///
  /// In en, this message translates to:
  /// **'{audience} · {members}'**
  String classGroupLine(String audience, String members);

  /// No description provided for @classRingInRoom.
  ///
  /// In en, this message translates to:
  /// **'In the room today'**
  String get classRingInRoom;

  /// No description provided for @classRingNotTaken.
  ///
  /// In en, this message translates to:
  /// **'Register not taken'**
  String get classRingNotTaken;

  /// No description provided for @classGroupsOffline.
  ///
  /// In en, this message translates to:
  /// **'Class groups need a signal. Your sections below are saved on this phone.'**
  String get classGroupsOffline;

  /// No description provided for @classGroupsError.
  ///
  /// In en, this message translates to:
  /// **'Could not load your class groups.'**
  String get classGroupsError;

  /// No description provided for @classGroupOpenFailed.
  ///
  /// In en, this message translates to:
  /// **'Could not open that class group. Try again.'**
  String get classGroupOpenFailed;

  /// No description provided for @chatClassGroups.
  ///
  /// In en, this message translates to:
  /// **'Class groups'**
  String get chatClassGroups;

  /// No description provided for @classCardSemantic.
  ///
  /// In en, this message translates to:
  /// **'{section}, {summary}. Opens the section.'**
  String classCardSemantic(String section, String summary);

  /// No description provided for @classLineToTake.
  ///
  /// In en, this message translates to:
  /// **'{greeting} - {count, plural, =1{1 register still to take} other{{count} registers still to take}}'**
  String classLineToTake(String greeting, int count);

  /// No description provided for @classLineAllTaken.
  ///
  /// In en, this message translates to:
  /// **'All registers taken. Gold star!'**
  String get classLineAllTaken;

  /// No description provided for @classBubbleUnopened.
  ///
  /// In en, this message translates to:
  /// **'Ring the bell - start this group'**
  String get classBubbleUnopened;

  /// No description provided for @classThreadEmptyTitle.
  ///
  /// In en, this message translates to:
  /// **'First bench is waiting. Say hello!'**
  String get classThreadEmptyTitle;

  /// No description provided for @attentionKindExamMarks.
  ///
  /// In en, this message translates to:
  /// **'Exam marks'**
  String get attentionKindExamMarks;

  /// No description provided for @examMarksTitle.
  ///
  /// In en, this message translates to:
  /// **'Exam marks'**
  String get examMarksTitle;

  /// No description provided for @examMarksCardLabel.
  ///
  /// In en, this message translates to:
  /// **'Exams · marks to enter'**
  String get examMarksCardLabel;

  /// No description provided for @examMarksWaiting.
  ///
  /// In en, this message translates to:
  /// **'{count, plural, =1{1 paper waiting for marks} other{{count} papers waiting for marks}}'**
  String examMarksWaiting(int count);

  /// No description provided for @examMarksAllIn.
  ///
  /// In en, this message translates to:
  /// **'Marks are in for every open paper'**
  String get examMarksAllIn;

  /// No description provided for @examMarksChildrenLeft.
  ///
  /// In en, this message translates to:
  /// **'{count, plural, =1{1 child still without a mark} other{{count} children still without a mark}}'**
  String examMarksChildrenLeft(int count);

  /// No description provided for @examMarksOpen.
  ///
  /// In en, this message translates to:
  /// **'Enter marks'**
  String get examMarksOpen;

  /// No description provided for @examMarksProgress.
  ///
  /// In en, this message translates to:
  /// **'{entered} of {children} entered'**
  String examMarksProgress(int entered, int children);

  /// No description provided for @examMarksStatusOpen.
  ///
  /// In en, this message translates to:
  /// **'Open'**
  String get examMarksStatusOpen;

  /// No description provided for @examMarksStatusNotOpen.
  ///
  /// In en, this message translates to:
  /// **'Not open'**
  String get examMarksStatusNotOpen;

  /// No description provided for @examMarksStatusSubmitted.
  ///
  /// In en, this message translates to:
  /// **'Handed in'**
  String get examMarksStatusSubmitted;

  /// No description provided for @examMarksStatusSignedOff.
  ///
  /// In en, this message translates to:
  /// **'Signed off'**
  String get examMarksStatusSignedOff;

  /// No description provided for @examMarksStatusPublished.
  ///
  /// In en, this message translates to:
  /// **'Published'**
  String get examMarksStatusPublished;

  /// No description provided for @examMarksOutOf.
  ///
  /// In en, this message translates to:
  /// **'out of {total}'**
  String examMarksOutOf(String total);

  /// No description provided for @examMarksSitsOn.
  ///
  /// In en, this message translates to:
  /// **'Written on {day}'**
  String examMarksSitsOn(String day);

  /// No description provided for @examMarksNoneTitle.
  ///
  /// In en, this message translates to:
  /// **'No papers to mark yet'**
  String get examMarksNoneTitle;

  /// No description provided for @examMarksNoneBody.
  ///
  /// In en, this message translates to:
  /// **'Papers of the subjects you teach appear here once the exam\'s date sheet is published.'**
  String get examMarksNoneBody;

  /// No description provided for @examMarksNotShared.
  ///
  /// In en, this message translates to:
  /// **'Your school has not given this login marks entry.'**
  String get examMarksNotShared;

  /// No description provided for @examMarksAllSections.
  ///
  /// In en, this message translates to:
  /// **'All sections'**
  String get examMarksAllSections;

  /// No description provided for @examMarksAbsent.
  ///
  /// In en, this message translates to:
  /// **'Absent'**
  String get examMarksAbsent;

  /// No description provided for @examMarksFieldLabel.
  ///
  /// In en, this message translates to:
  /// **'Marks for {name}'**
  String examMarksFieldLabel(String name);

  /// No description provided for @examMarksAbsentLabel.
  ///
  /// In en, this message translates to:
  /// **'{name} was absent'**
  String examMarksAbsentLabel(String name);

  /// No description provided for @examMarksOverMax.
  ///
  /// In en, this message translates to:
  /// **'At most {total}.'**
  String examMarksOverMax(String total);

  /// No description provided for @examMarksNotNumber.
  ///
  /// In en, this message translates to:
  /// **'Numbers only, up to two decimals.'**
  String get examMarksNotNumber;

  /// No description provided for @examMarksUnsaved.
  ///
  /// In en, this message translates to:
  /// **'{count, plural, =0{No changes yet} =1{1 unsaved change} other{{count} unsaved changes}}'**
  String examMarksUnsaved(int count);

  /// No description provided for @examMarksSave.
  ///
  /// In en, this message translates to:
  /// **'Save'**
  String get examMarksSave;

  /// No description provided for @examMarksSaved.
  ///
  /// In en, this message translates to:
  /// **'{count, plural, =1{Saved 1 mark.} other{Saved {count} marks.}}'**
  String examMarksSaved(int count);

  /// No description provided for @examMarksQueued.
  ///
  /// In en, this message translates to:
  /// **'{count, plural, =1{No signal. 1 mark is kept on this phone and will send when you are online.} other{No signal. {count} marks are kept on this phone and will send when you are online.}}'**
  String examMarksQueued(int count);

  /// No description provided for @examMarksWaitingSend.
  ///
  /// In en, this message translates to:
  /// **'{count, plural, =1{1 mark on this phone, not sent yet} other{{count} marks on this phone, not sent yet}}'**
  String examMarksWaitingSend(int count);

  /// No description provided for @examMarksRefused.
  ///
  /// In en, this message translates to:
  /// **'The school did not take these marks: {reason}'**
  String examMarksRefused(String reason);

  /// No description provided for @examMarksRefusedNoReason.
  ///
  /// In en, this message translates to:
  /// **'The school did not take these marks. Nothing was changed.'**
  String get examMarksRefusedNoReason;

  /// No description provided for @examMarksSaveFailed.
  ///
  /// In en, this message translates to:
  /// **'Could not save the marks. Nothing was changed. Try again.'**
  String get examMarksSaveFailed;

  /// No description provided for @examMarksDiscard.
  ///
  /// In en, this message translates to:
  /// **'Discard'**
  String get examMarksDiscard;

  /// No description provided for @examMarksLockedSubmitted.
  ///
  /// In en, this message translates to:
  /// **'These marks are handed in, so they can only be read. Ask the exam office to reopen them to change a mark.'**
  String get examMarksLockedSubmitted;

  /// No description provided for @examMarksLockedPublished.
  ///
  /// In en, this message translates to:
  /// **'These marks are published to families, so they can only be read.'**
  String get examMarksLockedPublished;

  /// No description provided for @examMarksLockedNotOpen.
  ///
  /// In en, this message translates to:
  /// **'Marks for this paper are not open yet.'**
  String get examMarksLockedNotOpen;

  /// No description provided for @examMarksRowNotYours.
  ///
  /// In en, this message translates to:
  /// **'Not yours to change'**
  String get examMarksRowNotYours;

  /// No description provided for @examMarksNoRows.
  ///
  /// In en, this message translates to:
  /// **'No children in this section sit this paper.'**
  String get examMarksNoRows;

  /// No description provided for @examMarksAdmission.
  ///
  /// In en, this message translates to:
  /// **'Adm. {number}'**
  String examMarksAdmission(String number);

  /// No description provided for @examMarksLeaveTitle.
  ///
  /// In en, this message translates to:
  /// **'Leave without saving?'**
  String get examMarksLeaveTitle;

  /// No description provided for @examMarksLeaveBody.
  ///
  /// In en, this message translates to:
  /// **'{count, plural, =1{1 change is not saved yet. It will be lost.} other{{count} changes are not saved yet. They will be lost.}}'**
  String examMarksLeaveBody(int count);

  /// No description provided for @examMarksLeave.
  ///
  /// In en, this message translates to:
  /// **'Leave'**
  String get examMarksLeave;

  /// No description provided for @examMarksStay.
  ///
  /// In en, this message translates to:
  /// **'Keep editing'**
  String get examMarksStay;

  /// No description provided for @examMarksIncomplete.
  ///
  /// In en, this message translates to:
  /// **'Enter a mark or mark the child absent.'**
  String get examMarksIncomplete;

  /// No description provided for @examMarksUnsavedShort.
  ///
  /// In en, this message translates to:
  /// **'Not saved'**
  String get examMarksUnsavedShort;

  /// No description provided for @dateSheetTitle.
  ///
  /// In en, this message translates to:
  /// **'Exam timetable'**
  String get dateSheetTitle;

  /// No description provided for @dateSheetCardLabel.
  ///
  /// In en, this message translates to:
  /// **'Exams · timetable'**
  String get dateSheetCardLabel;

  /// No description provided for @dateSheetCardSentence.
  ///
  /// In en, this message translates to:
  /// **'{exam}: {from} to {to}'**
  String dateSheetCardSentence(String exam, String from, String to);

  /// No description provided for @dateSheetYouTeach.
  ///
  /// In en, this message translates to:
  /// **'{count, plural, =1{1 paper you teach} other{{count} papers you teach}}'**
  String dateSheetYouTeach(int count);

  /// No description provided for @dateSheetOpen.
  ///
  /// In en, this message translates to:
  /// **'See timetable'**
  String get dateSheetOpen;

  /// No description provided for @dateSheetWindow.
  ///
  /// In en, this message translates to:
  /// **'{from} to {to}'**
  String dateSheetWindow(String from, String to);

  /// No description provided for @dateSheetMinutes.
  ///
  /// In en, this message translates to:
  /// **'{minutes} min'**
  String dateSheetMinutes(int minutes);

  /// No description provided for @dateSheetHours.
  ///
  /// In en, this message translates to:
  /// **'{hours} h'**
  String dateSheetHours(int hours);

  /// No description provided for @dateSheetHoursMinutes.
  ///
  /// In en, this message translates to:
  /// **'{hours} h {minutes} min'**
  String dateSheetHoursMinutes(int hours, int minutes);

  /// No description provided for @dateSheetMarks.
  ///
  /// In en, this message translates to:
  /// **'{marks} marks'**
  String dateSheetMarks(String marks);

  /// No description provided for @dateSheetPass.
  ///
  /// In en, this message translates to:
  /// **'pass {marks}'**
  String dateSheetPass(String marks);

  /// No description provided for @dateSheetNoTime.
  ///
  /// In en, this message translates to:
  /// **'Time to be told'**
  String get dateSheetNoTime;

  /// No description provided for @dateSheetNoneTitle.
  ///
  /// In en, this message translates to:
  /// **'No exam timetable yet'**
  String get dateSheetNoneTitle;

  /// No description provided for @dateSheetTeacherNoneBody.
  ///
  /// In en, this message translates to:
  /// **'When the school publishes a date sheet, the papers of the subjects you teach appear here by day.'**
  String get dateSheetTeacherNoneBody;

  /// No description provided for @dateSheetPapers.
  ///
  /// In en, this message translates to:
  /// **'{count, plural, =1{1 paper} other{{count} papers}}'**
  String dateSheetPapers(int count);

  /// No description provided for @dateSheetChildPapers.
  ///
  /// In en, this message translates to:
  /// **'{count, plural, =1{1 paper for {name}} other{{count} papers for {name}}}'**
  String dateSheetChildPapers(String name, int count);

  /// No description provided for @dateSheetNotShared.
  ///
  /// In en, this message translates to:
  /// **'Your school has not shared the exam timetable with this login.'**
  String get dateSheetNotShared;

  /// No description provided for @dateSheetFamilyNoneBody.
  ///
  /// In en, this message translates to:
  /// **'When the school publishes a date sheet, each paper\'s day, time and marks appear here.'**
  String get dateSheetFamilyNoneBody;

  /// No description provided for @teacherRegistersNext.
  ///
  /// In en, this message translates to:
  /// **'{more, plural, =0{Next: {sections}} other{Next: {sections} · {more} more}}'**
  String teacherRegistersNext(String sections, int more);

  /// No description provided for @booksTitle.
  ///
  /// In en, this message translates to:
  /// **'Library books'**
  String get booksTitle;

  /// No description provided for @booksRowSub.
  ///
  /// In en, this message translates to:
  /// **'Books out, holds, fines and returns'**
  String get booksRowSub;

  /// No description provided for @booksNotShared.
  ///
  /// In en, this message translates to:
  /// **'The school has not shared library books with this login.'**
  String get booksNotShared;

  /// No description provided for @booksNoneTitle.
  ///
  /// In en, this message translates to:
  /// **'No library books yet'**
  String get booksNoneTitle;

  /// No description provided for @booksNoneBody.
  ///
  /// In en, this message translates to:
  /// **'Books borrowed from the school library show here, with the day each is due back.'**
  String get booksNoneBody;

  /// No description provided for @booksReady.
  ///
  /// In en, this message translates to:
  /// **'Ready to collect'**
  String get booksReady;

  /// No description provided for @booksCollectBy.
  ///
  /// In en, this message translates to:
  /// **'Collect by {day}'**
  String booksCollectBy(String day);

  /// No description provided for @booksExpired.
  ///
  /// In en, this message translates to:
  /// **'Was kept until {day}'**
  String booksExpired(String day);

  /// No description provided for @booksOut.
  ///
  /// In en, this message translates to:
  /// **'Books out'**
  String get booksOut;

  /// No description provided for @booksDue.
  ///
  /// In en, this message translates to:
  /// **'Due back {day}'**
  String booksDue(String day);

  /// No description provided for @booksOverdueDays.
  ///
  /// In en, this message translates to:
  /// **'{days, plural, =1{1 day overdue} other{{days} days overdue}}'**
  String booksOverdueDays(int days);

  /// No description provided for @booksOverdueShort.
  ///
  /// In en, this message translates to:
  /// **'Overdue'**
  String get booksOverdueShort;

  /// No description provided for @booksRenewed.
  ///
  /// In en, this message translates to:
  /// **'{count, plural, =1{Renewed once} other{Renewed {count} times}}'**
  String booksRenewed(int count);

  /// No description provided for @booksFineLine.
  ///
  /// In en, this message translates to:
  /// **'Fine {amount}'**
  String booksFineLine(String amount);

  /// No description provided for @booksWaiting.
  ///
  /// In en, this message translates to:
  /// **'Waiting for'**
  String get booksWaiting;

  /// No description provided for @booksPosition.
  ///
  /// In en, this message translates to:
  /// **'Number {place} in the queue'**
  String booksPosition(int place);

  /// No description provided for @booksFines.
  ///
  /// In en, this message translates to:
  /// **'Fines owed'**
  String get booksFines;

  /// No description provided for @booksFinesTotal.
  ///
  /// In en, this message translates to:
  /// **'Total owed {amount}'**
  String booksFinesTotal(String amount);

  /// No description provided for @booksFinesNote.
  ///
  /// In en, this message translates to:
  /// **'Paid at the school library desk, not in the app.'**
  String get booksFinesNote;

  /// No description provided for @booksReturned.
  ///
  /// In en, this message translates to:
  /// **'Returned'**
  String get booksReturned;

  /// No description provided for @booksReturnedOn.
  ///
  /// In en, this message translates to:
  /// **'Returned {day}'**
  String booksReturnedOn(String day);

  /// No description provided for @booksLost.
  ///
  /// In en, this message translates to:
  /// **'Marked lost'**
  String get booksLost;

  /// No description provided for @notifEventLibrary.
  ///
  /// In en, this message translates to:
  /// **'Library books'**
  String get notifEventLibrary;

  /// No description provided for @pushBannerLibrary.
  ///
  /// In en, this message translates to:
  /// **'A library book is due, overdue or ready to collect'**
  String get pushBannerLibrary;
}

class _AppLocalizationsDelegate
    extends LocalizationsDelegate<AppLocalizations> {
  const _AppLocalizationsDelegate();

  @override
  Future<AppLocalizations> load(Locale locale) {
    return SynchronousFuture<AppLocalizations>(lookupAppLocalizations(locale));
  }

  @override
  bool isSupported(Locale locale) =>
      <String>['en', 'hi', 'ta'].contains(locale.languageCode);

  @override
  bool shouldReload(_AppLocalizationsDelegate old) => false;
}

AppLocalizations lookupAppLocalizations(Locale locale) {
  // Lookup logic when only language code is specified.
  switch (locale.languageCode) {
    case 'en':
      return AppLocalizationsEn();
    case 'hi':
      return AppLocalizationsHi();
    case 'ta':
      return AppLocalizationsTa();
  }

  throw FlutterError(
    'AppLocalizations.delegate failed to load unsupported locale "$locale". This is likely '
    'an issue with the localizations generation tool. Please file an issue '
    'on GitHub with a reproducible sample app and the gen-l10n configuration '
    'that was used.',
  );
}
