'use client';

import { AnimatePresence, motion, useScroll, useTransform } from 'framer-motion';
import { useCalm } from './calm.ts';
import { ArrowUpRight, ChevronDown } from 'lucide-react';
import { useMemo, useRef, useState } from 'react';
import { Button } from '../../ui/button.tsx';
import { EASE } from '../../ui/motion.tsx';
import { Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from '../../ui/select.tsx';

/**
 * The board. The filter is a sentence, and it really filters: choose a word and
 * the rows below change in place. Every listing is a sample and says so. No row
 * links anywhere, because no sample is a job; the one link goes to the portal's
 * own board with the same filters.
 */
interface Listing {
  role: string;
  subject: string;
  board: 'CBSE' | 'ICSE' | 'State board';
  city: string;
  school: string;
  detail: string;
}

const STAFF = 'School staff';

const SAMPLES: Listing[] = [
  { role: 'PGT Physics', subject: 'Physics', board: 'CBSE', city: 'Coimbatore', school: 'A CBSE day school', detail: 'Classes 11 and 12, three years or more' },
  { role: 'TGT Mathematics', subject: 'Mathematics', board: 'ICSE', city: 'Pune', school: 'An ICSE school', detail: 'Classes 6 to 10, two years or more' },
  { role: 'Primary Teacher', subject: 'English', board: 'CBSE', city: 'Lucknow', school: 'A CBSE primary wing', detail: 'Classes 1 to 5, CTET Paper I' },
  { role: 'PGT Chemistry', subject: 'Chemistry', board: 'State board', city: 'Patna', school: 'A state board school', detail: 'Classes 11 and 12, with B.Ed' },
  { role: 'Librarian', subject: STAFF, board: 'CBSE', city: 'Kochi', school: 'A CBSE senior secondary', detail: 'A library of its own to run' },
  { role: 'Lab Assistant', subject: STAFF, board: 'ICSE', city: 'Bengaluru', school: 'An ICSE school', detail: 'Physics and chemistry labs' },
  { role: 'Counsellor', subject: STAFF, board: 'CBSE', city: 'Hyderabad', school: 'A CBSE day and boarding school', detail: 'Middle and senior classes' },
  { role: 'TGT Hindi', subject: 'Hindi', board: 'State board', city: 'Jaipur', school: 'A state board school', detail: 'Classes 6 to 10, RTET' },
  { role: 'PGT Physics', subject: 'Physics', board: 'ICSE', city: 'Guwahati', school: 'An ICSE residential school', detail: 'Classes 11 and 12, housing on campus' },
  { role: 'TGT Mathematics', subject: 'Mathematics', board: 'CBSE', city: 'Coimbatore', school: 'A CBSE day school', detail: 'Classes 6 to 10, fresher welcome' },
  { role: 'Primary Teacher', subject: 'English', board: 'State board', city: 'Nashik', school: 'A state board school', detail: 'Classes 1 to 5, with D.El.Ed' },
  { role: 'Front Office', subject: STAFF, board: 'ICSE', city: 'Dehradun', school: 'An ICSE residential school', detail: 'Admissions and parents’ desk' },
];

const uniq = (key: 'subject' | 'board' | 'city') => [...new Set(SAMPLES.map((s) => s[key]))].sort();
const BOARD_PARAM: Record<string, string> = { CBSE: 'cbse', ICSE: 'icse', 'State board': 'state' };

/** "Any" stands for no choice; Radix keeps the empty value for itself. */
const ANY = '__any__';

/** A word in the sentence that opens the site's own list of what it can be. */
function Pick({ label, value, any, options, onChange }: { label: string; value: string; any: string; options: string[]; onChange: (v: string) => void }) {
  return (
    <span className="careers-pick relative inline-block whitespace-nowrap">
      <Select value={value || ANY} onValueChange={(v) => onChange(v === ANY ? '' : v)}>
        <SelectTrigger
          aria-label={label}
          className={`cursor-pointer border-b-[3px] pb-0.5 italic outline-none ${value ? 'border-[var(--highlight-ink)] text-[var(--highlight-ink)]' : 'border-ink/35 text-ink'}`}
        >
          {/* The word itself, given here: the items are not mounted until the list opens. */}
          <SelectValue>{value || any}</SelectValue>
          <ChevronDown className="ml-1 inline size-[0.42em] align-baseline not-italic" strokeWidth={2.5} aria-hidden="true" />
        </SelectTrigger>
        <SelectContent align="start" className="text-base">
          <SelectItem value={ANY}>{any}</SelectItem>
          {options.map((o) => (
            <SelectItem key={o} value={o}>
              {o}
            </SelectItem>
          ))}
        </SelectContent>
      </Select>
    </span>
  );
}

export function Board({ portal }: { portal: string }) {
  const [subject, setSubject] = useState('');
  const [board, setBoard] = useState('');
  const [city, setCity] = useState('');
  const [all, setAll] = useState(false);
  const reduce = useCalm();

  const shown = useMemo(
    () => SAMPLES.filter((s) => (!subject || s.subject === subject) && (!board || s.board === board) && (!city || s.city === city)),
    [subject, board, city],
  );
  const rows = all ? shown : shown.slice(0, 5);
  const clear = () => {
    setSubject('');
    setBoard('');
    setCity('');
  };
  const filtered = Boolean(subject || board || city);

  const params = new URLSearchParams();
  if (subject && subject !== STAFF) params.set('subject', subject);
  if (board) params.set('board', BOARD_PARAM[board]!);
  if (city) params.set('city', city);
  const q = params.toString();

  // The house lights come up as the board rises into view.
  const ref = useRef<HTMLElement>(null);
  const { scrollYProgress } = useScroll({ target: ref, offset: ['start 95%', 'start 40%'] });
  const lights = useTransform(scrollYProgress, [0, 1], [0, 1]);

  return (
    <section ref={ref} id="board" className="careers-night relative isolate scroll-mt-16" aria-labelledby="board-title">
      <motion.div aria-hidden="true" className="careers-ivory rv absolute inset-0 -z-10" style={{ opacity: reduce ? 1 : lights }} />
      <div className="page-wrap py-24 text-ink sm:py-32">
        <div className="flex flex-wrap items-center gap-x-4 gap-y-2">
          <p className="border border-[var(--highlight-ink)] px-2.5 py-1 font-mono text-[12px] font-bold uppercase tracking-[0.12em] text-[var(--highlight-ink)]">Sample listings</p>
          <p className="font-mono text-[12.5px] text-ink/75">Illustrations of the board, not real openings or real schools.</p>
        </div>
        <h2 id="board-title" className="mt-7 max-w-[21ch] font-serif text-[clamp(2.5rem,6.7vw,6.25rem)] font-normal leading-[1.14] tracking-[-0.02em]">
          Show me <Pick label="Subject" value={subject} any="any subject" options={uniq('subject')} onChange={setSubject} /> at{' '}
          <Pick label="Board" value={board} any="any board" options={uniq('board')} onChange={setBoard} /> in{' '}
          <Pick label="City" value={city} any="any city" options={uniq('city')} onChange={setCity} />.
        </h2>

        <p aria-live="polite" className="mt-10 flex min-h-11 flex-wrap items-center gap-x-4 border-b-2 border-ink pb-2 font-mono text-[12.5px] text-ink/80">
          <span>
            {shown.length} of {SAMPLES.length} sample listings
          </span>
          {filtered ? (
            <button type="button" onClick={clear} className="min-h-11 underline underline-offset-4 hover:text-ink">
              Clear
            </button>
          ) : null}
        </p>

        <ul>
          <AnimatePresence mode="popLayout" initial={false}>
            {rows.map((s) => (
              <motion.li
                key={`${s.role}-${s.city}`}
                layout={!reduce}
                initial={{ opacity: 0 }}
                animate={{ opacity: 1 }}
                exit={{ opacity: 0 }}
                transition={{ duration: 0.4, ease: EASE }}
                className="grid items-baseline gap-x-8 gap-y-1 border-b border-ink/20 py-5 md:grid-cols-[minmax(0,1.1fr)_minmax(0,1fr)_minmax(0,0.5fr)]"
              >
                <h3 className="font-serif text-[clamp(2rem,3.4vw,3rem)] font-normal leading-tight">{s.role}</h3>
                <p className="text-[15px] text-ink/80">
                  {s.school}. {s.detail}.
                </p>
                <p className="font-mono text-[12.5px] text-ink/80 md:text-right">
                  {s.board}, {s.city}
                </p>
              </motion.li>
            ))}
          </AnimatePresence>
        </ul>

        {shown.length === 0 ? (
          <div className="py-16 text-center">
            <p className="font-serif text-[clamp(1.9rem,4vw,3.25rem)] italic">An empty room, this time.</p>
            <p className="mt-2 text-[15px] text-ink/80">No sample fits all three words.</p>
            <Button type="button" variant="outline" className="mt-5" onClick={clear}>
              Clear the sentence
            </Button>
          </div>
        ) : null}

        <div className="mt-8 flex flex-wrap items-center gap-4">
          {!all && shown.length > rows.length ? (
            <Button type="button" variant="outline" onClick={() => setAll(true)}>
              Show all {shown.length}
            </Button>
          ) : null}
          <Button asChild variant="ink">
            <a href={`${portal}/jobs${q ? `?${q}` : ''}`}>
              Search the board on the portal <ArrowUpRight />
            </a>
          </Button>
          <p className="max-w-xs font-mono text-[12px] leading-relaxed text-ink/75">The portal is in preview, on demo data, until the live network opens.</p>
        </div>

        {/* What a candidate keeps: one application, and where it stands. */}
        <div className="mt-24 sm:mt-32">
          <h3 className="max-w-[22ch] font-serif text-[clamp(2.25rem,5vw,4.5rem)] font-normal leading-[1.02] tracking-[-0.02em]">
            One profile. One resume. Every application, and <span className="italic text-[var(--highlight-ink)]">where it stands.</span>
          </h3>
          <ol aria-label="An application's path, shown here at Shortlisted" className="mt-10 flex flex-wrap gap-x-7 gap-y-2 font-mono text-[13px]">
            {['Sent', 'Viewed by school', 'Shortlisted', 'Interview', 'Offer made'].map((s) => (
              <li key={s} className={s === 'Shortlisted' ? 'flex items-center gap-2 font-bold text-[var(--highlight-ink)]' : 'text-ink/75'}>
                {s === 'Shortlisted' ? <span aria-hidden="true" className="size-2.5 rounded-full bg-cta" /> : null}
                {s}
              </li>
            ))}
          </ol>
          <p className="mt-4 max-w-md text-[17px] leading-relaxed text-ink/85">You are on the shortlist. Expect a call or a message about next steps.</p>
        </div>
      </div>
    </section>
  );
}
