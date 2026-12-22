import { useEffect, useRef, useState } from 'react';
import { AnimatePresence, motion } from 'framer-motion';
import { Badge, Button, Card, CardDescription, CardTitle, Input, Label } from '../ui/index.js';
import { FormDialog } from '../ui/form-dialog.js';
import type { Strings } from '../i18n/strings.js';
import { LibraryError } from './library.source.js';
import type { HoldFilter, HoldPage, HoldView, LibrarySource } from './library.source.js';

/**
 * The holds on the library screen (S4-WEB-146), on S4-API-128: who is waiting
 * for what, and which copies are set aside behind the counter.
 *
 * A ready hold is lent from here in one step - the copy is the one set aside,
 * the borrower the one it waits for - or let go with a reason, which passes the
 * copy to the next in line. A ready hold past its last day says so, and its
 * cancel reason starts as "not collected in time".
 */
const ease = [0.22, 1, 0.36, 1] as const;
const FILTERS: readonly HoldFilter[] = ['active', 'ready', 'closed'];
const TONE = { waiting: 'pending', ready: 'paid', fulfilled: 'read', cancelled: 'skipped' } as const;

function failure(t: Strings, error: unknown): string {
  if (error instanceof LibraryError) {
    if (error.status === 0) return t.library.offlineWrite;
    if (error.said) return error.said;
  }
  return t.library.actionFailed;
}

export function HoldsPanel({
  holds,
  filter,
  onFilter,
  t,
  locale,
  write,
  source,
  onChanged,
}: {
  holds: HoldPage;
  filter: HoldFilter;
  onFilter: (filter: HoldFilter) => void;
  t: Strings;
  locale: string;
  write: boolean;
  source: LibrarySource;
  onChanged: (message: string) => void;
}) {
  const h = t.libraryHolds;
  return (
    <Card pad="default" className="flex flex-col gap-3" data-panel="holds">
      <div>
        <CardTitle>{h.heading}</CardTitle>
        <CardDescription>{h.lead}</CardDescription>
      </div>
      <div className="flex flex-wrap gap-1.5" role="group" aria-label={h.heading}>
        {FILTERS.map((f) => (
          <Button
            key={f}
            size="sm"
            variant={filter === f ? 'default' : 'secondary'}
            aria-pressed={filter === f}
            data-hold-filter={f}
            onClick={() => onFilter(f)}
          >
            {h.filters[f]}
          </Button>
        ))}
      </div>
      {holds.items.length === 0 ? (
        <p className="m-0 text-body text-muted-foreground" data-part="no-holds">
          {h.noHolds}
        </p>
      ) : (
        <ul className="m-0 flex list-none flex-col gap-2 p-0" aria-label={h.heading}>
          {holds.items.map((hold) => (
            <li key={hold.id} data-hold={hold.id}>
              <HoldRow hold={hold} t={t} locale={locale} write={write} source={source} onChanged={onChanged} />
            </li>
          ))}
        </ul>
      )}
    </Card>
  );
}

function HoldRow({
  hold,
  t,
  locale,
  write,
  source,
  onChanged,
}: {
  hold: HoldView;
  t: Strings;
  locale: string;
  write: boolean;
  source: LibrarySource;
  onChanged: (message: string) => void;
}) {
  const h = t.libraryHolds;
  const [cancelling, setCancelling] = useState(false);
  const [reason, setReason] = useState('');
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const mounted = useRef(true);
  useEffect(() => {
    mounted.current = true;
    return () => {
      mounted.current = false;
    };
  }, []);

  const day = (d: string) =>
    new Date(`${d}T00:00:00Z`).toLocaleDateString(locale, { day: 'numeric', month: 'short', timeZone: 'UTC' });
  const active = hold.state === 'waiting' || hold.state === 'ready';

  const run = (call: () => Promise<unknown>, message: string) => {
    if (busy) return;
    setBusy(true);
    setError(null);
    call()
      .then(() => {
        if (mounted.current) setCancelling(false);
        onChanged(message);
      })
      .catch((e: unknown) => {
        if (mounted.current) setError(failure(t, e));
      })
      .finally(() => {
        if (mounted.current) setBusy(false);
      });
  };

  const lend = () => {
    if (!hold.copyId) return;
    const copyId = hold.copyId;
    run(() => source.issue(copyId, { kind: hold.borrower.kind, id: hold.borrower.id }), h.lent(hold.title, hold.borrower.name));
  };

  const openCancel = () => {
    setReason(hold.expired ? h.expiredReason : '');
    setError(null);
    setCancelling(true);
  };

  const detail =
    hold.state === 'waiting' && hold.position !== null
      ? h.position(hold.position)
      : hold.state === 'ready' && hold.readyUntil
        ? hold.expired
          ? h.expired(day(hold.readyUntil))
          : h.collectBy(day(hold.readyUntil))
        : hold.closeReason;

  return (
    <div
      className="rounded-inner border border-border bg-card p-3"
      data-part="hold"
      data-state={hold.state}
      data-expired={hold.expired ? 'true' : 'false'}
    >
      <div className="flex flex-wrap items-center gap-x-3 gap-y-1">
        <div className="min-w-0 flex-1">
          <p className="m-0 text-body font-semibold" data-part="borrower">
            {hold.borrower.name}
            {hold.borrower.kind === 'staff' ? (
              <Badge tone="read" className="ml-2">
                {t.library.staffLabel}
              </Badge>
            ) : null}
            {hold.borrower.label ? <span className="text-meta text-muted-foreground"> · {hold.borrower.label}</span> : null}
          </p>
          <p className="m-0 text-meta text-muted-foreground" data-part="book">
            {hold.title}
            {hold.state === 'ready' && hold.accessionNo ? ` · ${h.copy(hold.accessionNo)}` : ''}
          </p>
        </div>
        <Badge tone={TONE[hold.state]} data-part="state">
          {h.states[hold.state]}
        </Badge>
      </div>
      {detail ? (
        <p
          className={hold.expired ? 'm-0 mt-1 text-meta font-semibold text-destructive' : 'm-0 mt-1 text-meta text-muted-foreground'}
          data-part="detail"
        >
          {detail}
        </p>
      ) : null}

      {write && active ? (
        <div className="mt-2 flex gap-2">
          {hold.state === 'ready' ? (
            <Button size="sm" variant="secondary" disabled={busy} onClick={lend} data-action="lend">
              {busy && !cancelling ? h.lending : h.lend}
            </Button>
          ) : null}
          <Button size="sm" variant="ghost" disabled={busy} onClick={openCancel} data-action="cancel-hold">
            {h.cancel}
          </Button>
        </div>
      ) : null}
      <AnimatePresence initial={false}>
        {error && !cancelling ? (
          <motion.p
            key="error"
            role="alert"
            className="m-0 mt-2 text-body text-destructive"
            data-part="hold-error"
            initial={{ opacity: 0, y: -2 }}
            animate={{ opacity: 1, y: 0 }}
            exit={{ opacity: 0 }}
            transition={{ duration: 0.15, ease }}
          >
            {error}
          </motion.p>
        ) : null}
      </AnimatePresence>

      <FormDialog
        open={cancelling}
        onClose={() => setCancelling(false)}
        name="cancel-hold"
        width={480}
        title={h.cancel}
        description={h.cancelLead(hold.borrower.name, hold.title)}
      >
        <form
          className="flex flex-col gap-4"
          data-part="cancel-ask"
          onSubmit={(e) => {
            e.preventDefault();
            if (reason.trim().length >= 3) run(() => source.cancelHold(hold.id, reason.trim()), h.cancelled(hold.borrower.name));
          }}
        >
          <div className="flex flex-col gap-1.5">
            <Label htmlFor={`cancel-${hold.id}`}>{h.cancelReason}</Label>
            <Input
              id={`cancel-${hold.id}`}
              value={reason}
              maxLength={300}
              autoComplete="off"
              data-field="reason"
              onChange={(e) => setReason(e.target.value)}
            />
          </div>
          {error ? (
            <p role="alert" className="m-0 text-body text-destructive" data-part="hold-error">
              {error}
            </p>
          ) : null}
          <div className="flex gap-2">
            <Button type="submit" size="sm" variant="destructive" disabled={busy || reason.trim().length < 3} data-action="cancel-confirm">
              {busy ? h.cancelling : h.cancelConfirm}
            </Button>
            <Button type="button" size="sm" variant="ghost" disabled={busy} onClick={() => setCancelling(false)} data-action="cancel-keep">
              {h.keep}
            </Button>
          </div>
        </form>
      </FormDialog>
    </div>
  );
}
