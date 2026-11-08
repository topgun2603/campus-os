'use client';

/**
 * The board's filters: role, subject, board, city, experience, job type, how
 * recently it was posted, medium, campus, the school's pupils, perks, hiring
 * fast and a minimum salary. Every choice is a real link to the filtered board, so it
 * works without JavaScript and can be shared; with it, the change navigates
 * in a transition and a thin bar shows it loading. In a Sheet on phones, a
 * sidebar from the large breakpoint.
 */
import { Check, SlidersHorizontal, X } from 'lucide-react';
import { useRouter } from 'next/navigation.js';
import { useState, useTransition, type MouseEvent, type ReactNode } from 'react';
import type { Board, CampusKind, ExperienceBand, Facet, JobFacets, JobQuery, JobType, Medium, PerkKey, PostedWithin, Role, SchoolPupils } from '../careers-api.ts';
import { activeFilterCount, jobsHref, shortRupees } from '../careers-api.ts';
import { BOARD_LABEL, CAMPUS_LABEL, EXPERIENCE_LABEL, MEDIUM_LABEL, PERK_LABEL, POSTED_LABEL, PUPILS_LABEL, ROLE_LABEL, TYPE_LABEL } from '../labels.ts';
import { cn } from '../lib/cn.ts';
import { Button } from '../ui/button.tsx';
import { TopProgress } from '../ui/motion.tsx';
import { Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from '../ui/select.tsx';
import { Sheet } from '../ui/sheet.tsx';
import { Slider } from '../ui/slider.tsx';

function useNavigate() {
  const router = useRouter();
  const [busy, start] = useTransition();
  const go = (href: string) => start(() => router.push(href, { scroll: false }));
  const onLink = (href: string) => (e: MouseEvent<HTMLAnchorElement>) => {
    if (e.metaKey || e.ctrlKey || e.shiftKey || e.button !== 0) return;
    e.preventDefault();
    go(href);
  };
  return { busy, go, onLink };
}

function Group({ title, children }: { title: string; children: ReactNode }) {
  const id = `f-${title.toLowerCase().replace(/[^a-z]+/g, '-')}`;
  return (
    <div role="group" aria-labelledby={id} className="border-b py-5 first:pt-0 last:border-b-0 last:pb-0">
      <p id={id} className="mb-3 text-xs font-bold uppercase tracking-[0.14em] text-muted-foreground">
        {title}
      </p>
      {children}
    </div>
  );
}

const inOrder = (facets: Facet[], order: readonly string[]): Facet[] => [...facets].sort((a, b) => order.indexOf(a.value) - order.indexOf(b.value));

function Option({ href, label, count, on, onLink }: { href: string; label: string; count: number; on: boolean; onLink: (h: string) => (e: MouseEvent<HTMLAnchorElement>) => void }) {
  return (
    <li>
      <a
        href={href}
        onClick={onLink(href)}
        aria-current={on ? 'true' : undefined}
        rel="nofollow"
        className={cn(
          'flex items-center gap-3 rounded-[12px] px-2.5 py-2 text-[14px] transition-colors hover:bg-muted',
          on ? 'bg-accent font-semibold text-accent-foreground hover:bg-accent' : 'text-foreground/85',
        )}
      >
        <span className={cn('grid size-[18px] flex-none place-items-center rounded-[6px] border', on ? 'border-primary bg-primary text-primary-foreground' : 'border-input bg-card')}>
          {on ? <Check className="size-3" strokeWidth={3} aria-hidden="true" /> : null}
        </span>
        <span className="min-w-0 flex-1 truncate">{label}</span>
        <span className="text-xs font-semibold tabular-nums text-muted-foreground">{count}</span>
      </a>
    </li>
  );
}

function Chips({ facets, current, label, hrefFor, onLink }: { facets: Facet[]; current: string | null; label: (v: string) => string; hrefFor: (v: string | null) => string; onLink: (h: string) => (e: MouseEvent<HTMLAnchorElement>) => void }) {
  return (
    <ul className="flex flex-wrap gap-2">
      {facets.map((f) => {
        const on = current === f.value;
        const href = hrefFor(on ? null : f.value);
        return (
          <li key={f.value}>
            <a
              href={href}
              onClick={onLink(href)}
              aria-current={on ? 'true' : undefined}
              rel="nofollow"
              className={cn(
                'inline-flex items-center gap-1.5 rounded-full border px-3.5 py-1.5 text-[13px] font-semibold transition-colors',
                on ? 'border-primary bg-primary text-primary-foreground' : 'bg-card text-foreground/85 hover:border-primary/40',
              )}
            >
              {label(f.value)} <span className={cn('tabular-nums', on ? 'text-primary-foreground/75' : 'text-muted-foreground')}>{f.count}</span>
            </a>
          </li>
        );
      })}
    </ul>
  );
}

const ROUND = 5000;

export function FilterPanel({ query, facets }: { query: JobQuery; facets: JobFacets }) {
  const { busy, go, onLink } = useNavigate();
  const lo = Math.floor(facets.salary.min / ROUND) * ROUND;
  const hi = Math.ceil(facets.salary.max / ROUND) * ROUND;
  const [salary, setSalary] = useState(query.minSalary ?? lo);
  const list = (key: 'role' | 'subject' | 'city', items: Facet[], label: (v: string) => string, max = 8) => {
    const current = query[key];
    const shown = items.slice(0, max);
    if (current && !shown.some((f) => f.value === current)) shown.unshift({ value: current, count: 0 });
    return (
      <ul className="-mx-2.5 space-y-0.5">
        {shown.map((f) => {
          const on = current?.toLowerCase() === f.value.toLowerCase();
          return <Option key={f.value} href={jobsHref(query, { [key]: on ? null : f.value })} label={label(f.value)} count={f.count} on={on} onLink={onLink} />;
        })}
      </ul>
    );
  };
  return (
    <div data-busy={busy || undefined}>
      <TopProgress busy={busy} />
      {facets.urgent > 0 || query.urgent ? (
        <Group title="Hiring">
          <ul className="-mx-2.5">
            <Option href={jobsHref(query, { urgent: !query.urgent })} label="Hiring fast only" count={facets.urgent} on={query.urgent} onLink={onLink} />
          </ul>
        </Group>
      ) : null}
      <Group title="Role">{list('role', facets.role, (v) => ROLE_LABEL[v as Role] ?? v, 14)}</Group>
      {facets.posted.length > 0 ? (
        <Group title="Posted">
          <Chips facets={inOrder(facets.posted, Object.keys(POSTED_LABEL))} current={query.posted} label={(v) => POSTED_LABEL[v as PostedWithin] ?? v} hrefFor={(v) => jobsHref(query, { posted: v as PostedWithin | null })} onLink={onLink} />
        </Group>
      ) : null}
      <Group title="Board">
        <Chips facets={inOrder(facets.board, Object.keys(BOARD_LABEL))} current={query.board} label={(v) => BOARD_LABEL[v as Board]} hrefFor={(v) => jobsHref(query, { board: v as Board | null })} onLink={onLink} />
      </Group>
      <Group title="Minimum monthly salary">
        <p className="mb-4 flex items-baseline justify-between">
          <span className="display text-2xl font-semibold tabular-nums">{salary <= lo ? 'Any' : `${shortRupees(salary)}+`}</span>
          {query.minSalary ? (
            <a href={jobsHref(query, { minSalary: null })} onClick={onLink(jobsHref(query, { minSalary: null }))} className="text-xs font-semibold text-primary hover:underline" rel="nofollow">
              Clear
            </a>
          ) : null}
        </p>
        <Slider
          min={lo}
          max={hi}
          step={ROUND}
          value={[salary]}
          onValueChange={(v) => setSalary(v[0] ?? lo)}
          onValueCommit={(v) => go(jobsHref(query, { minSalary: (v[0] ?? lo) <= lo ? null : (v[0] ?? null) }))}
          aria-label="Minimum monthly salary"
        />
        <p className="mt-2 flex justify-between text-xs text-muted-foreground tabular-nums">
          <span>{shortRupees(lo)}</span>
          <span>{shortRupees(hi)}</span>
        </p>
      </Group>
      <Group title="Experience">
        <Chips facets={inOrder(facets.experience, Object.keys(EXPERIENCE_LABEL))} current={query.experience} label={(v) => EXPERIENCE_LABEL[v as ExperienceBand]} hrefFor={(v) => jobsHref(query, { experience: v as ExperienceBand | null })} onLink={onLink} />
      </Group>
      {facets.medium.length > 0 ? (
        <Group title="Medium">
          <Chips facets={inOrder(facets.medium, Object.keys(MEDIUM_LABEL))} current={query.medium} label={(v) => MEDIUM_LABEL[v as Medium] ?? v} hrefFor={(v) => jobsHref(query, { medium: v as Medium | null })} onLink={onLink} />
        </Group>
      ) : null}
      {facets.campus.length > 0 ? (
        <Group title="Campus">
          <Chips facets={inOrder(facets.campus, Object.keys(CAMPUS_LABEL))} current={query.campus} label={(v) => CAMPUS_LABEL[v as CampusKind] ?? v} hrefFor={(v) => jobsHref(query, { campus: v as CampusKind | null })} onLink={onLink} />
        </Group>
      ) : null}
      {facets.pupils.length > 0 ? (
        <Group title="School">
          <Chips facets={inOrder(facets.pupils, Object.keys(PUPILS_LABEL))} current={query.pupils} label={(v) => PUPILS_LABEL[v as SchoolPupils] ?? v} hrefFor={(v) => jobsHref(query, { pupils: v as SchoolPupils | null })} onLink={onLink} />
        </Group>
      ) : null}
      {facets.perk.length > 0 ? (
        <Group title="Perks">
          <ul className="-mx-2.5 space-y-0.5">
            {inOrder(facets.perk, Object.keys(PERK_LABEL)).map((f) => {
              const on = query.perk === f.value;
              return <Option key={f.value} href={jobsHref(query, { perk: on ? null : (f.value as PerkKey) })} label={PERK_LABEL[f.value as PerkKey] ?? f.value} count={f.count} on={on} onLink={onLink} />;
            })}
          </ul>
        </Group>
      ) : null}
      <Group title="City">{list('city', facets.city, (v) => v, 12)}</Group>
      <Group title="Subject">{list('subject', facets.subject, (v) => v, 10)}</Group>
      <Group title="Job type">
        <Chips facets={facets.type} current={query.type} label={(v) => TYPE_LABEL[v as JobType]} hrefFor={(v) => jobsHref(query, { type: v as JobType | null })} onLink={onLink} />
      </Group>
    </div>
  );
}

/** Phones: the same panel in a Sheet from the bottom, behind a button that counts what is on. */
export function FilterSheet({ query, facets, total }: { query: JobQuery; facets: JobFacets; total: number }) {
  const n = activeFilterCount(query);
  return (
    <Sheet
      side="bottom"
      title="Filter jobs"
      description={`${total} ${total === 1 ? 'opening matches' : 'openings match'}`}
      closeLabel="Close filters"
      trigger={
        <Button type="button" variant="outline" className="lg:hidden">
          <SlidersHorizontal aria-hidden="true" /> Filters
          {n > 0 ? <span className="grid size-5 place-items-center rounded-full bg-cta text-[11px] font-bold text-cta-foreground">{n}</span> : null}
        </Button>
      }
    >
      <FilterPanel query={query} facets={facets} />
    </Sheet>
  );
}

export function SortSelect({ query }: { query: JobQuery }) {
  const { go } = useNavigate();
  return (
    <Select value={query.sort ?? 'newest'} onValueChange={(v) => go(jobsHref(query, { sort: v === 'newest' ? null : (v as 'salary') }))}>
      <SelectTrigger aria-label="Sort jobs" className="h-11">
        <span className="text-muted-foreground">Sort:</span> <SelectValue />
      </SelectTrigger>
      <SelectContent>
        <SelectItem value="newest">Newest first</SelectItem>
        <SelectItem value="salary">Highest salary</SelectItem>
      </SelectContent>
    </Select>
  );
}

/** What is on, as chips that each take one filter off. */
export function ActiveFilters({ query }: { query: JobQuery }) {
  const { onLink } = useNavigate();
  const chips: { label: string; href: string }[] = [];
  if (query.q) chips.push({ label: `“${query.q}”`, href: jobsHref(query, { q: '' }) });
  if (query.role) chips.push({ label: ROLE_LABEL[query.role], href: jobsHref(query, { role: null }) });
  if (query.board) chips.push({ label: BOARD_LABEL[query.board], href: jobsHref(query, { board: null }) });
  if (query.city) chips.push({ label: query.city, href: jobsHref(query, { city: null }) });
  if (query.subject) chips.push({ label: query.subject, href: jobsHref(query, { subject: null }) });
  if (query.experience) chips.push({ label: EXPERIENCE_LABEL[query.experience], href: jobsHref(query, { experience: null }) });
  if (query.type) chips.push({ label: TYPE_LABEL[query.type], href: jobsHref(query, { type: null }) });
  if (query.posted) chips.push({ label: POSTED_LABEL[query.posted], href: jobsHref(query, { posted: null }) });
  if (query.medium) chips.push({ label: MEDIUM_LABEL[query.medium], href: jobsHref(query, { medium: null }) });
  if (query.campus) chips.push({ label: CAMPUS_LABEL[query.campus], href: jobsHref(query, { campus: null }) });
  if (query.pupils) chips.push({ label: PUPILS_LABEL[query.pupils], href: jobsHref(query, { pupils: null }) });
  if (query.perk) chips.push({ label: PERK_LABEL[query.perk], href: jobsHref(query, { perk: null }) });
  if (query.urgent) chips.push({ label: 'Hiring fast only', href: jobsHref(query, { urgent: false }) });
  if (query.minSalary) chips.push({ label: `${shortRupees(query.minSalary)}+ a month`, href: jobsHref(query, { minSalary: null }) });
  if (chips.length === 0) return null;
  return (
    <ul className="flex flex-wrap items-center gap-2" aria-label="Filters on">
      {chips.map((c) => (
        <li key={c.href}>
          <a href={c.href} onClick={onLink(c.href)} rel="nofollow" className="inline-flex items-center gap-1.5 rounded-full bg-accent py-1.5 pl-3.5 pr-2.5 text-[13px] font-semibold text-accent-foreground transition-colors hover:bg-primary hover:text-primary-foreground">
            {c.label} <X className="size-3.5" aria-label="Remove" />
          </a>
        </li>
      ))}
      {chips.length > 1 ? (
        <li>
          <a href="/jobs" onClick={onLink('/jobs')} className="px-2 text-[13px] font-semibold text-muted-foreground hover:text-foreground">
            Clear all
          </a>
        </li>
      ) : null}
    </ul>
  );
}
