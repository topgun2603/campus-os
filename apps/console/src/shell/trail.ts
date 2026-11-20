/**
 * Where a screen off the rail sits, as a breadcrumb trail (S4-WEB-133).
 *
 * Owner, 2026-11-20: in Exams, after opening Marks there was nothing to say
 * how to go back. The rail marks the section, but a screen reached from
 * another screen - mark entry from the planner, answer sheets from the
 * studio, a pupil's profile from the register - is not on the rail, so the
 * rail cannot say how it was reached.
 *
 * A trail is the screens above this one, each a link, and this one's name,
 * not a link. Parents are rail entries, named by their rail label so the trail
 * and the rail say the same word in every language; the last crumb is the
 * screen's own, from `t.trail`. A screen on the rail has no trail: the rail
 * already says where it is, and a one-crumb trail would only repeat it.
 */
export type TrailLeaf =
  | 'marks'
  | 'internal'
  | 'studio'
  | 'scans'
  | 'assessment'
  | 'student'
  | 'timetableCreate'
  | 'transportLive'
  | 'course'
  | 'creator'
  | 'school'
  | 'reviewPreview';

/**
 * A parent crumb and where it goes: a rail entry, by its label as `nav.ts`
 * writes it, or a screen off the rail, by its own name in `t.trail`.
 */
export type ParentCrumb = { navLabel: string; to: string } | { leaf: TrailLeaf; to: string };

export type Trail = { parents: ParentCrumb[]; leaf: TrailLeaf };

type Search = Readonly<Record<string, unknown>>;

const exams: ParentCrumb = { navLabel: 'Exams', to: '/exams/planner' };

const paperOf = (search: Search) =>
  typeof search['paper'] === 'string' && search['paper'] !== '' ? search['paper'] : null;

const TRAILS: ReadonlyArray<{ match: RegExp; trail: (search: Search) => Trail }> = [
  { match: /^\/exams\/marks$/, trail: () => ({ parents: [exams], leaf: 'marks' }) },
  { match: /^\/exams\/internal$/, trail: () => ({ parents: [exams], leaf: 'internal' }) },
  { match: /^\/exams\/studio$/, trail: () => ({ parents: [exams], leaf: 'studio' }) },
  {
    // Reached from the studio's marks step, with the paper in the address:
    // the crumb goes back to that paper rather than the studio's first one.
    match: /^\/exams\/scans$/,
    trail: (search) => {
      const paper = paperOf(search);
      return {
        parents: [exams, { leaf: 'studio', to: paper ? `/exams/studio?paper=${encodeURIComponent(paper)}` : '/exams/studio' }],
        leaf: 'scans',
      };
    },
  },
  {
    match: /^\/settings\/assessment$/,
    trail: () => ({ parents: [{ navLabel: 'Academic settings', to: '/settings/academic' }], leaf: 'assessment' }),
  },
  { match: /^\/students\/[^/]+$/, trail: () => ({ parents: [{ navLabel: 'Students', to: '/students' }], leaf: 'student' }) },
  { match: /^\/timetable\/create$/, trail: () => ({ parents: [{ navLabel: 'Timetable', to: '/timetable' }], leaf: 'timetableCreate' }) },
  { match: /^\/transport\/live$/, trail: () => ({ parents: [{ navLabel: 'Transport', to: '/transport' }], leaf: 'transportLive' }) },
  { match: /^\/lms\/courses\/[^/]+\/play$/, trail: () => ({ parents: [{ navLabel: 'Courses', to: '/lms/courses' }], leaf: 'course' }) },
  { match: /^\/platform\/creators\/[^/]+$/, trail: () => ({ parents: [{ navLabel: 'Creators', to: '/platform/creators' }], leaf: 'creator' }) },
  { match: /^\/platform\/schools\/[^/]+$/, trail: () => ({ parents: [{ navLabel: 'Schools', to: '/platform/tenants' }], leaf: 'school' }) },
  {
    match: /^\/platform\/reviews\/[^/]+\/preview$/,
    trail: () => ({ parents: [{ navLabel: 'Course reviews', to: '/platform/reviews' }], leaf: 'reviewPreview' }),
  },
];

/** The trail for a path, or null where the rail already says where the reader is. */
export function trailFor(path: string, search: Search = {}): Trail | null {
  const clean = path.length > 1 ? path.replace(/\/+$/, '') : path;
  for (const entry of TRAILS) if (entry.match.test(clean)) return entry.trail(search);
  return null;
}
