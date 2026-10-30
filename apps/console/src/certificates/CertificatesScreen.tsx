import { useCallback, useEffect, useMemo, useState } from 'react';
import { Screen } from '../components/index.js';
import { Badge, Button, Select, Skeleton } from '../ui/index.js';
import type { ScreenStatus } from '../components/index.js';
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
 */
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

  const load = useCallback(() => {
    setFailure(null);
    source
      .list()
      .then(setRegister)
      .catch((error: unknown) => {
        setRegister(null);
        setFailure(error instanceof CertificateError ? error.status : 0);
      });
  }, [source]);

  useEffect(load, [load]);

  useEffect(() => {
    source
      .types()
      // The form failing to load is not worth a screen state of its own:
      // the register underneath is the screen, and it still reads.
      .then(setTypes)
      .catch(() => setTypes([]));
  }, [source]);

  return (
    <div className="cert">
      <header className="cert-head">
        <h1 className="ais-type-page-title">{t.certificates.title}</h1>
        <p className="cert-lead ais-type-body">{t.certificates.lead}</p>
      </header>

      <div className="cert-body">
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

      <section className="cert-register" aria-labelledby="cert-register-title">
        <h2 id="cert-register-title" className="ais-type-section-label cert-panel-title">
          {t.certificates.registerTitle}
        </h2>
        <Screen
          status={registerStatus({ t, register, failure, roles: user.roles, onRetry: load })}
          skeleton={
            <ul className="cert-list">
              {Array.from({ length: 3 }, (_, i) => (
                <li key={i} className="cert-item">
                  <Skeleton style={{ width: '48%', height: 12 }} />
                  <Skeleton style={{ width: '28%', height: 12 }} />
                </li>
              ))}
            </ul>
          }
        >
          <ul className="cert-list">
            {(register ?? []).map((certificate) => (
              <li key={certificate.id} className="cert-item">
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
      <section className="cert-form">
        <Skeleton style={{ width: '60%', height: 18 }} />
        <Skeleton style={{ width: '80%', height: 12 }} />
      </section>
    );
  }

  if (types.length === 0) {
    return (
      <section className="cert-form">
        {/* A school with no types cannot issue anything, and saying so beats
            three empty pickers that look like a screen that failed. */}
        <p className="ais-type-body">{t.certificates.noTypes}</p>
      </section>
    );
  }

  const ready = typeId !== '' && studentId !== '' && period !== '' && !sending;

  return (
    <section className="cert-form" aria-labelledby="cert-issue-title">
      <h2 id="cert-issue-title" className="ais-type-section-label cert-panel-title">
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
        school leaving certificate.
      */}
      {type?.onLeaving ? (
        <p className="cert-leaving ais-type-meta">{t.certificates.meansLeaving}</p>
      ) : null}

      {type ? (
        type.series.length === 0 ? (
          <p className="cert-noseries ais-type-body">{t.certificates.noSeries(type.name)}</p>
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

      <label className="cert-field">
        <span className="ais-type-meta">{t.certificates.student}</span>
        <input
          className="cert-input ais-type-body"
          type="search"
          value={text}
          onChange={(e) => {
            setText(e.target.value);
            setStudentId('');
          }}
          placeholder={t.certificates.findStudent}
        />
      </label>

      {found.length > 0 ? (
        <ul className="cert-found">
          {found.map((student) => (
            <li key={student.id}>
              <button
                type="button"
                className={studentId === student.id ? 'cert-pick cert-pick--on' : 'cert-pick'}
                aria-pressed={studentId === student.id}
                onClick={() => {
                  setStudentId(student.id);
                  setText(student.fullName);
                }}
              >
                <span className="ais-type-body">{student.fullName}</span>
                <span className="cert-admission ais-type-meta">{student.admissionNo}</span>
              </button>
            </li>
          ))}
        </ul>
      ) : null}

      <label className="cert-field">
        <span className="ais-type-meta">{t.certificates.particulars}</span>
        <textarea
          className="cert-input ais-type-body"
          rows={3}
          value={particulars}
          onChange={(e) => setParticulars(e.target.value)}
          placeholder={t.certificates.particularsHint}
        />
      </label>

      {/*
        The number, before anybody commits to it.

        This is what can honestly be previewed: the document itself needs a
        row, and a row is an issued certificate. Seeing the shape of the
        number is the thing a school notices at the printer otherwise.
      */}
      {series ? (
        <p className="cert-number ais-type-meta">
          {t.certificates.willBeNumbered(series.nextNumber)}
        </p>
      ) : null}

      {refused !== null ? (
        <p className="cert-refused ais-type-meta" role="status">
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
      <aside className="cert-doc cert-doc--empty">
        <p className="ais-type-body">{t.certificates.nothingToShow}</p>
      </aside>
    );
  }

  return (
    <aside className="cert-doc" aria-label={t.certificates.documentLabel}>
      <header className="cert-doc-head">
        <span className="cert-doc-number ais-type-row-title">{certificate.number}</span>
        {certificate.cancelled ? <Badge tone="highRisk">{t.certificates.cancelled}</Badge> : null}
      </header>

      {failed !== null ? (
        <p className="ais-type-body" role="status">
          {documentFailureWords(failed, t)}
        </p>
      ) : html === null ? (
        <Skeleton style={{ width: '100%', height: 220 }} />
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
 */
export function Paper({ html, title }: { html: string; title: string }) {
  return <iframe className="cert-frame" title={title} sandbox="" srcDoc={html} />;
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
    <article className="cert-row" data-cancelled={certificate.cancelled ? 'true' : undefined}>
      <div className="cert-what">
        <span className="cert-number ais-type-row-title">{certificate.number}</span>
        <span className="ais-type-meta">
          {certificate.typeName} · {certificate.studentName} · {certificate.issuedOn}
        </span>
        {/* A cancelled one keeps its number and its reason. Never deleted:
            the paper somebody is holding still matches a row. */}
        {certificate.cancelledReason ? (
          <span className="cert-cancelled-why ais-type-meta">
            {t.certificates.cancelledFor(certificate.cancelledReason)}
          </span>
        ) : null}
      </div>

      <div className="cert-act">
        {asking ? (
          <form
            className="cert-cancel"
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
            <label className="cert-field">
              <span className="ais-type-meta">{t.certificates.whyCancel}</span>
              <input
                className="cert-input ais-type-body"
                value={reason}
                onChange={(e) => setReason(e.target.value)}
                autoFocus
              />
            </label>
            {refused !== null ? (
              <p className="cert-refused ais-type-meta" role="status">
                {cancelRefusalWords(refused, t)}
              </p>
            ) : null}
            <div className="cert-buttons">
              <Button type="submit" variant="destructive" disabled={!reason.trim()}>
                {t.certificates.confirmCancel}
              </Button>
              <Button variant="secondary" onClick={() => setAsking(false)}>
                {t.certificates.cancel}
              </Button>
            </div>
          </form>
        ) : (
          <div className="cert-buttons">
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
