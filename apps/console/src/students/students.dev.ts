import type { ClassOption, StudentPage, StudentQuery, StudentSource, StudentSummary } from './students.source.js';

/**
 * A roster to develop against, deliberately not a tidy one.
 *
 * The console has no token until S1-WEB-04, so every real call returns 401
 * today. This stands in, and it is a separate file for the same reason
 * `dev-fixture.ts` is: deleting it should be the whole change.
 *
 * The untidiness is on purpose. Both bugs found in the shell were found by
 * running it against something less regular than a fixture, so this one has a
 * student with no class yet, a withheld field, names long enough to need
 * truncating, and twenty-three students against a page size of ten - so the
 * last page is partial and the pager has to be right rather than lucky.
 */
const NAMES = [
  'Aarav Khanna',
  'Kabir Ahluwalia',
  'Diya Srinivasan',
  'Vivaan Raghunathan',
  'Anaya Mukhopadhyay',
  'Reyansh Pillai',
  'Myra Joseph',
  'Aditya Narayanan',
  'Saanvi Balasubramanian',
  'Arjun Desai',
  'Ira Thomas',
  'Kiaan Verma',
  'Navya Lakshmanan',
  'Vihaan Gupta',
  'Tara Sundaram',
  'Yash Mehta',
  'Zoya Fernandes',
  'Dev Prakash',
  'Aisha Kurien',
  'Rudra Bhattacharya',
  'Nithya Ramaswamy',
  'Ishaan Chatterjee',
  'Meera Nair',
];

export const DEV_CLASSES: ClassOption[] = [
  { id: 'class-9a', label: '9-A' },
  { id: 'class-9b', label: '9-B' },
  { id: 'class-10a', label: '10-A' },
];

const ROLL: StudentSummary[] = NAMES.map((fullName, i) => {
  // One student in every roster has arrived and not been placed yet. The
  // screen has to say so rather than leave a gap that reads as a bug.
  const placed = i !== 7;
  const klass = DEV_CLASSES[i % DEV_CLASSES.length];
  return {
    id: `student-${String(i + 1).padStart(3, '0')}`,
    admissionNo: `ADM-${String(1042 + i)}`,
    fullName,
    status: i === 19 ? 'suspended' : 'enrolled',
    className: placed ? (klass?.label.split('-')[0] ?? null) : null,
    sectionName: placed ? (klass?.label.split('-')[1] ?? null) : null,
  };
});

/** The class a dev row belongs to, so the chips filter the same way the server would. */
const classOf = (s: StudentSummary): string | null =>
  s.className ? `class-${s.className}${(s.sectionName ?? '').toLowerCase()}` : null;

export function devStudentSource(options: { withheld?: string[] } = {}): StudentSource {
  const withheldFields = options.withheld ?? ['medicalNotes', 'counsellorNotes'];

  return {
    classes: () => Promise.resolve(DEV_CLASSES),
    list({ q, sectionId, page = 1, pageSize = 10 }: StudentQuery): Promise<StudentPage> {
      const needle = (q ?? '').trim().toLowerCase();
      const matches = ROLL.filter((s) => {
        const byText =
          !needle ||
          s.fullName.toLowerCase().includes(needle) ||
          s.admissionNo.toLowerCase().includes(needle);
        const byClass = !sectionId || classOf(s) === sectionId;
        return byText && byClass;
      });

      const from = (page - 1) * pageSize;
      return Promise.resolve({
        items: matches.slice(from, from + pageSize),
        page,
        pageSize,
        // The total after filtering, not the school roll - the same thing the
        // API promises, so the count line cannot be right here and wrong live.
        total: matches.length,
        withheldFields,
      });
    },
  };
}
