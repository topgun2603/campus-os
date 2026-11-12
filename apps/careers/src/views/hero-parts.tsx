'use client';

/**
 * The hero's live parts: the search (role or subject, and a city) and the
 * stream of fresh openings that turns over every few seconds.
 *
 * The search is a plain GET form to /jobs, so it works before JavaScript and
 * a search engine's sitelinks box can use it; the city is the site's own
 * select, its choice carried by a hidden field.
 */
import { AnimatePresence, motion, useReducedMotion } from 'framer-motion';
import { ArrowUpRight, MapPin, Search } from 'lucide-react';
import { useEffect, useState } from 'react';
import type { JobSummary } from '../careers-api.ts';
import { postedAgo, salaryText } from '../careers-api.ts';
import { Button } from '../ui/button.tsx';
import { Crest } from '../ui/parts.tsx';
import { Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from '../ui/select.tsx';

export function HeroSearch({ cities, suggestions }: { cities: string[]; suggestions: { label: string; href: string }[] }) {
  return (
    <div>
      <form
        action="/jobs"
        method="get"
        role="search"
        aria-label="Search jobs"
        className="grid grid-cols-1 gap-2 rounded-[28px] border border-white/15 bg-white/[0.07] p-2 shadow-[0_30px_80px_-30px_rgb(0_0_0/0.6)] backdrop-blur-xl sm:grid-cols-[minmax(0,1.5fr)_minmax(0,1fr)_auto]"
      >
        <label className="flex h-14 items-center gap-3 rounded-[22px] bg-white px-5 text-foreground">
          <Search className="size-5 flex-none text-primary" aria-hidden="true" />
          <span className="sr-only">Role or subject</span>
          <input
            name="q"
            type="search"
            placeholder="Role or subject – “PGT Physics”"
            autoComplete="off"
            enterKeyHint="search"
            maxLength={100}
            className="h-full min-w-0 flex-1 bg-transparent text-[15px] font-medium outline-none placeholder:text-muted-foreground"
          />
        </label>
        <CityPicker cities={cities} />
        <Button type="submit" variant="cta" className="h-14 rounded-[22px] px-8 text-base shadow-glow">
          Search jobs
        </Button>
      </form>
      <ul className="mt-5 flex flex-wrap items-center gap-2" aria-label="Popular searches">
        <li className="mr-1 text-xs font-semibold uppercase tracking-wider text-white/55">Popular</li>
        {suggestions.map((s) => (
          <li key={s.href}>
            <a
              href={s.href}
              className="inline-flex items-center rounded-full border border-white/15 bg-white/5 px-3.5 py-1.5 text-[13px] font-semibold text-white/85 transition-colors hover:border-cta hover:bg-cta hover:text-cta-foreground"
            >
              {s.label}
            </a>
          </li>
        ))}
      </ul>
    </div>
  );
}

/**
 * Fresh openings, four at a time, the newest arriving at the top every few
 * seconds. Reduced motion: the list stands still. Hover or focus pauses it,
 * so nobody has a link pulled from under their pointer.
 */
export function LiveStream({ jobs, now }: { jobs: JobSummary[]; now: number }) {
  const reduce = useReducedMotion();
  const [offset, setOffset] = useState(0);
  const [paused, setPaused] = useState(false);
  useEffect(() => {
    if (reduce || paused || jobs.length <= 4) return;
    const t = setInterval(() => setOffset((o) => (o + 1) % jobs.length), 3200);
    return () => clearInterval(t);
  }, [reduce, paused, jobs.length]);
  const visible = Array.from({ length: Math.min(4, jobs.length) }, (_, i) => jobs[(offset + jobs.length - i) % jobs.length]!).filter(Boolean);
  return (
    <div
      className="rounded-[30px] border border-white/12 bg-white/[0.06] p-3 shadow-[0_40px_100px_-30px_rgb(0_0_0/0.7)] backdrop-blur-xl"
      onMouseEnter={() => setPaused(true)}
      onMouseLeave={() => setPaused(false)}
      onFocus={() => setPaused(true)}
      onBlur={() => setPaused(false)}
    >
      <div className="flex items-center justify-between px-3 pb-3 pt-2">
        <p className="flex items-center gap-2.5 text-xs font-bold uppercase tracking-[0.16em] text-white/80">
          <span className="relative flex size-2.5">
            <motion.span
              className="absolute inset-0 rounded-full bg-cta"
              animate={reduce ? {} : { scale: [1, 2.4], opacity: [0.7, 0] }}
              transition={{ duration: 1.6, repeat: Infinity, ease: 'easeOut' }}
            />
            <span className="relative size-2.5 rounded-full bg-cta" />
          </span>
          Fresh openings
        </p>
        <a href="/jobs?sort=newest" className="text-xs font-semibold text-white/60 transition-colors hover:text-white">
          See all
        </a>
      </div>
      <ul className="relative flex flex-col gap-2" aria-live="off">
        <AnimatePresence initial={false} mode="popLayout">
          {visible.map((job, i) => (
            <motion.li
              key={job.id}
              layout
              initial={{ opacity: 0, y: -24, scale: 0.97 }}
              animate={{ opacity: i === 3 ? 0.55 : 1, y: 0, scale: 1 }}
              exit={{ opacity: 0, y: 24, scale: 0.97 }}
              transition={{ type: 'spring', stiffness: 260, damping: 30 }}
            >
              <a
                href={`/jobs/${job.slug}`}
                className="group flex items-center gap-3.5 rounded-[22px] bg-white p-3.5 pr-4 text-foreground shadow-soft outline-none transition-shadow hover:shadow-card focus-visible:ring-[3px] focus-visible:ring-cta"
              >
                <Crest school={job.school} size="sm" />
                <span className="min-w-0 flex-1">
                  <span className="block truncate text-[15px] font-bold leading-tight">{job.title}</span>
                  <span className="mt-0.5 block truncate text-[13px] text-muted-foreground">
                    {job.school.name} · {job.school.city}
                  </span>
                </span>
                <span className="flex flex-none flex-col items-end">
                  <span className="display text-[15px] font-semibold tabular-nums">{salaryText(job.salary)}</span>
                  <span className="text-[11px] font-semibold text-primary">{postedAgo(job.postedAt, now)}</span>
                </span>
                <ArrowUpRight className="size-4 flex-none text-muted-foreground transition-colors group-hover:text-primary max-sm:hidden" aria-hidden="true" />
              </a>
            </motion.li>
          ))}
        </AnimatePresence>
      </ul>
    </div>
  );
}

/** "Any city" stands for no city; Radix keeps the empty value for itself. */
const ANY_CITY = 'any';

/**
 * The search's city: the site's own (shadcn) select rather than the
 * browser's. The hidden field carries the choice into the GET form, so "Any
 * city" sends nothing and a search before script loads still works.
 */
function CityPicker({ cities }: { cities: string[] }) {
  const [city, setCity] = useState(ANY_CITY);
  return (
    <div className="flex h-14 items-center gap-3 rounded-[22px] bg-white pl-5 pr-2 text-foreground">
      <MapPin className="size-5 flex-none text-primary" aria-hidden="true" />
      <input type="hidden" name="city" value={city === ANY_CITY ? '' : city} />
      <Select value={city} onValueChange={setCity}>
        <SelectTrigger
          aria-label="City"
          className="h-full w-full min-w-0 flex-1 rounded-[16px] border-0 bg-transparent px-0 pr-2 text-[15px] font-medium shadow-none hover:border-0 focus-visible:ring-0 [&>span]:truncate"
        >
          <SelectValue />
        </SelectTrigger>
        <SelectContent className="max-h-80 rounded-[20px]">
          <SelectItem value={ANY_CITY}>Any city</SelectItem>
          {cities.map((c) => (
            <SelectItem key={c} value={c}>
              {c}
            </SelectItem>
          ))}
        </SelectContent>
      </Select>
    </div>
  );
}
