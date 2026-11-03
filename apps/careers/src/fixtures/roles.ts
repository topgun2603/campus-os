/**
 * Demo fixture (CAREERS_DEMO=1): what each role asks for, in the words a
 * school's principal would use. A job's page is built from its role, its
 * subject and its school, so forty postings read like forty postings without
 * forty hand-written essays. S4-API-49 deletes this folder.
 */
import type { ApplyQuestion, Role, RoleFamily } from '../careers-api.ts';

interface RoleTemplate {
  family: RoleFamily;
  summary: (subject: string, school: string) => string;
  responsibilities: (subject: string) => string[];
  requirements: (subject: string) => string[];
  hours: string;
  questions: ApplyQuestion[];
}

const NOTICE: ApplyQuestion = {
  id: 'notice',
  label: 'When could you join us?',
  kind: 'choice',
  options: ['Immediately', 'Within 30 days', 'Within 60 days', 'Next academic year'],
  required: true,
};

const DEMO_CLASS: ApplyQuestion = {
  id: 'demo',
  label: 'Which topic would you choose for a 20-minute demo class, and why?',
  kind: 'text',
  required: true,
};

const teacher = (level: string, boardYears: string): RoleTemplate => ({
  family: 'teaching',
  summary: (s, school) =>
    `${school} is looking for a ${s} teacher for ${level} who can make the subject feel alive and get every child in the room to the board exam ready.`,
  responsibilities: (s) => [
    `Teach ${s} to ${level}, planning each unit against the board syllabus and the school's own scheme of work.`,
    'Set, mark and return assessments within a week, with written feedback a parent can understand.',
    `Run remedial and enrichment sessions for ${s} once a week each.`,
    'Act as class teacher for one section: attendance, parent meetings and the report card.',
    'Contribute to one club, house or event each term.',
  ],
  requirements: (s) => [
    `A postgraduate or graduate degree in ${s} or a closely related subject, with B.Ed.`,
    `${boardYears} of classroom experience; board-exam classes are a strong plus.`,
    'CTET or a state TET where the post requires it.',
    'Comfortable with a smart board, Google Classroom or the school ERP.',
  ],
  hours: 'Monday to Saturday, 7:45 am – 2:45 pm; second Saturdays off',
  questions: [DEMO_CLASS, NOTICE],
});

export const ROLE_TEMPLATES: Record<Role, RoleTemplate> = {
  pgt: teacher('Classes 11 and 12', 'Three years or more'),
  tgt: teacher('Classes 6 to 10', 'Two years or more'),
  prt: {
    family: 'teaching',
    summary: (s, school) =>
      `${school} needs a warm, organised primary teacher${s ? ` for ${s}` : ''} who believes every seven-year-old can love learning.`,
    responsibilities: (s) => [
      `Teach ${s || 'all core subjects'} to Classes 1 to 5 through activity, story and play-based methods.`,
      'Keep a learning portfolio for every child and share it with parents each term.',
      'Plan with your grade team weekly and share resources across sections.',
      'Look after the children at assembly, lunch and dispersal on your duty days.',
    ],
    requirements: () => [
      'A graduate degree with B.Ed. or D.El.Ed.',
      'CTET Paper I, or a state TET for the primary level.',
      'Clear spoken English, and the local language for parent meetings.',
      'Patience, a sense of humour and neat handwriting on the board.',
    ],
    hours: 'Monday to Friday, 8:00 am – 3:00 pm; one Saturday a month',
    questions: [
      { id: 'phonics', label: 'How do you teach reading to a child who is falling behind?', kind: 'text', required: true },
      NOTICE,
    ],
  },
  'pre-primary': {
    family: 'teaching',
    summary: (_s, school) =>
      `${school} is hiring a pre-primary teacher for Nursery to UKG who can build a classroom that is calm, joyful and full of language.`,
    responsibilities: () => [
      'Lead a Nursery, LKG or UKG section of up to 24 children with an assistant.',
      'Plan theme-based weeks with circle time, phonics, number play and outdoor learning.',
      'Observe and record each child’s development against the early-years framework.',
      'Settle new children in June with patience and a plan for every parent.',
    ],
    requirements: () => [
      'A graduate with NTT, ECCEd or a Montessori diploma.',
      'At least a year with children aged three to six.',
      'Songs, stories and crafts in your back pocket.',
    ],
    hours: 'Monday to Friday, 8:30 am – 1:30 pm, with planning till 3:00 pm',
    questions: [{ id: 'settling', label: 'A three-year-old cries every morning for a week. What do you do?', kind: 'text', required: true }, NOTICE],
  },
  'special-educator': {
    family: 'support',
    summary: (_s, school) =>
      `${school} is building its inclusion cell and needs a special educator to plan for children with learning differences and help their teachers do the same.`,
    responsibilities: () => [
      'Screen and assess children referred by teachers, and write individual education plans.',
      'Run pull-out and in-class support for children with dyslexia, ADHD and autism.',
      'Train class teachers in accommodations and differentiated worksheets.',
      'Meet parents monthly and coordinate with external therapists.',
    ],
    requirements: () => [
      'B.Ed. (Special Education) or a diploma recognised by the RCI, with a valid RCI registration.',
      'Two years of school-based experience.',
      'Familiarity with board exam accommodations for CWSN candidates.',
    ],
    hours: 'Monday to Saturday, 8:00 am – 3:00 pm',
    questions: [
      { id: 'rci', label: 'Your RCI registration number', kind: 'text', required: true },
      NOTICE,
    ],
  },
  'sports-coach': {
    family: 'teaching',
    summary: (s, school) => `${school} wants a ${s || 'games'} coach to grow a team that competes, and a culture where every child plays.`,
    responsibilities: (s) => [
      `Coach ${s || 'sport'} teams for under-14, under-17 and under-19 age groups.`,
      'Teach physical education periods for Classes 3 to 10.',
      'Enter and travel with teams to CBSE cluster, zonal and state tournaments.',
      'Run the annual sports day with the PE department.',
    ],
    requirements: (s) => [
      'B.P.Ed. or M.P.Ed., or a NIS certificate in your sport.',
      `Played ${s || 'your sport'} at district level or above.`,
      'First-aid certification, or willingness to get one in your first month.',
    ],
    hours: 'Monday to Saturday, 6:30 am – 1:30 pm, with evening practice in season',
    questions: [{ id: 'level', label: 'The highest level you have played or coached at', kind: 'text', required: true }, NOTICE],
  },
  coordinator: {
    family: 'leadership',
    summary: (s, school) =>
      `${school} is looking for a ${s ? `${s} ` : ''}coordinator to lead a team of teachers, keep the academic calendar honest and raise the bar every term.`,
    responsibilities: () => [
      'Lead a team of 15–25 teachers: planning, observation and feedback.',
      'Own the section’s academic calendar, assessment schedule and result analysis.',
      'Handle parent escalations with the principal.',
      'Teach up to twelve periods a week in your own subject.',
    ],
    requirements: () => [
      'A postgraduate with B.Ed. (M.Ed. preferred).',
      'Eight years of teaching, at least two of them leading a department or a section.',
      'Confident with data: result analysis, ERP reports and a spreadsheet.',
    ],
    hours: 'Monday to Saturday, 7:30 am – 4:00 pm',
    questions: [
      { id: 'team', label: 'The largest team you have led, and one thing you changed', kind: 'text', required: true },
      NOTICE,
    ],
  },
  'vice-principal': {
    family: 'leadership',
    summary: (_s, school) =>
      `${school} is appointing a vice principal to run the day-to-day academic life of the school alongside the principal.`,
    responsibilities: () => [
      'Lead the coordinators and heads of department; own timetabling and substitutions.',
      'Run admissions interviews, staff recruitment and induction with the principal.',
      'Keep board affiliation, inspection and safety compliance current.',
      'Be the school’s calm voice with parents on difficult days.',
    ],
    requirements: () => [
      'A postgraduate with B.Ed.; M.Ed. or a school-leadership certificate preferred.',
      'Fifteen years in schools, with at least five in a coordinator or headship role.',
      'Familiarity with board affiliation bye-laws and the NEP 2020 framework.',
    ],
    hours: 'Monday to Saturday, 7:30 am – 4:30 pm',
    questions: [{ id: 'vision', label: 'In three sentences: what would you change in your first term?', kind: 'text', required: true }, NOTICE],
  },
  counsellor: {
    family: 'support',
    summary: (_s, school) =>
      `${school} needs a school counsellor who children trust, parents can reach and teachers lean on.`,
    responsibilities: () => [
      'Offer one-to-one and group counselling for Classes 6 to 12.',
      'Run life-skills sessions, career guidance for Classes 9 to 12 and the POCSO awareness programme.',
      'Keep confidential records and refer to external professionals where needed.',
      'Train teachers to notice and respond to children in distress.',
    ],
    requirements: () => [
      'An M.A. or M.Sc. in Psychology (clinical or counselling), or a PG Diploma in Guidance and Counselling.',
      'Two years of counselling, ideally in a school.',
      'Fluent in English and the local language.',
    ],
    hours: 'Monday to Saturday, 8:00 am – 3:30 pm',
    questions: [{ id: 'approach', label: 'Which approaches do you draw on most in counselling adolescents?', kind: 'text', required: true }, NOTICE],
  },
  librarian: {
    family: 'support',
    summary: (_s, school) => `${school} is looking for a librarian to turn a room of books into the place children want to be.`,
    responsibilities: () => [
      'Run the library and its catalogue on the school ERP: issue, return, stock and weeding.',
      'Teach library periods for Classes 1 to 8 with reading programmes and book talks.',
      'Run the annual book fair, an author visit and the reading challenge.',
      'Build the digital library and train children to research well.',
    ],
    requirements: () => [
      'B.Lib.I.Sc. or M.Lib.I.Sc.',
      'Two years in a school or public library.',
      'A reader. Tell us the last three books you loved.',
    ],
    hours: 'Monday to Saturday, 8:00 am – 3:00 pm',
    questions: [{ id: 'books', label: 'The last three books you loved, and the age you would hand them to', kind: 'text', required: true }, NOTICE],
  },
  'lab-assistant': {
    family: 'operations',
    summary: (s, school) => `${school} needs a ${s || 'science'} lab assistant to keep practicals safe, stocked and on time.`,
    responsibilities: (s) => [
      `Prepare the ${s || 'science'} lab for every practical on the timetable.`,
      'Keep the chemical, glassware and equipment registers, and order stock in time.',
      'Supervise safety during practicals and board practical exams.',
    ],
    requirements: (s) => [`B.Sc. with ${s || 'science'}, or a diploma in laboratory technology.`, 'One year in a school or college lab.'],
    hours: 'Monday to Saturday, 7:45 am – 2:45 pm',
    questions: [NOTICE],
  },
  accountant: {
    family: 'operations',
    summary: (_s, school) =>
      `${school} is hiring an accountant to keep fees, payroll and the books in order, and to make audit week boring.`,
    responsibilities: () => [
      'Fee collection and reconciliation on the school ERP, including UPI and bank settlements.',
      'Monthly payroll with PF, ESI, TDS and professional tax.',
      'Vendor payments, GST where applicable, and the trust’s books in Tally.',
      'Prepare for the annual statutory audit and answer the auditor’s queries.',
    ],
    requirements: () => [
      'B.Com. or M.Com.; CA Inter is a plus.',
      'Three years of accounts, ideally at a school, college or trust.',
      'Tally Prime and Excel, fluently.',
    ],
    hours: 'Monday to Saturday, 9:00 am – 5:00 pm',
    questions: [{ id: 'tally', label: 'Which payroll and accounting tools have you used?', kind: 'text', required: true }, NOTICE],
  },
  'transport-manager': {
    family: 'operations',
    summary: (_s, school) =>
      `${school} runs a large fleet and needs a transport manager who knows every route, every driver and every parent's phone number.`,
    responsibilities: () => [
      'Plan and revise routes, stops and timings each term on the transport module.',
      'Manage drivers and attendants: rosters, training, police verification and leave.',
      'Keep every bus fit: permits, fitness certificates, insurance, GPS and CCTV.',
      'Answer parents calmly when a bus is late, and make sure it is not late again.',
    ],
    requirements: () => [
      'A graduate with five years managing a fleet of 15 vehicles or more.',
      'Working knowledge of RTO rules and the school-bus safety guidelines.',
      'A valid driving licence; comfortable with GPS tracking dashboards.',
    ],
    hours: 'Monday to Saturday, 6:30 am – 3:30 pm',
    questions: [{ id: 'fleet', label: 'The largest fleet you have managed, and how many routes', kind: 'text', required: true }, NOTICE],
  },
  'front-office': {
    family: 'operations',
    summary: (_s, school) =>
      `${school} is looking for a front office and admissions executive to be the first warm welcome every family gets.`,
    responsibilities: () => [
      'Receive visitors, answer calls and manage the gate pass register.',
      'Guide prospective parents through admissions: tours, forms, tests and follow-up.',
      'Keep admission records on the ERP and prepare the weekly enquiry report.',
    ],
    requirements: () => [
      'A graduate with excellent spoken English and the local language.',
      'One year in admissions, front office or customer service.',
      'Comfortable with email, spreadsheets and the school ERP.',
    ],
    hours: 'Monday to Saturday, 8:00 am – 4:00 pm',
    questions: [NOTICE],
  },
};

export const COMMON_BENEFITS = [
  'Provident Fund and gratuity from your first month',
  'Paid summer and winter breaks',
  'Annual increment on review',
];
