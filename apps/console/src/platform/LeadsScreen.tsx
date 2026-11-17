import { GoLink } from '../lib/go.js';
import { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import { motion } from 'framer-motion';
import { AlarmClock, Hourglass, Trophy, UsersRound } from 'lucide-react';
import type { ApiClient, components } from '@campus-os/api-client';
import { Screen, type ScreenStatus } from '../components/index.js';
import {
  Badge,
  Button,
  Card,
  ChartCard,
  ChartCardSkeleton,
  DatePicker,
  Field,
  FilterPills,
  FunnelChart,
  Input,
  Label,
  SearchBox,
  Select,
  Sheet,
  SheetContent,
  SheetDescription,
  SheetTitle,
  Skeleton,
  StatCard,
  StatCardSkeleton,
  StatRow,
  Textarea,
  initialsOf,
  tintSolid,
  tintWash,
  type Tint,
} from '../ui/index.js';
import { useLanguage, useStrings } from '../i18n/context.js';
import { useTenant } from '../shell/tenant-context.js';
import { isOffline } from '../lms/LibraryPanel.js';
import { cn } from '../lib/cn.js';
import { OpenSchoolForm, OpenedCard } from './OpenSchoolForm.js';
import type { CreatedSchool, SchoolsSource } from './schools.source.js';
import type { Plan } from './plans.source.js';
import { intlTag } from '../i18n/strings.js';

/**
 * The sales pipeline (owner, 2026-11-02, S4-PLT-37): every school we are
 * trying to sign, by stage, with its next step and who owns it; how many get
 * from enquiry to won and how long they sit at each stage. A trial is a real
 * school, opened from the lead with the Schools page's own form.
 */
export type LeadPipeline = components['schemas']['LeadPipeline'];
export type Lead = components['schemas']['Lead'];
export type LeadDetails = components['schemas']['LeadDetails'];
export type MoveLead = components['schemas']['MoveLead'];
export type Stage = Lead['stage'];

export class LeadsError extends Error {
  constructor(
    readonly status: number,
    readonly said?: string,
  ) {
    super(said ?? `sales ${status}`);
  }
}

export interface LeadsSource {
  pipeline(): Promise<LeadPipeline>;
  create(body: LeadDetails): Promise<Lead>;
  update(id: string, body: LeadDetails): Promise<Lead>;
  move(id: string, body: MoveLead): Promise<Lead>;
}

const said = (error: unknown): string | undefined => {
  const m = (error as { message?: unknown } | undefined)?.message;
  return typeof m === 'string' ? m : Array.isArray(m) ? m.join(' ') : undefined;
};

async function call<T>(run: () => Promise<{ data?: T; error?: unknown; response: Response }>): Promise<T> {
  let result;
  try {
    result = await run();
  } catch {
    throw new LeadsError(0);
  }
  if (!result.response.ok || !result.data) throw new LeadsError(result.response.status, said(result.error));
  return result.data;
}

export function apiLeadsSource(client: ApiClient): LeadsSource {
  return {
    pipeline: () => call(() => client.GET('/v1/platform/leads')),
    create: (body) => call(() => client.POST('/v1/platform/leads', { body })),
    update: (id, body) => call(() => client.PATCH('/v1/platform/leads/{id}', { params: { path: { id } }, body })),
    move: (id, body) => call(() => client.POST('/v1/platform/leads/{id}/stage', { params: { path: { id } }, body })),
  };
}

export const STAGES = ['enquiry', 'demo_booked', 'demo_done', 'trial', 'won', 'lost'] as const satisfies readonly Stage[];
export const STAGE_TINT: Record<Stage, Tint> = {
  enquiry: 'blue',
  demo_booked: 'teal',
  demo_done: 'purple',
  trial: 'amber',
  won: 'green',
  lost: 'rose',
};
const SOURCES = ['website', 'referral', 'event', 'call', 'partner', 'other'] as const;
const LOST_REASONS = ['price', 'timing', 'competitor', 'no_response', 'not_a_fit', 'other'] as const;
const BOARDS = ['cbse', 'icse', 'state', 'ib', 'igcse', 'other'] as const;

/** The form's draft: every field a string, as the inputs hold them. */
export interface LeadDraft {
  schoolName: string;
  city: string;
  board: string;
  students: string;
  contactName: string;
  contactPhone: string;
  contactEmail: string;
  source: string;
  nextStep: string;
  nextStepOn: string;
  ownerId: string;
}

export const EMPTY_LEAD: LeadDraft = {
  schoolName: '',
  city: '',
  board: 'cbse',
  students: '',
  contactName: '',
  contactPhone: '',
  contactEmail: '',
  source: 'website',
  nextStep: '',
  nextStepOn: '',
  ownerId: '',
};

export const draftOf = (l: Lead): LeadDraft => ({
  schoolName: l.schoolName,
  city: l.city,
  board: l.board ?? 'other',
  students: l.students === null ? '' : String(l.students),
  contactName: l.contactName,
  contactPhone: l.contactPhone,
  contactEmail: l.contactEmail,
  source: l.source,
  nextStep: l.nextStep,
  nextStepOn: l.nextStepOn ?? '',
  ownerId: l.ownerId ?? '',
});

/** The draft as the API's body, or the first thing wrong with it. */
export function leadFromDraft(d: LeadDraft): { body: LeadDetails } | { problem: 'name' | 'students' | 'phone' | 'email' } {
  const name = d.schoolName.trim();
  if (name.length < 2) return { problem: 'name' };
  const students = d.students.trim() === '' ? null : Number(d.students);
  if (students !== null && (!Number.isInteger(students) || students < 0 || students > 100000)) return { problem: 'students' };
  const phone = d.contactPhone.trim();
  if (phone && !/^\+?[0-9 -]{6,20}$/.test(phone)) return { problem: 'phone' };
  const email = d.contactEmail.trim();
  if (email && !/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(email)) return { problem: 'email' };
  return {
    body: {
      schoolName: name,
      city: d.city.trim(),
      board: d.board as NonNullable<LeadDetails['board']>,
      ...(students === null ? {} : { students }),
      contactName: d.contactName.trim(),
      contactPhone: phone,
      contactEmail: email,
      source: d.source as LeadDetails['source'],
      nextStep: d.nextStep.trim(),
      nextStepOn: d.nextStepOn || null,
      ownerId: d.ownerId || null,
    },
  };
}

const percent = (x: number) => `${Math.round(x * 100)}%`;

export function SalesPipelineScreen({
  source,
  schools,
  plans,
}: {
  source: LeadsSource;
  /** Opens the trial school. Absent, a lead cannot be moved to trial from here. */
  schools?: SchoolsSource | undefined;
  plans?: (() => Promise<Plan[]>) | undefined;
}) {
  const t = useStrings();
  const s = t.sales;
  const { user } = useTenant();
  const [data, setData] = useState<LeadPipeline | null>(null);
  const [failure, setFailure] = useState<number | null>(null);
  const [view, setView] = useState<'board' | 'list'>('board');
  const [search, setSearch] = useState('');
  const [stage, setStage] = useState<'open' | 'all' | Stage>('open');
  const [owner, setOwner] = useState('all');
  const [openId, setOpenId] = useState<string | null>(null);
  const [adding, setAdding] = useState(false);
  const token = useRef(0);

  const load = useCallback(() => {
    const mine = ++token.current;
    setFailure(null);
    setData(null);
    source.pipeline().then(
      (d) => {
        if (mine === token.current) setData(d);
      },
      (error: unknown) => {
        if (mine === token.current) setFailure((error as LeadsError).status ?? 0);
      },
    );
  }, [source]);
  useEffect(() => load(), [load]);

  const put = (lead: Lead) =>
    setData((d) => {
      if (!d) return d;
      const known = d.items.some((i) => i.id === lead.id);
      return { ...d, items: known ? d.items.map((i) => (i.id === lead.id ? lead : i)) : [lead, ...d.items] };
    });

  const shown = useMemo(() => {
    const q = search.trim().toLowerCase();
    return (data?.items ?? []).filter(
      (l) =>
        (!q || l.schoolName.toLowerCase().includes(q) || l.city.toLowerCase().includes(q) || l.contactName.toLowerCase().includes(q)) &&
        (owner === 'all' || (owner === 'none' ? !l.ownerId : l.ownerId === owner)),
    );
  }, [data, search, owner]);
  const listed = shown.filter((l) => (stage === 'all' ? true : stage === 'open' ? l.stage !== 'won' && l.stage !== 'lost' : l.stage === stage));
  const opened = data?.items.find((l) => l.id === openId) ?? null;

  const status: ScreenStatus =
    failure === 403
      ? { kind: 'noPermission', module: s.module, roles: [...user.roles], onRefused: () => undefined }
      : failure !== null
        ? { kind: 'error', what: failure === 0 || isOffline() ? s.offlineRead : s.failed, wrote: 'nothing', traceId: `sales-${failure}`, onRetry: load }
        : data === null
          ? { kind: 'loading' }
          : data.items.length === 0 && !adding
            ? { kind: 'empty', what: s.empty, action: s.add, onAction: () => setAdding(true) }
            : { kind: 'ready' };

  const openLeads = data ? data.items.filter((l) => l.stage !== 'won' && l.stage !== 'lost') : [];

  return (
    <div className="flex min-w-0 flex-col gap-4" data-screen="sales">
      <header className="flex flex-wrap items-end justify-between gap-3">
        <span className="flex flex-col gap-1">
          <h1 className="cos-type-page-title m-0">{s.title}</h1>
          <p className="cos-type-body m-0 max-w-3xl text-muted-foreground">{s.lead}</p>
        </span>
        <span className="flex flex-wrap items-center gap-2">
          <span className="flex rounded-full border border-border bg-card p-1" role="group" data-part="view">
            {(['board', 'list'] as const).map((v) => (
              <button
                key={v}
                type="button"
                aria-pressed={view === v}
                data-view={v}
                className={cn('rounded-full px-4 py-1.5 text-meta font-semibold', view === v ? 'bg-primary text-primary-foreground' : 'text-muted-foreground hover:text-foreground')}
                onClick={() => setView(v)}
              >
                {s.views[v]}
              </button>
            ))}
          </span>
          {data ? (
            <Button data-part="add-lead" onClick={() => setAdding(true)}>
              {s.add}
            </Button>
          ) : null}
        </span>
      </header>

      <Screen
        status={status}
        skeleton={
          <div className="flex flex-col gap-4" aria-hidden="true" data-skeleton="sales">
            <StatRow>
              {[0, 1, 2, 3].map((i) => (
                <StatCardSkeleton key={i} />
              ))}
            </StatRow>
            <div className="grid grid-cols-1 gap-4 lg:grid-cols-2">
              <ChartCardSkeleton height={190} />
              <ChartCardSkeleton height={190} />
            </div>
            <Card pad="default">
              <Skeleton width="40%" height={36} />
            </Card>
            <div className="flex gap-3 overflow-hidden">
              {STAGES.map((k) => (
                <Card key={k} pad="default" className="flex min-w-[210px] flex-1 flex-col gap-3">
                  <Skeleton width="50%" height={20} />
                  <Skeleton height={72} />
                  <Skeleton height={72} />
                </Card>
              ))}
            </div>
          </div>
        }
      >
        {data ? (
          <motion.div className="flex flex-col gap-4" initial={{ opacity: 0, y: 4 }} animate={{ opacity: 1, y: 0 }} transition={{ duration: 0.18 }}>
            <StatRow>
              <StatCard
                label={s.kpi.open}
                value={String(openLeads.length)}
                icon={<UsersRound />}
                tint="blue"
                note={s.kpiNote.open(openLeads.reduce((n, l) => n + (l.students ?? 0), 0).toLocaleString('en-IN'))}
              />
              <StatCard
                label={s.kpi.trials}
                value={String(data.stages.find((x) => x.stage === 'trial')?.leads ?? 0)}
                icon={<Hourglass />}
                tint="amber"
                note={s.kpiNote.trials}
              />
              <StatCard
                label={s.kpi.winRate}
                value={data.winRate === null ? null : percent(data.winRate)}
                icon={<Trophy />}
                tint="green"
                note={s.kpiNote.winRate(
                  data.stages.find((x) => x.stage === 'won')?.leads ?? 0,
                  data.stages.find((x) => x.stage === 'lost')?.leads ?? 0,
                )}
              />
              <StatCard label={s.kpi.stale} value={String(data.stale)} icon={<AlarmClock />} tint="rose" note={s.kpiNote.stale} />
            </StatRow>

            <div className="grid grid-cols-1 gap-4 lg:grid-cols-2">
              <ChartCard title={s.conversion} data-part="conversion">
                <FunnelChart
                  stages={data.conversion.map((c) => ({ label: s.stages[c.stage], value: c.reached, tint: STAGE_TINT[c.stage] }))}
                  conversionLabel={s.enquiryToWon}
                />
              </ChartCard>
              <ChartCard title={s.timeInStage} data-part="time-in-stage">
                <TimeInStage data={data} />
              </ChartCard>
            </div>

            <Card pad="default" className="flex flex-col gap-3">
              <div className="flex flex-wrap items-center gap-3">
                <SearchBox value={search} onChange={setSearch} label={s.search} />
                <Select
                  className="w-52"
                  label={s.owner}
                  value={owner}
                  onChange={setOwner}
                  options={[
                    { value: 'all', label: s.everyOwner },
                    { value: 'none', label: s.unowned },
                    ...data.owners.map((o) => ({ value: o.id, label: o.name })),
                  ]}
                />
                {view === 'list' ? (
                  <FilterPills
                    label={s.stageFilter}
                    value={stage}
                    onChange={setStage}
                    attr="data-stage-filter"
                    options={[
                      { key: 'open', label: s.openOnly },
                      { key: 'all', label: s.all },
                      ...STAGES.map((k) => ({ key: k, label: s.stages[k], count: shown.filter((l) => l.stage === k).length })),
                    ]}
                  />
                ) : null}
              </div>
            </Card>

            {view === 'board' ? (
              <Board leads={shown} onOpen={setOpenId} />
            ) : (
              <LeadList leads={listed} onOpen={setOpenId} />
            )}
          </motion.div>
        ) : null}
      </Screen>

      {data ? (
        <Sheet open={adding} onOpenChange={setAdding}>
          <SheetContent className="max-w-xl" data-part="add-sheet">
            <SheetTitle>{s.addTitle}</SheetTitle>
            <SheetDescription>{s.addLead}</SheetDescription>
            <LeadForm
              initial={EMPTY_LEAD}
              owners={data.owners}
              submitLabel={s.addSave}
              onSubmit={async (body) => {
                const made = await source.create(body);
                put(made);
                setAdding(false);
                setOpenId(made.id);
              }}
            />
          </SheetContent>
        </Sheet>
      ) : null}

      {opened && data ? (
        <Sheet open onOpenChange={(o) => (o ? undefined : setOpenId(null))}>
          <SheetContent className="max-w-xl" data-part="lead-sheet">
            <LeadPanel key={opened.id} lead={opened} owners={data.owners} source={source} schools={schools} plans={plans} onChanged={put} />
          </SheetContent>
        </Sheet>
      ) : null}
    </div>
  );
}

function TimeInStage({ data }: { data: LeadPipeline }) {
  const s = useStrings().sales;
  const max = Math.max(1, ...data.timeInStage.map((x) => x.medianDays ?? 0));
  return (
    <div className="flex flex-col gap-3" data-part="stage-times">
      {data.timeInStage.map((x) => (
        <div key={x.stage} className="grid grid-cols-[120px_minmax(0,1fr)_auto] items-center gap-3" data-stage-time={x.stage}>
          <span className="text-meta font-semibold text-foreground">{s.stages[x.stage]}</span>
          <span className="h-2.5 overflow-hidden rounded-full bg-muted">
            <motion.span
              className={cn('block h-full rounded-full', tintSolid({ tint: STAGE_TINT[x.stage] }))}
              initial={{ width: 0 }}
              animate={{ width: `${((x.medianDays ?? 0) / max) * 100}%` }}
              transition={{ duration: 0.4 }}
            />
          </span>
          <span className="text-meta tabular-nums text-muted-foreground">{x.medianDays === null ? s.noMoves : s.medianDays(x.medianDays, x.samples)}</span>
        </div>
      ))}
    </div>
  );
}

function NextStep({ lead }: { lead: Lead }) {
  const s = useStrings().sales;
  const locale = useLanguage()?.locale ?? 'en';
  if (lead.stage === 'won' || lead.stage === 'lost') {
    return (
      <span className="text-meta text-muted-foreground" data-part="next">
        {lead.stage === 'lost' && lead.lostReason ? s.lostReasons[lead.lostReason] : s.closedOn(day(lead.stageSince, locale))}
      </span>
    );
  }
  return (
    <span className={cn('text-meta', lead.stale ? 'font-semibold text-destructive' : 'text-muted-foreground')} data-part="next">
      {lead.nextStep ? lead.nextStep : s.noNextStep}
      {lead.nextStepOn ? ` · ${day(lead.nextStepOn, locale)}` : ''}
    </span>
  );
}

const day = (iso: string, locale: string) =>
  new Date(iso.length === 10 ? `${iso}T00:00:00+05:30` : iso).toLocaleDateString(intlTag(locale), { day: 'numeric', month: 'short' });

function OwnerChip({ lead }: { lead: Lead }) {
  const s = useStrings().sales;
  return lead.ownerName ? (
    <span className="flex min-w-0 items-center gap-1.5 text-meta text-foreground" data-part="owner">
      <span className="flex size-6 shrink-0 items-center justify-center rounded-full bg-primary text-[10px] font-bold text-primary-foreground">{initialsOf(lead.ownerName)}</span>
      <span className="truncate">{lead.ownerName}</span>
    </span>
  ) : (
    <span className="text-meta font-semibold text-[var(--cos-tint-amber-ink)]" data-part="owner">
      {s.unowned}
    </span>
  );
}

function Board({ leads, onOpen }: { leads: Lead[]; onOpen: (id: string) => void }) {
  const s = useStrings().sales;
  return (
    <div className="flex gap-3 overflow-x-auto pb-2" data-part="board">
      {STAGES.map((stage) => {
        const here = leads.filter((l) => l.stage === stage);
        return (
          <section key={stage} className="flex min-w-[210px] flex-1 flex-col gap-2 rounded-[20px] border border-border bg-muted/40 p-3" data-column={stage}>
            <header className="flex items-center justify-between">
              <span className={cn('rounded-full px-3 py-1 text-meta font-bold', tintWash({ tint: STAGE_TINT[stage] }))}>{s.stages[stage]}</span>
              <span className="text-meta font-semibold tabular-nums text-muted-foreground">{here.length}</span>
            </header>
            {here.length === 0 ? (
              <p className="m-0 rounded-2xl border border-dashed border-border p-4 text-center text-meta text-muted-foreground">{s.noneHere}</p>
            ) : (
              here.map((lead) => (
                <button
                  key={lead.id}
                  type="button"
                  data-lead={lead.id}
                  className={cn(
                    'flex flex-col gap-1.5 rounded-2xl border bg-card p-3 text-left shadow-[0_10px_24px_-20px_rgba(15,23,42,0.6)] hover:border-primary',
                    lead.stale ? 'border-[color-mix(in_srgb,var(--cos-tint-rose-solid)_40%,transparent)]' : 'border-border',
                  )}
                  onClick={() => onOpen(lead.id)}
                >
                  <span className="truncate text-body font-bold text-foreground">{lead.schoolName}</span>
                  <span className="truncate text-meta text-muted-foreground">
                    {[lead.city, lead.board ? s.boards[lead.board] : '', lead.students !== null ? s.students(lead.students) : ''].filter(Boolean).join(' · ')}
                  </span>
                  <NextStep lead={lead} />
                  <span className="flex items-center justify-between gap-2">
                    <OwnerChip lead={lead} />
                    <span className="shrink-0 whitespace-nowrap text-meta text-muted-foreground">{s.days(lead.daysInStage)}</span>
                  </span>
                </button>
              ))
            )}
          </section>
        );
      })}
    </div>
  );
}

function LeadList({ leads, onOpen }: { leads: Lead[]; onOpen: (id: string) => void }) {
  const s = useStrings().sales;
  if (leads.length === 0) {
    return (
      <Card pad="default" className="text-center text-body text-muted-foreground" data-part="none-match">
        {s.noneMatch}
      </Card>
    );
  }
  return (
    <div className="flex flex-col gap-2" data-part="list">
      {leads.map((lead) => (
        <Card key={lead.id} pad="default" className="grid grid-cols-1 items-center gap-3 md:grid-cols-[1.4fr_0.8fr_1.4fr_1fr_auto]" data-row={lead.id}>
          <span className="flex min-w-0 flex-col">
            <span className="truncate text-body font-bold text-foreground">{lead.schoolName}</span>
            <span className="truncate text-meta text-muted-foreground">
              {[lead.city, lead.contactName].filter(Boolean).join(' · ') || s.sources[lead.source]}
            </span>
          </span>
          <span>
            <span className={cn('rounded-full px-3 py-1 text-meta font-bold', tintWash({ tint: STAGE_TINT[lead.stage] }))} data-part="stage">
              {s.stages[lead.stage]}
            </span>
          </span>
          <NextStep lead={lead} />
          <OwnerChip lead={lead} />
          <Button size="sm" variant="secondary" data-part="open" onClick={() => onOpen(lead.id)}>
            {s.open}
          </Button>
        </Card>
      ))}
    </div>
  );
}

function LeadForm({
  initial,
  owners,
  submitLabel,
  onSubmit,
}: {
  initial: LeadDraft;
  owners: LeadPipeline['owners'];
  submitLabel: string;
  onSubmit: (body: LeadDetails) => Promise<void>;
}) {
  const s = useStrings().sales;
  const locale = useLanguage()?.locale ?? 'en';
  const [draft, setDraft] = useState(initial);
  const [busy, setBusy] = useState(false);
  const [refused, setRefused] = useState<string | null>(null);
  const set = (k: keyof LeadDraft) => (e: { currentTarget: { value: string } }) => {
    const v = e.currentTarget.value;
    setDraft((d) => ({ ...d, [k]: v }));
  };

  const submit = async () => {
    const made = leadFromDraft(draft);
    if ('problem' in made) return setRefused(s.problems[made.problem]);
    if (isOffline()) return setRefused(s.offline);
    setBusy(true);
    setRefused(null);
    try {
      await onSubmit(made.body);
    } catch (error) {
      const e = error as LeadsError;
      setRefused(e.status === 0 ? s.offline : e.status === 403 ? s.mayNotChange : e.said ?? s.failedSave);
    } finally {
      setBusy(false);
    }
  };

  return (
    <div className="flex flex-col gap-4" data-form="lead">
      <div className="grid grid-cols-1 gap-3 sm:grid-cols-2">
        <Field label={s.fields.schoolName}>
          <Input value={draft.schoolName} maxLength={160} data-field="school-name" onChange={set('schoolName')} />
        </Field>
        <Field label={s.fields.city}>
          <Input value={draft.city} maxLength={80} data-field="city" onChange={set('city')} />
        </Field>
        <span className="flex flex-col gap-1.5">
          <Label>{s.fields.board}</Label>
          <Select label={s.fields.board} value={draft.board} onChange={(v) => setDraft((d) => ({ ...d, board: v }))} options={BOARDS.map((b) => ({ value: b, label: s.boards[b] }))} />
        </span>
        <Field label={s.fields.students}>
          <Input value={draft.students} inputMode="numeric" maxLength={6} data-field="students" onChange={set('students')} />
        </Field>
      </div>
      <div className="grid grid-cols-1 gap-3 rounded-2xl bg-muted/50 p-3 sm:grid-cols-3">
        <Field label={s.fields.contactName}>
          <Input value={draft.contactName} maxLength={120} data-field="contact-name" onChange={set('contactName')} />
        </Field>
        <Field label={s.fields.contactPhone}>
          <Input value={draft.contactPhone} inputMode="tel" maxLength={20} data-field="contact-phone" onChange={set('contactPhone')} />
        </Field>
        <Field label={s.fields.contactEmail}>
          <Input type="email" value={draft.contactEmail} maxLength={200} data-field="contact-email" onChange={set('contactEmail')} />
        </Field>
      </div>
      <div className="grid grid-cols-1 gap-3 sm:grid-cols-2">
        <span className="flex flex-col gap-1.5">
          <Label>{s.fields.source}</Label>
          <Select label={s.fields.source} value={draft.source} onChange={(v) => setDraft((d) => ({ ...d, source: v }))} options={SOURCES.map((k) => ({ value: k, label: s.sources[k] }))} />
        </span>
        <span className="flex flex-col gap-1.5">
          <Label>{s.owner}</Label>
          <Select
            label={s.owner}
            value={draft.ownerId || 'none'}
            onChange={(v) => setDraft((d) => ({ ...d, ownerId: v === 'none' ? '' : v }))}
            options={[{ value: 'none', label: s.unowned }, ...owners.map((o) => ({ value: o.id, label: o.name }))]}
          />
        </span>
        <Field label={s.fields.nextStep}>
          <Input value={draft.nextStep} maxLength={300} placeholder={s.nextStepHint} data-field="next-step" onChange={set('nextStep')} />
        </Field>
        <span className="flex flex-col gap-1.5">
          <Label>{s.fields.nextStepOn}</Label>
          <DatePicker label={s.fields.nextStepOn} placeholder={s.fields.nextStepOn} locale={locale} value={draft.nextStepOn} onChange={(v) => setDraft((d) => ({ ...d, nextStepOn: v }))} />
        </span>
      </div>
      {refused ? (
        <p className="m-0 text-meta text-destructive" role="alert" data-part="refused">
          {refused}
        </p>
      ) : null}
      <span className="flex justify-end">
        <Button disabled={busy} data-part="save-lead" onClick={() => void submit()}>
          {busy ? s.saving : submitLabel}
        </Button>
      </span>
    </div>
  );
}

function LeadPanel({
  lead,
  owners,
  source,
  schools,
  plans,
  onChanged,
}: {
  lead: Lead;
  owners: LeadPipeline['owners'];
  source: LeadsSource;
  schools?: SchoolsSource | undefined;
  plans?: (() => Promise<Plan[]>) | undefined;
  onChanged: (l: Lead) => void;
}) {
  const t = useStrings();
  const s = t.sales;
  const locale = useLanguage()?.locale ?? 'en';
  const [mode, setMode] = useState<'view' | 'edit' | 'trial' | 'lost'>('view');
  const [planList, setPlanList] = useState<Plan[]>([]);
  const [opened, setOpened] = useState<CreatedSchool | null>(null);
  const [lostReason, setLostReason] = useState<(typeof LOST_REASONS)[number]>('no_response');
  const [note, setNote] = useState('');
  const [busy, setBusy] = useState(false);
  const [refused, setRefused] = useState<string | null>(null);

  useEffect(() => {
    if (mode === 'trial' && plans) void plans().then(setPlanList, () => setPlanList([]));
  }, [mode, plans]);

  const move = async (body: MoveLead) => {
    if (isOffline()) return setRefused(s.offline);
    setBusy(true);
    setRefused(null);
    try {
      onChanged(await source.move(lead.id, body));
      setMode('view');
      setNote('');
    } catch (error) {
      const e = error as LeadsError;
      setRefused(e.status === 0 ? s.offline : e.status === 403 ? s.mayNotChange : e.said ?? s.failedSave);
    } finally {
      setBusy(false);
    }
  };

  const ladder = STAGES.filter((k) => k !== 'lost' && k !== lead.stage);

  return (
    <div className="flex flex-col gap-4" data-lead-panel={lead.id}>
      <header className="flex flex-col gap-1 pr-8">
        <SheetTitle>{lead.schoolName}</SheetTitle>
        <SheetDescription>
          {[lead.city, lead.board ? s.boards[lead.board] : '', lead.students !== null ? s.students(lead.students) : '', s.sources[lead.source]].filter(Boolean).join(' · ')}
        </SheetDescription>
        <span className="flex flex-wrap items-center gap-2 pt-1">
          <span className={cn('rounded-full px-3 py-1 text-meta font-bold', tintWash({ tint: STAGE_TINT[lead.stage] }))} data-part="stage">
            {s.stages[lead.stage]}
          </span>
          <span className="text-meta text-muted-foreground">{s.days(lead.daysInStage)}</span>
          {lead.stale ? <Badge tone="highRisk">{s.staleBadge}</Badge> : null}
          {lead.schoolId ? (
            <GoLink className="text-meta font-semibold text-primary" to={`/platform/schools/${lead.schoolId}`} data-part="trial-school">
              {s.trialSchool}
            </GoLink>
          ) : null}
        </span>
      </header>

      {mode === 'edit' ? (
        <LeadForm
          initial={draftOf(lead)}
          owners={owners}
          submitLabel={s.saveChanges}
          onSubmit={async (body) => {
            onChanged(await source.update(lead.id, body));
            setMode('view');
          }}
        />
      ) : (
        <Card pad="default" className="flex flex-col gap-3">
          <span className="grid grid-cols-[110px_minmax(0,1fr)] gap-x-3 gap-y-2 text-meta">
            <span className="text-muted-foreground">{s.fields.nextStep}</span>
            <NextStep lead={lead} />
            <span className="text-muted-foreground">{s.owner}</span>
            <OwnerChip lead={lead} />
            <span className="text-muted-foreground">{s.contact}</span>
            <span className="text-foreground" data-part="contact">
              {[lead.contactName, lead.contactPhone, lead.contactEmail].filter(Boolean).join(' · ') || s.noContact}
            </span>
          </span>
          <span>
            <Button size="sm" variant="secondary" data-part="edit" onClick={() => setMode('edit')}>
              {s.edit}
            </Button>
          </span>
        </Card>
      )}

      {mode === 'view' ? (
        <Card pad="default" className="flex flex-col gap-3" data-part="move">
          <span className="text-meta font-semibold text-foreground">{s.moveTo}</span>
          <span className="flex flex-wrap gap-2">
            {ladder.map((k) => (
              <button
                key={k}
                type="button"
                data-move={k}
                disabled={busy || (k === 'trial' && !lead.schoolId && !schools)}
                className={cn('rounded-full px-3 py-1.5 text-meta font-bold disabled:opacity-50', tintWash({ tint: STAGE_TINT[k] }))}
                onClick={() => (k === 'trial' && !lead.schoolId ? setMode('trial') : void move({ stage: k, ...(k === 'trial' ? { schoolId: lead.schoolId! } : {}) }))}
              >
                {s.stages[k]}
              </button>
            ))}
            {lead.stage !== 'lost' ? (
              <button type="button" data-move="lost" disabled={busy} className={cn('rounded-full px-3 py-1.5 text-meta font-bold', tintWash({ tint: 'rose' }))} onClick={() => setMode('lost')}>
                {s.markLost}
              </button>
            ) : null}
          </span>
        </Card>
      ) : null}

      {mode === 'lost' ? (
        <Card pad="default" className="flex flex-col gap-3 border-[color-mix(in_srgb,var(--cos-tint-rose-solid)_30%,transparent)]" data-part="lost-form">
          <span className="text-meta font-semibold text-foreground">{s.whyLost}</span>
          <FilterPills label={s.whyLost} value={lostReason} onChange={setLostReason} attr="data-reason" options={LOST_REASONS.map((k) => ({ key: k, label: s.lostReasons[k] }))} />
          <Textarea rows={2} maxLength={500} placeholder={s.notePlaceholder} value={note} data-field="lost-note" onChange={(e) => setNote(e.currentTarget.value)} />
          <span className="flex gap-2">
            <Button size="sm" disabled={busy} data-part="confirm-lost" onClick={() => void move({ stage: 'lost', lostReason, ...(note.trim() ? { note: note.trim() } : {}) })}>
              {s.markLost}
            </Button>
            <Button size="sm" variant="secondary" onClick={() => setMode('view')}>
              {s.cancel}
            </Button>
          </span>
        </Card>
      ) : null}

      {mode === 'trial' && schools ? (
        opened ? (
          <OpenedCard opened={opened} t={t} onDone={() => setMode('view')} />
        ) : (
          <div className="flex flex-col gap-2" data-part="trial-form">
            <p className="m-0 text-meta text-muted-foreground">{s.trialHow}</p>
            <OpenSchoolForm
              source={schools}
              plans={planList}
              t={t}
              initial={{
                name: lead.schoolName,
                city: lead.city,
                board: lead.board ?? 'cbse',
                adminName: lead.contactName,
                ...(lead.contactPhone.startsWith('+') ? { adminPhone: lead.contactPhone.replace(/[\s-]/g, '') } : {}),
                adminEmail: lead.contactEmail,
              }}
              onCancel={() => setMode('view')}
              onOpened={(school) => {
                void move({ stage: 'trial', schoolId: school.id }).then(() => {
                  setOpened(school);
                  setMode('trial');
                });
              }}
            />
          </div>
        )
      ) : null}

      {refused ? (
        <p className="m-0 text-meta text-destructive" role="alert" data-part="refused">
          {refused}
        </p>
      ) : null}

      <Card pad="default" className="flex flex-col gap-2" data-part="history">
        <span className="text-meta font-semibold text-foreground">{s.history}</span>
        <ol className="m-0 flex list-none flex-col gap-2 p-0">
          {[...lead.moves].reverse().map((m, i) => (
            <li key={`${m.at}-${i}`} className="flex items-start gap-2 text-meta">
              <span className={cn('mt-1 size-2 shrink-0 rounded-full', tintSolid({ tint: STAGE_TINT[m.to] }))} />
              <span className="flex flex-col">
                <span className="font-semibold text-foreground">{m.from ? s.moved(s.stages[m.from], s.stages[m.to]) : s.added}</span>
                <span className="text-muted-foreground">
                  {m.by} · {day(m.at, locale)}
                  {m.note ? ` · ${m.note}` : ''}
                </span>
              </span>
            </li>
          ))}
        </ol>
      </Card>
    </div>
  );
}

