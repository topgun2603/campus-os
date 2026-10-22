import 'dart:async';

import 'package:flutter/foundation.dart';
import 'package:flutter/widgets.dart';
import 'package:flutter_localizations/flutter_localizations.dart';
import 'package:intl/intl.dart' as intl;

import 'app_localizations_en.dart';
import 'app_localizations_hi.dart';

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
  /// GlobalMaterialLocalizations.delegate, GlobalCupertinoLocalizations.delegate,
  /// and GlobalWidgetsLocalizations.delegate.
  ///
  /// Additional delegates can be added by appending to this list in
  /// MaterialApp. This list does not have to be used at all if a custom list
  /// of delegates is preferred or required.
  static const List<LocalizationsDelegate<dynamic>> localizationsDelegates =
      <LocalizationsDelegate<dynamic>>[
        delegate,
        GlobalMaterialLocalizations.delegate,
        GlobalCupertinoLocalizations.delegate,
        GlobalWidgetsLocalizations.delegate,
      ];

  /// A list of this localizations delegate's supported locales.
  static const List<Locale> supportedLocales = <Locale>[
    Locale('en'),
    Locale('hi'),
  ];

  /// No description provided for @signInTitle.
  ///
  /// In en, this message translates to:
  /// **'Sign in'**
  String get signInTitle;

  /// The name of the OTHER language, on the button that switches to it.
  ///
  /// In en, this message translates to:
  /// **'हिन्दी'**
  String get languageToggle;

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
  /// **'Buy · {amount}'**
  String courseBuy(String amount);

  /// No description provided for @courseBuyFor.
  ///
  /// In en, this message translates to:
  /// **'Buy for {name} · {amount}'**
  String courseBuyFor(String name, String amount);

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
      <String>['en', 'hi'].contains(locale.languageCode);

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
  }

  throw FlutterError(
    'AppLocalizations.delegate failed to load unsupported locale "$locale". This is likely '
    'an issue with the localizations generation tool. Please file an issue '
    'on GitHub with a reproducible sample app and the gen-l10n configuration '
    'that was used.',
  );
}
