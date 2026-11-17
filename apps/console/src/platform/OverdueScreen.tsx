import { useCallback, useEffect, useRef, useState } from 'react';
import { motion } from 'framer-motion';
import type { ApiClient, components } from '@campus-os/api-client';
import { Screen, type ScreenStatus } from '../components/index.js';
import { Button, Checkbox, Input, Skeleton, Textarea } from '../ui/index.js';
import { useLanguage, useStrings } from '../i18n/context.js';
import { useTenant } from '../shell/tenant-context.js';
import { isOffline } from '../lms/LibraryPanel.js';
import { GoLink } from '../lib/go.js';
import { cn } from '../lib/cn.js';
import { FormDialog, FormFrame } from './FormDialog.js';
import { intlTag } from '../i18n/strings.js';

/**
 * Overdue follow-up (owner, 2026-11-02, S4-PLT-32): who owes the platform
 * money past due, reminders by hand or on a schedule, and suspension when a
 * person decides it - never the schedule.
 */
export type DunningBoard = components['schemas']['DunningBoard'];
export type OverdueSchool = components['schemas']['OverdueSchool'];
type Policy = components['schemas']['SetDunningPolicy'];

export class OverdueError extends Error {
  constructor(
    readonly status: number,
    readonly said?: string,
  ) {
    super(said ?? `overdue ${status}`);
  }
}

export interface OverdueSource {
  board(): Promise<DunningBoard>;
  setPolicy(body: Policy): Promise<DunningBoard>;
  remind(schoolId: string, message: string): Promise<DunningBoard>;
  snooze(schoolId: string, days: number, note: string): Promise<DunningBoard>;
  suspend(schoolId: string, reason: string): Promise<DunningBoard>;
}

async function call<T>(run: () => Promise<{ data?: T; error?: unknown; response: Response }>): Promise<T> {
  let result;
  try {
    result = await run();
  } catch {
    throw new OverdueError(0);
  }
  if (!result.response.ok || !result.data) {
    const m = (result.error as { message?: unknown } | undefined)?.message;
    throw new OverdueError(result.response.status, typeof m === 'string' ? m : Array.isArray(m) ? m.join(' ') : undefined);
  }
  return result.data;
}

export function apiOverdueSource(client: ApiClient): OverdueSource {
  const path = (schoolId: string) => ({ params: { path: { schoolId } } });
  return {
    board: () => call(() => client.GET('/v1/platform/overdue')),
    setPolicy: (body) => call(() => client.PUT('/v1/platform/overdue/policy', { body })),
    remind: (schoolId, message) => call(() => client.POST('/v1/platform/overdue/{schoolId}/remind', { ...path(schoolId), body: message.trim() ? { message: message.trim() } : {} })),
    snooze: (schoolId, days, note) => call(() => client.POST('/v1/platform/overdue/{schoolId}/snooze', { ...path(schoolId), body: { days, note } })),
    suspend: (schoolId, reason) => call(() => client.POST('/v1/platform/overdue/{schoolId}/suspend', { ...path(schoolId), body: { reason } })),
  };
}

const rupees = (paise: number) => `₹${Math.round(paise / 100).toLocaleString('en-IN')}`;
const STATE_PILL: Record<OverdueSchool['state'], string> = {
  grace: 'bg-muted text-muted-foreground',
  remind_due: 'bg-[#FEF3C7] text-[#92400E]',
  reminded: 'bg-[#DBEAFE] text-[#1D4ED8]',
  propose_suspension: 'bg-[#FFE4E6] text-[#BE123C]',
  snoozed: 'bg-[#EDE9FE] text-[#6D28D9]',
  suspended: 'bg-[#1F2937] text-white',
};

export function OverdueScreen({ source }: { source: OverdueSource }) {
  const o = useStrings().overdue;
  const { user } = useTenant();
  const [data, setData] = useState<DunningBoard | null>(null);
  const [failure, setFailure] = useState<number | null>(null);
  const token = useRef(0);

  const load = useCallback(() => {
    const mine = ++token.current;
    setFailure(null);
    source.board().then(
      (d) => {
        if (mine === token.current) setData(d);
      },
      (e: unknown) => {
        if (mine === token.current) setFailure((e as OverdueError).status ?? 0);
      },
    );
  }, [source]);
  useEffect(() => load(), [load]);

  const status: ScreenStatus =
    failure === 403
      ? { kind: 'noPermission', module: o.module, roles: [...user.roles], onRefused: () => undefined }
      : failure !== null
        ? { kind: 'error', what: failure === 0 || isOffline() ? o.offline : o.failed, wrote: 'nothing', traceId: `overdue-${failure}`, onRetry: load }
        : data === null
          ? { kind: 'loading' }
          : { kind: 'ready' };

  return (
    <div className="flex min-w-0 flex-col gap-4" data-screen="overdue">
      <header className="flex flex-col gap-1">
        <h1 className="cos-type-page-title m-0">{o.title}</h1>
        <p className="cos-type-body m-0 max-w-3xl text-muted-foreground">{o.lead}</p>
      </header>
      <Screen
        status={status}
        skeleton={
          <div className="flex flex-col gap-4" aria-hidden="true" data-skeleton="overdue">
            <Skeleton style={{ width: '100%', height: 110, borderRadius: 20 }} />
            <Skeleton style={{ width: '100%', height: 180, borderRadius: 20 }} />
          </div>
        }
      >
        {data ? (
          <motion.div className="flex flex-col gap-4" initial={{ opacity: 0, y: 4 }} animate={{ opacity: 1, y: 0 }} transition={{ duration: 0.18 }}>
            <section className="grid grid-cols-1 gap-3 md:grid-cols-3" data-part="totals">
              {(
                [
                  ['owed', o.owed, rupees(data.overduePaise), 'from-[#F43F5E] to-[#BE123C]'],
                  ['remind', o.remindDue, String(data.remindDue), 'from-[#F59E0B] to-[#C2410C]'],
                  ['proposed', o.proposed, String(data.proposed), 'from-[#1F2937] to-[#4B5563]'],
                ] as const
              ).map(([part, label, value, tile]) => (
                <div key={part} className={cn('flex flex-col gap-1 rounded-[20px] bg-gradient-to-br p-5 text-white', tile)} data-total={part}>
                  <span className="text-meta font-semibold text-white/85">{label}</span>
                  <span className="text-[28px] font-extrabold leading-none tabular-nums">{value}</span>
                </div>
              ))}
            </section>

            <PolicyCard key={JSON.stringify(data.policy)} board={data} source={source} onSaved={setData} />

            {data.items.length === 0 ? (
              <p className="m-0 rounded-[20px] border border-dashed border-border p-8 text-center text-body text-muted-foreground" data-part="none-owed">
                {o.noneOwed}
              </p>
            ) : (
              <div className="flex flex-col gap-3">
                {data.items.map((s) => (
                  <SchoolRow key={s.schoolId} school={s} suspendAfter={data.policy.suspendAfterDays} source={source} onChanged={setData} />
                ))}
              </div>
            )}
          </motion.div>
        ) : null}
      </Screen>
    </div>
  );
}

function PolicyCard({ board, source, onSaved }: { board: DunningBoard; source: OverdueSource; onSaved: (b: DunningBoard) => void }) {
  const o = useStrings().overdue;
  const p = board.policy;
  const [after, setAfter] = useState(String(p.remindAfterDays));
  const [every, setEvery] = useState(String(p.remindEveryDays));
  const [suspend, setSuspend] = useState(String(p.suspendAfterDays));
  const [auto, setAuto] = useState(p.autoRemind);
  const [busy, setBusy] = useState(false);
  const [note, setNote] = useState<{ ok: boolean; text: string } | null>(null);

  const save = async () => {
    const nums = [after, every, suspend].map((v) => (/^\d+$/.test(v.trim()) ? Number(v.trim()) : NaN));
    if (nums.some(Number.isNaN)) {
      setNote({ ok: false, text: o.wholeDays });
      return;
    }
    const [a, e, s] = nums as [number, number, number];
    if (s <= a) {
      setNote({ ok: false, text: o.suspendAfterRemind });
      return;
    }
    setBusy(true);
    setNote(null);
    try {
      onSaved(await source.setPolicy({ remindAfterDays: a, remindEveryDays: e, suspendAfterDays: s, autoRemind: auto }));
    } catch (error) {
      const x = error as OverdueError;
      setNote({ ok: false, text: x.status === 0 ? o.offline : x.status === 403 ? o.mayNotChange : x.said ?? o.failedSave });
    } finally {
      setBusy(false);
    }
  };

  return (
    <section className="flex flex-col gap-3 rounded-[20px] border border-border bg-card p-5 shadow-[0_18px_40px_-30px_rgba(15,23,42,0.55)]" data-part="policy">
      <span className="flex flex-col gap-0.5">
        <h2 className="m-0 text-[18px] font-bold">{o.policyTitle}</h2>
        <p className="m-0 text-meta text-muted-foreground">{p.updatedBy ? o.policyBy(p.updatedBy) : o.policyDefault}</p>
      </span>
      <div className="grid grid-cols-1 items-end gap-3 md:grid-cols-[1fr_1fr_1fr_auto_auto]">
        {(
          [
            [o.remindAfter, after, setAfter, 'remind-after'],
            [o.remindEvery, every, setEvery, 'remind-every'],
            [o.suspendAfter, suspend, setSuspend, 'suspend-after'],
          ] as const
        ).map(([label, value, set, field]) => (
          <label key={field} className="flex flex-col gap-1 text-meta text-muted-foreground">
            {label}
            <Input inputMode="numeric" value={value} data-field={field} onChange={(e) => set(e.currentTarget.value)} />
          </label>
        ))}
        <label className="flex items-center gap-2 pb-2 text-body">
          <Checkbox checked={auto} onCheckedChange={(v) => setAuto(v === true)} data-field="auto" />
          {o.auto}
        </label>
        <Button data-part="save-policy" disabled={busy} onClick={() => void save()}>
          {busy ? o.saving : o.save}
        </Button>
      </div>
      <p className="m-0 text-meta text-muted-foreground">{o.neverSuspends}</p>
      {note ? (
        <p className={cn('m-0 text-meta', note.ok ? 'text-[#15803D]' : 'text-destructive')} role="alert" data-part="policy-refused">
          {note.text}
        </p>
      ) : null}
    </section>
  );
}

function SchoolRow({ school, suspendAfter, source, onChanged }: { school: OverdueSchool; suspendAfter: number; source: OverdueSource; onChanged: (b: DunningBoard) => void }) {
  const o = useStrings().overdue;
  const locale = useLanguage()?.locale ?? 'en';
  const [open, setOpen] = useState<'remind' | 'snooze' | 'suspend' | null>(null);
  const [text, setText] = useState('');
  const [days, setDays] = useState('7');
  const [busy, setBusy] = useState(false);
  const [refused, setRefused] = useState<string | null>(null);
  const when = (iso: string) => new Date(iso).toLocaleDateString(intlTag(locale), { day: 'numeric', month: 'short' });

  const openForm = (kind: 'remind' | 'snooze' | 'suspend') => {
    setRefused(null);
    setText('');
    setOpen(kind);
  };

  const run = async (call: () => Promise<DunningBoard>, check?: () => string | null) => {
    const problem = check?.() ?? null;
    if (problem) {
      setRefused(problem);
      return;
    }
    setBusy(true);
    setRefused(null);
    try {
      onChanged(await call());
      setOpen(null);
      setText('');
    } catch (error) {
      const e = error as OverdueError;
      setRefused(e.status === 0 ? o.offline : e.status === 403 ? o.mayNotChange : e.said ?? o.failedSave);
    } finally {
      setBusy(false);
    }
  };

  return (
    <article
      className={cn(
        'flex flex-col gap-3 rounded-[20px] border bg-card p-5 shadow-[0_18px_40px_-30px_rgba(15,23,42,0.55)]',
        school.state === 'propose_suspension' ? 'border-[#FECDD3]' : 'border-border',
      )}
      data-school={school.schoolId}
    >
      <div className="grid grid-cols-1 items-center gap-3 lg:grid-cols-[1.4fr_1fr_1fr_1.4fr]">
        <span className="flex min-w-0 flex-col">
          <GoLink to={`/platform/schools/${school.schoolId}`} className="truncate text-[16px] font-bold text-foreground hover:text-[#0A66FF]">
            {school.schoolName}
          </GoLink>
          <span className="truncate font-mono text-meta text-muted-foreground">{school.invoiceNumbers.join(', ')}</span>
        </span>
        <span className="flex flex-col" data-part="owed">
          <span className="font-bold tabular-nums text-foreground">{rupees(school.overduePaise)}</span>
          <span className="text-meta text-muted-foreground">{o.invoicesCount(school.invoices)}</span>
        </span>
        <span className="flex flex-col" data-part="late">
          <span className={cn('font-semibold', school.daysOverdue >= suspendAfter ? 'text-[#BE123C]' : 'text-foreground')}>{o.daysLate(school.daysOverdue)}</span>
          <span className="text-meta text-muted-foreground">{school.lastReminder ? o.lastReminded(when(school.lastReminder.at), school.lastReminder.automatic) : o.neverReminded}</span>
        </span>
        <span className="flex flex-col gap-1" data-part="state">
          <span className={cn('w-fit rounded-full px-2.5 py-0.5 text-meta font-bold', STATE_PILL[school.state])}>{o.states[school.state]}</span>
          {school.lastEvent && school.lastEvent.kind === 'snoozed' && school.lastEvent.snoozeUntil ? (
            <span className="text-meta text-muted-foreground">{o.snoozedUntil(when(school.lastEvent.snoozeUntil), school.lastEvent.note)}</span>
          ) : null}
        </span>
      </div>

      {school.state !== 'suspended' ? (
        <div className="flex flex-wrap gap-2 border-t border-border pt-3">
          <Button size="sm" data-part="open-remind" onClick={() => openForm('remind')}>
            {o.remind}
          </Button>
          <Button size="sm" variant="secondary" data-part="open-snooze" onClick={() => openForm('snooze')}>
            {o.snooze}
          </Button>
          {school.state === 'propose_suspension' ? (
            <Button size="sm" variant="destructive" data-part="open-suspend" onClick={() => openForm('suspend')}>
              {o.suspend}
            </Button>
          ) : null}
        </div>
      ) : null}

      {/* Each action opens over the board, never under the row (S4-PLT-65). */}
      <FormDialog open={open === 'remind'} onClose={() => setOpen(null)} name="overdue-remind" width={520}>
        <FormFrame
          form="remind"
          attrs={{ 'data-part': 'remind-form', 'data-school': school.schoolId }}
          title={o.remind}
          description={o.remindHow(school.schoolName)}
          refused={refused}
          actions={
            <>
              <Button variant="secondary" disabled={busy} onClick={() => setOpen(null)}>
                {o.cancel}
              </Button>
              <Button className="font-bold" data-part="send-remind" disabled={busy} onClick={() => void run(() => source.remind(school.schoolId, text))}>
                {busy ? o.saving : o.sendRemind}
              </Button>
            </>
          }
        >
          <Textarea rows={4} maxLength={600} placeholder={o.messagePlaceholder} value={text} data-field="message" onChange={(e) => setText(e.currentTarget.value)} />
        </FormFrame>
      </FormDialog>
      <FormDialog open={open === 'snooze'} onClose={() => setOpen(null)} name="overdue-snooze" width={520}>
        <FormFrame
          form="snooze"
          attrs={{ 'data-part': 'snooze-form', 'data-school': school.schoolId }}
          title={o.snooze}
          description={school.schoolName}
          refused={refused}
          actions={
            <>
              <Button variant="secondary" disabled={busy} onClick={() => setOpen(null)}>
                {o.cancel}
              </Button>
              <Button
                className="font-bold"
                data-part="save-snooze"
                disabled={busy}
                onClick={() =>
                  void run(
                    () => source.snooze(school.schoolId, Number(days), text.trim()),
                    () => (!/^\d+$/.test(days.trim()) || Number(days) < 1 || Number(days) > 60 ? o.snoozeDays : text.trim().length < 3 ? o.snoozeWhy : null),
                  )
                }
              >
                {busy ? o.saving : o.snooze}
              </Button>
            </>
          }
        >
          <span className="flex items-center gap-2 text-body">
            {o.snoozeFor}
            <Input className="w-20" inputMode="numeric" value={days} data-field="days" onChange={(e) => setDays(e.currentTarget.value)} />
            {o.daysWord}
          </span>
          <Textarea rows={4} maxLength={500} placeholder={o.snoozePlaceholder} value={text} data-field="note" onChange={(e) => setText(e.currentTarget.value)} />
        </FormFrame>
      </FormDialog>
      <FormDialog open={open === 'suspend'} onClose={() => setOpen(null)} name="overdue-suspend" width={520}>
        <FormFrame
          form="suspend"
          attrs={{ 'data-part': 'suspend-form', 'data-school': school.schoolId }}
          title={o.suspend}
          description={o.suspendWarn(school.schoolName)}
          refused={refused}
          actions={
            <>
              <Button variant="secondary" disabled={busy} onClick={() => setOpen(null)}>
                {o.cancel}
              </Button>
              <Button
                variant="destructive"
                className="font-bold"
                data-part="confirm-suspend"
                disabled={busy}
                onClick={() => void run(() => source.suspend(school.schoolId, text.trim()), () => (text.trim().length < 8 ? o.suspendWhy : null))}
              >
                {busy ? o.saving : o.confirmSuspend(school.schoolName)}
              </Button>
            </>
          }
        >
          <Textarea rows={4} maxLength={500} placeholder={o.suspendPlaceholder} value={text} data-field="reason" onChange={(e) => setText(e.currentTarget.value)} />
        </FormFrame>
      </FormDialog>
    </article>
  );
}
