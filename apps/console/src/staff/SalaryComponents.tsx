import { useCallback, useEffect, useRef, useState } from 'react';
import { ArrowDown, ArrowUp, MoreHorizontal, Pencil, Plus, RotateCcw, Sparkles, Trash2, Archive } from 'lucide-react';
import { Screen, SkeletonTable } from '../components/index.js';
import type { ScreenStatus } from '../components/index.js';
import {
  Badge,
  Button,
  Card,
  Checkbox,
  ConfirmDelete,
  DropdownMenu,
  DropdownMenuContent,
  DropdownMenuItem,
  DropdownMenuSeparator,
  DropdownMenuTrigger,
  Field,
  Input,
  Select,
} from '../ui/index.js';
import { FormDialog } from '../ui/form-dialog.js';
import type { Strings } from '../i18n/strings.js';
import { useStrings } from '../i18n/context.js';
import { useTenant } from '../shell/tenant-context.js';
import { StaffError } from './staff.source.js';
import type { SalaryComponentView, StaffSource } from './staff.source.js';

/*
 * The salary structure (S4-API-95): what a payslip line may be.
 *
 * Until this tab a school had no way to make one, and the payroll run said
 * "nobody can be paid yet" with nowhere to go. Earnings and deductions are
 * drawn apart and in the order a payslip reads; every write answers with the
 * whole list, so the screen shows what the server holds rather than a guess.
 *
 * What the server refuses, the screen does not offer: kind and statutory are
 * fixed once a component is on a payslip or a salary (a paid run was added up
 * by them), and only an unused component can be deleted - a used one is
 * retired, and keeps its history.
 */

type Kind = 'earning' | 'deduction';

/** The API's usual set (USUAL_COMPONENTS), by key. */
const USUAL_KEYS = ['basic', 'hra', 'da', 'conveyance', 'special', 'pf', 'esi', 'pt', 'tds'] as const;

/** Whether "Start with the usual set" would add anything. */
export function lacksUsual(list: readonly SalaryComponentView[]): boolean {
  return USUAL_KEYS.some((key) => !list.some((c) => c.key === key));
}

/** The two groups in payslip order, earnings first. */
export function groupComponents(list: readonly SalaryComponentView[]): Record<Kind, SalaryComponentView[]> {
  const byOrder = [...list].sort((a, b) => a.ordinal - b.ordinal || a.name.localeCompare(b.name));
  return {
    earning: byOrder.filter((c) => c.kind === 'earning'),
    deduction: byOrder.filter((c) => c.kind === 'deduction'),
  };
}

/**
 * The whole order after moving one component a step within its group.
 *
 * The API takes every id once, so the move is made on the full list: the
 * group's order changes, the other group's stays, and earnings stay first.
 * Null when it is already at that end.
 */
export function movedOrder(list: readonly SalaryComponentView[], id: string, step: -1 | 1): string[] | null {
  const groups = groupComponents(list);
  const one = list.find((c) => c.id === id);
  if (!one) return null;
  const group = [...groups[one.kind]];
  const at = group.findIndex((c) => c.id === id);
  const to = at + step;
  if (to < 0 || to >= group.length) return null;
  [group[at], group[to]] = [group[to]!, group[at]!];
  const earnings = one.kind === 'earning' ? group : groups.earning;
  const deductions = one.kind === 'deduction' ? group : groups.deduction;
  return [...earnings, ...deductions].map((c) => c.id);
}

/** The five states. 403 is "ask for Admin on payroll", not a failure. */
export function componentsStatus({
  t,
  list,
  failure,
  roles,
  onRetry,
  onUsual,
}: {
  t: Strings;
  list: SalaryComponentView[] | null;
  failure: number | null;
  roles: readonly string[];
  onRetry: () => void;
  onUsual: () => void;
}): ScreenStatus {
  if (failure === 403) {
    return { kind: 'noPermission', module: t.hr.tabComponents.toLowerCase(), roles: [...roles], onRefused: () => undefined };
  }
  if (failure !== null) {
    return { kind: 'error', what: t.hr.sc.failed, wrote: 'nothing', traceId: `web_${Date.now().toString(36)}`, onRetry };
  }
  if (!list) return { kind: 'loading' };
  if (list.length === 0) return { kind: 'empty', what: t.hr.sc.none, action: t.hr.sc.usual, onAction: onUsual };
  return { kind: 'ready' };
}

type Editing = { mode: 'add' } | { mode: 'edit'; component: SalaryComponentView };

export function SalaryComponents({ source, addSignal }: { source: StaffSource; addSignal: number }) {
  const t = useStrings();
  const { user } = useTenant();
  const [list, setList] = useState<SalaryComponentView[] | null>(null);
  const [failure, setFailure] = useState<number | null>(null);
  const [editing, setEditing] = useState<Editing | null>(null);
  const [deleting, setDeleting] = useState<SalaryComponentView | null>(null);
  const [busy, setBusy] = useState(false);
  /** A refusal from a write that was not in a dialog: retire, restore, move, the usual set. */
  const [notice, setNotice] = useState<string | null>(null);
  const token = useRef(0);

  const load = useCallback(() => {
    const mine = ++token.current;
    setFailure(null);
    source
      .manageComponents()
      .then((rows) => {
        if (mine === token.current) setList(rows);
      })
      .catch((error: unknown) => {
        if (mine !== token.current) return;
        setList(null);
        setFailure(error instanceof StaffError ? error.status : 0);
      });
  }, [source]);

  useEffect(load, [load]);
  useEffect(() => {
    if (addSignal > 0) setEditing({ mode: 'add' });
  }, [addSignal]);

  /** A write that answers with the list. The refusal is the server's sentence. */
  const write = (job: () => Promise<SalaryComponentView[]>) => {
    setBusy(true);
    setNotice(null);
    job()
      .then((rows) => setList(rows))
      .catch((error: unknown) => setNotice(error instanceof StaffError && error.message ? error.message : t.hr.sc.writeFailed))
      .finally(() => setBusy(false));
  };

  const status = componentsStatus({
    t,
    list,
    failure,
    roles: user.roles,
    onRetry: load,
    onUsual: () => write(() => source.addUsualComponents()),
  });
  const groups = groupComponents(list ?? []);

  return (
    <Card role="region" className="flex flex-col gap-[var(--cos-space-base)]" aria-label={t.hr.tabComponents} data-part="salary-components">
      <p className="cos-type-body m-0 text-muted-foreground">{t.hr.sc.lead}</p>
      {notice ? (
        <p className="cos-type-body m-0 text-destructive" role="alert" data-part="notice">
          {notice}
        </p>
      ) : null}
      <Screen status={status} skeleton={<SkeletonTable columns={[t.hr.sc.name, t.hr.sc.kind, '']} rows={6} />}>
        <div className="flex flex-col gap-[var(--cos-space-loose)]">
          {(['earning', 'deduction'] as const).map((kind) => (
            <section key={kind} className="flex flex-col gap-2" data-group={kind}>
              <h2 className="cos-type-section-title m-0">{kind === 'earning' ? t.hr.sc.earnings : t.hr.sc.deductions}</h2>
              {groups[kind].length === 0 ? (
                <p className="cos-type-meta m-0 text-muted-foreground">{t.hr.sc.noneOfKind}</p>
              ) : (
                <ul className="m-0 flex list-none flex-col divide-y divide-border rounded-2xl border border-border p-0">
                  {groups[kind].map((c, i) => (
                    <li key={c.id} className="flex flex-wrap items-center gap-3 px-4 py-3" data-component={c.key}>
                      <span className={c.active ? 'cos-type-row-title' : 'cos-type-row-title text-muted-foreground line-through'}>
                        {c.name}
                      </span>
                      {c.statutory ? <Badge tone="selected">{t.hr.sc.statutoryBadge}</Badge> : null}
                      {c.inUse ? <Badge tone="read">{t.hr.sc.inUseBadge}</Badge> : null}
                      {!c.active ? <Badge tone="skipped">{t.hr.sc.retiredBadge}</Badge> : null}
                      <span className="ml-auto flex items-center gap-1">
                        <Button
                          variant="ghost"
                          size="icon"
                          aria-label={t.hr.sc.up(c.name)}
                          disabled={busy || i === 0}
                          onClick={() => {
                            const ids = list ? movedOrder(list, c.id, -1) : null;
                            if (ids) write(() => source.orderComponents(ids));
                          }}
                        >
                          <ArrowUp />
                        </Button>
                        <Button
                          variant="ghost"
                          size="icon"
                          aria-label={t.hr.sc.down(c.name)}
                          disabled={busy || i === groups[kind].length - 1}
                          onClick={() => {
                            const ids = list ? movedOrder(list, c.id, 1) : null;
                            if (ids) write(() => source.orderComponents(ids));
                          }}
                        >
                          <ArrowDown />
                        </Button>
                        <DropdownMenu>
                          <DropdownMenuTrigger asChild>
                            <Button variant="ghost" size="icon" aria-label={t.hr.sc.actions(c.name)} disabled={busy}>
                              <MoreHorizontal />
                            </Button>
                          </DropdownMenuTrigger>
                          <DropdownMenuContent>
                            <DropdownMenuItem onSelect={() => setEditing({ mode: 'edit', component: c })}>
                              <Pencil /> {t.hr.sc.edit}
                            </DropdownMenuItem>
                            {c.active ? (
                              <DropdownMenuItem onSelect={() => write(() => source.amendComponent(c.id, { active: false }))}>
                                <Archive /> {t.hr.sc.retire}
                              </DropdownMenuItem>
                            ) : (
                              <DropdownMenuItem onSelect={() => write(() => source.amendComponent(c.id, { active: true }))}>
                                <RotateCcw /> {t.hr.sc.restore}
                              </DropdownMenuItem>
                            )}
                            {/* Offered only where the server would allow it: a used
                                component stays for the record. */}
                            {!c.inUse ? (
                              <>
                                <DropdownMenuSeparator />
                                <DropdownMenuItem destructive onSelect={() => setDeleting(c)}>
                                  <Trash2 /> {t.hr.sc.del}
                                </DropdownMenuItem>
                              </>
                            ) : null}
                          </DropdownMenuContent>
                        </DropdownMenu>
                      </span>
                    </li>
                  ))}
                </ul>
              )}
            </section>
          ))}
          {list && list.length > 0 && lacksUsual(list) ? (
            <div className="flex flex-wrap items-center gap-3">
              <Button variant="outline" disabled={busy} onClick={() => write(() => source.addUsualComponents())}>
                <Sparkles aria-hidden="true" />
                {t.hr.sc.usual}
              </Button>
              <span className="cos-type-meta text-muted-foreground">{t.hr.sc.usualLead}</span>
            </div>
          ) : null}
        </div>
      </Screen>

      {editing ? (
        <ComponentDialog
          t={t}
          editing={editing}
          onClose={() => setEditing(null)}
          onSave={(body) =>
            editing.mode === 'add' ? source.addComponent(body) : source.amendComponent(editing.component.id, body)
          }
          onSaved={(rows) => {
            setList(rows);
            setEditing(null);
          }}
        />
      ) : null}

      <ConfirmDelete
        open={deleting !== null}
        title={deleting ? t.hr.sc.deleteTitle(deleting.name) : ''}
        body={t.hr.sc.deleteBody}
        confirmWord={deleting?.name ?? ''}
        confirmLabel={t.hr.sc.del}
        typePrompt={t.hr.sc.typePrompt}
        cancelLabel={t.hr.cancel}
        busy={busy}
        error={notice}
        onClose={() => {
          setDeleting(null);
          setNotice(null);
        }}
        onConfirm={() => {
          if (!deleting) return;
          const gone = deleting;
          setBusy(true);
          setNotice(null);
          source
            .deleteComponent(gone.id)
            .then(() => {
              setList((rows) => (rows ? rows.filter((c) => c.id !== gone.id) : rows));
              setDeleting(null);
            })
            .catch((error: unknown) => setNotice(error instanceof StaffError && error.message ? error.message : t.hr.sc.writeFailed))
            .finally(() => setBusy(false));
        }}
      />
    </Card>
  );
}

/** Add or edit, in a dialog. Kind and statutory are shown but locked once the component is in use. */
function ComponentDialog({
  t,
  editing,
  onClose,
  onSave,
  onSaved,
}: {
  t: Strings;
  editing: Editing;
  onClose: () => void;
  onSave: (body: { name: string; kind: Kind; statutory: boolean }) => Promise<SalaryComponentView[]>;
  onSaved: (rows: SalaryComponentView[]) => void;
}) {
  const was = editing.mode === 'edit' ? editing.component : null;
  const [name, setName] = useState(was?.name ?? '');
  const [kind, setKind] = useState<Kind>(was?.kind ?? 'earning');
  const [statutory, setStatutory] = useState(was?.statutory ?? false);
  const [sending, setSending] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const fixed = was?.inUse ?? false;

  const submit = (event: React.FormEvent) => {
    event.preventDefault();
    if (!name.trim()) {
      setError(t.hr.sc.nameNeeded);
      return;
    }
    setSending(true);
    setError(null);
    onSave({ name: name.trim(), kind, statutory: kind === 'deduction' && statutory })
      .then(onSaved)
      .catch((e: unknown) => setError(e instanceof StaffError && e.message ? e.message : t.hr.sc.writeFailed))
      .finally(() => setSending(false));
  };

  return (
    <FormDialog
      open
      onClose={onClose}
      name="salary-component"
      width={520}
      title={was ? t.hr.sc.editTitle(was.name) : t.hr.sc.addTitle}
      description={t.hr.sc.lead}
      footer={
        <>
          <Button variant="ghost" type="button" onClick={onClose}>
            {t.hr.cancel}
          </Button>
          <Button type="submit" form="salary-component-form" disabled={sending}>
            {was ? null : <Plus aria-hidden="true" />}
            {sending ? t.hr.sc.saving : t.hr.sc.save}
          </Button>
        </>
      }
    >
      <form id="salary-component-form" className="flex flex-col gap-4" onSubmit={submit} noValidate>
        <Field label={t.hr.sc.name}>
          <Input value={name} maxLength={80} onChange={(e) => setName(e.target.value)} autoFocus data-field="name" />
        </Field>
        <Field label={t.hr.sc.kind}>
          <Select
            label={t.hr.sc.kind}
            value={kind}
            disabled={fixed}
            onChange={(next) => {
              const k = next === 'deduction' ? 'deduction' : 'earning';
              setKind(k);
              if (k === 'earning') setStatutory(false);
            }}
            options={[
              { value: 'earning', label: t.hr.sc.earning },
              { value: 'deduction', label: t.hr.sc.deduction },
            ]}
          />
        </Field>
        <label className="flex items-center gap-3">
          <Checkbox
            checked={kind === 'deduction' && statutory}
            disabled={fixed || kind !== 'deduction'}
            onCheckedChange={(v) => setStatutory(v === true)}
            data-field="statutory"
          />
          <span className="cos-type-body">{t.hr.sc.statutory}</span>
        </label>
        {fixed ? (
          <p className="cos-type-meta m-0 text-muted-foreground" data-part="fixed">
            {t.hr.sc.fixedNote}
          </p>
        ) : null}
        {error ? (
          <p className="cos-type-body m-0 text-destructive" role="alert">
            {error}
          </p>
        ) : null}
      </form>
    </FormDialog>
  );
}
