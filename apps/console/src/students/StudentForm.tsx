import { useEffect, useRef, useState } from 'react';
import { ImagePlus, Loader2, Upload } from 'lucide-react';
import {
  Button,
  DatePicker,
  dateToDay,
  Dialog,
  DialogContent,
  DialogDescription,
  DialogFooter,
  DialogHeader,
  DialogTitle,
  Field,
  Input,
  Select,
  Textarea,
} from '../ui/index.js';
import { cn } from '../lib/cn.js';
import { useStrings } from '../i18n/context.js';
import { readableSize, shrinkPhoto } from './photo.js';
import { usePhotoSrc } from './photo-src.js';
import type { ClassOption, StudentDraft, StudentRecord } from './students.source.js';
import type { LookupOption, SettingsSource } from '../settings/settings.source.js';

/**
 * Admitting a student, and correcting one.
 *
 * One form for both, because the fields are the same and a school correcting a
 * spelling should not meet a different screen from the one that took the name
 * down. What changes is which fields are offered: an admission number is set
 * once, and a status only exists on a record that already does.
 *
 * On Radix's Dialog rather than a div with a scrim. The hand-rolled version had
 * the visible parts and none of the invisible ones - no focus trap, no return
 * of focus on close, no aria-describedby, and a scrim that closed on the click
 * that ended a drag inside the form.
 */
export interface StudentFormProps {
  /** Absent when admitting; the record being corrected otherwise. */
  student?: StudentRecord | undefined;
  classes: readonly ClassOption[];
  /** The campus a new student joins. Only asked for when there is a choice. */
  branches: readonly { id: string; label: string }[];
  /** Where the school-configurable dropdowns come from. */
  lookups: SettingsSource;
  onSave: (draft: StudentDraft, photo: File | null) => Promise<void>;
  onClose: () => void;
  /** Where the current photograph lives, when the record already has one. */
  photoUrl?: string | undefined;
  /** What the server said, when it refused. */
  error?: string | null | undefined;
  busy?: boolean;
}

const STATUSES = ['enrolled', 'suspended', 'withdrawn', 'alumni'] as const;

export function StudentForm({
  student,
  classes,
  branches,
  lookups,
  onSave,
  onClose,
  photoUrl,
  error,
  busy = false,
}: StudentFormProps) {
  const t = useStrings();
  const editing = Boolean(student);

  const [fullName, setFullName] = useState(student?.fullName ?? '');
  const [admissionNo, setAdmissionNo] = useState(student?.admissionNo ?? '');
  const [branchId, setBranchId] = useState(branches[0]?.id ?? '');
  const [sectionId, setSectionId] = useState('');
  const [dateOfBirth, setDateOfBirth] = useState('');
  const [gender, setGender] = useState('');
  const [status, setStatus] = useState<string>(student?.status ?? 'enrolled');
  const [medicalNotes, setMedicalNotes] = useState(student?.medicalNotes ?? '');
  const [counsellorNotes, setCounsellorNotes] = useState(student?.counsellorNotes ?? '');

  /*
   * Which notes this person may write.
   *
   * A field somebody cannot read is one they cannot write either - the API
   * refuses it. Hiding it is kinder than offering a box whose contents are
   * thrown back; the line at the foot says the field exists and is not theirs.
   */
  const withheld = new Set(student?.withheldFields ?? []);

  /*
   * The gender list, from Settings.
   *
   * This was two literals typed into the component. What a school may choose
   * from is that school's data, so it comes from `lookup_option` and a school
   * that adds, relabels or retires one gets it here with no deploy.
   */
  const [genders, setGenders] = useState<LookupOption[]>([]);
  useEffect(() => {
    let live = true;
    lookups
      .list('gender')
      .then((list) => {
        if (live) setGenders(list.options);
      })
      .catch(() => undefined);
    return () => {
      live = false;
    };
  }, [lookups]);

  const [photo, setPhoto] = useState<File | null>(null);
  const [preview, setPreview] = useState<string | null>(null);
  const [dragging, setDragging] = useState(false);
  const [shrinking, setShrinking] = useState(false);
  /** What the file was before, when it was worth shrinking. */
  const [wasBytes, setWasBytes] = useState<number | null>(null);
  const fileInput = useRef<HTMLInputElement>(null);

  /*
   * Shrunk when it is chosen, not when it is sent.
   *
   * So that the preview is the image that will actually be stored, and so the
   * line under the button can say what happened to it. Doing it at upload time
   * would mean the frame shows one thing and the server receives another.
   *
   * This is what stops "The record saved, but the photograph did not upload":
   * the server refuses anything over 5 MB, and a phone photograph or a
   * generated PNG is routinely more than that.
   */
  const take = (chosen: File | null | undefined) => {
    if (!chosen) return;
    setShrinking(true);
    shrinkPhoto(chosen)
      .then(({ file, from, to }) => {
        setPhoto(file);
        setWasBytes(to < from ? from : null);
      })
      // A failure here is not fatal: the original is uploaded and the server
      // either takes it or says why. Dropping the photograph silently because
      // the canvas was unavailable would be worse than either.
      .catch(() => {
        setPhoto(chosen);
        setWasBytes(null);
      })
      .finally(() => setShrinking(false));
  };

  // An object URL pins the file in memory until it is revoked, and a clerk
  // admitting thirty students in a sitting would pin thirty photographs.
  useEffect(() => {
    if (!photo) return setPreview(null);
    const url = URL.createObjectURL(photo);
    setPreview(url);
    return () => URL.revokeObjectURL(url);
  }, [photo]);

  const sections = classes.flatMap((c) =>
    c.sections.map((s) => ({ value: s.id, label: `${c.label} ${s.label}` })),
  );

  const submit = (event: React.FormEvent) => {
    event.preventDefault();
    /*
     * Only what was filled in.
     *
     * An empty box means "not given" on a new record and "leave it alone" on
     * an existing one, and both are served by omitting the key. Sending '' for
     * a date the API expects as ISO is how a blank field becomes a 400 about
     * something the person never touched.
     */
    const draft: StudentDraft = {
      ...(fullName ? { fullName } : {}),
      ...(dateOfBirth ? { dateOfBirth } : {}),
      ...(gender ? { gender } : {}),
      ...(sectionId ? { sectionId } : {}),
      ...(!withheld.has('medicalNotes') && medicalNotes ? { medicalNotes } : {}),
      ...(!withheld.has('counsellorNotes') && counsellorNotes ? { counsellorNotes } : {}),
      ...(editing ? { status } : { branchId, admissionNo }),
    };
    void onSave(draft, photo);
  };

  /*
   * The stored photograph, fetched rather than linked.
   *
   * `photoUrl` is an endpoint that wants an Authorization header, so putting
   * it in `src` gets a 401 and an empty frame - which is what happened, and
   * looked for three rounds like an upload that had failed.
   */
  const stored = usePhotoSrc(photoUrl);
  const shown = preview ?? stored ?? null;

  return (
    <Dialog open onOpenChange={(next) => (next ? undefined : onClose())}>
      <DialogContent className="max-w-2xl">
        <DialogHeader>
          <DialogTitle>{editing ? t.students.editTitle : t.students.addTitle}</DialogTitle>
          <DialogDescription>
            {editing ? t.students.editLead : t.students.addLead}
          </DialogDescription>
        </DialogHeader>

        <form className="flex flex-col gap-5" onSubmit={submit}>
          {/*
            The photograph, as a target rather than a form control.

            `<input type="file">` renders as "Choose File / No file chosen" in
            a system font that matches nothing, and it is wider than the frame
            beside it. The real input is hidden and the frame itself is the
            button - click it, or drop a file on it.
          */}
          <div className="flex items-center gap-4">
            <button
              type="button"
              onClick={() => fileInput.current?.click()}
              onDragOver={(e) => {
                e.preventDefault();
                setDragging(true);
              }}
              onDragLeave={() => setDragging(false)}
              onDrop={(e) => {
                e.preventDefault();
                setDragging(false);
                const dropped = e.dataTransfer.files?.[0];
                if (dropped?.type.startsWith('image/')) take(dropped);
              }}
              className={cn(
                // 72x88: a school photograph is taken to a 35x45 standard, and
                // a circular crop takes the top of the head off every one.
                'group relative flex h-[88px] w-[72px] shrink-0 items-center justify-center',
                'overflow-hidden rounded-inner border border-border',
                'bg-[var(--ais-module-academics-bg)] transition-colors',
                'focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring',
                dragging && 'border-primary ring-2 ring-ring',
              )}
              aria-label={t.students.fieldPhoto}
            >
              {shown ? (
                <img
                  key={student?.id ?? 'new'}
                  src={shown}
                  alt=""
                  className="h-full w-full object-cover"
                />
              ) : (
                <span className="text-card-title font-bold tracking-card-title text-[var(--ais-module-academics-ink)]">
                  {initials(fullName)}
                </span>
              )}
              {/* The affordance appears on hover rather than sitting there
                  permanently over a child's face. */}
              <span
                className={cn(
                  'absolute inset-0 flex items-center justify-center bg-ink/70 text-ink-foreground',
                  'opacity-0 transition-opacity group-hover:opacity-100 group-focus-visible:opacity-100',
                )}
              >
                <ImagePlus className="size-5" />
              </span>
            </button>

            <div className="flex flex-col gap-1.5">
              <Button variant="secondary" size="sm" onClick={() => fileInput.current?.click()}>
                <Upload />
                {shown ? t.students.changePhoto : t.students.addPhoto}
              </Button>
              <span className="text-meta text-muted-foreground">
                {shrinking
                  ? t.students.photoResizing
                  : photo && wasBytes !== null
                    ? // Said, not done quietly. Somebody who picked a 4 MB file
                      // and sees "180 KB" beside it knows the product did
                      // something rather than wondering what it kept.
                      t.students.photoResized(readableSize(wasBytes), readableSize(photo.size))
                    : photo
                      ? photo.name
                      : t.students.photoHint}
              </span>
            </div>

            <input
              ref={fileInput}
              type="file"
              accept="image/jpeg,image/png,image/webp"
              className="sr-only"
              onChange={(e) => take(e.target.files?.[0])}
            />
          </div>

          <div className="grid gap-4 sm:grid-cols-2">
            <Field label={t.students.fieldName} className="sm:col-span-2">
              <Input
                autoFocus
                value={fullName}
                onChange={(e) => setFullName(e.target.value)}
                required
                maxLength={120}
              />
            </Field>

            {editing ? null : (
              <Field label={t.students.fieldAdmissionNo} hint={t.students.admissionHint}>
                <Input
                  value={admissionNo}
                  onChange={(e) => setAdmissionNo(e.target.value)}
                  required
                  maxLength={40}
                  placeholder="ADM-0042"
                  className="font-mono"
                />
              </Field>
            )}

            {!editing && branches.length > 1 ? (
              <Field label={t.students.fieldBranch}>
                <Select
                  label={t.students.fieldBranch}
                  value={branchId}
                  onChange={setBranchId}
                  options={branches.map((b) => ({ value: b.id, label: b.label }))}
                />
              </Field>
            ) : null}

            <Field label={t.students.fieldDob} htmlFor="student-dob">
              <DatePicker
                id="student-dob"
                label={t.students.fieldDob}
                value={dateOfBirth}
                onChange={setDateOfBirth}
                clearLabel={t.calendarsUi.clearDate}
                max={dateToDay(new Date())}
                years={{ from: new Date().getFullYear() - 25, to: new Date().getFullYear() }}
              />
            </Field>

            {/* Absent while the list loads: a dropdown with nothing in it
                reads as broken. */}
            {genders.length > 0 ? (
              <Field label={t.students.fieldGender}>
                <Select
                  label={t.students.fieldGender}
                  value={gender}
                  onChange={setGender}
                  clearable
                  placeholder={t.students.chooseGender}
                  options={genders.map((o) => ({ value: o.value, label: o.label }))}
                />
              </Field>
            ) : null}

            <Field label={t.students.fieldSection} hint={t.students.sectionHint}>
              <Select
                label={t.students.fieldSection}
                value={sectionId}
                onChange={setSectionId}
                clearable
                placeholder={t.students.notPlaced}
                options={sections}
              />
            </Field>

            {editing ? (
              <Field label={t.students.fieldStatus} hint={t.students.statusHint}>
                <Select
                  label={t.students.fieldStatus}
                  value={status}
                  onChange={setStatus}
                  options={STATUSES.map((s) => ({ value: s, label: t.students.statuses[s] }))}
                />
              </Field>
            ) : null}
          </div>

          {withheld.has('medicalNotes') && withheld.has('counsellorNotes') ? null : (
            <div className="grid gap-4 sm:grid-cols-2">
              {withheld.has('medicalNotes') ? null : (
                <Field label={t.students.fieldMedical}>
                  <Textarea
                    value={medicalNotes}
                    onChange={(e) => setMedicalNotes(e.target.value)}
                    rows={3}
                    maxLength={2000}
                  />
                </Field>
              )}
              {withheld.has('counsellorNotes') ? null : (
                <Field label={t.students.fieldCounsellor}>
                  <Textarea
                    value={counsellorNotes}
                    onChange={(e) => setCounsellorNotes(e.target.value)}
                    rows={3}
                    maxLength={2000}
                  />
                </Field>
              )}
            </div>
          )}

          {withheld.size > 0 ? (
            <p className="m-0 text-meta text-muted-foreground">
              {t.students.withheldFromYou([...withheld].join(', '))}
            </p>
          ) : null}

          {error ? (
            <p className="m-0 text-body text-destructive" role="alert">
              {error}
            </p>
          ) : null}

          <DialogFooter>
            <Button type="button" variant="ghost" onClick={onClose}>
              {t.students.cancel}
            </Button>
            <Button type="submit" disabled={busy}>
              {busy ? <Loader2 className="animate-spin" /> : null}
              {busy ? t.students.saving : editing ? t.students.save : t.students.admit}
            </Button>
          </DialogFooter>
        </form>
      </DialogContent>
    </Dialog>
  );
}

/**
 * Initials, for a record with no photograph.
 *
 * Not a silhouette icon: nineteen hundred identical grey heads is a roster
 * nobody can scan. Two letters at least tell the rows apart while the school
 * gets round to taking photographs.
 */
function initials(name: string): string {
  const parts = name.trim().split(/\s+/).filter(Boolean);
  if (parts.length === 0) return '·';
  const first = parts[0]?.[0] ?? '';
  const last = parts.length > 1 ? (parts[parts.length - 1]?.[0] ?? '') : '';
  return (first + last).toUpperCase();
}
