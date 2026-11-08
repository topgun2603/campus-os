/**
 * A careers profile in entries (S4-API-58): each degree, each teacher-training
 * course or eligibility test, each job. The DTOs check one entry's fields; this
 * file holds the rules that span entries, and the plain columns derived from
 * them, which are what filters read.
 */

export const EDUCATION_LEVELS = ['secondary', 'higher_secondary', 'diploma', 'bachelor', 'master', 'mphil', 'phd', 'other'] as const;
export type EducationLevel = (typeof EDUCATION_LEVELS)[number];

/** Teacher training first, then the eligibility tests. A school's requirement names one of these. */
export const TRAINING_KINDS = ['bed', 'deled', 'ntt', 'montessori', 'bped', 'med', 'ctet_1', 'ctet_2', 'state_tet', 'net', 'set', 'other'] as const;
export type TrainingKind = (typeof TRAINING_KINDS)[number];

/** The name a qualification line uses when the candidate gave none. A state TET and "other" need one. */
export const TRAINING_NAME: Record<TrainingKind, string> = {
  bed: 'B.Ed.',
  deled: 'D.El.Ed.',
  ntt: 'NTT',
  montessori: 'Montessori training',
  bped: 'B.P.Ed.',
  med: 'M.Ed.',
  ctet_1: 'CTET Paper I',
  ctet_2: 'CTET Paper II',
  state_tet: 'State TET',
  net: 'UGC NET',
  set: 'State SET',
  other: 'Training',
};

export const GENDERS = ['female', 'male', 'other'] as const;
export const STUDY_MODES = ['regular', 'distance'] as const;

/** 'YYYY-MM': a job starts and ends in a month; nobody remembers the day. */
export const MONTH = /^(19[5-9][0-9]|20[0-9]{2})-(0[1-9]|1[0-2])$/;

export interface EducationEntry {
  level: EducationLevel;
  degree: string;
  specialisation: string;
  institution: string;
  university: string;
  year: number | null;
  pursuing: boolean;
  score: string;
  mode: (typeof STUDY_MODES)[number] | null;
}

export interface TrainingEntry {
  kind: TrainingKind;
  /** Which state's TET and which paper, or what "other" is. */
  name: string;
  institution: string;
  year: number | null;
  pursuing: boolean;
  score: string;
  validUntil: string | null;
}

export interface ExperienceEntry {
  school: string;
  city: string;
  title: string;
  role: string | null;
  type: string;
  boards: string[];
  subjects: string[];
  classes: string;
  from: string;
  to: string | null;
  current: boolean;
}

export interface Derived {
  experienceYears: number;
  highestEducation: EducationLevel | null;
  trainingKinds: TrainingKind[];
  currentSchool: string | null;
  currentTitle: string | null;
  /** Degree and training names, one line each: what older screens show. */
  qualifications: string[];
}

const monthIndex = (m: string): number => {
  const [y, mo] = m.split('-').map(Number);
  return (y as number) * 12 + ((mo as number) - 1);
};

export const thisMonth = (now: Date): string => `${now.getUTCFullYear()}-${String(now.getUTCMonth() + 1).padStart(2, '0')}`;

/**
 * Why the experience list cannot be saved, or null. The month a job ended is
 * required unless it is the current one, and only one job is current.
 */
export function experienceProblem(entries: ExperienceEntry[], now: Date): { index: number; message: string } | null {
  const today = monthIndex(thisMonth(now));
  let current = -1;
  for (const [index, e] of entries.entries()) {
    if (e.current) {
      if (current >= 0) return { index, message: 'Only one job can be marked as current.' };
      current = index;
      if (e.to !== null) return { index, message: 'A current job has no end month.' };
    } else if (e.to === null) {
      return { index, message: 'Add the month this job ended, or mark it as your current job.' };
    }
    if (monthIndex(e.from) > today) return { index, message: 'A job cannot start in the future.' };
    if (e.to !== null && (monthIndex(e.to) < monthIndex(e.from) || monthIndex(e.to) > today)) {
      return { index, message: 'The end month must be after the start and not in the future.' };
    }
  }
  return null;
}

/** Whole years worked, counting a month once however many jobs filled it. */
export function experienceYears(entries: ExperienceEntry[], now: Date): number {
  const today = monthIndex(thisMonth(now));
  const spans = entries
    .map((e) => [monthIndex(e.from), e.to === null ? today : monthIndex(e.to)] as const)
    .sort((a, b) => a[0] - b[0]);
  let months = 0;
  let end = -Infinity;
  for (const [from, to] of spans) {
    const start = Math.max(from, end + 1);
    if (to >= start) months += to - start + 1;
    end = Math.max(end, to);
  }
  return Math.min(50, Math.floor(months / 12));
}

const RANK: Record<EducationLevel, number> = { other: 0, secondary: 1, higher_secondary: 2, diploma: 3, bachelor: 4, master: 5, mphil: 6, phd: 7 };

export function derive(education: EducationEntry[], training: TrainingEntry[], experience: ExperienceEntry[], now: Date): Derived {
  // Held, not being studied for: a school filtering for a postgraduate means one.
  const highest = education.filter((e) => !e.pursuing).reduce<EducationLevel | null>(
    (best, e) => (best === null || RANK[e.level] > RANK[best] ? e.level : best),
    null,
  );
  const current = experience.find((e) => e.current) ?? null;
  const line = (...parts: string[]) => parts.filter(Boolean).join(', ');
  return {
    experienceYears: experienceYears(experience, now),
    highestEducation: highest,
    trainingKinds: [...new Set(training.filter((t) => !t.pursuing).map((t) => t.kind))],
    currentSchool: current?.school ?? null,
    currentTitle: current?.title ?? null,
    qualifications: [
      ...education.map((e) => line(e.specialisation ? `${e.degree} (${e.specialisation})` : e.degree, e.institution, e.year ? String(e.year) : e.pursuing ? 'pursuing' : '')),
      ...training.map((t) => line(t.name || TRAINING_NAME[t.kind], t.year ? String(t.year) : t.pursuing ? 'pursuing' : '')),
    ].slice(0, 30),
  };
}
