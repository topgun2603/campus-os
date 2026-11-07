import { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import { Badge, Button, Field, Input, Screen, Select, Skeleton, Textarea } from '../ui/index.js';
import type { ScreenStatus } from '../ui/index.js';
import { cn } from '../lib/cn.js';
import { useTenant } from '../shell/tenant-context.js';
import { useStrings } from '../i18n/context.js';
import type { Strings } from '../i18n/strings.js';
import { CertificateError } from './certificates.source.js';
import type {
  CertificateSource,
  CertificateSummary,
  CertificateTypeOption,
} from './certificates.source.js';
import type { StudentSource, StudentSummary } from '../students/students.source.js';

/**
 * Issuing a certificate, and the register of the ones already issued.
 *
 * The register is the point of this screen, more than the form is. A
 * certificate number is consecutive and can never skip or be reused - the
 * database keeps a counter row and takes it `FOR UPDATE` - so what a
 * school needs from a console is confidence that the register is complete
 * and that a mistake can be undone without leaving a hole.
 *
 * Which is why cancelling is here and deleting is not: the application
 * holds no DELETE on that table at all. A cancelled certificate keeps its
 * number and stays in the list with its reason, so the paper somebody is
 * holding still matches a row.
 *
 * On "preview": what can honestly be previewed before issuing is the
 * *number* - `S2-API-07` returns what the next one will be - and the
 * particulars as they will be set. The document itself cannot be, because
 * rendering it needs a row, and a row is an issued certificate. A render
 * endpoint that took unsaved input is a different item; what this screen
 * does instead is show the document immediately after issue, which is when
 * somebody checks it anyway.
 *
 * The layout: the form and the document side by side, the register
 * underneath at full width. The register is the part a school trusts the
 * screen for - a number that never skips and never repeats - so it gets
 * the room.
 */

/** The three panels share one frame: form, document and register. */
const PANEL =
  'flex min-w-0 flex-col gap-[var(--cos-space-tight)] rounded-card border border-border ' +
  'bg-card p-[var(--cos-space-loose)] shadow-card';

/** `type.sectionLabel` on an h2, because each panel title is a heading. */
const PANEL_TITLE =
  'm-0 text-label font-bold uppercase tracking-label text-[var(--cos-color-text-faint)]';

/*
 * An admission number is a code, and the design system reserves mono for
 * codes - which is also what a certificate number is.
 */
const NUMBER = 'font-mono text-row-title font-semibold tracking-row-title text-foreground';

/** `=== false`: a renderer with no browser is not offline. */
function isOffline(): boolean {
  return typeof navigator !== 'undefined' && navigator.onLine === false;
}

export interface CertificatesScreenProps {
  source: CertificateSource;
  students: StudentSource;
}

export function CertificatesScreen({ source, students }: CertificatesScreenProps) {
  const { user } = useTenant();
  const t = useStrings();
  const [types, setTypes] = useState<CertificateTypeOption[] | null>(null);
  const [register, setRegister] = useState<CertificateSummary[] | null>(null);
  const [failure, setFailure] = useState<number | null>(null);
  const [issued, setIssued] = useState<CertificateSummary | null>(null);
  const [loadedAt, setLoadedAt] = useState<Date | null>(null);
  const [offline, setOffline] = useState(isOffline);

  const load = useCallback(() => {
    setFailure(null);
    source
      .list()
      .then((list) => {
        setRegister(list);
        setLoadedAt(new Date());
      })
      .catch((error: unknown) => {
        setRegister(null);
        setFailure(error instanceof CertificateError ? error.status : 0);
      });
  }, [source]);

  useEffect(load, [load]);

  // The register already on screen stays readable without a connection, with
  // the banner saying since when; back online, it is read again without
  // anybody having to ask, because the reader did nothing wrong.
  const reload = useRef(load);
  reload.current = load;
  useEffect(() => {
    if (typeof window === 'undefined') return undefined;
    const down = () => setOffline(true);
    const up = () => {
      setOffline(false);
      reload.current();
    };
    window.addEventListener('offline', down);
    window.addEventListener('online', up);
    return () => {
      window.removeEventListener('offline', down);
      window.removeEventListener('online', up);
    };
  }, []);

  useEffect(() => {
    source
      .types()
      // The form failing to load is not worth a screen state of its own:
      // the register underneath is the screen, and it still reads.
      .then(setTypes)
      .catch(() => setTypes([]));
  }, [source]);

  return (
    <div className="flex flex-col gap-[var(--cos-space-section)]">
      <header>
        <h1 className="m-0 text-page-title font-extrabold tracking-page-title">
          {t.certificates.title}
        </h1>
        <p className="mt-1 mb-0 max-w-[62ch] text-body text-muted-foreground">
          {t.certificates.lead}
        </p>
      </header>

      {/* One column below 900px: side by side, the form would be a sliver. */}
      <div className="grid grid-cols-1 items-start gap-[var(--cos-space-base)] min-[901px]:grid-cols-[minmax(300px,2fr)_minmax(280px,3fr)]">
        <IssueForm
          types={types}
          students={students}
          source={source}
          t={t}
          onIssued={(certificate) => {
            setIssued(certificate);
            load();
          }}
        />

        <Document source={source} certificate={issued} t={t} />
      </div>

      <section className={PANEL} aria-labelledby="cert-register-title">
        <h2 id="cert-register-title" className={PANEL_TITLE}>
          {t.certificates.registerTitle}
        </h2>
        <Screen
          status={registerStatus({ t, register, failure, roles: user.roles, onRetry: load })}
          {...(offline && register && loadedAt ? { offline: { since: loadedAt } } : {})}
          skeleton={
            <ul className={LIST}>
              {Array.from({ length: 3 }, (_, i) => (
                <li key={i} className={cn(ITEM, 'flex flex-col gap-2 py-[var(--cos-space-base)]')}>
                  <Skeleton width="48%" height={12} />
                  <Skeleton width="28%" height={12} />
                </li>
              ))}
            </ul>
          }
        >
          <ul className={LIST}>
            {(register ?? []).map((certificate) => (
              <li key={certificate.id} className={ITEM}>
                <RegisterRow
                  certificate={certificate}
                  source={source}
                  t={t}
                  onChanged={load}
                  onOpen={() => setIssued(certificate)}
                />
              </li>
            ))}
          </ul>
        </Screen>
      </section>
    </div>
  );
}

const LIST = 'm-0 flex list-none flex-col p-0';
const ITEM = 'border-b border-border last:border-b-0';

// -------------------------------------------------------------- the form

/**
 * Type, student, year, particulars.
 *
 * The year comes from the type's own series rather than from a date
 * picker: a school opens a numbering series per year, and offering a year
 * it has not opened is a 422 after the press. When a type has no series at
 * all the form says so and offers nothing, because the alternative is a
 * clerk filling in a form that cannot succeed.
 */
export function IssueForm({
  types,
  students,
  source,
  t,
  onIssued,
}: {
  types: CertificateTypeOption[] | null;
  students: StudentSource;
  source: CertificateSource;
  t: Strings;
  onIssued: (certificate: CertificateSummary) => void;
}) {
  const [typeId, setTypeId] = useState('');
  const [period, setPeriod] = useState('');
  const [text, setText] = useState('');
  const [found, setFound] = useState<StudentSummary[]>([]);
  const [studentId, setStudentId] = useState('');
  const [particulars, setParticulars] = useState('');
  const [sending, setSending] = useState(false);
  const [refused, setRefused] = useState<number | null>(null);

  // The same debounce as the roster: a search that fires per keystroke
  // puts eight queries behind "Aarav" and answers "Aara".
  useEffect(() => {
    const needle = text.trim();
    if (needle.length < 2) {
      setFound([]);
      return;
    }
    const timer = setTimeout(() => {
      students
        .list({ q: needle, pageSize: 8 })
        .then((page) => setFound(page.items))
        .catch(() => setFound([]));
    }, 250);
    return () => clearTimeout(timer);
  }, [text, students]);

  const type = useMemo(() => types?.find((one) => one.id === typeId) ?? null, [types, typeId]);
  const series = useMemo(
    () => type?.series.find((one) => one.period === period) ?? null,
    [type, period],
  );

  if (types === null) {
    return (
      <section className={PANEL}>
        <Skeleton width="60%" height={18} />
        <Skeleton width="80%" height={12} />
      </section>
    );
  }

  if (types.length === 0) {
    return (
      <section className={PANEL}>
        {/* A school with no types cannot issue anything, and saying so beats
            three empty pickers that look like a screen that failed. */}
        <p className="m-0 text-body">{t.certificates.noTypes}</p>
      </section>
    );
  }

  const ready = typeId !== '' && studentId !== '' && period !== '' && !sending;

  return (
    <section className={PANEL} aria-labelledby="cert-issue-title">
      <h2 id="cert-issue-title" className={PANEL_TITLE}>
        {t.certificates.issueTitle}
      </h2>

      <Select
        label={t.certificates.type}
        value={typeId}
        onChange={(next) => {
          setTypeId(next);
          // The period belonged to the old type's series. Keeping it would
          // ask for a year this type has no numbers for.
          setPeriod('');
          setRefused(null);
        }}
        placeholder={t.certificates.chooseType}
        options={types.map((one) => ({ value: one.id, label: one.name, hint: one.code }))}
      />

      {/*
        Said before the press, not after. A transfer certificate means the
        child is leaving, and the flag is the type's own rather than this
        file guessing from the word "transfer" - a school may call it a
        school leaving certificate. A transfer certificate is not an ordinary
        piece of paper, and the warning is a sentence rather than a colour.
      */}
      {type?.onLeaving ? (
        <p className="m-0 text-meta text-warning">{t.certificates.meansLeaving}</p>
      ) : null}

      {type ? (
        type.series.length === 0 ? (
          <p className="m-0 text-body text-muted-foreground">{t.certificates.noSeries(type.name)}</p>
        ) : (
          <Select
            label={t.certificates.year}
            value={period}
            onChange={(next) => {
              setPeriod(next);
              setRefused(null);
            }}
            placeholder={t.certificates.chooseYear}
            options={type.series.map((one) => ({ value: one.period, label: one.period }))}
          />
        )
      ) : null}

      <Field label={t.certificates.student}>
        <Input
          type="search"
          value={text}
          onChange={(e) => {
            setText(e.target.value);
            setStudentId('');
          }}
          placeholder={t.certificates.findStudent}
        />
      </Field>

      {found.length > 0 ? (
        <ul className="m-0 flex max-h-[200px] list-none flex-col gap-0.5 overflow-y-auto p-0">
          {found.map((student) => (
            <li key={student.id}>
              <Button
                variant="ghost"
                className={cn(
                  'h-auto w-full items-baseline justify-between rounded-chip border border-transparent',
                  'px-[var(--cos-space-tight)] py-1.5 text-left font-normal',
                  studentId === student.id && 'border-primary bg-muted',
                )}
                aria-pressed={studentId === student.id}
                onClick={() => {
                  setStudentId(student.id);
                  setText(student.fullName);
                }}
              >
                <span className="min-w-0 truncate text-body">{student.fullName}</span>
                <span className="font-mono text-meta text-[var(--cos-color-text-faint)]">
                  {student.admissionNo}
                </span>
              </Button>
            </li>
          ))}
        </ul>
      ) : null}

      <Field label={t.certificates.particulars}>
        <Textarea
          rows={3}
          value={particulars}
          onChange={(e) => setParticulars(e.target.value)}
          placeholder={t.certificates.particularsHint}
        />
      </Field>

      {/*
        The number, before anybody commits to it.

        This is what can honestly be previewed: the document itself needs a
        row, and a row is an issued certificate. Seeing the shape of the
        number is the thing a school notices at the printer otherwise.
      */}
      {series ? (
        <p className="m-0 font-mono text-meta text-foreground">
          {t.certificates.willBeNumbered(series.nextNumber)}
        </p>
      ) : null}

      {refused !== null ? (
        <p className="m-0 text-meta text-destructive" role="status">
          {refusalWords(refused, t)}
        </p>
      ) : null}

      <Button
        disabled={!ready}
        onClick={() => {
          setSending(true);
          setRefused(null);
          source
            .issue({
              studentId,
              typeId,
              period,
              particulars: readParticulars(particulars),
            })
            .then((certificate) => {
              setSending(false);
              setParticulars('');
              setStudentId('');
              setText('');
              onIssued(certificate);
            })
            .catch((error: unknown) => {
              setSending(false);
              setRefused(error instanceof CertificateError ? error.status : 0);
            });
        }}
      >
        {sending ? t.certificates.issuing : t.certificates.issue}
      </Button>
    </section>
  );
}

/**
 * "Purpose: Passport application" per line, into the jsonb the API stores.
 *
 * A free-text box rather than a fixed set of fields, because what a
 * certificate says differs per type and per school - a bonafide
 * certificate states the class the child was in on the day it was issued,
 * a transfer certificate states the date of leaving and the conduct. A
 * form with one set of boxes would be wrong for every type but one.
 *
 * Lines without a colon are kept under a plain "note", rather than
 * dropped: somebody typing a sentence should not have it silently
 * disappear off the document.
 */
export function readParticulars(text: string): Record<string, string> | undefined {
  const out: Record<string, string> = {};
  const notes: string[] = [];

  for (const line of text.split('\n')) {
    const trimmed = line.trim();
    if (!trimmed) continue;
    const at = trimmed.indexOf(':');
    if (at > 0) {
      const key = camel(trimmed.slice(0, at).trim());
      const value = trimmed.slice(at + 1).trim();
      if (key && value) out[key] = value;
      else notes.push(trimmed);
    } else {
      notes.push(trimmed);
    }
  }

  if (notes.length) out['note'] = notes.join(' ');
  return Object.keys(out).length ? out : undefined;
}

/** "Date of leaving" -> "dateOfLeaving", which is how the renderer sets it. */
function camel(label: string): string {
  const words = label.toLowerCase().split(/[^a-z0-9]+/).filter(Boolean);
  if (!words.length) return '';
  return words
    .map((word, i) => (i === 0 ? word : word.charAt(0).toUpperCase() + word.slice(1)))
    .join('');
}

// ---------------------------------------------------------- the document

/**
 * The document, shown the moment it exists.
 *
 * In a sandboxed iframe: the HTML is the school's own, but `particulars`
 * is jsonb a school types and the renderer escapes it - and a preview pane
 * that executed whatever came back would make that escaping the only thing
 * standing between a pasted script tag and this console's session.
 * Sandboxed with no allow-scripts, it is a piece of paper.
 */
export function Document({
  source,
  certificate,
  t,
}: {
  source: CertificateSource;
  certificate: CertificateSummary | null;
  t: Strings;
}) {
  const [html, setHtml] = useState<string | null>(null);
  // The status the document was refused with, or 0 for one that never
  // reached the server; null while there is no failure.
  const [failed, setFailed] = useState<number | null>(null);

  useEffect(() => {
    if (!certificate) {
      setHtml(null);
      return;
    }
    let live = true;
    setHtml(null);
    setFailed(null);
    source
      .document(certificate.id)
      .then((text) => {
        if (live) setHtml(text);
      })
      .catch((error: unknown) => {
        if (live) setFailed(error instanceof CertificateError ? error.status : 0);
      });
    return () => {
      live = false;
    };
  }, [certificate, source]);

  if (!certificate) {
    return (
      <aside className={cn(PANEL, 'border-dashed text-muted-foreground shadow-none')}>
        <p className="m-0 text-body">{t.certificates.nothingToShow}</p>
      </aside>
    );
  }

  return (
    <aside className={PANEL} aria-label={t.certificates.documentLabel}>
      <header className="flex items-center justify-between gap-[var(--cos-space-tight)]">
        <span className={cn(NUMBER, 'min-w-0 break-all')}>{certificate.number}</span>
        {certificate.cancelled ? <Badge tone="highRisk">{t.certificates.cancelled}</Badge> : null}
      </header>

      {failed !== null ? (
        <p className="m-0 text-body" role="status">
          {documentFailureWords(failed, t)}
        </p>
      ) : html === null ? (
        <Skeleton width="100%" height={220} className="rounded-inner" />
      ) : (
        <Paper html={html} title={t.certificates.documentLabel} />
      )}
    </aside>
  );
}

/**
 * The document, in a frame that cannot run anything.
 *
 * `sandbox=""` is the whole point and is why this is its own component
 * rather than four lines inline: it takes every restriction, including
 * scripts and same-origin. The renderer already escapes `particulars`,
 * which is jsonb a school types, and this is the second lock on the same
 * door - if the escaping ever slipped, a pasted script tag would still be
 * running inside an origin-less frame rather than inside this console's
 * session.
 *
 * `srcDoc` rather than `dangerouslySetInnerHTML` for the same reason: the
 * document is paper, not part of this page.
 *
 * White whatever the console's theme is: it is a piece of paper, and the
 * document inside sets its own colours. A dark surround round a white page
 * is what a print preview looks like. `text-on-ink` is the token that is
 * white in both themes, so the frame borrows it rather than writing #fff.
 */
export function Paper({ html, title }: { html: string; title: string }) {
  return (
    <iframe
      className="block min-h-[420px] w-full rounded-inner border border-border-strong bg-[var(--cos-color-text-on-ink)]"
      title={title}
      sandbox=""
      srcDoc={html}
    />
  );
}

// ---------------------------------------------------------- the register

function RegisterRow({
  certificate,
  source,
  t,
  onChanged,
  onOpen,
}: {
  certificate: CertificateSummary;
  source: CertificateSource;
  t: Strings;
  onChanged: () => void;
  onOpen: () => void;
}) {
  const [asking, setAsking] = useState(false);
  const [reason, setReason] = useState('');
  const [refused, setRefused] = useState<number | null>(null);

  return (
    <article
      className="grid grid-cols-1 items-start gap-[var(--cos-space-base)] py-[var(--cos-space-base)] min-[901px]:grid-cols-[minmax(0,1fr)_auto]"
      data-cancelled={certificate.cancelled ? 'true' : undefined}
    >
      {/* Greyed, not hidden. A cancelled certificate keeps its number and
          stays in the register, so the paper somebody is holding still
          matches a row. */}
      <div className={cn('flex min-w-0 flex-col gap-0.5', certificate.cancelled && 'opacity-[0.66]')}>
        <span className={cn(NUMBER, 'break-all')}>{certificate.number}</span>
        <span className="text-meta text-[var(--cos-color-text-faint)]">
          {certificate.typeName} · {certificate.studentName} · {certificate.issuedOn}
        </span>
        {/* A cancelled one keeps its number and its reason. Never deleted:
            the paper somebody is holding still matches a row. */}
        {certificate.cancelledReason ? (
          <span className="text-meta text-destructive">
            {t.certificates.cancelledFor(certificate.cancelledReason)}
          </span>
        ) : null}
      </div>

      <div className="flex justify-start min-[901px]:justify-end">
        {asking ? (
          <form
            className="flex min-w-[260px] flex-col gap-[var(--cos-space-tight)]"
            onSubmit={(e) => {
              e.preventDefault();
              if (!reason.trim()) return;
              setRefused(null);
              source
                .cancel(certificate.id, reason.trim())
                .then(() => {
                  setAsking(false);
                  setReason('');
                  onChanged();
                })
                .catch((error: unknown) => {
                  setRefused(error instanceof CertificateError ? error.status : 0);
                });
            }}
          >
            <Field label={t.certificates.whyCancel}>
              <Input value={reason} onChange={(e) => setReason(e.target.value)} autoFocus />
            </Field>
            {refused !== null ? (
              <p className="m-0 text-meta text-destructive" role="status">
                {cancelRefusalWords(refused, t)}
              </p>
            ) : null}
            <div className={BUTTONS}>
              <Button type="submit" variant="destructive" disabled={!reason.trim()}>
                {t.certificates.confirmCancel}
              </Button>
              <Button variant="secondary" onClick={() => setAsking(false)}>
                {t.certificates.cancel}
              </Button>
            </div>
          </form>
        ) : (
          <div className={BUTTONS}>
            <Button variant="secondary" onClick={onOpen}>
              {t.certificates.view}
            </Button>
            {certificate.cancelled ? null : (
              <Button variant="destructive" onClick={() => setAsking(true)}>
                {t.certificates.cancelIt}
              </Button>
            )}
          </div>
        )}
      </div>
    </article>
  );
}

const BUTTONS = 'flex flex-wrap justify-start gap-[var(--cos-space-tight)] min-[901px]:justify-end';

// ------------------------------------------------------------- the states

/**
 * What the server refused, in words.
 *
 * 422 is the one a clerk can act on: the school has not opened a numbering
 * series for that year, which somebody has to do before anything can be
 * issued. Saying "something went wrong" would send them to the helpdesk
 * for a thing their own office fixes.
 */
export function refusalWords(status: number, t: Strings): string {
  if (status === 422) return t.certificates.noSeriesForYear;
  if (status === 404) return t.certificates.noSuchStudent;
  if (status === 403) return t.certificates.cannotIssue;
  return t.certificates.issueFailed;
}

/**
 * Why a cancellation was refused, in words.
 *
 * A 403 is not a fault and is not worth a retry: the role reads the
 * register only, or the certificate is about a child outside the sections
 * it covers. The API answers both with the same status, so the sentence
 * names both rather than guessing which.
 */
export function cancelRefusalWords(status: number, t: Strings): string {
  if (status === 409) return t.certificates.alreadyCancelled;
  if (status === 403) return t.certificates.cannotCancel;
  return t.certificates.cancelFailed;
}

/**
 * Why the document could not be shown. A 403 is reach - the register lists
 * only what this role reaches, so it means the reach changed under an open
 * screen - and says so instead of offering a fault to retry.
 */
export function documentFailureWords(status: number, t: Strings): string {
  return status === 403 ? t.certificates.documentNotAllowed : t.certificates.documentFailed;
}

export function registerStatus({
  t,
  register,
  failure,
  roles,
  onRetry,
}: {
  t: Strings;
  register: CertificateSummary[] | null;
  failure: number | null;
  roles: readonly string[];
  onRetry: () => void;
}): ScreenStatus {
  if (failure !== null) {
    if (failure === 403) {
      return {
        kind: 'noPermission',
        module: t.certificates.title.toLowerCase(),
        roles: [...roles],
        onRefused: () => undefined,
      };
    }
    return {
      kind: 'error',
      what: t.certificates.registerFailed,
      wrote: 'nothing',
      traceId: `web_${Date.now().toString(36)}`,
      onRetry,
    };
  }

  if (!register) return { kind: 'loading' };

  if (register.length === 0) {
    return {
      kind: 'empty',
      what: t.certificates.noneIssued,
      action: t.certificates.refresh,
      onAction: onRetry,
    };
  }

  return { kind: 'ready' };
}
