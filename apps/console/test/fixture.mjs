import { prerenderToNodeStream } from 'react-dom/static';

/**
 * A school to render tests against.
 *
 * This used to be `src/dev-fixture.ts`, shipped in the application because the
 * console had no token and nothing else could answer "which school is this".
 * S1-WEB-04 gave it one, so the fixture stopped being a stand-in for the API
 * and became what it always was underneath: test data. It lives here now, and
 * nothing in `src/` imports it.
 */
export function tenant(overrides = {}) {
  const branches = [
    { id: 'branch-main', code: 'MAIN', name: 'Anna Nagar Campus' },
    { id: 'branch-north', code: 'NORTH', name: 'Mogappair Campus' },
  ];
  const terms = [
    { id: 'term-1', name: 'Term 1', academicYear: '2026-27' },
    { id: 'term-2', name: 'Term 2', academicYear: '2026-27' },
  ];

  return {
    school: { id: 'tenant-greenwood', name: 'Greenwood Public School', slug: 'greenwood-public' },
    branches,
    branch: null,
    setBranch: () => undefined,
    terms,
    term: terms[0] ?? null,
    setTerm: () => undefined,
    user: { id: 'user-principal', name: 'Lakshmi Raghavan', roles: ['principal'] },
    ...overrides,
  };
}

/**
 * A roster that is deliberately not tidy: an unplaced student, a suspended
 * one, names long enough to need truncating, and twenty-three against a page
 * size of ten so the last page is partial and the pager has to be right rather
 * than lucky.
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

export const SECTIONS = [
  { id: 'sec-9a', label: '9 A' },
  { id: 'sec-9b', label: '9 B' },
  { id: 'sec-10a', label: '10 A' },
];

const ROLL = NAMES.map((fullName, i) => {
  const placed = i !== 7;
  const section = SECTIONS[i % SECTIONS.length];
  const [className, sectionName] = section.label.split(' ');
  return {
    id: `student-${String(i + 1).padStart(3, '0')}`,
    admissionNo: `ADM-${String(1042 + i)}`,
    fullName,
    status: i === 19 ? 'suspended' : 'enrolled',
    className: placed ? className : null,
    sectionName: placed ? sectionName : null,
    sectionId: placed ? section.id : null,
  };
});

/** A StudentSource that answers from ROLL, filtering the way the server does. */
export function studentSource() {
  return {
    classes: () => Promise.resolve(SECTIONS),
    list({ q, sectionId, page = 1, pageSize = 10 } = {}) {
      const needle = (q ?? '').trim().toLowerCase();
      const matches = ROLL.filter((s) => {
        const byText =
          !needle ||
          s.fullName.toLowerCase().includes(needle) ||
          s.admissionNo.toLowerCase().includes(needle);
        return byText && (!sectionId || s.sectionId === sectionId);
      });

      const from = (page - 1) * pageSize;
      return Promise.resolve({
        items: matches.slice(from, from + pageSize),
        page,
        pageSize,
        total: matches.length,
        withheldFields: ['medicalNotes', 'counsellorNotes'],
      });
    },
  };
}

export const rollSize = ROLL.length;

/**
 * To a string, once everything suspended has arrived: the console's screens are
 * lazy (S4-WEB-34), and renderToStaticMarkup stops at the first fallback.
 */
export async function renderAll(element) {
  const { prelude } = await prerenderToNodeStream(element);
  let html = '';
  for await (const chunk of prelude) html += chunk;
  return html;
}
