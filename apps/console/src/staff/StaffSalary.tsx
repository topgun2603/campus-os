import { useCallback, useEffect, useState } from 'react';
import { Badge, Button, DateInput, Field, Input, Select, Skeleton } from '../ui/index.js';
import { useStrings } from '../i18n/context.js';
import { StaffError } from './staff.source.js';
import type { SalaryComponent, SalaryLine, StaffSource } from './staff.source.js';

/*
 * What one person is paid, per component (S4-WEB-97).
 *
 * The figures a payroll run is drafted from: "Put everyone on the run" takes
 * whatever stands here on the first of the month. Dated, because a raise must
 * not rewrite last month - a raise ends the old figure the day before and adds
 * the new one, and the ended line stays as history. Remove is for a line put
 * on the wrong person, which has no history worth keeping.
 *
 * Amounts are typed in rupees and sent in paise, always positive: whether a
 * line adds or deducts is its component's kind, never a minus sign.
 */

/** "40000" or "40,000.50" in rupees to paise; null for anything that is not a positive amount. */
export function paiseFromRupees(text: string): number | null {
  const n = Number(text.replace(/[,\s₹]/g, ''));
  if (!Number.isFinite(n) || n <= 0) return null;
  return Math.round(n * 100);
}

/** The day before an ISO date: where the old figure ends when a new one starts. */
export function dayBefore(iso: string): string {
  const d = new Date(`${iso}T00:00:00Z`);
  d.setUTCDate(d.getUTCDate() - 1);
  return d.toISOString().slice(0, 10);
}

/** The first of next month, which is when a new figure usually starts. */
export function firstOfNextMonth(today: Date = new Date()): string {
  const d = new Date(Date.UTC(today.getFullYear(), today.getMonth() + 1, 1));
  return d.toISOString().slice(0, 10);
}

/** Ended means its last day has passed; today's and future figures are current, in the API's order. */
export function splitLines(lines: readonly SalaryLine[], on: string = today()): { current: SalaryLine[]; ended: SalaryLine[] } {
  const over = (l: SalaryLine) => l.effectiveTo !== null && l.effectiveTo !== undefined && l.effectiveTo < on;
  return { current: lines.filter((l) => !over(l)), ended: lines.filter(over) };
}

function today(): string {
  return new Date().toISOString().slice(0, 10);
}

export function StaffSalary({ staffId, source, canWrite }: { staffId: string; source: StaffSource; canWrite: boolean }) {
  const t = useStrings();
  const p = t.hr.pay;
  const [lines, setLines] = useState<SalaryLine[] | null>(null);
  const [components, setComponents] = useState<SalaryComponent[]>([]);
  const [failure, setFailure] = useState<number | null>(null);
  const [componentId, setComponentId] = useState('');
  const [amount, setAmount] = useState('');
  const [from, setFrom] = useState(firstOfNextMonth());
  const [note, setNote] = useState('');
  const [ending, setEnding] = useState<{ id: string; on: string } | null>(null);
  const [removing, setRemoving] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);

  const load = useCallback(() => {
    setFailure(null);
    source
      .salary(staffId)
      .then(setLines)
      .catch((e: unknown) => {
        setLines(null);
        setFailure(e instanceof StaffError ? e.status : 0);
      });
    source
      .components()
      .then(setComponents)
      .catch(() => setComponents([]));
  }, [source, staffId]);

  useEffect(load, [load]);

  const write = (job: () => Promise<SalaryLine[]>, after?: () => void) => {
    setBusy(true);
    setError(null);
    job()
      .then((rows) => {
        setLines(rows);
        after?.();
      })
      .catch((e: unknown) => setError(e instanceof StaffError && e.message ? e.message : p.failed))
      .finally(() => setBusy(false));
  };

  if (failure !== null) {
    return (
      <div className="flex flex-col gap-3" data-part="salary-failed">
        <p className="cos-type-body m-0 text-destructive" role="alert">
          {failure === 403 ? p.noPermission : p.loadFailed}
        </p>
        {failure === 403 ? null : (
          <Button variant="secondary" className="self-start" onClick={load}>
            {p.retry}
          </Button>
        )}
      </div>
    );
  }
  if (!lines) {
    return (
      <div className="flex flex-col gap-2" aria-busy="true" data-part="salary-loading">
        <Skeleton height={44} />
        <Skeleton height={44} />
        <Skeleton height={44} />
      </div>
    );
  }

  const { current, ended } = splitLines(lines);
  const paise = paiseFromRupees(amount);
  const ready = componentId !== '' && paise !== null && from !== '';

  return (
    <div className="flex flex-col gap-5" data-part="salary">
      <p className="cos-type-body m-0 text-muted-foreground">{p.lead}</p>

      {current.length === 0 ? (
        <p className="cos-type-body m-0 rounded-inner bg-muted px-3 py-2" data-part="salary-empty">
          {components.length === 0 ? p.noComponents : p.none}
        </p>
      ) : (
        <ul className="m-0 flex list-none flex-col divide-y divide-border rounded-inner border border-border p-0" data-part="salary-current">
          {current.map((l) => (
            <li key={l.id} className="flex flex-wrap items-center gap-3 px-4 py-3" data-line={l.component}>
              <span className="cos-type-row-title min-w-40">{l.label}</span>
              <Badge tone={l.kind === 'deduction' ? 'pending' : 'paid'}>{l.kind === 'deduction' ? p.deduction : p.earning}</Badge>
              <span className="cos-type-body tabular-nums">{l.amount}</span>
              <span className="cos-type-meta text-muted-foreground">
                {l.effectiveTo ? p.between(l.effectiveFrom, l.effectiveTo) : p.since(l.effectiveFrom)}
              </span>
              {canWrite ? (
                <span className="ml-auto flex flex-wrap items-center gap-2">
                  {ending?.id === l.id ? (
                    <>
                      <Field label={p.lastDay}>
                        <DateInput value={ending.on} onChange={(on) => setEnding({ id: l.id, on })} />
                      </Field>
                      <Button
                        size="sm"
                        disabled={busy || !ending.on}
                        onClick={() => write(() => source.endSalary(staffId, l.id, ending.on), () => setEnding(null))}
                      >
                        {p.endConfirm}
                      </Button>
                      <Button size="sm" variant="ghost" onClick={() => setEnding(null)}>
                        {t.hr.cancel}
                      </Button>
                    </>
                  ) : removing === l.id ? (
                    <>
                      <span className="cos-type-meta">{p.removeAsk}</span>
                      <Button
                        size="sm"
                        variant="destructive"
                        disabled={busy}
                        onClick={() => write(() => source.removeSalary(staffId, l.id), () => setRemoving(null))}
                      >
                        {p.remove}
                      </Button>
                      <Button size="sm" variant="ghost" onClick={() => setRemoving(null)}>
                        {t.hr.cancel}
                      </Button>
                    </>
                  ) : (
                    <>
                      <Button size="sm" variant="secondary" disabled={busy} onClick={() => setEnding({ id: l.id, on: dayBefore(firstOfNextMonth()) })}>
                        {p.end}
                      </Button>
                      <Button size="sm" variant="ghost" disabled={busy} onClick={() => setRemoving(l.id)}>
                        {p.remove}
                      </Button>
                    </>
                  )}
                </span>
              ) : null}
            </li>
          ))}
        </ul>
      )}

      {canWrite && components.length > 0 ? (
        <div className="flex flex-col gap-3 rounded-inner border border-border p-4" data-part="salary-form">
          <p className="cos-type-meta m-0 text-muted-foreground">{p.raiseHow}</p>
          <div className="grid grid-cols-1 gap-3 sm:grid-cols-3">
            <Field label={p.component}>
              <Select
                label={p.component}
                value={componentId}
                onChange={setComponentId}
                placeholder={p.choose}
                options={components.map((c) => ({ value: c.id, label: c.kind === 'deduction' ? `${c.name} · ${p.deduction}` : c.name }))}
                data={{ 'data-field': 'salaryComponent' }}
              />
            </Field>
            <Field label={p.amount}>
              <Input value={amount} inputMode="decimal" placeholder="40000" onChange={(e) => setAmount(e.target.value)} data-field="salaryAmount" />
            </Field>
            <Field label={p.from}>
              <DateInput value={from} onChange={setFrom} />
            </Field>
          </div>
          <Field label={p.note}>
            <Input value={note} maxLength={200} placeholder={p.notePlaceholder} onChange={(e) => setNote(e.target.value)} />
          </Field>
          <Button
            className="self-start"
            disabled={!ready || busy}
            data-part="salary-add"
            onClick={() =>
              write(
                () => source.addSalary(staffId, { componentId, amountPaise: paise!, effectiveFrom: from, ...(note.trim() ? { note: note.trim() } : {}) }),
                () => {
                  setComponentId('');
                  setAmount('');
                  setNote('');
                },
              )
            }
          >
            {busy ? t.hr.saving : p.add}
          </Button>
        </div>
      ) : null}

      {error ? (
        <p className="cos-type-body m-0 text-destructive" role="alert" data-part="salary-error">
          {error}
        </p>
      ) : null}

      {ended.length > 0 ? (
        <section className="flex flex-col gap-2" data-part="salary-history">
          <h3 className="cos-type-meta m-0 font-semibold text-muted-foreground">{p.history}</h3>
          <ul className="m-0 flex list-none flex-col gap-1 p-0">
            {ended.map((l) => (
              <li key={l.id} className="cos-type-meta text-muted-foreground">
                {l.label} · {l.amount} · {p.between(l.effectiveFrom, l.effectiveTo ?? '')}
                {l.note ? ` · ${l.note}` : ''}
              </li>
            ))}
          </ul>
        </section>
      ) : null}
    </div>
  );
}

