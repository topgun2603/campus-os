import { useState } from 'react';
import { AnimatePresence, motion } from 'framer-motion';
import { FileText, Pencil, Plus, Trash2 } from 'lucide-react';
import { Badge, Button, Field, Input, Select, Textarea } from '../../ui/index.js';
import { FormDialog } from '../../ui/form-dialog.js';
import { FilePreview } from '../../ui/file-preview.js';
import type { PreviewTarget } from '../../ui/file-preview.js';
import { useStrings } from '../../i18n/context.js';
import type { Strings } from '../../i18n/strings.js';
import { Part, Row, Rows, useDay } from './Part.js';
import { AwardWriteError } from './profile.source.js';
import type { AwardView, CreateAward, ProfileSource, UpdateAward } from './profile.source.js';

/**
 * The profile's Awards tab (S4-WEB-95): the child's awards by year, and, for
 * someone who may write student records, adding, correcting and removing them
 * in dialogs.
 *
 * Who may write is decided by the caller from the reader's student_records
 * level - the same answer that offers Edit on the header - and the server
 * decides again on every write. A refusal is shown in the API's own words
 * inside the dialog that asked. After any change the list is read afresh
 * rather than patched in place, so what is drawn is what the server holds,
 * and a status line says what changed.
 */

export const CATEGORIES = ['academic', 'sports', 'arts', 'conduct', 'other'] as const;
export const LEVELS = ['class', 'school', 'district', 'state', 'national', 'international'] as const;
const CERTIFICATE_TYPES = ['application/pdf', 'image/jpeg', 'image/png', 'image/webp'];
const MAX_CERTIFICATE_BYTES = 5 * 1024 * 1024;

/** Newest first, grouped by academic year, the latest year first. */
export function awardsByYear(awards: readonly AwardView[]): { year: string; items: AwardView[] }[] {
  const sorted = [...awards].sort((a, b) => b.awardedOn.localeCompare(a.awardedOn));
  const years = new Map<string, AwardView[]>();
  for (const a of sorted) years.set(a.academicYear, [...(years.get(a.academicYear) ?? []), a]);
  return [...years.entries()].sort((a, b) => b[0].localeCompare(a[0])).map(([year, items]) => ({ year, items }));
}

/** Today at the school, which is the day the API measures "the future" from. */
export function schoolToday(now: Date = new Date()): string {
  return new Intl.DateTimeFormat('en-CA', { timeZone: 'Asia/Kolkata', year: 'numeric', month: '2-digit', day: '2-digit' }).format(now);
}

function isRealDay(day: string): boolean {
  if (!/^\d{4}-\d{2}-\d{2}$/.test(day)) return false;
  const parsed = new Date(`${day}T00:00:00Z`);
  return !Number.isNaN(parsed.getTime()) && parsed.toISOString().slice(0, 10) === day;
}

export interface AwardDraft {
  title: string;
  category: AwardView['category'];
  level: AwardView['level'];
  awardedOn: string;
  note: string;
}

/** What is wrong with a draft before it is sent, or null. */
export function draftProblem(draft: AwardDraft, file: File | null, words: Strings['profile']['awards'], today = schoolToday()): string | null {
  if (!draft.title.trim()) return words.refused.title;
  if (!isRealDay(draft.awardedOn)) return words.refused.day;
  if (draft.awardedOn > today) return words.refused.future;
  if (file) {
    if (!CERTIFICATE_TYPES.includes(file.type)) return words.refused.fileType;
    if (file.size > MAX_CERTIFICATE_BYTES) return words.refused.fileSize;
  }
  return null;
}

export function createBody(draft: AwardDraft): CreateAward {
  const note = draft.note.trim();
  return {
    title: draft.title.trim(),
    category: draft.category,
    level: draft.level,
    awardedOn: draft.awardedOn,
    ...(note ? { note } : {}),
  };
}

/** Only what differs from the award as it is; an emptied note is sent as null, which clears it. */
export function changesFrom(award: AwardView, draft: AwardDraft): UpdateAward {
  const body: UpdateAward = {};
  const title = draft.title.trim();
  const note = draft.note.trim() || null;
  if (title !== award.title) body.title = title;
  if (draft.category !== award.category) body.category = draft.category;
  if (draft.level !== award.level) body.level = draft.level;
  if (draft.awardedOn !== award.awardedOn) body.awardedOn = draft.awardedOn;
  if (note !== (award.note ?? null)) body.note = note;
  return body;
}

function reasonOf(error: unknown, words: Strings['profile']['awards']): string {
  if (error instanceof AwardWriteError) {
    if (error.status === 0) return words.refused.offline;
    if (error.message) return error.message;
  }
  return words.refused.failed;
}

export function AwardsTab({ studentId, source, mayWrite }: { studentId: string; source: ProfileSource; mayWrite: boolean }) {
  const t = useStrings();
  const day = useDay();
  const c = t.profile.awards;
  // A new read key after every change: the page's cache holds the old list.
  const [version, setVersion] = useState(0);
  const [status, setStatus] = useState<string | null>(null);
  const [editing, setEditing] = useState<{ award: AwardView | null } | null>(null);
  const [removing, setRemoving] = useState<AwardView | null>(null);
  const [preview, setPreview] = useState<PreviewTarget | null>(null);

  const changed = (message: string) => {
    setStatus(message);
    setVersion((n) => n + 1);
  };

  return (
    <div className="flex flex-col gap-3">
      {mayWrite || status ? (
        <div className="flex flex-wrap items-center justify-between gap-3">
          <AnimatePresence initial={false}>
            {status ? (
              <motion.p
                key={status}
                role="status"
                data-part="awards-status"
                className="m-0 text-body text-foreground"
                initial={{ opacity: 0, y: -4 }}
                animate={{ opacity: 1, y: 0 }}
                exit={{ opacity: 0 }}
                transition={{ duration: 0.18 }}
              >
                {status}
              </motion.p>
            ) : (
              <span key="none" />
            )}
          </AnimatePresence>
          {mayWrite ? (
            <Button
              onClick={() => {
                setStatus(null);
                setEditing({ award: null });
              }}
              data-action="add-award"
            >
              <Plus aria-hidden="true" />
              {c.add}
            </Button>
          ) : null}
        </div>
      ) : null}

      <Part
        id="awards"
        title={c.title}
        readKey={`awards:${version}`}
        load={() => source.awards(studentId)}
        isEmpty={(l) => l.length === 0}
        empty={c.none}
      >
        {(list) => (
          <div className="flex flex-col gap-4">
            {awardsByYear(list).map(({ year, items }) => (
              <section key={year} data-year={year} className="flex flex-col gap-1">
                <h3 className="m-0 text-body font-bold">{c.year(year)}</h3>
                <Rows>
                  {items.map((a) => (
                    <Row
                      key={a.id}
                      data-award={a.id}
                      main={a.title}
                      sub={[c.category[a.category], day(a.awardedOn), a.note].filter(Boolean).join(' · ')}
                      end={
                        <>
                          <Badge tone="selected">{c.level[a.level]}</Badge>
                          {a.certificate ? (
                            <Button
                              variant="ghost"
                              size="sm"
                              title={c.certificate}
                              data-action="award-certificate"
                              onClick={() => {
                                const file = a.certificate;
                                if (!file) return;
                                setPreview({
                                  name: file.name,
                                  contentType: file.contentType,
                                  load: () => source.awardCertificate(studentId, a.id),
                                });
                              }}
                            >
                              <FileText className="size-4" aria-hidden="true" />
                              {c.openCertificate}
                            </Button>
                          ) : null}
                          {mayWrite ? (
                            <>
                              <Button
                                variant="ghost"
                                size="sm"
                                data-action="change-award"
                                onClick={() => {
                                  setStatus(null);
                                  setEditing({ award: a });
                                }}
                              >
                                <Pencil className="size-4" aria-hidden="true" />
                                {c.change}
                              </Button>
                              <Button
                                variant="ghost"
                                size="sm"
                                data-action="remove-award"
                                onClick={() => {
                                  setStatus(null);
                                  setRemoving(a);
                                }}
                              >
                                <Trash2 className="size-4" aria-hidden="true" />
                                {c.remove}
                              </Button>
                            </>
                          ) : null}
                        </>
                      }
                    />
                  ))}
                </Rows>
              </section>
            ))}
          </div>
        )}
      </Part>

      {editing ? (
        <AwardDialog
          studentId={studentId}
          source={source}
          award={editing.award}
          onClose={() => setEditing(null)}
          onChanged={changed}
          onDone={(message) => {
            setEditing(null);
            changed(message);
          }}
        />
      ) : null}

      {removing ? (
        <RemoveDialog
          studentId={studentId}
          source={source}
          award={removing}
          onClose={() => setRemoving(null)}
          onDone={(message) => {
            setRemoving(null);
            changed(message);
          }}
        />
      ) : null}

      <FilePreview target={preview} onClose={() => setPreview(null)} />
    </div>
  );
}

function AwardDialog({
  studentId,
  source,
  award,
  onClose,
  onChanged,
  onDone,
}: {
  studentId: string;
  source: ProfileSource;
  award: AwardView | null;
  onClose: () => void;
  /** Something was saved and the dialog stays open, to say what was not. */
  onChanged: (message: string) => void;
  onDone: (message: string) => void;
}) {
  const t = useStrings();
  const c = t.profile.awards;
  const f = c.fields;
  // The award being changed. Set after a create whose certificate failed, so
  // trying again uploads to that award rather than recording a second one.
  const [current, setCurrent] = useState<AwardView | null>(award);
  const [draft, setDraft] = useState<AwardDraft>(() => ({
    title: award?.title ?? '',
    category: award?.category ?? 'academic',
    level: award?.level ?? 'school',
    awardedOn: award?.awardedOn ?? '',
    note: award?.note ?? '',
  }));
  const [file, setFile] = useState<File | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);
  const today = schoolToday();

  const set = <K extends keyof AwardDraft>(key: K, value: AwardDraft[K]) => setDraft((d) => ({ ...d, [key]: value }));

  const submit = async () => {
    if (busy) return;
    const problem = draftProblem(draft, file, c, today);
    if (problem) {
      setError(problem);
      return;
    }
    let saved: AwardView;
    if (current) {
      const body = changesFrom(current, draft);
      if (Object.keys(body).length === 0 && !file) {
        setError(c.refused.nothing);
        return;
      }
      setBusy(true);
      setError(null);
      try {
        saved = Object.keys(body).length === 0 ? current : await source.updateAward(studentId, current.id, body);
      } catch (e: unknown) {
        setError(reasonOf(e, c));
        setBusy(false);
        return;
      }
    } else {
      setBusy(true);
      setError(null);
      try {
        saved = await source.addAward(studentId, createBody(draft));
      } catch (e: unknown) {
        setError(reasonOf(e, c));
        setBusy(false);
        return;
      }
    }
    const message = current ? c.changed(saved.title) : c.added(saved.title);
    if (file) {
      try {
        await source.setAwardCertificate(studentId, saved.id, file);
      } catch (e: unknown) {
        setCurrent(saved);
        setError(c.certificateFailed(reasonOf(e, c)));
        setBusy(false);
        onChanged(message);
        return;
      }
    }
    setBusy(false);
    onDone(message);
  };

  return (
    <FormDialog
      open
      onClose={onClose}
      name="award"
      title={current ? c.changeTitle(current.title) : c.addTitle}
      description={c.formDescription}
      width={560}
      footer={
        <>
          <p className="m-0 min-h-5 flex-1 text-body text-destructive" role="alert" data-part="award-error">
            {error ?? ''}
          </p>
          <div className="flex items-center gap-2">
            <Button type="button" variant="ghost" onClick={onClose} data-action="cancel-award">
              {c.cancel}
            </Button>
            <Button type="submit" form="award-form" disabled={busy} data-action="save-award">
              {busy ? c.saving : c.save}
            </Button>
          </div>
        </>
      }
    >
      <form
        id="award-form"
        className="flex flex-col gap-4"
        noValidate
        onSubmit={(event) => {
          event.preventDefault();
          void submit();
        }}
      >
        <Field label={f.title}>
          <Input value={draft.title} maxLength={160} onChange={(e) => set('title', e.target.value)} data-field="title" autoFocus />
        </Field>
        <div className="grid gap-4 sm:grid-cols-2">
          <div className="flex flex-col gap-1.5">
            <span className="text-body font-medium text-[var(--cos-color-text-secondary)]">{f.category}</span>
            <Select
              label={f.category}
              value={draft.category}
              onChange={(v) => set('category', v as AwardDraft['category'])}
              options={CATEGORIES.map((k) => ({ value: k, label: c.category[k] }))}
              data={{ 'data-field': 'category' }}
            />
          </div>
          <div className="flex flex-col gap-1.5">
            <span className="text-body font-medium text-[var(--cos-color-text-secondary)]">{f.level}</span>
            <Select
              label={f.level}
              value={draft.level}
              onChange={(v) => set('level', v as AwardDraft['level'])}
              options={LEVELS.map((k) => ({ value: k, label: c.level[k] }))}
              data={{ 'data-field': 'level' }}
            />
          </div>
        </div>
        <Field label={f.awardedOn}>
          <Input type="date" max={today} value={draft.awardedOn} onChange={(e) => set('awardedOn', e.target.value)} data-field="awardedOn" />
        </Field>
        <Field label={f.note}>
          <Textarea value={draft.note} maxLength={1000} rows={3} onChange={(e) => set('note', e.target.value)} data-field="note" />
        </Field>
        <Field
          label={f.certificate}
          hint={current?.certificate ? `${f.certificateOnFile(current.certificate.name)} ${f.certificateHint}` : f.certificateHint}
        >
          <Input
            type="file"
            accept={CERTIFICATE_TYPES.join(',')}
            onChange={(e) => setFile(e.target.files?.[0] ?? null)}
            data-field="certificate"
          />
        </Field>
      </form>
    </FormDialog>
  );
}

function RemoveDialog({
  studentId,
  source,
  award,
  onClose,
  onDone,
}: {
  studentId: string;
  source: ProfileSource;
  award: AwardView;
  onClose: () => void;
  onDone: (message: string) => void;
}) {
  const t = useStrings();
  const day = useDay();
  const c = t.profile.awards;
  const [error, setError] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);

  const remove = async () => {
    if (busy) return;
    setBusy(true);
    setError(null);
    try {
      await source.removeAward(studentId, award.id);
      onDone(c.removed(award.title));
    } catch (e: unknown) {
      setError(reasonOf(e, c));
      setBusy(false);
    }
  };

  return (
    <FormDialog
      open
      onClose={onClose}
      name="award-remove"
      title={c.removeTitle(award.title)}
      description={c.removeBody}
      width={480}
      footer={
        <>
          <p className="m-0 min-h-5 flex-1 text-body text-destructive" role="alert" data-part="award-error">
            {error ?? ''}
          </p>
          <div className="flex items-center gap-2">
            <Button type="button" variant="ghost" onClick={onClose} data-action="keep-award">
              {c.keep}
            </Button>
            <Button type="button" variant="destructive" disabled={busy} onClick={() => void remove()} data-action="confirm-remove-award">
              {busy ? c.removing : c.remove}
            </Button>
          </div>
        </>
      }
    >
      <p className="m-0 text-body text-muted-foreground">
        {[c.category[award.category], c.level[award.level], day(award.awardedOn)].join(' · ')}
      </p>
    </FormDialog>
  );
}
