import { useEffect, useId, useRef, useState } from 'react';
import { AnimatePresence, motion } from 'framer-motion';
import { Badge, Button, Input } from '../ui/index.js';
import { Select } from '../ui/select.js';
import { FormDialog } from '../ui/form-dialog.js';
import { CampusField, FieldRow, Frame, useCampusChoice } from '../inventory/InventoryDialogs.js';
import { readSpreadsheet, guess } from '../platform/sheets.js';
import type { Sheet } from '../students/csv.js';
import type { Strings } from '../i18n/strings.js';
import {
  CATALOGUE_ALIASES,
  CATALOGUE_FIELDS,
  CATALOGUE_MAX_ROWS,
  accessionList,
  catalogueRows,
  catalogueTemplate,
  paise,
  paiseToRupees,
  rupeesToPaise,
  type CatalogueField,
} from './library.js';
import { LibraryError } from './library.source.js';
import type { CopyView, ImportResult, LibrarySource, NewCopy, TitleView } from './library.source.js';

/**
 * The catalogue's upkeep (S4-WEB-145), the console's half of S4-API-127: add a
 * title, correct one, look after its copies, and import a campus's catalogue
 * from a spreadsheet. Every one opens in a dialog over the page.
 *
 * The API is the boundary: an accession number in use, a copy out on loan, a
 * campus the grant does not reach - each comes back in the API's own words.
 */
export type UpkeepDialog =
  | { kind: 'add' }
  | { kind: 'edit'; title: TitleView }
  | { kind: 'copies'; title: TitleView }
  | { kind: 'import' };

interface Props {
  t: Strings;
  source: LibrarySource;
  onClose: () => void;
  /** A change landed: say so, and read the library again. */
  onDone: (message: string) => void;
}

const ease = [0.22, 1, 0.36, 1] as const;

/** The API's sentence when it gave one; the dialog's own words otherwise. */
function failure(t: Strings, error: unknown): string {
  if (error instanceof LibraryError) {
    if (error.status === 0) return t.library.offlineWrite;
    if (error.said) return error.said;
  }
  return t.library.actionFailed;
}

/** A dialog's one write: refuse with the form's own words, or send and close; the library's refusals read as the API said them. */
function useForm(t: Strings, onDone: (message: string) => void) {
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const mounted = useRef(true);
  useEffect(() => {
    mounted.current = true;
    return () => {
      mounted.current = false;
    };
  }, []);
  const run = (problem: string | null, call: () => Promise<string>) => {
    if (busy) return;
    if (problem) {
      setError(problem);
      return;
    }
    setBusy(true);
    setError(null);
    call()
      .then((message) => {
        if (mounted.current) onDone(message);
      })
      .catch((e: unknown) => {
        if (mounted.current) setError(failure(t, e));
      })
      .finally(() => {
        if (mounted.current) setBusy(false);
      });
  };
  return { busy, error, run };
}

export function LibraryUpkeep({ dialog, ...props }: Props & { dialog: UpkeepDialog | null }) {
  if (!dialog) return null;
  switch (dialog.kind) {
    case 'add':
      return <TitleDialog {...props} title={undefined} />;
    case 'edit':
      return <TitleDialog {...props} title={dialog.title} />;
    case 'copies':
      return <CopiesDialog {...props} title={dialog.title} />;
    case 'import':
      return <ImportDialog {...props} />;
  }
}

// -------------------------------------------------------------- a title

function TitleDialog({ t, source, onClose, onDone, title }: Props & { title: TitleView | undefined }) {
  const u = t.libraryUpkeep;
  const ids = useId();
  const { fixed, branches } = useCampusChoice();
  const { busy, error, run } = useForm(t, onDone);
  const [branchId, setBranchId] = useState(title?.branchId ?? fixed);
  const [name, setName] = useState(title?.title ?? '');
  const [author, setAuthor] = useState(title?.author ?? '');
  const [isbn, setIsbn] = useState(title?.isbn ?? '');
  const [subject, setSubject] = useState(title?.subject ?? '');
  const [language, setLanguage] = useState(title?.language ?? '');
  const [accessions, setAccessions] = useState('');
  const [price, setPrice] = useState('');

  const submit = () => {
    const numbers = title ? [] : accessionList(accessions);
    const pricePaise = rupeesToPaise(price);
    const problem =
      !title && !branchId
        ? u.needs.campus
        : name.trim() === ''
          ? u.needs.title
          : isbn.trim() !== '' && !/^[0-9Xx-]{10,17}$/.test(isbn.trim())
            ? u.needs.isbn
            : !title && (numbers === null || numbers.length === 0)
              ? u.needs.accession
              : Number.isNaN(pricePaise)
                ? u.needs.price
                : null;
    run(problem, async () => {
      if (title) {
        // Only what changed is sent: the API writes nothing for a field it is not given.
        const patch: Record<string, string | null> = {};
        const put = (key: string, now: string, was: string | null) => {
          const next = now.trim();
          if (next !== (was ?? '')) patch[key] = key === 'title' ? next : next || null;
        };
        put('title', name, title.title);
        put('author', author, title.author);
        put('isbn', isbn, title.isbn);
        put('subject', subject, title.subject);
        put('language', language, title.language);
        await source.updateTitle(title.id, patch);
        return u.title.saved(name.trim());
      }
      const copies: NewCopy[] = (numbers ?? []).map((accessionNo) => ({
        accessionNo,
        ...(pricePaise !== null ? { pricePaise } : {}),
      }));
      await source.addTitle({
        branchId,
        title: name.trim(),
        ...(author.trim() ? { author: author.trim() } : {}),
        ...(isbn.trim() ? { isbn: isbn.trim() } : {}),
        ...(subject.trim() ? { subject: subject.trim() } : {}),
        ...(language.trim() ? { language: language.trim() } : {}),
        copies,
      });
      return u.title.added(name.trim(), copies.length);
    });
  };

  const field = (key: string, label: string, value: string, set: (v: string) => void, max: number, hint?: string) => (
    <FieldRow label={label} hint={hint} htmlFor={`${ids}-${key}`}>
      <Input
        id={`${ids}-${key}`}
        value={value}
        maxLength={max}
        autoComplete="off"
        data-field={key}
        onChange={(e) => set(e.target.value)}
      />
    </FieldRow>
  );

  return (
    <Frame
      name={title ? 'edit-title' : 'add-title'}
      title={title ? u.title.editTitle : u.title.addTitle}
      description={title ? u.title.editLead : u.title.addLead}
      saveLabel={title ? u.title.save : u.title.add}
      t={t}
      busy={busy}
      error={error}
      onClose={onClose}
      onSubmit={submit}
      width={620}
    >
      {!title && !fixed ? (
        <CampusField t={t} value={branchId} onChange={setBranchId} branches={branches} id={`${ids}-campus`} />
      ) : null}
      {field('title', u.title.name, name, setName, 200)}
      {field('author', u.title.author, author, setAuthor, 200)}
      <div className="grid gap-4 sm:grid-cols-3">
        {field('isbn', u.title.isbn, isbn, setIsbn, 17, u.title.isbnHint)}
        {field('subject', u.title.subject, subject, setSubject, 80)}
        {field('language', u.title.language, language, setLanguage, 40)}
      </div>
      {!title ? (
        <>
          <FieldRow label={u.title.accessionNos} hint={u.title.accessionHint} htmlFor={`${ids}-accessions`}>
            <textarea
              id={`${ids}-accessions`}
              className="min-h-[72px] rounded-inner border border-input bg-background px-3 py-2 text-body"
              value={accessions}
              autoComplete="off"
              data-field="accessions"
              onChange={(e) => setAccessions(e.target.value)}
            />
          </FieldRow>
          {field('price', u.title.price, price, setPrice, 12, u.title.priceHint)}
        </>
      ) : null}
    </Frame>
  );
}

// ------------------------------------------------------------- the copies

type Ask = { copyId: string; what: 'price' | 'withdraw' | 'reinstate' } | null;

function CopiesDialog({ t, source, onClose, onDone, title: first }: Props & { title: TitleView }) {
  const u = t.libraryUpkeep;
  const c = u.copies;
  const ids = useId();
  const [title, setTitle] = useState(first);
  const [ask, setAsk] = useState<Ask>(null);
  const [value, setValue] = useState('');
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [notice, setNotice] = useState<string | null>(null);
  const [newNumbers, setNewNumbers] = useState('');
  const [newPrice, setNewPrice] = useState('');
  const changed = useRef(false);
  const mounted = useRef(true);
  useEffect(() => {
    mounted.current = true;
    return () => {
      mounted.current = false;
    };
  }, []);

  /** The copies dialog stays open: each change updates it, and the page is read again when it closes. */
  const close = () => (changed.current ? onDone(notice ?? '') : onClose());

  const open = (copy: CopyView, what: NonNullable<Ask>['what']) => {
    setAsk({ copyId: copy.id, what });
    setValue(what === 'price' ? paiseToRupees(copy.pricePaise) : '');
    setError(null);
  };

  const run = (problem: string | null, call: () => Promise<TitleView>, message: string) => {
    if (busy) return;
    if (problem) {
      setError(problem);
      return;
    }
    setBusy(true);
    setError(null);
    call()
      .then((next) => {
        if (!mounted.current) return;
        changed.current = true;
        setTitle(next);
        setAsk(null);
        setNotice(message);
      })
      .catch((e: unknown) => {
        if (mounted.current) setError(failure(t, e));
      })
      .finally(() => {
        if (mounted.current) setBusy(false);
      });
  };

  const confirm = (copy: CopyView) => {
    if (!ask) return;
    if (ask.what === 'price') {
      const p = rupeesToPaise(value);
      run(Number.isNaN(p) ? u.needs.price : null, () => source.repriceCopy(copy.id, p), c.priceSaved(copy.accessionNo));
      return;
    }
    const reason = value.trim();
    const problem = reason.length < 3 ? u.needs.reason : null;
    if (ask.what === 'withdraw') {
      run(problem, () => source.withdrawCopy(copy.id, reason), c.withdrawn(copy.accessionNo));
    } else {
      run(problem, () => source.reinstateCopy(copy.id, reason), c.reinstated(copy.accessionNo));
    }
  };

  const addCopies = () => {
    const numbers = accessionList(newNumbers);
    const p = rupeesToPaise(newPrice);
    const problem = numbers === null || numbers.length === 0 ? u.needs.accession : Number.isNaN(p) ? u.needs.price : null;
    run(
      problem,
      async () => {
        const next = await source.addCopies(
          title.id,
          (numbers ?? []).map((accessionNo) => ({ accessionNo, ...(p !== null ? { pricePaise: p } : {}) })),
        );
        if (mounted.current) {
          setNewNumbers('');
          setNewPrice('');
        }
        return next;
      },
      c.copiesAdded(numbers?.length ?? 0),
    );
  };

  const tone = { available: 'paid', on_loan: 'pending', on_hold: 'selected', lost: 'highRisk', withdrawn: 'skipped' } as const;

  return (
    <FormDialog
      open
      onClose={close}
      name="library-copies"
      width={760}
      title={`${c.title} · ${title.title}`}
      description={c.lead(title.title)}
      footer={
        <>
          <span className="min-w-0 flex-1" role="alert" aria-live="polite">
            {error ? (
              <p className="m-0 text-meta font-medium text-destructive" data-part="dialog-error">
                {error}
              </p>
            ) : notice ? (
              <span className="text-meta text-muted-foreground" data-part="dialog-notice">
                {notice}
              </span>
            ) : null}
          </span>
          <Button type="button" variant="ghost" onClick={close} disabled={busy} data-action="dialog-close">
            {c.close}
          </Button>
        </>
      }
    >
      <table className="w-full border-collapse text-left text-body" data-part="copies">
        <thead>
          <tr className="text-meta text-muted-foreground">
            <th className="py-1.5 pr-3 font-medium">{c.accession}</th>
            <th className="py-1.5 pr-3 font-medium">{c.status}</th>
            <th className="py-1.5 pr-3 font-medium">{c.price}</th>
            <th className="py-1.5" />
          </tr>
        </thead>
        <tbody>
          {title.copies.map((copy) => {
            const asking = ask?.copyId === copy.id ? ask.what : null;
            const offShelf = copy.status === 'withdrawn' || copy.status === 'lost';
            return (
              <tr key={copy.id} className="border-t border-border align-top" data-copy={copy.id} data-status={copy.status}>
                <td className="py-2 pr-3 font-semibold">{copy.accessionNo}</td>
                <td className="py-2 pr-3">
                  <Badge tone={tone[copy.status]} data-part="status">
                    {c.statuses[copy.status]}
                  </Badge>
                  {copy.statusNote ? (
                    <span className="mt-1 block text-meta text-muted-foreground" data-part="note">
                      {copy.statusNote}
                    </span>
                  ) : null}
                </td>
                <td className="py-2 pr-3" data-part="price">
                  {copy.pricePaise === null ? (
                    <span className="text-muted-foreground">{c.noPrice}</span>
                  ) : (
                    paise(copy.pricePaise)
                  )}
                </td>
                <td className="py-2">
                  {asking ? (
                    <AnimatePresence initial={false}>
                      <motion.form
                        key={asking}
                        className="flex flex-wrap items-end gap-2"
                        initial={{ opacity: 0, y: -2 }}
                        animate={{ opacity: 1, y: 0 }}
                        transition={{ duration: 0.15, ease }}
                        data-part={`${asking}-ask`}
                        onSubmit={(e) => {
                          e.preventDefault();
                          confirm(copy);
                        }}
                      >
                        <label className="flex min-w-[180px] flex-1 flex-col gap-1 text-meta" htmlFor={`${ids}-${copy.id}`}>
                          {asking === 'price'
                            ? c.setPrice
                            : asking === 'withdraw'
                              ? c.withdrawReason
                              : c.reinstateReason}
                          <Input
                            id={`${ids}-${copy.id}`}
                            value={value}
                            maxLength={asking === 'price' ? 12 : 300}
                            autoComplete="off"
                            autoFocus
                            data-field={asking === 'price' ? 'price' : 'reason'}
                            onChange={(e) => setValue(e.target.value)}
                          />
                        </label>
                        <Button
                          type="submit"
                          size="sm"
                          variant={asking === 'withdraw' ? 'destructive' : 'default'}
                          disabled={busy}
                          data-action={`${asking}-confirm`}
                        >
                          {busy
                            ? c.working
                            : asking === 'price'
                              ? c.savePrice
                              : asking === 'withdraw'
                                ? c.withdrawConfirm
                                : c.reinstateConfirm}
                        </Button>
                        <Button type="button" size="sm" variant="ghost" disabled={busy} onClick={() => setAsk(null)} data-action="ask-cancel">
                          {c.cancel}
                        </Button>
                        {asking === 'reinstate' && copy.status === 'lost' ? (
                          <p className="m-0 w-full text-meta text-muted-foreground" data-part="lost-fine">
                            {c.lostFineStands}
                          </p>
                        ) : null}
                      </motion.form>
                    </AnimatePresence>
                  ) : (
                    <div className="flex flex-wrap justify-end gap-1.5">
                      <Button size="sm" variant="ghost" disabled={busy} onClick={() => open(copy, 'price')} data-action="price">
                        {c.setPrice}
                      </Button>
                      {copy.status === 'available' ? (
                        <Button size="sm" variant="ghost" disabled={busy} onClick={() => open(copy, 'withdraw')} data-action="withdraw">
                          {c.withdraw}
                        </Button>
                      ) : offShelf ? (
                        <Button size="sm" variant="secondary" disabled={busy} onClick={() => open(copy, 'reinstate')} data-action="reinstate">
                          {c.reinstate}
                        </Button>
                      ) : null}
                    </div>
                  )}
                </td>
              </tr>
            );
          })}
        </tbody>
      </table>

      <form
        className="flex flex-col gap-3 rounded-inner border border-border p-4"
        data-form="add-copies"
        noValidate
        onSubmit={(e) => {
          e.preventDefault();
          addCopies();
        }}
      >
        <p className="m-0 text-body font-semibold">{c.addCopies}</p>
        <div className="grid gap-3 sm:grid-cols-[minmax(0,2fr)_minmax(0,1fr)]">
          <FieldRow label={u.title.accessionNos} hint={u.title.accessionHint} htmlFor={`${ids}-new`}>
            <Input id={`${ids}-new`} value={newNumbers} autoComplete="off" data-field="accessions" onChange={(e) => setNewNumbers(e.target.value)} />
          </FieldRow>
          <FieldRow label={u.title.price} htmlFor={`${ids}-new-price`}>
            <Input id={`${ids}-new-price`} value={newPrice} maxLength={12} autoComplete="off" data-field="price" onChange={(e) => setNewPrice(e.target.value)} />
          </FieldRow>
        </div>
        <div>
          <Button type="submit" size="sm" variant="secondary" disabled={busy} data-action="add-copies">
            {busy ? c.working : c.addCopiesConfirm}
          </Button>
        </div>
      </form>
    </FormDialog>
  );
}

// ------------------------------------------------------------- the import

const SHOWN = 100;

function ImportDialog({ t, source, onClose, onDone }: Props) {
  const u = t.libraryUpkeep;
  const m = u.import;
  const ids = useId();
  const { fixed, branches } = useCampusChoice();
  const [branchId, setBranchId] = useState(fixed);
  const [fileName, setFileName] = useState('');
  const [sheet, setSheet] = useState<Sheet | null>(null);
  const [columns, setColumns] = useState<(CatalogueField | null)[]>([]);
  const [result, setResult] = useState<ImportResult | null>(null);
  const [busy, setBusy] = useState<'check' | 'import' | null>(null);
  const [error, setError] = useState<string | null>(null);
  const mounted = useRef(true);
  useEffect(() => {
    mounted.current = true;
    return () => {
      mounted.current = false;
    };
  }, []);

  /** Anything that changes what would be sent makes the last check stale. */
  const stale = () => setResult(null);

  const choose = (file: File | undefined) => {
    stale();
    setError(null);
    setSheet(null);
    if (!file) return;
    setFileName(file.name);
    readSpreadsheet(file)
      .then((read) => {
        if (!mounted.current) return;
        if (read.rows.length === 0) {
          setError(m.noRows);
          return;
        }
        if (read.rows.length > CATALOGUE_MAX_ROWS) {
          setError(m.tooMany(CATALOGUE_MAX_ROWS));
          return;
        }
        setSheet(read);
        setColumns(guess(read.headers, CATALOGUE_ALIASES));
      })
      .catch(() => {
        if (mounted.current) setError(m.unreadable);
      });
  };

  const send = (dryRun: boolean) => {
    if (busy || !sheet) return;
    if (!branchId) return setError(u.needs.campus);
    if (!columns.includes('title') || !columns.includes('accessionNo')) return setError(m.needColumns);
    setBusy(dryRun ? 'check' : 'import');
    setError(null);
    source
      .importCatalogue({
        branchId,
        dryRun,
        ...(fileName ? { fileName } : {}),
        rows: catalogueRows(sheet.rows, columns),
      })
      .then((answer) => {
        if (!mounted.current) return;
        if (answer.imported) {
          onDone(m.done(answer.copiesAdded, answer.newTitles));
          return;
        }
        setResult(answer);
        if (!dryRun) setError(m.fixAndRetry);
      })
      .catch((e: unknown) => {
        if (mounted.current) setError(failure(t, e));
      })
      .finally(() => {
        if (mounted.current) setBusy(null);
      });
  };

  const template = `data:text/csv;charset=utf-8,${encodeURIComponent(catalogueTemplate())}`;
  const clean = result !== null && result.refused === 0;
  // The rows that need fixing first, then the rest, as far as a dialog can show.
  const shown = result
    ? [...result.rows.filter((r) => r.action === 'refused'), ...result.rows.filter((r) => r.action !== 'refused')].slice(0, SHOWN)
    : [];
  const fieldOptions = CATALOGUE_FIELDS.map((f) => ({ value: f, label: m.fields[f] }));

  return (
    <FormDialog
      open
      onClose={onClose}
      name="import-catalogue"
      width={820}
      title={m.title}
      description={m.lead}
      footer={
        <>
          <span className="min-w-0 flex-1" role="alert" aria-live="polite">
            {error ? (
              <p className="m-0 text-meta font-medium text-destructive" data-part="dialog-error">
                {error}
              </p>
            ) : null}
          </span>
          <span className="flex gap-2">
            <Button type="button" variant="ghost" disabled={busy !== null} onClick={onClose} data-action="dialog-cancel">
              {u.copies.cancel}
            </Button>
            {clean ? (
              <Button type="button" disabled={busy !== null} onClick={() => send(false)} data-action="import-run">
                {busy === 'import' ? m.running : m.run(result.copiesAdded)}
              </Button>
            ) : (
              <Button type="button" disabled={busy !== null || !sheet} onClick={() => send(true)} data-action="import-check">
                {busy === 'check' ? m.checking : m.check}
              </Button>
            )}
          </span>
        </>
      }
    >
      {!fixed ? (
        <CampusField
          t={t}
          value={branchId}
          onChange={(v) => {
            setBranchId(v);
            stale();
          }}
          branches={branches}
          id={`${ids}-campus`}
        />
      ) : null}
      <FieldRow label={m.file} hint={m.fileHint} htmlFor={`${ids}-file`}>
        <input
          id={`${ids}-file`}
          type="file"
          accept=".csv,.tsv,.txt,.xlsx,text/csv"
          className="text-body"
          data-field="file"
          onChange={(e) => choose(e.target.files?.[0])}
        />
      </FieldRow>
      <a className="text-body underline" href={template} download="library-catalogue-template.csv" data-action="template">
        {m.template}
      </a>

      {sheet ? (
        <div className="flex flex-col gap-2" data-part="columns">
          <p className="m-0 text-body font-semibold">{m.columns}</p>
          <div className="grid gap-3 sm:grid-cols-2 lg:grid-cols-3">
            {sheet.headers.map((header, i) => (
              <FieldRow key={`${header}-${i}`} label={m.columnFor(header || String(i + 1))} htmlFor={`${ids}-col-${i}`}>
                <Select
                  id={`${ids}-col-${i}`}
                  label={m.columnFor(header)}
                  value={columns[i] ?? ''}
                  clearable
                  emptyLabel={m.ignore}
                  onChange={(v) => {
                    stale();
                    setColumns((now) =>
                      now.map((f, j) => (j === i ? ((v || null) as CatalogueField | null) : f === v ? null : f)),
                    );
                  }}
                  options={fieldOptions}
                  data={{ 'data-column': String(i) }}
                />
              </FieldRow>
            ))}
          </div>
        </div>
      ) : null}

      {result ? (
        <div className="flex flex-col gap-2" data-part="check" data-clean={clean ? 'true' : 'false'}>
          <p className="m-0 text-body font-semibold" data-part="summary">
            {clean ? m.summary(result.newTitles, result.copiesAdded) : m.refusedSummary(result.refused)}
          </p>
          <table className="w-full border-collapse text-left text-body">
            <thead>
              <tr className="text-meta text-muted-foreground">
                <th className="py-1 pr-3 font-medium">{m.row}</th>
                <th className="py-1 pr-3 font-medium">{m.fields.accessionNo}</th>
                <th className="py-1 pr-3 font-medium">{m.fields.title}</th>
                <th className="py-1 font-medium">{m.outcome}</th>
              </tr>
            </thead>
            <tbody>
              {shown.map((r) => (
                <tr key={r.row} className="border-t border-border align-top" data-row={r.row} data-action={r.action}>
                  <td className="py-1.5 pr-3 text-muted-foreground">{r.row}</td>
                  <td className="py-1.5 pr-3">{r.accessionNo}</td>
                  <td className="py-1.5 pr-3">{r.title}</td>
                  <td className="py-1.5">
                    <Badge tone={r.action === 'refused' ? 'highRisk' : r.action === 'new_title' ? 'paid' : 'read'}>
                      {m.actions[r.action]}
                    </Badge>
                    {r.reason ? (
                      <span className="mt-1 block text-meta text-destructive" data-part="reason">
                        {r.reason}
                      </span>
                    ) : null}
                  </td>
                </tr>
              ))}
            </tbody>
          </table>
          {result.rows.length > SHOWN ? (
            <p className="m-0 text-meta text-muted-foreground">{m.shownFirst(SHOWN, result.rows.length)}</p>
          ) : null}
        </div>
      ) : null}
    </FormDialog>
  );
}
