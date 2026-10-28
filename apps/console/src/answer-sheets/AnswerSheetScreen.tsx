import { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import { AnimatePresence, motion } from 'framer-motion';
import { RefreshCw, ScanLine, Sparkles, Upload } from 'lucide-react';
import { Screen, Skeleton, type ScreenStatus } from '../components/index.js';
import { Badge, Button, Card, CardTitle, SectionLabel } from '../ui/index.js';
import { useTenant } from '../shell/tenant-context.js';
import { useModules } from '../shell/modules-context.js';
import { useStrings } from '../i18n/context.js';
import type { Strings } from '../i18n/strings.js';
import { claudeAddonOn, claudeCapReached } from '../exams/draft.js';
import { levelOf, isOffline } from '../exams/studio.js';
import type { ExamDetail, ExamSummary, PaperSummary } from '../exams/exams.source.js';
import { canScan, flaggedFirst, sheetRefusal, skipRefusal, type SheetRefusal } from './rules.js';
import { Refusal, SheetReview } from './SheetReview.js';
import {
  SheetsError,
  type AnswerSheetQueue,
  type AnswerSheetSkipped,
  type MarkRow,
  type SheetsSource,
} from './sheets.source.js';
import type { AcademicYearView } from '../exams/exams.source.js';

/**
 * Answer sheets: upload scans for a signed-off paper, have Claude read them,
 * and check what it read against the page (S4-WEB-18; the API is S4-AI-05).
 *
 * Three parts on one screen. Uploading needs a paper and its section and shows
 * each pupil's sheet as it goes. The read is a button, because every read is
 * paid for out of the school's monthly limit. The review queue draws the
 * flagged reads first, each with its scan, and a named teacher confirms or
 * rejects every one. The model proposes; nothing is a mark until that press.
 *
 * Reading and deciding need the school's Claude add-on, which is a property of
 * the school and not an error: with it off, uploads and the queue still work
 * and the read says why it cannot be asked for.
 */
type Upload =
  | { phase: 'uploading' }
  | { phase: 'uploaded'; scanId: string }
  | { phase: 'failed'; refusal: SheetRefusal };

export function AnswerSheetScreen({
  source,
  initialPaperId,
}: {
  source: SheetsSource;
  initialPaperId?: string | undefined;
}) {
  const t = useStrings();
  const t2 = t.sheets;
  const { user } = useTenant();
  const modules = useModules();
  const writer = canScan(levelOf(modules));
  const addonOn = claudeAddonOn(modules);
  const capped = claudeCapReached(modules);

  const [exams, setExams] = useState<ExamSummary[] | null>(null);
  const [failure, setFailure] = useState<number | null>(null);
  const [offline, setOffline] = useState(isOffline);
  const [loadedAt, setLoadedAt] = useState<Date | null>(null);

  const [examId, setExamId] = useState('');
  const [exam, setExam] = useState<ExamDetail | null>(null);
  const [paperId, setPaperId] = useState(initialPaperId ?? '');
  const [roster, setRoster] = useState<MarkRow[] | null>(null);
  const [academic, setAcademic] = useState<AcademicYearView | null>(null);
  const [sectionId, setSectionId] = useState('');
  const [queue, setQueue] = useState<AnswerSheetQueue | null>(null);
  const [queueFailure, setQueueFailure] = useState<number | null>(null);

  const [uploads, setUploads] = useState<Record<string, Upload>>({});
  const [skipped, setSkipped] = useState<AnswerSheetSkipped[]>([]);
  const [reading, setReading] = useState(false);
  const [readNote, setReadNote] = useState<{ read: number; skipped: number; remaining: number } | null>(null);
  const [refusal, setRefusal] = useState<SheetRefusal | null>(null);
  const [decided, setDecided] = useState<string | null>(null);
  const [paperFailure, setPaperFailure] = useState<number | null>(null);
  const paperRef = useRef(paperId);
  paperRef.current = paperId;

  useEffect(() => {
    const down = () => setOffline(true);
    const up = () => setOffline(false);
    window.addEventListener('offline', down);
    window.addEventListener('online', up);
    return () => {
      window.removeEventListener('offline', down);
      window.removeEventListener('online', up);
    };
  }, []);

  const loadExams = useCallback(() => {
    setFailure(null);
    setExams(null);
    source.exams().then(
      (list) => {
        setExams(list);
        setLoadedAt(new Date());
      },
      (error: unknown) => setFailure(error instanceof SheetsError ? error.status : 0),
    );
  }, [source]);

  useEffect(() => {
    if (writer) loadExams();
  }, [writer, loadExams]);

  // A link with ?paper= names a paper and not its exam: find the exam from the paper.
  useEffect(() => {
    if (!initialPaperId || !exams || examId !== '') return;
    let live = true;
    source.paper(initialPaperId).then(
      (paper) => {
        if (live) setExamId(paper.examId);
      },
      () => undefined,
    );
    return () => {
      live = false;
    };
  }, [source, initialPaperId, exams, examId]);

  useEffect(() => {
    if (!writer || !examId) {
      setExam(null);
      return undefined;
    }
    let live = true;
    source.exam(examId).then(
      (detail) => {
        if (!live) return;
        setExam(detail);
        setPaperId((current) => {
          if (current && detail.papers.some((p) => p.id === current)) return current;
          const signed = detail.papers.filter((p) => p.status === 'signed_off');
          return signed.length === 1 ? (signed[0]?.id ?? '') : '';
        });
      },
      () => {
        if (live) setExam(null);
      },
    );
    return () => {
      live = false;
    };
  }, [source, writer, examId]);

  useEffect(() => {
    if (!writer) return;
    source.academic().then(setAcademic, () => undefined);
  }, [source, writer]);

  const loadQueue = useCallback(
    (id: string) => {
      setQueueFailure(null);
      source.queue(id).then(
        (q) => {
          if (paperRef.current === id) setQueue({ ...q, items: flaggedFirst(q.items) });
        },
        (error: unknown) => {
          if (paperRef.current === id) setQueueFailure(error instanceof SheetsError ? error.status : 0);
        },
      );
    },
    [source],
  );

  // Only a signed-off paper of the chosen exam has sheets; until the exam is known a linked paper waits.
  const ready = paperId !== '' && exam?.papers.find((p) => p.id === paperId)?.status === 'signed_off';

  useEffect(() => {
    setRoster(null);
    setQueue(null);
    setUploads({});
    setSkipped([]);
    setReadNote(null);
    setRefusal(null);
    setDecided(null);
    setPaperFailure(null);
    setSectionId('');
    if (!writer || !paperId) return undefined;
    if (!ready) return undefined;
    let live = true;
    source.roster(paperId).then(
      (rows) => {
        if (live) setRoster(rows);
      },
      (error: unknown) => {
        if (live) setPaperFailure(error instanceof SheetsError ? error.status : 0);
      },
    );
    loadQueue(paperId);
    return () => {
      live = false;
    };
  }, [source, writer, paperId, ready, loadQueue]);

  const sections = useMemo(() => {
    const names = new Map<string, string>();
    for (const klass of academic?.classes ?? []) {
      for (const section of klass.sections) names.set(section.id, `${klass.name} ${section.name}`);
    }
    return names;
  }, [academic]);

  const sectionIds = useMemo(
    () => [...new Set((roster ?? []).map((r) => r.sectionId).filter((id): id is string => id !== null))],
    [roster],
  );
  const shown = useMemo(
    () => (roster ?? []).filter((r) => sectionId === '' || r.sectionId === sectionId),
    [roster, sectionId],
  );

  const upload = async (row: MarkRow, file: File) => {
    if (offline) {
      setUploads((u) => ({ ...u, [row.studentId]: { phase: 'failed', refusal: 'offline' } }));
      return;
    }
    setUploads((u) => ({ ...u, [row.studentId]: { phase: 'uploading' } }));
    try {
      const scan = await source.upload(paperId, row.studentId, file);
      setUploads((u) => ({ ...u, [row.studentId]: { phase: 'uploaded', scanId: scan.id } }));
    } catch (error: unknown) {
      const status = error instanceof SheetsError ? error.status : 0;
      const code = error instanceof SheetsError ? error.code : '';
      setUploads((u) => ({
        ...u,
        [row.studentId]: { phase: 'failed', refusal: sheetRefusal(status, code, 'upload') },
      }));
    }
  };

  const readAll = async () => {
    if (offline) {
      setRefusal('offline');
      return;
    }
    setReading(true);
    setRefusal(null);
    setReadNote(null);
    try {
      const result = await source.read(paperId);
      setSkipped(result.skipped);
      setReadNote({ read: result.read.length, skipped: result.skipped.length, remaining: result.remaining });
      loadQueue(paperId);
    } catch (error: unknown) {
      const status = error instanceof SheetsError ? error.status : 0;
      const code = error instanceof SheetsError ? error.code : '';
      setRefusal(sheetRefusal(status, code, 'read'));
    } finally {
      setReading(false);
    }
  };

  const onDecided = (proposalId: string, message: string) => {
    setDecided(message);
    setQueue((q) =>
      q
        ? {
            ...q,
            open: Math.max(0, q.open - 1),
            needsReview: Math.max(0, q.needsReview - (q.items.find((i) => i.proposalId === proposalId)?.needsReview ? 1 : 0)),
            items: q.items.filter((i) => i.proposalId !== proposalId),
          }
        : q,
    );
  };

  const status: ScreenStatus = sheetsStatus({
    t,
    exams,
    failure,
    offline,
    roles: user.roles,
    writer,
    onRetry: loadExams,
  });

  const paper: PaperSummary | undefined = exam?.papers.find((p) => p.id === paperId);
  const signedOff = paper?.status === 'signed_off';
  const attempted = Object.values(uploads);
  const uploadedCount = attempted.filter((u) => u.phase === 'uploaded').length;
  const readable = uploadedCount > 0 || (queue?.unread ?? 0) > 0;
  const nameOf = (studentId: string) => roster?.find((r) => r.studentId === studentId)?.studentName ?? studentId;

  return (
    <div className="flex flex-col gap-[var(--ais-space-base)]" data-screen="answer-sheets">
      <header className="flex flex-wrap items-end justify-between gap-3">
        <span className="min-w-0">
          <h1 className="m-0 text-page-title font-extrabold tracking-page-title">{t2.title}</h1>
          <p className="m-0 mt-1 text-body text-muted-foreground">{t2.lead}</p>
        </span>
      </header>

      <Screen
        status={status}
        {...(offline && exams && loadedAt ? { offline: { since: loadedAt } } : {})}
        skeleton={<SheetsSkeleton />}
      >
        {exams ? (
          <>
            <Card className="flex flex-wrap items-end gap-[var(--ais-space-base)]" data-part="pickers">
              <Picker label={t2.examLabel} id="sheets-exam" value={examId} onChange={(v) => { setExamId(v); setPaperId(''); }}>
                <option value="">{t2.pickExam}</option>
                {exams.map((e) => (
                  <option key={e.id} value={e.id}>
                    {e.name} · {e.className}
                  </option>
                ))}
              </Picker>
              {exam ? (
                <Picker label={t2.paperLabel} id="sheets-paper" value={paperId} onChange={setPaperId}>
                  <option value="">{t2.pickPaper}</option>
                  {exam.papers.map((p) => (
                    <option key={p.id} value={p.id} disabled={p.status !== 'signed_off'}>
                      {p.subjectName}
                      {p.setLabel ? ` ${p.setLabel}` : ''}
                    </option>
                  ))}
                </Picker>
              ) : null}
              {roster && sectionIds.length > 1 ? (
                <Picker label={t2.sectionLabel} id="sheets-section" value={sectionId} onChange={setSectionId}>
                  <option value="">{t2.allSections}</option>
                  {sectionIds.map((id) => (
                    <option key={id} value={id}>
                      {sections.get(id) ?? id.slice(0, 8)}
                    </option>
                  ))}
                </Picker>
              ) : null}
            </Card>

            {exams.length === 0 ? (
              <p className="m-0 text-body text-muted-foreground" data-part="no-exams">
                {t2.noExams}
              </p>
            ) : null}
            {exam && exam.papers.length === 0 ? (
              <p className="m-0 text-body text-muted-foreground" data-part="no-papers">
                {t2.noPapers}
              </p>
            ) : null}
            {exam && exam.papers.length > 0 && !exam.papers.some((p) => p.status === 'signed_off') ? (
              <p className="m-0 text-body text-muted-foreground" data-part="not-signed-off">
                {t2.noSignedOff}
              </p>
            ) : null}
            {offline ? (
              <p role="status" className="m-0 text-meta text-muted-foreground" data-part="offline">
                {t2.offlineBanner}
              </p>
            ) : null}

            {paperId && signedOff ? (
              <>
                {paperFailure !== null ? (
                  <p role="alert" className="m-0 text-body text-foreground" data-part="paper-failed">
                    {paperFailure === 0 ? t2.refusals.offline : paperFailure === 403 ? t2.refusals.permission : t2.loadFailed}
                  </p>
                ) : null}

                <Card className="flex flex-col gap-[var(--ais-space-base)]" data-part="upload">
                  <SectionLabel>{t2.uploadTitle}</SectionLabel>
                  <p className="m-0 text-body text-muted-foreground">{t2.uploadLead}</p>
                  {attempted.length > 0 ? (
                    <div className="flex flex-col gap-1" data-part="progress">
                      <span className="text-meta tabular-nums" role="status">
                        {t2.progress(uploadedCount, attempted.length)}
                      </span>
                      <progress
                        className="h-2 w-full"
                        max={attempted.length}
                        value={uploadedCount}
                        aria-label={t2.progress(uploadedCount, attempted.length)}
                      />
                    </div>
                  ) : null}
                  {roster === null && paperFailure === null ? (
                    <div className="flex flex-col gap-2" data-part="roster-loading" role="status">
                      <Skeleton width="70%" height={14} />
                      <Skeleton width="90%" height={14} />
                      <Skeleton width="80%" height={14} />
                    </div>
                  ) : shown.length === 0 && roster ? (
                    <p className="m-0 text-body text-muted-foreground" data-part="no-pupils">
                      {t2.noPupils}
                    </p>
                  ) : (
                    <ul className="m-0 flex list-none flex-col gap-1 p-0" data-part="roster">
                      {shown.map((row) => (
                        <PupilRow
                          key={row.studentId}
                          t={t}
                          row={row}
                          upload={uploads[row.studentId]}
                          skip={skipped.find((s) => s.studentId === row.studentId)}
                          inQueue={queue?.items.some((i) => i.studentId === row.studentId) ?? false}
                          disabled={offline}
                          onFile={(file) => void upload(row, file)}
                        />
                      ))}
                    </ul>
                  )}
                </Card>

                <Card className="flex flex-col gap-[var(--ais-space-tight)]" data-part="read" data-addon={addonOn ? 'on' : 'off'}>
                  <SectionLabel>{t2.readAll}</SectionLabel>
                  {!addonOn ? (
                    <div className="flex flex-col gap-1" data-part="addon-off">
                      <strong className="text-body">{t2.addonOffTitle}</strong>
                      <p className="m-0 text-body text-muted-foreground" role="status">
                        {t2.refusals.addonOff}
                      </p>
                    </div>
                  ) : capped ? (
                    <p className="m-0 text-body text-muted-foreground" role="status" data-part="cap-reached">
                      {t2.refusals.capReached}
                    </p>
                  ) : (
                    <>
                      <p className="m-0 text-body text-muted-foreground">{t2.readLead}</p>
                      {reading ? (
                        <div className="flex flex-col gap-2" data-part="read-loading" role="status" aria-label={t2.reading}>
                          <Skeleton width="60%" height={14} />
                          <Skeleton width="90%" height={12} />
                          <p className="m-0 text-meta text-muted-foreground">{t2.reading}</p>
                        </div>
                      ) : null}
                      <span>
                        <Button size="sm" disabled={reading || offline || !readable} onClick={() => void readAll()} data-action="read">
                          <Sparkles aria-hidden="true" />
                          {t2.readAll}
                        </Button>
                      </span>
                      {!readable ? <p className="m-0 text-meta text-muted-foreground">{t2.readNothing}</p> : null}
                    </>
                  )}
                  {refusal ? <Refusal t={t} refusal={refusal} /> : null}
                  {readNote ? (
                    <p className="m-0 text-body" role="status" data-part="read-done">
                      {t2.readDone(readNote.read, readNote.skipped)}
                      {readNote.remaining > 0 ? ` · ${t2.remaining(readNote.remaining)}` : ''}
                    </p>
                  ) : null}
                  {skipped.length > 0 ? (
                    <div className="flex flex-col gap-1" data-part="skipped">
                      <strong className="text-body">{t2.skippedTitle}</strong>
                      <ul className="m-0 flex list-none flex-col gap-1 p-0">
                        {skipped.map((s) => {
                          const why = skipRefusal(s.code);
                          return (
                            <li key={s.scanId} className="text-body" data-skipped={s.studentId} data-code={s.code}>
                              <strong>{nameOf(s.studentId)}</strong>{' '}
                              {why ? <Refusal t={t} refusal={why} role="status" /> : <span>{s.reason}</span>}
                            </li>
                          );
                        })}
                      </ul>
                    </div>
                  ) : null}
                </Card>

                <section className="flex flex-col gap-[var(--ais-space-base)]" aria-label={t2.queueTitle} data-part="queue">
                  <header className="flex flex-wrap items-center gap-2">
                    <h2 className="m-0 text-card-title font-bold">{t2.queueTitle}</h2>
                    {queue ? (
                      <span className="text-meta text-muted-foreground tabular-nums" data-part="queue-counts">
                        {t2.queueCounts(queue.open, queue.needsReview, queue.unread)}
                      </span>
                    ) : null}
                    <Button variant="ghost" size="sm" className="ml-auto" onClick={() => loadQueue(paperId)} data-action="refresh">
                      <RefreshCw aria-hidden="true" />
                      {t2.refresh}
                    </Button>
                  </header>
                  {decided ? (
                    <p className="m-0 text-body" role="status" data-part="decided">
                      {decided}
                    </p>
                  ) : null}
                  {queueFailure !== null ? (
                    <p role="alert" className="m-0 text-body text-foreground" data-part="queue-error">
                      {queueFailure === 0
                        ? t2.refusals.offline
                        : queueFailure === 403
                          ? t2.refusals.permission
                          : t2.refusals.plain}
                    </p>
                  ) : queue === null ? (
                    <div className="flex flex-col gap-2" data-part="queue-loading" role="status">
                      <Skeleton width="40%" height={16} />
                      <Skeleton width="100%" height={180} />
                    </div>
                  ) : queue.items.length === 0 ? (
                    <Card className="flex flex-col items-start gap-1" data-part="queue-empty">
                      <CardTitle>{t2.queueEmpty}</CardTitle>
                      <p className="m-0 text-body text-muted-foreground">{t2.queueEmptyHint}</p>
                    </Card>
                  ) : (
                    <ul className="m-0 flex list-none flex-col gap-[var(--ais-space-base)] p-0" data-part="queue-list">
                      <AnimatePresence initial={false}>
                        {queue.items.map((read) => (
                          <SheetReview
                            key={read.proposalId}
                            t={t}
                            source={source}
                            read={read}
                            canWrite={writer}
                            offline={offline}
                            onDecided={onDecided}
                            onStale={() => loadQueue(paperId)}
                          />
                        ))}
                      </AnimatePresence>
                    </ul>
                  )}
                </section>
              </>
            ) : null}
          </>
        ) : null}
      </Screen>
    </div>
  );
}

/** Which of the five states the screen is in. Offline is the banner above the content, not a state. */
export function sheetsStatus({
  t,
  exams,
  failure,
  offline,
  roles,
  writer,
  onRetry,
}: {
  t: Strings;
  exams: readonly ExamSummary[] | null;
  failure: number | null;
  offline: boolean;
  roles: readonly string[];
  writer: boolean;
  onRetry: () => void;
}): ScreenStatus {
  if (!writer || failure === 403) {
    return { kind: 'noPermission', module: t.sheets.module, roles: [...roles], onRefused: () => undefined };
  }
  if (failure !== null) {
    return {
      kind: 'error',
      what: offline || failure === 0 ? t.sheets.loadOffline : t.sheets.loadFailed,
      wrote: 'nothing',
      traceId: `web_${Date.now().toString(36)}`,
      onRetry,
    };
  }
  if (exams === null) return { kind: 'loading' };
  if (exams.length === 0) {
    return { kind: 'empty', what: t.sheets.noExams, action: t.sheets.refresh, onAction: onRetry };
  }
  return { kind: 'ready' };
}

function Picker({
  label,
  id,
  value,
  onChange,
  children,
}: {
  label: string;
  id: string;
  value: string;
  onChange: (value: string) => void;
  children: React.ReactNode;
}) {
  return (
    <span className="flex min-w-48 flex-col gap-1">
      <label htmlFor={id} className="text-meta font-semibold text-muted-foreground">
        {label}
      </label>
      <select
        id={id}
        value={value}
        onChange={(event) => onChange(event.target.value)}
        className="h-9 rounded-chip border border-input bg-card px-3 text-body text-foreground shadow-card focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring"
      >
        {children}
      </select>
    </span>
  );
}

function PupilRow({
  t,
  row,
  upload,
  skip,
  inQueue,
  disabled,
  onFile,
}: {
  t: Strings;
  row: MarkRow;
  upload: Upload | undefined;
  skip: AnswerSheetSkipped | undefined;
  inQueue: boolean;
  disabled: boolean;
  onFile: (file: File) => void;
}) {
  const t2 = t.sheets;
  const state: keyof Strings['sheets']['status'] = inQueue
    ? 'read'
    : skip
      ? 'skipped'
      : (upload?.phase ?? 'waiting');
  const tone = state === 'read' || state === 'uploaded' ? 'paid' : state === 'failed' || state === 'skipped' ? 'highRisk' : 'skipped';
  const id = `scan-${row.studentId}`;
  return (
    <motion.li
      layout="position"
      initial={{ opacity: 0 }}
      animate={{ opacity: 1 }}
      transition={{ duration: 0.18 }}
      className="flex flex-wrap items-center gap-2 rounded-inner border border-border px-3 py-2"
      data-pupil={row.studentId}
      data-state={state}
    >
      <span className="min-w-0 flex-1">
        <span className="text-body font-semibold">{row.studentName}</span>{' '}
        <span className="text-meta text-muted-foreground">{row.admissionNo}</span>
      </span>
      <Badge tone={tone} data-part="status">
        {t2.status[state]}
      </Badge>
      <label
        htmlFor={id}
        className="inline-flex h-8 cursor-pointer items-center gap-1.5 rounded-chip border border-border-strong bg-card px-3 text-body font-medium aria-disabled:opacity-50"
        aria-disabled={disabled || upload?.phase === 'uploading'}
      >
        {upload?.phase === 'uploaded' ? <ScanLine aria-hidden="true" className="size-4" /> : <Upload aria-hidden="true" className="size-4" />}
        {upload?.phase === 'uploaded' ? t2.replaceScan : t2.chooseScan}
      </label>
      <input
        id={id}
        type="file"
        accept="image/jpeg,image/png,image/webp,application/pdf"
        className="sr-only"
        aria-label={t2.scanFor(row.studentName)}
        disabled={disabled || upload?.phase === 'uploading'}
        onChange={(event) => {
          const file = event.target.files?.[0];
          event.target.value = '';
          if (file) onFile(file);
        }}
      />
      {upload?.phase === 'failed' ? (
        <span className="basis-full">
          <Refusal t={t} refusal={upload.refusal} />
        </span>
      ) : null}
    </motion.li>
  );
}

function SheetsSkeleton() {
  return (
    <div className="flex flex-col gap-[var(--ais-space-base)]" data-part="sheets-loading">
      <Card className="flex gap-4">
        <Skeleton width="30%" height={36} />
        <Skeleton width="30%" height={36} />
      </Card>
      <Card className="flex flex-col gap-2">
        <Skeleton width="20%" height={12} />
        <Skeleton width="90%" height={14} />
        <Skeleton width="85%" height={14} />
        <Skeleton width="88%" height={14} />
      </Card>
      <Card className="flex flex-col gap-2">
        <Skeleton width="25%" height={16} />
        <Skeleton width="100%" height={180} />
      </Card>
    </div>
  );
}
