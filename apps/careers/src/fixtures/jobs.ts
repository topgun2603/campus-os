/**
 * Demo fixture (CAREERS_DEMO=1): forty openings at the twelve schools.
 *
 * One row per posting - school, role, subject, monthly salary band in rupees,
 * experience, how many hours ago it was posted - and the role template fills
 * in the page. Salaries are what schools of each kind in each city actually
 * offer in 2026, so the board reads true. S4-API-49 deletes this folder.
 */
import type { Job, JobType, Role } from '../careers-api.ts';
import { COMMON_BENEFITS, ROLE_TEMPLATES } from './roles.ts';
import { SCHOOLS } from './schools.ts';

type Row = [
  school: string,
  role: Role,
  subject: string | null,
  title: string,
  level: string | null,
  min: number,
  max: number,
  minExp: number,
  maxExp: number | null,
  type: JobType,
  hoursAgo: number,
  openings: number,
  perks: string[],
  urgent?: boolean,
];

const ROWS: Row[] = [
  ['sunbeam-vidya-niketan-lucknow', 'pgt', 'Physics', 'PGT Physics', 'Classes 11–12', 52000, 68000, 4, 10, 'full_time', 2, 1, ['PF + gratuity', 'Mentor in year one'], true],
  ['sunbeam-vidya-niketan-lucknow', 'tgt', 'English', 'TGT English', 'Classes 6–10', 36000, 48000, 2, 6, 'full_time', 20, 2, ['PF + gratuity', 'Fee waiver for children']],
  ['sunbeam-vidya-niketan-lucknow', 'prt', 'Mathematics', 'Primary Teacher – Mathematics', 'Classes 1–5', 26000, 34000, 1, 5, 'full_time', 70, 2, ['Fee waiver for children']],
  ['sunbeam-vidya-niketan-lucknow', 'coordinator', 'Senior School', 'Senior School Coordinator', 'Classes 9–12', 72000, 90000, 10, null, 'full_time', 150, 1, ['Leadership allowance', 'PF + gratuity']],

  ['st-clares-convent-pune', 'tgt', 'English', 'TGT English Literature', 'Classes 6–10', 42000, 55000, 3, 8, 'full_time', 5, 1, ['Small sections', 'Library budget'], true],
  ['st-clares-convent-pune', 'pgt', 'Biology', 'ISC Biology Teacher', 'Classes 11–12', 55000, 70000, 5, 12, 'full_time', 46, 1, ['PF + gratuity', 'Paid summer training']],
  ['st-clares-convent-pune', 'pre-primary', null, 'Pre-primary Teacher', 'LKG – UKG', 24000, 30000, 1, 4, 'full_time', 96, 2, ['Assistant in every class']],
  ['st-clares-convent-pune', 'counsellor', null, 'School Counsellor', 'Classes 5–12', 40000, 52000, 2, 8, 'full_time', 220, 1, ['Supervision paid by school']],

  ['shri-ram-vidyapeeth-jaipur', 'pgt', 'Chemistry', 'PGT Chemistry (JEE/NEET)', 'Classes 11–12', 65000, 85000, 5, 12, 'full_time', 3, 2, ['Staff housing', 'Performance bonus'], true],
  ['shri-ram-vidyapeeth-jaipur', 'pgt', 'Mathematics', 'PGT Mathematics (JEE)', 'Classes 11–12', 68000, 90000, 5, 14, 'full_time', 28, 1, ['Staff housing', 'Performance bonus']],
  ['shri-ram-vidyapeeth-jaipur', 'tgt', 'Hindi', 'TGT Hindi', 'Classes 6–10', 32000, 42000, 2, 7, 'full_time', 120, 1, ['Free tuition for staff children']],
  ['shri-ram-vidyapeeth-jaipur', 'transport-manager', null, 'Transport Manager', null, 38000, 48000, 5, null, 'full_time', 260, 1, ['Vehicle allowance', 'PF + ESI']],

  ['neelgiri-valley-school-coimbatore', 'pgt', 'Physics', 'PG Assistant – Physics', 'Classes 11–12', 38000, 50000, 3, 10, 'full_time', 9, 1, ['Bilingual sections', 'PF + gratuity']],
  ['neelgiri-valley-school-coimbatore', 'tgt', 'Tamil', 'BT Assistant – Tamil', 'Classes 6–10', 28000, 36000, 2, 8, 'full_time', 52, 2, ['PF + gratuity']],
  ['neelgiri-valley-school-coimbatore', 'lab-assistant', 'Chemistry', 'Chemistry Lab Assistant', null, 16000, 21000, 0, 3, 'full_time', 140, 1, ['ESI', 'Transport provided']],

  ['kaveri-international-bengaluru', 'prt', 'English', 'Primary Homeroom Teacher', 'Grades 1–5', 38000, 50000, 2, 8, 'full_time', 1, 3, ['₹30,000 PD allowance', 'Health cover'], true],
  ['kaveri-international-bengaluru', 'pgt', 'Computer Science', 'ISC Computer Science Teacher', 'Classes 11–12', 62000, 82000, 4, 10, 'full_time', 33, 1, ['₹30,000 PD allowance', 'Laptop']],
  ['kaveri-international-bengaluru', 'special-educator', null, 'Special Educator', 'Grades 1–8', 42000, 56000, 2, 8, 'full_time', 75, 1, ['Health cover', 'RCI renewal paid']],
  ['kaveri-international-bengaluru', 'sports-coach', 'Football', 'Football Coach', 'Grades 3–12', 32000, 42000, 2, null, 'part_time', 180, 1, ['Tournament travel paid']],

  ['gyan-jyoti-public-school-patna', 'pgt', 'Economics', 'PGT Economics', 'Classes 11–12', 40000, 52000, 3, 10, 'full_time', 12, 1, ['Laptop', 'Relocation stay']],
  ['gyan-jyoti-public-school-patna', 'tgt', 'Science', 'TGT Science', 'Classes 6–10', 30000, 40000, 2, 6, 'full_time', 44, 3, ['Laptop', 'PF + gratuity']],
  ['gyan-jyoti-public-school-patna', 'special-educator', null, 'Special Educator (Inclusion Cell)', 'Classes 1–10', 32000, 42000, 2, 8, 'full_time', 100, 1, ['Relocation stay']],
  ['gyan-jyoti-public-school-patna', 'accountant', null, 'Accounts Executive', null, 26000, 34000, 3, 8, 'full_time', 300, 1, ['PF + ESI']],

  ['thamarai-higher-secondary-chennai', 'pgt', 'Commerce', 'PG Assistant – Commerce', 'Classes 11–12', 36000, 46000, 3, 10, 'full_time', 18, 1, ['Aided post', 'Pension on aided scale']],
  ['thamarai-higher-secondary-chennai', 'prt', 'Tamil', 'Secondary Grade Teacher – Tamil medium', 'Classes 1–5', 24000, 30000, 0, 4, 'full_time', 90, 2, ['Aided post']],
  ['thamarai-higher-secondary-chennai', 'librarian', null, 'School Librarian', null, 25000, 32000, 2, 10, 'full_time', 200, 1, ['PF + gratuity']],

  ['sahyadri-heritage-school-nashik', 'tgt', 'Mathematics', 'Assistant Teacher – Mathematics', 'Classes 8–10', 28000, 38000, 2, 8, 'full_time', 7, 1, ['Quarters for house parents', 'Meals on campus']],
  ['sahyadri-heritage-school-nashik', 'tgt', 'Marathi', 'Assistant Teacher – Marathi', 'Classes 5–10', 26000, 34000, 1, 6, 'full_time', 60, 1, ['Quarters for house parents']],
  ['sahyadri-heritage-school-nashik', 'front-office', null, 'Admissions & Front Office Executive', null, 18000, 24000, 1, 5, 'full_time', 170, 1, ['Meals on campus']],

  ['hillcrest-academy-dehradun', 'pgt', 'History', 'ISC History Teacher (Residential)', 'Classes 11–12', 58000, 75000, 4, 12, 'full_time', 4, 1, ['Furnished housing', 'All meals', 'Free schooling for children'], true],
  ['hillcrest-academy-dehradun', 'tgt', 'Geography', 'ICSE Geography Teacher (Residential)', 'Classes 6–10', 45000, 58000, 3, 8, 'full_time', 38, 1, ['Furnished housing', 'All meals']],
  ['hillcrest-academy-dehradun', 'counsellor', null, 'Wellbeing Counsellor', 'Classes 3–12', 48000, 62000, 3, 10, 'full_time', 110, 1, ['Furnished housing', 'All meals']],

  ['lakshya-global-school-hyderabad', 'pgt', 'Mathematics', 'PGT Mathematics', 'Classes 11–12', 60000, 80000, 4, 12, 'full_time', 6, 1, ['Family health cover', '50% fee waiver'], true],
  ['lakshya-global-school-hyderabad', 'tgt', 'Computer Science', 'Coding & Computer Science Teacher', 'Classes 1–8', 40000, 55000, 2, 6, 'full_time', 26, 2, ['Laptop', '₹25,000 learning budget']],
  ['lakshya-global-school-hyderabad', 'vice-principal', null, 'Vice Principal – Academics', 'Whole school', 120000, 150000, 15, null, 'full_time', 80, 1, ['Family health cover', 'Leadership bonus']],

  ['brahmaputra-valley-school-guwahati', 'pgt', 'English', 'ISC English Teacher', 'Classes 11–12', 46000, 60000, 4, 10, 'full_time', 14, 1, ['Debate society lead', 'PF + gratuity']],
  ['brahmaputra-valley-school-guwahati', 'tgt', 'Music', 'Music Teacher – Strings', 'Classes 3–10', 34000, 45000, 2, null, 'contract', 130, 1, ['Orchestra tours']],

  ['coastal-pearl-school-kochi', 'tgt', 'Social Science', 'TGT Social Science', 'Classes 6–10', 34000, 45000, 2, 7, 'full_time', 10, 1, ['One funded course a year']],
  ['coastal-pearl-school-kochi', 'prt', 'Malayalam', 'Primary Teacher – Malayalam', 'Classes 1–5', 24000, 31000, 1, 5, 'full_time', 66, 1, ['One funded course a year']],
  ['coastal-pearl-school-kochi', 'accountant', null, 'School Accountant', null, 30000, 40000, 3, 10, 'full_time', 240, 1, ['PF + gratuity', 'Health cover']],
];

const slugify = (s: string): string =>
  s
    .toLowerCase()
    .normalize('NFKD')
    .replace(/[^a-z0-9]+/g, '-')
    .replace(/^-|-$/g, '');

let cache: { hour: number; jobs: Job[] } | null = null;

/**
 * The forty jobs, as the API would return them at [now]. "Posted two hours
 * ago" stays two hours ago, so the board always looks alive. Rebuilt at most
 * once an hour.
 */
export function fixtureJobs(now: number): Job[] {
  const hour = Math.floor(now / 3_600_000);
  if (cache && cache.hour === hour) return cache.jobs;
  const anchor = hour * 3_600_000;
  const jobs = ROWS.map((row, i): Job => {
    const [schoolSlug, role, subject, title, level, min, max, minExp, maxExp, type, hoursAgo, openings, perks, urgent] = row;
    const school = SCHOOLS.find((s) => s.slug === schoolSlug);
    if (!school) throw new Error(`fixture: no school ${schoolSlug}`);
    const tpl = ROLE_TEMPLATES[role];
    const posted = anchor - hoursAgo * 3_600_000 - ((i * 7) % 50) * 60_000;
    const subj = subject ?? '';
    return {
      id: `00000000-0000-4000-9000-${String(i + 1).padStart(12, '0')}`,
      slug: `${slugify(title)}-${slugify(school.city)}-${i + 1}`,
      title,
      role,
      family: tpl.family,
      subject,
      level,
      school: { slug: school.slug, name: school.name, city: school.city, state: school.state, board: school.board, crest: school.crest },
      type,
      salary: { minMonthly: min, maxMonthly: max },
      experience: { minYears: minExp, maxYears: maxExp },
      openings,
      postedAt: new Date(posted).toISOString(),
      closesAt: new Date(posted + 30 * 24 * 3_600_000).toISOString(),
      perks,
      urgent: urgent ?? false,
      summary: tpl.summary(subj, school.name),
      about: school.about,
      responsibilities: tpl.responsibilities(subj),
      requirements: tpl.requirements(subj),
      benefits: [...perks, ...COMMON_BENEFITS.filter((b) => !(b.startsWith('Provident') && perks.some((p) => p.startsWith('PF'))))],
      hours: type === 'part_time' ? 'Three days a week, 2:30 pm – 6:30 pm, with tournament weekends' : tpl.hours,
      startDate: hoursAgo < 48 ? 'As soon as possible' : 'From 1 December 2026',
      questions: tpl.questions,
    };
  });
  cache = { hour, jobs };
  return jobs;
}
