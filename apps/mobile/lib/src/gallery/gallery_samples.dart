/// The gallery's sample content, in both languages.
///
/// Not product strings - nothing a person using the app ever reads - so they
/// live here rather than in the .arb files, and the gallery is a debug-only
/// route. They are written to be realistic, because a component judged on
/// "Lorem ipsum" is judged on text it will never carry: Hindi sentences run
/// longer and taller than English ones, and the kit has to hold both.
class GallerySamples {
  const GallerySamples._({
    required this.childA,
    required this.childB,
    required this.childDetailA,
    required this.childDetailB,
    required this.attendanceLabel,
    required this.attendanceSentence,
    required this.attendanceSupport,
    required this.attendanceDelta,
    required this.feesLabel,
    required this.feesSentence,
    required this.feesSupport,
    required this.marksLabel,
    required this.marksSentence,
    required this.marksSupport,
    required this.marksDelta,
    required this.marksTrend,
    required this.homeworkLabel,
    required this.homeworkSentence,
    required this.homeworkSupport,
    required this.studyLabel,
    required this.studySentence,
    required this.studySupport,
    required this.statAttendance,
    required this.statAttendanceNote,
    required this.statHomework,
    required this.statHomeworkNote,
    required this.statDue,
    required this.statDueNote,
    required this.seeMore,
    required this.rows,
    required this.payButton,
    required this.receiptsButton,
    required this.browseButton,
    required this.trackButton,
    required this.withdrawButton,
    required this.submitButton,
    required this.submittedButton,
    required this.disabledButton,
    required this.classes,
    required this.pills,
    required this.emptyTitle,
    required this.emptyBody,
    required this.offlineBody,
    required this.errorTitle,
    required this.savedAt,
    required this.toast,
    required this.sheetTitle,
    required this.celebrateTitle,
    required this.celebrateBody,
    required this.badges,
    required this.teacher,
    required this.teacher2,
    required this.parentName,
    required this.groupName,
    required this.groupMembers,
    required this.messages,
    required this.replyText,
    required this.documentName,
    required this.documentDetails,
    required this.photoCaption,
    required this.systemNotice,
    required this.chatList,
    required this.feature,
    required this.cardTitle,
    required this.cardBody,
    required this.inkTitle,
    required this.inkBody,
  });

  final String childA;
  final String childB;
  final String childDetailA;
  final String childDetailB;
  final String attendanceLabel;
  final String attendanceSentence;
  final String attendanceSupport;
  final String attendanceDelta;
  final String feesLabel;
  final String feesSentence;
  final String feesSupport;
  final String marksLabel;
  final String marksSentence;
  final String marksSupport;
  final String marksDelta;
  final String marksTrend;
  final String homeworkLabel;
  final String homeworkSentence;
  final String homeworkSupport;
  final String studyLabel;
  final String studySentence;
  final String studySupport;
  final String statAttendance;
  final String statAttendanceNote;
  final String statHomework;
  final String statHomeworkNote;
  final String statDue;
  final String statDueNote;
  final String seeMore;

  /// Homework rows: title, meta, trailing word.
  final List<(String, String, String)> rows;
  final String payButton;
  final String receiptsButton;
  final String browseButton;
  final String trackButton;
  final String withdrawButton;
  final String submitButton;
  final String submittedButton;
  final String disabledButton;
  final List<String> classes;

  /// Paid, pending, overdue, new, read, skipped.
  final List<String> pills;
  final String emptyTitle;
  final String emptyBody;
  final String offlineBody;
  final String errorTitle;
  final String savedAt;
  final String toast;
  final String sheetTitle;
  final String celebrateTitle;
  final String celebrateBody;
  final List<String> badges;
  final String teacher;
  final String teacher2;
  final String parentName;
  final String groupName;
  final int groupMembers;

  /// A conversation: (own, sender, text).
  final List<(bool, String, String)> messages;
  final String replyText;
  final String documentName;
  final String documentDetails;
  final String photoCaption;
  final String systemNotice;

  /// (name, preview, time)
  final List<(String, String, String)> chatList;
  final String feature;
  final String cardTitle;
  final String cardBody;
  final String inkTitle;
  final String inkBody;

  static GallerySamples of(String languageCode) =>
      languageCode == 'hi' ? hi : en;

  static const en = GallerySamples._(
    childA: 'Aarav Sharma',
    childB: 'Diya Sharma',
    childDetailA: 'Grade 4 · B · Anna Nagar Campus',
    childDetailB: 'Grade 1 · A · Anna Nagar Campus',
    attendanceLabel: 'Attendance · this week',
    attendanceSentence: 'Aarav was present every day this week',
    attendanceSupport: '5 of 5 days · class average 92%',
    attendanceDelta: '1 day',
    feesLabel: 'Fees · term 2',
    feesSentence: '₹4,200 is due by 10 November',
    feesSupport: '₹12,600 of ₹16,800 paid',
    marksLabel: 'Maths · last 6 tests',
    marksSentence: 'Maths is going up: 78% in the last test',
    marksSupport: 'From 64% in August · class average 71%',
    marksDelta: '14 points',
    marksTrend: 'Maths marks over six tests, rising from 64 to 78 percent',
    homeworkLabel: 'Homework · this week',
    homeworkSentence: '2 of 6 homeworks still to hand in',
    homeworkSupport: 'Science lab record is due tomorrow',
    studyLabel: 'Study time · this week',
    studySentence: '3 h 20 min of learning, the most this term',
    studySupport: 'Daily minutes, Monday to Saturday',
    statAttendance: '96%',
    statAttendanceNote: 'class average 92%',
    statHomework: '4/6',
    statHomeworkNote: 'handed in this week',
    statDue: '₹4,200',
    statDueNote: 'due 10 Nov · of ₹16,800',
    seeMore: 'See attendance',
    rows: [
      ('Maths · Exercise 4.3', 'Due today, 9 PM', 'Pending'),
      ('Science · Lab record', 'Submitted 8:02 AM', 'Done'),
      ('English · Book review', 'Graded by Ms. Rao', '18/20'),
    ],
    payButton: 'Pay ₹4,200',
    receiptsButton: 'Receipts',
    browseButton: 'Browse courses',
    trackButton: 'Track bus',
    withdrawButton: 'Withdraw message',
    submitButton: 'Submit attendance',
    submittedButton: 'Attendance submitted',
    disabledButton: 'Opens on 1 Dec',
    classes: ['Grade 4', 'Grade 5', 'Grade 6'],
    pills: ['Paid', 'Pending', 'Overdue', 'New', 'Read', 'Skipped'],
    emptyTitle: 'No homework today',
    emptyBody: 'When a teacher sets homework for Aarav, it appears here.',
    offlineBody: 'You are seeing what was saved at 8:12 AM.',
    errorTitle: 'Could not load the fees',
    savedAt: '8:12 AM',
    toast: 'Saved on this phone · will send when online',
    sheetTitle: 'Your children',
    celebrateTitle: 'Course complete!',
    celebrateBody:
        'You finished Motion and measurement: 12 lessons in 3 weeks.',
    badges: ['First lesson', '7-day streak', 'Quiz whiz', 'Night owl'],
    teacher: 'Ms. Rao',
    teacher2: "Ms. D'Souza",
    parentName: 'Neha Sharma',
    groupName: 'Class 4-B parents',
    groupMembers: 34,
    messages: [
      (false, 'Ms. Rao', 'Good morning! Aarav read aloud beautifully today.'),
      (false, 'Ms. Rao', 'Please send the leaves in a paper bag for Thursday.'),
      (true, 'Neha Sharma', "Thank you, ma'am. He has been practising."),
      (true, 'Neha Sharma', 'Will send them tomorrow.'),
    ],
    replyText: 'Please send the leaves in a paper bag for Thursday.',
    documentName: 'Term 2 timetable.pdf',
    documentDetails: '2 pages · 1.2 MB',
    photoCaption: 'Our science model!',
    systemNotice: 'Ms. Rao added you to Class 4-B parents',
    chatList: [
      (
        "Ms. D'Souza · class teacher",
        'Aarav read aloud beautifully today',
        '8:55',
      ),
      ('Class 4-B parents', 'Ms. Rao: PTM slots are open', '8:51'),
      ('School office', 'Term 2 fee reminder', 'Mon'),
      ('Coach Rao · Basketball', 'Practice moves to 4 PM', 'Sun'),
    ],
    feature: 'Fees',
    cardTitle: 'Today at school',
    cardBody: 'Three periods, a science practical and basketball.',
    inkTitle: 'Fees · term 2',
    inkBody: 'Pay before 10 November to keep the sibling discount.',
  );

  static const hi = GallerySamples._(
    childA: 'आरव शर्मा',
    childB: 'दिया शर्मा',
    childDetailA: 'कक्षा 4 · B · अन्ना नगर कैंपस',
    childDetailB: 'कक्षा 1 · A · अन्ना नगर कैंपस',
    attendanceLabel: 'हाज़िरी · इस सप्ताह',
    attendanceSentence: 'आरव इस सप्ताह हर दिन स्कूल में उपस्थित रहा',
    attendanceSupport: '5 में से 5 दिन · कक्षा का औसत 92%',
    attendanceDelta: '1 दिन',
    feesLabel: 'फ़ीस · दूसरा सत्र',
    feesSentence: '₹4,200 की फ़ीस 10 नवंबर तक जमा करनी है',
    feesSupport: '₹16,800 में से ₹12,600 जमा',
    marksLabel: 'गणित · पिछली 6 परीक्षाएँ',
    marksSentence: 'गणित में सुधार: पिछली परीक्षा में 78%',
    marksSupport: 'अगस्त में 64% था · कक्षा का औसत 71%',
    marksDelta: '14 अंक',
    marksTrend: 'छह परीक्षाओं में गणित के अंक, 64 से 78 प्रतिशत तक',
    homeworkLabel: 'होमवर्क · इस सप्ताह',
    homeworkSentence: '6 में से 2 होमवर्क अभी जमा करने हैं',
    homeworkSupport: 'विज्ञान की प्रयोग पुस्तिका कल जमा करनी है',
    studyLabel: 'पढ़ाई का समय · इस सप्ताह',
    studySentence: '3 घंटे 20 मिनट पढ़ाई, इस सत्र में सबसे ज़्यादा',
    studySupport: 'रोज़ के मिनट, सोमवार से शनिवार',
    statAttendance: '96%',
    statAttendanceNote: 'कक्षा का औसत 92%',
    statHomework: '4/6',
    statHomeworkNote: 'इस सप्ताह जमा',
    statDue: '₹4,200',
    statDueNote: '10 नवंबर तक · ₹16,800 में से',
    seeMore: 'हाज़िरी देखें',
    rows: [
      ('गणित · अभ्यास 4.3', 'आज रात 9 बजे तक', 'बाकी'),
      ('विज्ञान · प्रयोग पुस्तिका', 'सुबह 8:02 बजे जमा', 'हो गया'),
      ('अंग्रेज़ी · पुस्तक समीक्षा', 'सुश्री राव ने जाँचा', '18/20'),
    ],
    payButton: '₹4,200 चुकाएँ',
    receiptsButton: 'रसीदें',
    browseButton: 'कोर्स देखें',
    trackButton: 'बस देखें',
    withdrawButton: 'संदेश वापस लें',
    submitButton: 'हाज़िरी जमा करें',
    submittedButton: 'हाज़िरी जमा हो गई',
    disabledButton: '1 दिसंबर को खुलेगा',
    classes: ['कक्षा 4', 'कक्षा 5', 'कक्षा 6'],
    pills: ['जमा', 'बाकी', 'देर हो गई', 'नया', 'पढ़ा गया', 'छोड़ा'],
    emptyTitle: 'आज कोई होमवर्क नहीं',
    emptyBody: 'जब शिक्षक आरव को होमवर्क देंगे, वह यहाँ दिखेगा।',
    offlineBody: 'आप सुबह 8:12 बजे तक सहेजी गई जानकारी देख रहे हैं।',
    errorTitle: 'फ़ीस की जानकारी नहीं मिल सकी',
    savedAt: 'सुबह 8:12',
    toast: 'इस फ़ोन पर सहेजा गया · ऑनलाइन होने पर भेजा जाएगा',
    sheetTitle: 'आपके बच्चे',
    celebrateTitle: 'कोर्स पूरा हुआ!',
    celebrateBody: 'आपने गति और माप पूरा किया: 3 सप्ताह में 12 पाठ।',
    badges: ['पहला पाठ', 'लगातार 7 दिन', 'क्विज़ में माहिर', 'रात का पढ़ाकू'],
    teacher: 'सुश्री राव',
    teacher2: 'सुश्री डिसूज़ा',
    parentName: 'नेहा शर्मा',
    groupName: 'कक्षा 4-B अभिभावक',
    groupMembers: 34,
    messages: [
      (false, 'सुश्री राव', 'सुप्रभात! आज आरव ने बहुत अच्छे से पढ़कर सुनाया।'),
      (
        false,
        'सुश्री राव',
        'गुरुवार के लिए पत्तियाँ काग़ज़ के थैले में भेजें।',
      ),
      (true, 'नेहा शर्मा', 'धन्यवाद मैडम। वह रोज़ अभ्यास कर रहा है।'),
      (true, 'नेहा शर्मा', 'कल भेज दूँगी।'),
    ],
    replyText: 'गुरुवार के लिए पत्तियाँ काग़ज़ के थैले में भेजें।',
    documentName: 'दूसरे सत्र की समय-सारणी.pdf',
    documentDetails: '2 पेज · 1.2 MB',
    photoCaption: 'हमारा विज्ञान मॉडल!',
    systemNotice: 'सुश्री राव ने आपको कक्षा 4-B अभिभावक में जोड़ा',
    chatList: [
      (
        'सुश्री डिसूज़ा · कक्षा शिक्षिका',
        'आज आरव ने बहुत अच्छे से पढ़ा',
        '8:55',
      ),
      ('कक्षा 4-B अभिभावक', 'सुश्री राव: PTM के स्लॉट खुले हैं', '8:51'),
      ('स्कूल ऑफ़िस', 'दूसरे सत्र की फ़ीस की याद', 'सोम'),
      ('कोच राव · बास्केटबॉल', 'अभ्यास अब शाम 4 बजे', 'रवि'),
    ],
    feature: 'फ़ीस',
    cardTitle: 'आज स्कूल में',
    cardBody: 'तीन पीरियड, विज्ञान का प्रयोग और बास्केटबॉल।',
    inkTitle: 'फ़ीस · दूसरा सत्र',
    inkBody: 'भाई-बहन की छूट बनाए रखने के लिए 10 नवंबर से पहले चुकाएँ।',
  );
}
