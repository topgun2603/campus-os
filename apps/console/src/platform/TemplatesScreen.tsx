import { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import { motion } from 'framer-motion';
import { BookOpen, CalendarDays, GraduationCap, LayoutTemplate, Trash2 } from 'lucide-react';
import type { ApiClient, components } from '@campus-os/api-client';
import { Screen, type ScreenStatus } from '../components/index.js';
import {
  Badge,
  Button,
  Card,
  CardTitle,
  ChartCardSkeleton,
  Checkbox,
  DatePicker,
  Field,
  FilterPills,
  Input,
  Label,
  Select,
  StatCard,
  StatCardSkeleton,
  StatRow,
  tintWash,
} from '../ui/index.js';
import { useLanguage, useStrings } from '../i18n/context.js';
import { useTenant } from '../shell/tenant-context.js';
import { isOffline } from '../lms/LibraryPanel.js';
import { cn } from '../lib/cn.js';
import { GST_STATE_OPTIONS } from '../settings/gst.js';
import { intlTag } from '../i18n/strings.js';

/**
 * Board templates and state holiday calendars (owner, 2026-11-02, S4-PLT-38):
 * per board, the classes and the subjects each takes, a grading scale and the
 * terms; per state, its holidays. A school opened from the Schools page gets
 * its board and state; here an operator edits them and applies them to an
 * existing school after a preview. Applying only adds.
 */
export type TemplateLibrary = components['schemas']['TemplateLibrary'];
export type BoardTemplate = components['schemas']['BoardTemplate'];
export type BoardTemplateInput = components['schemas']['BoardTemplateInput'];
export type StateCalendar = components['schemas']['StateCalendar'];
export type TemplatePlan = components['schemas']['TemplatePlan'];
export type ApplyTemplate = components['schemas']['ApplyTemplate'];
type Board = BoardTemplate['board'];

export class TemplatesError extends Error {
  constructor(
    readonly status: number,
    readonly said?: string,
  ) {
    super(said ?? `templates ${status}`);
  }
}

export interface TemplatesSource {
  library(): Promise<TemplateLibrary>;
  save(board: Board, body: BoardTemplateInput): Promise<BoardTemplate>;
  holidays(stateCode: string, year: string): Promise<StateCalendar>;
  addHoliday(stateCode: string, date: string, title: string): Promise<StateCalendar>;
  removeHoliday(stateCode: string, id: string): Promise<StateCalendar>;
  preview(schoolId: string, body: ApplyTemplate): Promise<TemplatePlan>;
  apply(schoolId: string, body: ApplyTemplate): Promise<TemplatePlan>;
  schools(): Promise<{ id: string; name: string }[]>;
  school(id: string): Promise<{ board: Board | null; stateCode: string | null }>;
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
    throw new TemplatesError(0);
  }
  if (!result.response.ok || !result.data) throw new TemplatesError(result.response.status, said(result.error));
  return result.data;
}

export function apiTemplatesSource(client: ApiClient): TemplatesSource {
  return {
    library: () => call(() => client.GET('/v1/platform/templates')),
    save: (board, body) => call(() => client.PUT('/v1/platform/templates/boards/{board}', { params: { path: { board } }, body })),
    holidays: (stateCode, year) => call(() => client.GET('/v1/platform/templates/states/{stateCode}', { params: { path: { stateCode }, query: { year } } })),
    addHoliday: (stateCode, date, title) =>
      call(() => client.POST('/v1/platform/templates/states/{stateCode}/holidays', { params: { path: { stateCode } }, body: { date, title } })),
    removeHoliday: (stateCode, id) => call(() => client.DELETE('/v1/platform/templates/states/{stateCode}/holidays/{id}', { params: { path: { stateCode, id } } })),
    preview: (schoolId, body) => call(() => client.POST('/v1/platform/templates/schools/{schoolId}/preview', { params: { path: { schoolId } }, body })),
    apply: (schoolId, body) => call(() => client.POST('/v1/platform/templates/schools/{schoolId}/apply', { params: { path: { schoolId } }, body })),
    schools: async () => (await call(() => client.GET('/v1/platform/schools/states'))).filter((s) => s.status === 'active').map((s) => ({ id: s.id, name: s.name })),
    school: async (id) => {
      const p = await call(() => client.GET('/v1/platform/schools/{id}/profile', { params: { path: { id } } }));
      return { board: p.board, stateCode: p.stateCode };
    },
  };
}

const BOARDS = ['cbse', 'icse', 'state', 'ib', 'igcse', 'other'] as const satisfies readonly Board[];

/** A template as the editor holds it: the API's shape, less the bookkeeping. */
export const inputOf = (b: BoardTemplate): BoardTemplateInput => ({
  subjects: b.subjects.map((s) => ({ ...s })),
  classes: b.classes.map((c) => ({ ...c, subjects: [...c.subjects] })),
  grading: {
    name: b.grading.name,
    bands: b.grading.bands.map(({ remark, ...x }) => ({ ...x, ...(remark ? { remark } : {}) })),
  },
  terms: [...b.terms],
});

/** Toggle whether a class takes a subject. */
export function toggle(t: BoardTemplateInput, className: string, code: string): BoardTemplateInput {
  return {
    ...t,
    classes: t.classes.map((c) =>
      c.name !== className ? c : { ...c, subjects: c.subjects.includes(code) ? c.subjects.filter((x) => x !== code) : [...c.subjects, code] },
    ),
  };
}

export function TemplatesScreen({ source }: { source: TemplatesSource }) {
  const t = useStrings();
  const s = t.templates;
  const { user } = useTenant();
  const [data, setData] = useState<TemplateLibrary | null>(null);
  const [failure, setFailure] = useState<number | null>(null);
  const [board, setBoard] = useState<Board>('cbse');
  const token = useRef(0);

  const load = useCallback(() => {
    const mine = ++token.current;
    setFailure(null);
    setData(null);
    source.library().then(
      (d) => {
        if (mine === token.current) setData(d);
      },
      (error: unknown) => {
        if (mine === token.current) setFailure((error as TemplatesError).status ?? 0);
      },
    );
  }, [source]);
  useEffect(() => load(), [load]);

  const current = data?.boards.find((b) => b.board === board) ?? null;
  const status: ScreenStatus =
    failure === 403
      ? { kind: 'noPermission', module: s.module, roles: [...user.roles], onRefused: () => undefined }
      : failure !== null
        ? { kind: 'error', what: failure === 0 || isOffline() ? s.offlineRead : s.failed, wrote: 'nothing', traceId: `templates-${failure}`, onRetry: load }
        : data === null
          ? { kind: 'loading' }
          : data.boards.length === 0
            ? { kind: 'empty', what: s.empty, action: s.reload, onAction: load }
            : { kind: 'ready' };

  return (
    <div className="flex min-w-0 flex-col gap-4" data-screen="templates">
      <header className="flex flex-col gap-1">
        <h1 className="cos-type-page-title m-0">{s.title}</h1>
        <p className="cos-type-body m-0 max-w-3xl text-muted-foreground">{s.lead}</p>
      </header>
      <Screen
        status={status}
        skeleton={
          <div className="flex flex-col gap-4" aria-hidden="true" data-skeleton="templates">
            <StatRow>
              {[0, 1, 2, 3].map((i) => (
                <StatCardSkeleton key={i} />
              ))}
            </StatRow>
            <ChartCardSkeleton height={320} />
            <div className="grid grid-cols-1 gap-4 xl:grid-cols-2">
              <ChartCardSkeleton height={220} />
              <ChartCardSkeleton height={220} />
            </div>
          </div>
        }
      >
        {data && current ? (
          <motion.div className="flex flex-col gap-4" initial={{ opacity: 0, y: 4 }} animate={{ opacity: 1, y: 0 }} transition={{ duration: 0.18 }}>
            <StatRow>
              <StatCard label={s.kpi.boards} value={String(data.boards.length)} icon={<LayoutTemplate />} tint="blue" note={s.kpiNote.edited(data.boards.filter((b) => b.edited).length)} />
              <StatCard label={s.kpi.classes} value={String(current.classes.length)} icon={<GraduationCap />} tint="purple" note={s.boards[board]} />
              <StatCard label={s.kpi.subjects} value={String(current.subjects.length)} icon={<BookOpen />} tint="teal" note={s.boards[board]} />
              <StatCard
                label={s.kpi.states}
                value={String(data.states.filter((x) => x.holidays > 0).length)}
                icon={<CalendarDays />}
                tint="amber"
                note={s.kpiNote.states(data.academicYear)}
              />
            </StatRow>

            <Card pad="default" className="flex flex-wrap items-center justify-between gap-3">
              <FilterPills label={s.board} value={board} onChange={setBoard} attr="data-board" options={BOARDS.map((b) => ({ key: b, label: s.boards[b] }))} />
              <span className="text-meta text-muted-foreground" data-part="edited">
                {current.edited && current.updatedBy ? s.editedBy(current.updatedBy) : s.builtIn}
              </span>
            </Card>

            <BoardEditor key={board} template={current} source={source} onSaved={(b) => setData((d) => (d ? { ...d, boards: d.boards.map((x) => (x.board === b.board ? b : x)) } : d))} />

            <div className="grid grid-cols-1 gap-4 xl:grid-cols-2">
              <HolidaysCard source={source} year={data.academicYear} states={data.states} />
              <ApplyCard source={source} year={data.academicYear} />
            </div>
          </motion.div>
        ) : null}
      </Screen>
    </div>
  );
}

function BoardEditor({ template, source, onSaved }: { template: BoardTemplate; source: TemplatesSource; onSaved: (b: BoardTemplate) => void }) {
  const s = useStrings().templates;
  const [base, setBase] = useState(template);
  const [draft, setDraft] = useState<BoardTemplateInput>(() => inputOf(template));
  const [code, setCode] = useState('');
  const [name, setName] = useState('');
  const [klass, setKlass] = useState('');
  const [term, setTerm] = useState('');
  const [busy, setBusy] = useState(false);
  const [note, setNote] = useState<{ ok: boolean; text: string } | null>(null);
  const dirty = JSON.stringify(draft) !== JSON.stringify(inputOf(base));

  const save = async () => {
    if (isOffline()) return setNote({ ok: false, text: s.offline });
    setBusy(true);
    setNote(null);
    try {
      const saved = await source.save(template.board, draft);
      setBase(saved);
      setDraft(inputOf(saved));
      onSaved(saved);
      setNote({ ok: true, text: s.saved });
    } catch (error) {
      const e = error as TemplatesError;
      setNote({ ok: false, text: e.status === 0 ? s.offline : e.status === 403 ? s.mayNotChange : e.said ?? s.failedSave });
    } finally {
      setBusy(false);
    }
  };

  const addSubject = () => {
    const c = code.trim().toUpperCase();
    if (!c || !name.trim() || draft.subjects.some((x) => x.code === c)) return;
    setDraft((d) => ({ ...d, subjects: [...d.subjects, { code: c, name: name.trim() }] }));
    setCode('');
    setName('');
  };
  const addClass = () => {
    const n = klass.trim();
    if (!n || draft.classes.some((c) => c.name === n)) return;
    const ordinal = Math.max(0, ...draft.classes.map((c) => c.ordinal)) + 1;
    setDraft((d) => ({ ...d, classes: [...d.classes, { name: n, ordinal, subjects: [] }] }));
    setKlass('');
  };

  return (
    <div className="flex flex-col gap-4" data-part="editor">
      <Card pad="default" className="flex flex-col gap-3" data-part="matrix">
        <header className="flex flex-wrap items-center justify-between gap-2">
          <CardTitle>{s.matrix}</CardTitle>
          <span className="text-meta text-muted-foreground">{s.matrixHint}</span>
        </header>
        <div className="overflow-x-auto rounded-2xl border border-border">
          <table className="w-full border-collapse text-meta">
            <thead>
              <tr className="bg-muted/50">
                <th className="sticky left-0 z-10 bg-muted px-3 py-2 text-left font-semibold">{s.classCol}</th>
                {draft.subjects.map((x) => (
                  <th key={x.code} className="px-2 py-2 text-center font-semibold" title={x.name} data-subject={x.code}>
                    <span className="flex flex-col items-center gap-1">
                      <span className={cn('rounded-full px-2 py-0.5 font-bold', tintWash({ tint: 'teal' }))}>{x.code}</span>
                      <button
                        type="button"
                        aria-label={s.removeSubject(x.code)}
                        className="text-muted-foreground hover:text-destructive"
                        onClick={() => setDraft((d) => ({ ...d, subjects: d.subjects.filter((y) => y.code !== x.code), classes: d.classes.map((c) => ({ ...c, subjects: c.subjects.filter((y) => y !== x.code) })) }))}
                      >
                        <Trash2 className="size-3.5" />
                      </button>
                    </span>
                  </th>
                ))}
              </tr>
            </thead>
            <tbody>
              {draft.classes.map((c) => (
                <tr key={c.name} className="border-t border-border" data-class={c.name}>
                  <th className="sticky left-0 z-10 bg-card px-3 py-2 text-left font-semibold whitespace-nowrap">
                    <span className="flex items-center gap-2">
                      {c.name}
                      <button type="button" aria-label={s.removeClass(c.name)} className="text-muted-foreground hover:text-destructive" onClick={() => setDraft((d) => ({ ...d, classes: d.classes.filter((y) => y.name !== c.name) }))}>
                        <Trash2 className="size-3.5" />
                      </button>
                    </span>
                  </th>
                  {draft.subjects.map((x) => (
                    <td key={x.code} className="px-2 py-1.5 text-center">
                      <Checkbox
                        aria-label={`${c.name} ${x.code}`}
                        data-cell={`${c.name}|${x.code}`}
                        checked={c.subjects.includes(x.code)}
                        onCheckedChange={() => setDraft((d) => toggle(d, c.name, x.code))}
                      />
                    </td>
                  ))}
                </tr>
              ))}
            </tbody>
          </table>
        </div>
        <div className="flex flex-wrap items-end gap-2">
          <Field label={s.newCode}>
            <Input className="w-28" value={code} maxLength={12} data-field="new-code" onChange={(e) => setCode(e.currentTarget.value)} />
          </Field>
          <Field label={s.newSubject}>
            <Input className="w-48" value={name} maxLength={80} data-field="new-subject" onChange={(e) => setName(e.currentTarget.value)} />
          </Field>
          <Button variant="secondary" data-part="add-subject" onClick={addSubject}>
            {s.addSubject}
          </Button>
          <span className="w-4" />
          <Field label={s.newClass}>
            <Input className="w-40" value={klass} maxLength={40} data-field="new-class" onChange={(e) => setKlass(e.currentTarget.value)} />
          </Field>
          <Button variant="secondary" data-part="add-class" onClick={addClass}>
            {s.addClass}
          </Button>
        </div>
      </Card>

      <div className="grid grid-cols-1 gap-4 xl:grid-cols-[1.6fr_1fr]">
        <Card pad="default" className="flex flex-col gap-3" data-part="grading">
          <header className="flex items-center justify-between gap-2">
            <CardTitle>{s.grading}</CardTitle>
            <Input className="w-64" value={draft.grading.name} aria-label={s.gradingName} onChange={(e) => {
              const v = e.currentTarget.value;
              setDraft((d) => ({ ...d, grading: { ...d.grading, name: v } }));
            }} />
          </header>
          <div className="grid grid-cols-[64px_minmax(0,110px)_minmax(0,110px)_minmax(0,110px)_auto] items-center gap-2 text-meta">
            <span className="font-semibold text-muted-foreground">{s.band}</span>
            <span className="font-semibold text-muted-foreground">{s.from}</span>
            <span className="font-semibold text-muted-foreground">{s.to}</span>
            <span className="font-semibold text-muted-foreground">{s.point}</span>
            <span className="font-semibold text-muted-foreground">{s.passes}</span>
            {draft.grading.bands.map((b, i) => {
              const set = (k: 'minPct' | 'maxPct' | 'gradePoint', v: string) =>
                setDraft((d) => ({
                  ...d,
                  grading: { ...d.grading, bands: d.grading.bands.map((x, j) => (j === i ? { ...x, [k]: v === '' && k === 'gradePoint' ? null : Number(v) } : x)) },
                }));
              return (
                <div key={i} className="contents" data-band={b.label}>
                  <span className={cn('w-fit rounded-full px-2.5 py-0.5 font-bold', tintWash({ tint: b.passes ? 'green' : 'rose' }))}>{b.label}</span>
                  <Input inputMode="decimal" value={String(b.minPct)} aria-label={`${b.label} ${s.from}`} onChange={(e) => set('minPct', e.currentTarget.value)} />
                  <Input inputMode="decimal" value={String(b.maxPct)} aria-label={`${b.label} ${s.to}`} onChange={(e) => set('maxPct', e.currentTarget.value)} />
                  <Input inputMode="decimal" value={b.gradePoint === null || b.gradePoint === undefined ? '' : String(b.gradePoint)} aria-label={`${b.label} ${s.point}`} onChange={(e) => set('gradePoint', e.currentTarget.value)} />
                  <Checkbox
                    aria-label={`${b.label} ${s.passes}`}
                    checked={b.passes}
                    onCheckedChange={(v) => setDraft((d) => ({ ...d, grading: { ...d.grading, bands: d.grading.bands.map((x, j) => (j === i ? { ...x, passes: v === true } : x)) } }))}
                  />
                </div>
              );
            })}
          </div>
        </Card>

        <Card pad="default" className="flex flex-col gap-3" data-part="terms">
          <CardTitle>{s.terms}</CardTitle>
          <p className="m-0 text-meta text-muted-foreground">{s.termsNote}</p>
          <span className="flex flex-wrap gap-2">
            {draft.terms.map((x) => (
              <span key={x} className={cn('flex items-center gap-1.5 rounded-full px-3 py-1 text-meta font-semibold', tintWash({ tint: 'purple' }))} data-term={x}>
                {x}
                <button type="button" aria-label={s.removeTerm(x)} onClick={() => setDraft((d) => ({ ...d, terms: d.terms.filter((y) => y !== x) }))}>
                  ×
                </button>
              </span>
            ))}
          </span>
          <span className="flex gap-2">
            <Input value={term} maxLength={40} placeholder={s.newTerm} data-field="new-term" onChange={(e) => setTerm(e.currentTarget.value)} />
            <Button
              variant="secondary"
              onClick={() => {
                if (term.trim() && !draft.terms.includes(term.trim())) setDraft((d) => ({ ...d, terms: [...d.terms, term.trim()] }));
                setTerm('');
              }}
            >
              {s.addTerm}
            </Button>
          </span>
        </Card>
      </div>

      <Card pad="default" className="flex flex-wrap items-center justify-between gap-3" data-part="save-bar">
        <span className={cn('text-meta', note ? (note.ok ? 'font-semibold text-success' : 'font-semibold text-destructive') : 'text-muted-foreground')} role={note && !note.ok ? 'alert' : undefined} data-part="save-note">
          {note?.text ?? (dirty ? s.unsaved : s.noChanges)}
        </span>
        <span className="flex gap-2">
          <Button variant="secondary" disabled={!dirty || busy} onClick={() => setDraft(inputOf(base))}>
            {s.undo}
          </Button>
          <Button disabled={!dirty || busy} data-part="save" onClick={() => void save()}>
            {busy ? s.saving : s.save}
          </Button>
        </span>
      </Card>
    </div>
  );
}

function HolidaysCard({ source, year, states }: { source: TemplatesSource; year: string; states: TemplateLibrary['states'] }) {
  const s = useStrings().templates;
  const locale = useLanguage()?.locale ?? 'en';
  const [state, setState] = useState('33');
  const [cal, setCal] = useState<StateCalendar | null>(null);
  const [failed, setFailed] = useState(false);
  const [date, setDate] = useState('');
  const [title, setTitle] = useState('');
  const [refused, setRefused] = useState<string | null>(null);

  useEffect(() => {
    let live = true;
    setCal(null);
    setFailed(false);
    source.holidays(state, year).then(
      (c) => live && setCal(c),
      () => live && setFailed(true),
    );
    return () => {
      live = false;
    };
  }, [source, state, year]);

  const run = async (go: () => Promise<StateCalendar>) => {
    if (isOffline()) return setRefused(s.offline);
    setRefused(null);
    try {
      setCal(await go());
      setDate('');
      setTitle('');
    } catch (error) {
      const e = error as TemplatesError;
      setRefused(e.status === 0 ? s.offline : e.status === 403 ? s.mayNotChange : e.said ?? s.failedSave);
    }
  };
  const day = (iso: string) => new Date(`${iso}T00:00:00+05:30`).toLocaleDateString(intlTag(locale), { day: 'numeric', month: 'short', year: 'numeric' });
  const options = (states.length ? states : GST_STATE_OPTIONS.map((o) => ({ code: o.code, name: o.name, holidays: 0 }))).map((o) => ({
    value: o.code,
    label: o.holidays ? `${o.name} (${o.holidays})` : o.name,
  }));

  return (
    <Card pad="default" className="flex flex-col gap-3" data-part="holidays">
      <header className="flex flex-wrap items-center justify-between gap-2">
        <CardTitle>{s.holidays(year)}</CardTitle>
        <Select className="w-60" label={s.state} value={state} onChange={setState} options={options} />
      </header>
      {failed ? (
        <p className="m-0 text-meta text-destructive" role="alert">{s.holidaysFailed}</p>
      ) : !cal ? (
        <div className="flex flex-col gap-2" aria-hidden="true">
          {[0, 1, 2].map((i) => (
            <span key={i} className="h-10 rounded-xl bg-muted" />
          ))}
        </div>
      ) : (
        <ul className="m-0 flex list-none flex-col gap-2 p-0" data-part="holiday-list">
          {cal.holidays.map((h) => (
            <li key={`${h.date}-${h.title}`} className={cn('flex items-center justify-between gap-2 rounded-xl px-3 py-2', tintWash({ tint: h.national ? 'blue' : 'amber' }))} data-holiday={h.date}>
              <span className="flex flex-col">
                <span className="text-body font-semibold">{h.title}</span>
                <span className="text-meta opacity-80">{day(h.date)}</span>
              </span>
              {h.national ? (
                <Badge tone="selected">{s.national}</Badge>
              ) : (
                <button type="button" aria-label={s.removeHoliday(h.title)} className="rounded-full p-1 hover:bg-card" data-part="remove-holiday" onClick={() => void run(() => source.removeHoliday(state, h.id!))}>
                  <Trash2 className="size-4" />
                </button>
              )}
            </li>
          ))}
        </ul>
      )}
      <div className="flex flex-wrap items-end gap-2">
        <span className="flex flex-col gap-1.5">
          <Label>{s.date}</Label>
          <DatePicker className="w-44" label={s.date} placeholder={s.date} locale={locale} value={date} onChange={setDate} />
        </span>
        <Field label={s.holidayTitle}>
          <Input className="w-48" value={title} maxLength={120} placeholder="Pongal" data-field="holiday-title" onChange={(e) => setTitle(e.currentTarget.value)} />
        </Field>
        <Button variant="secondary" data-part="add-holiday" disabled={!date || title.trim().length < 2} onClick={() => void run(() => source.addHoliday(state, date, title.trim()))}>
          {s.addHoliday}
        </Button>
      </div>
      {refused ? (
        <p className="m-0 text-meta text-destructive" role="alert" data-part="holiday-refused">
          {refused}
        </p>
      ) : null}
    </Card>
  );
}

function ApplyCard({ source, year }: { source: TemplatesSource; year: string }) {
  const s = useStrings().templates;
  const [schools, setSchools] = useState<{ id: string; name: string }[] | null>(null);
  const [schoolId, setSchoolId] = useState('');
  const [board, setBoard] = useState<Board>('cbse');
  const [state, setState] = useState('none');
  const [plan, setPlan] = useState<TemplatePlan | null>(null);
  const [busy, setBusy] = useState(false);
  const [refused, setRefused] = useState<string | null>(null);

  useEffect(() => {
    source.schools().then(setSchools, () => setSchools([]));
  }, [source]);
  useEffect(() => {
    setPlan(null);
    if (!schoolId) return;
    source.school(schoolId).then(
      (p) => {
        if (p.board) setBoard(p.board);
        setState(p.stateCode ?? 'none');
      },
      () => undefined,
    );
  }, [source, schoolId]);

  const body = useMemo<ApplyTemplate>(() => ({ board, academicYear: year, ...(state !== 'none' ? { stateCode: state } : {}) }), [board, state, year]);
  const run = async (go: () => Promise<TemplatePlan>) => {
    if (isOffline()) return setRefused(s.offline);
    setBusy(true);
    setRefused(null);
    try {
      setPlan(await go());
    } catch (error) {
      const e = error as TemplatesError;
      setRefused(e.status === 0 ? s.offline : e.status === 403 ? s.mayNotApply : e.said ?? s.failedSave);
    } finally {
      setBusy(false);
    }
  };

  return (
    <Card pad="default" className="flex flex-col gap-3" data-part="apply">
      <CardTitle>{s.applyTitle}</CardTitle>
      <p className="m-0 text-meta text-muted-foreground">{s.applyLead}</p>
      <div className="grid grid-cols-1 gap-3 sm:grid-cols-3">
        <span className="flex flex-col gap-1.5">
          <Label>{s.school}</Label>
          <Select label={s.school} value={schoolId} placeholder={s.pickSchool} onChange={setSchoolId} emptyLabel={s.noSchools} options={(schools ?? []).map((x) => ({ value: x.id, label: x.name }))} />
        </span>
        <span className="flex flex-col gap-1.5">
          <Label>{s.board}</Label>
          <Select label={s.board} value={board} onChange={(v) => { setBoard(v as Board); setPlan(null); }} options={BOARDS.map((b) => ({ value: b, label: s.boards[b] }))} />
        </span>
        <span className="flex flex-col gap-1.5">
          <Label>{s.state}</Label>
          <Select label={s.state} value={state} onChange={(v) => { setState(v); setPlan(null); }} options={[{ value: 'none', label: s.nationalOnly }, ...GST_STATE_OPTIONS.map((o) => ({ value: o.code, label: o.name }))]} />
        </span>
      </div>
      <span className="flex gap-2">
        <Button variant="secondary" disabled={!schoolId || busy} data-part="preview" onClick={() => void run(() => source.preview(schoolId, body))}>
          {s.preview}
        </Button>
        <Button disabled={!plan || plan.applied || busy} data-part="apply-now" onClick={() => void run(() => source.apply(schoolId, body))}>
          {busy ? s.saving : s.apply}
        </Button>
      </span>
      {refused ? (
        <p className="m-0 text-meta text-destructive" role="alert" data-part="apply-refused">
          {refused}
        </p>
      ) : null}
      {plan ? <PlanView plan={plan} /> : null}
    </Card>
  );
}

function PlanView({ plan }: { plan: TemplatePlan }) {
  const s = useStrings().templates;
  const nothing = !plan.classes.add.length && !plan.subjects.add.length && !plan.links && plan.grading === 'kept' && !plan.holidaysToAdd.length;
  const chip = (text: string, tint: 'green' | 'blue', key: string) => (
    <span key={key} className={cn('rounded-full px-2.5 py-0.5 text-meta font-semibold', tintWash({ tint }))}>
      {text}
    </span>
  );
  return (
    <div className={cn('flex flex-col gap-3 rounded-2xl p-4', plan.applied ? 'bg-[var(--cos-tint-green-bg)]' : 'bg-muted/50')} data-part="plan">
      <span className="text-body font-bold text-foreground" data-part="plan-head">
        {plan.applied ? s.appliedHead : nothing ? s.nothingToAdd : s.previewHead(plan.campuses)}
      </span>
      {[
        ['classes', s.classesLine, plan.classes] as const,
        ['subjects', s.subjectsLine, plan.subjects] as const,
      ].map(([key, label, change]) => (
        <span key={key} className="flex flex-col gap-1" data-plan={key}>
          <span className="text-meta font-semibold text-muted-foreground">{label(change.add.length, change.kept.length)}</span>
          <span className="flex flex-wrap gap-1">{change.add.map((x) => chip(x, 'green', x))}</span>
        </span>
      ))}
      <span className="text-meta text-foreground" data-plan="links">{s.linksLine(plan.links)}</span>
      <span className="text-meta text-foreground" data-plan="grading">{plan.grading === 'add' ? s.gradingAdd(plan.gradingName) : s.gradingKept}</span>
      <span className="flex flex-col gap-1" data-plan="holidays">
        <span className="text-meta font-semibold text-muted-foreground">{s.holidaysLine(plan.holidaysToAdd.length, plan.holidaysKept.length)}</span>
        <span className="flex flex-wrap gap-1">{plan.holidaysToAdd.map((h) => chip(h.title, 'blue', h.date))}</span>
      </span>
      {plan.termsNotApplied.length ? (
        <span className="text-meta text-muted-foreground" data-plan="terms">
          {s.termsNotApplied(plan.termsNotApplied.join(', '))}
        </span>
      ) : null}
    </div>
  );
}
