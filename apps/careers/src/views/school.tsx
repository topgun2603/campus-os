/**
 * A school: a banner in its crest's colours, what it is like to work there,
 * the facts a teacher asks at interview, and every role it has open.
 */
import { ArrowLeft, Building2, CalendarClock, MapPin, Users } from 'lucide-react';
import { BOARD_LABEL } from '../labels.ts';
import type { School } from '../careers-api.ts';
import type { SchoolData } from '../load.ts';
import { jsonLdText, schoolJsonLd } from '../seo.ts';
import { FadeIn, Reveal, StaggerGrid, StaggerItem } from '../ui/motion.tsx';
import { Band, Crest, JobCard, PageWrap, StateView, stateForReason } from '../ui/parts.tsx';
import { Skeleton } from '../ui/skeleton.tsx';

type Tile = [typeof Users, string, string];

/** Literal class names, so Tailwind sees them: the strip is as wide as the facts the school states. */
const TILE_COLUMNS: Record<number, string> = { 1: 'lg:grid-cols-1', 2: 'lg:grid-cols-2', 3: 'lg:grid-cols-3', 4: 'lg:grid-cols-4' };

/** The headline facts a school states. One it left out gets no tile: no "null", no "0". */
function tilesOf(s: School): Tile[] {
  const tiles: Tile[] = [];
  if (s.students !== null) tiles.push([Users, 'Students', s.students.toLocaleString('en-IN')]);
  if (s.staff !== null) tiles.push([Building2, 'Staff', s.staff.toLocaleString('en-IN')]);
  if (s.founded !== null) tiles.push([CalendarClock, 'Founded', String(s.founded)]);
  if (s.classes.trim()) tiles.push([MapPin, 'Classes', s.classes]);
  return tiles;
}

export function SchoolView({ data }: { data: SchoolData }) {
  const { school: loaded, now } = data;
  if (loaded.kind !== 'ok') {
    return (
      <>
        <Band className="-mt-16 h-44 pt-16" />
        <PageWrap>
          {loaded.kind === 'notFound' ? (
            <StateView kind="notFound" title="We could not find that school" body="It may have left the network, or the link is mistyped." action={{ href: '/jobs', label: 'Browse jobs' }} />
          ) : loaded.kind === 'noPermission' ? (
            <StateView kind="noPermission" title="This school's page is private" body="The school is not taking applications through the network right now." action={{ href: '/jobs', label: 'Browse jobs' }} />
          ) : (
            <StateView kind={stateForReason(loaded.reason)} action={{ href: '', label: 'Try again' }} />
          )}
        </PageWrap>
      </>
    );
  }
  const s = loaded.data;
  const tiles = tilesOf(s);
  return (
    <>
      <script type="application/ld+json" dangerouslySetInnerHTML={{ __html: jsonLdText(schoolJsonLd(s)) }} />
      <section className={`crest-${s.crest.palette % 6} relative isolate -mt-16 overflow-hidden pt-16 text-white`}>
        <div className="absolute inset-0 -z-10 bg-[linear-gradient(180deg,rgb(0_0_0/0.25),rgb(0_0_0/0.45))]" aria-hidden="true" />
        <div className="grid-lines absolute inset-0 -z-10 opacity-70" aria-hidden="true" />
        <span className="display pointer-events-none absolute -right-6 -top-10 -z-10 select-none text-[clamp(12rem,34vw,26rem)] font-semibold leading-none text-white/[0.07]" aria-hidden="true">
          {s.crest.initials}
        </span>
        <PageWrap className="pb-14 pt-8 sm:pb-20 sm:pt-10">
          <a href="/jobs" className="inline-flex items-center gap-1.5 text-sm font-semibold text-white/70 transition-colors hover:text-white">
            <ArrowLeft className="size-4" aria-hidden="true" /> All jobs
          </a>
          <FadeIn className="mt-10 flex flex-col gap-6 sm:flex-row sm:items-end">
            <Crest school={s} size="xl" className="ring-4 ring-white/20" />
            <div className="min-w-0">
              <p className="text-xs font-bold uppercase tracking-[0.18em] text-white/75">
                {BOARD_LABEL[s.board]} · {s.city}, {s.state}
              </p>
              <h1 className="display mt-2 text-[38px] font-medium leading-[1.02] sm:text-[60px]">{s.name}</h1>
              <p className="display mt-3 max-w-2xl text-[19px] italic text-white/85 sm:text-[22px]">{s.tagline}</p>
            </div>
          </FadeIn>
        </PageWrap>
      </section>

      {tiles.length > 0 ? (
        <PageWrap className="-mt-8 sm:-mt-10">
          <dl className={`relative grid grid-cols-2 gap-px overflow-hidden rounded-card border bg-border shadow-card ${TILE_COLUMNS[tiles.length]}`}>
            {tiles.map(([Icon, k, v], i) => (
              <div key={k} className={`bg-card p-5 sm:p-6 ${tiles.length % 2 === 1 && i === tiles.length - 1 ? 'col-span-2 lg:col-span-1' : ''}`}>
                <dt className="flex items-center gap-2 text-xs font-bold uppercase tracking-wider text-muted-foreground">
                  <Icon className="size-4 text-primary" aria-hidden="true" /> {k}
                </dt>
                <dd className="display mt-2 text-[22px] font-semibold leading-tight sm:text-[28px]">{v}</dd>
              </div>
            ))}
          </dl>
        </PageWrap>
      ) : null}

      <PageWrap className="grid-cols-[minmax(0,1fr)] grid gap-12 py-14 sm:py-20 lg:grid-cols-[minmax(0,1fr)_360px]">
        <Reveal>
          <h2 className="text-xs font-bold uppercase tracking-[0.18em] text-primary">Working here</h2>
          <div className="mt-5 space-y-5">
            {s.about.map((p, i) => (
              <p key={p} className={i === 0 ? 'display text-[22px] leading-snug sm:text-[26px]' : 'text-[16px] leading-relaxed text-foreground/80'}>
                {p}
              </p>
            ))}
          </div>
          <p className="mt-6 flex items-start gap-2 text-sm text-muted-foreground">
            <MapPin className="mt-0.5 size-4 flex-none" aria-hidden="true" /> {s.address}
          </p>
        </Reveal>
        <Reveal delay={0.08}>
          <ul className="space-y-3">
            {s.facts.map((f) => (
              <li key={f.label} className="rounded-[20px] border bg-card p-5 shadow-soft">
                <p className="text-xs font-bold uppercase tracking-wider text-muted-foreground">{f.label}</p>
                <p className="mt-1 font-semibold">{f.value}</p>
              </li>
            ))}
          </ul>
        </Reveal>
      </PageWrap>

      <section className="border-t bg-card py-14 sm:py-20" aria-labelledby="open-h">
        <PageWrap>
          <h2 id="open-h" className="display text-[32px] font-semibold sm:text-[44px]">
            {s.jobs.length === 0 ? 'No open roles right now' : `${s.jobs.length} open ${s.jobs.length === 1 ? 'role' : 'roles'}`}
          </h2>
          {s.jobs.length === 0 ? (
            <StateView kind="empty" compact title="Nothing open at this school today" body={`${s.name} fills most roles before the summer. Build your profile and you will be ready when the next one opens.`} action={{ href: '/jobs', label: 'See other schools' }} />
          ) : (
            <StaggerGrid className="mt-8 grid grid-cols-1 gap-4 md:grid-cols-2 xl:grid-cols-3">
              {s.jobs.map((j) => (
                <StaggerItem key={j.id}>
                  <JobCard job={j} now={now} />
                </StaggerItem>
              ))}
            </StaggerGrid>
          )}
        </PageWrap>
      </section>
    </>
  );
}

export function SchoolSkeleton() {
  return (
    <>
      <Band className="-mt-16 pt-16">
        <PageWrap className="flex items-end gap-6 pb-20 pt-24">
          <Skeleton className="size-32 rounded-[28px] bg-white/10" />
          <div className="flex-1 space-y-3">
            <Skeleton className="h-3 w-40 bg-white/10" />
            <Skeleton className="h-14 w-2/3 bg-white/10" />
          </div>
        </PageWrap>
      </Band>
      <PageWrap className="-mt-10">
        <Skeleton className="h-28 rounded-card" />
      </PageWrap>
    </>
  );
}
