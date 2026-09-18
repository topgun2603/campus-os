import { useEffect, useRef, useState } from 'react';
import { motion } from 'framer-motion';
import { Button, Select } from '../components/index.js';
import { useStrings } from '../i18n/context.js';
import type { ClassOption, StudentDraft, StudentRecord } from './students.source.js';
import type { LookupOption, SettingsSource } from '../settings/settings.source.js';

/**
 * Admitting a student, and correcting one.
 *
 * One form for both, because the fields are the same and a school correcting a
 * spelling should not meet a different screen from the one that took the name
 * down. What changes is which fields are offered: an admission number is set
 * once and a status only exists on a record that already does.
 *
 * Shown as a panel over the roster rather than a separate route. The list is
 * the context - somebody adding a student is looking at the class they are
 * adding them to - and a route change loses the filters they set to get there.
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
  // Typed as a plain string because that is what the Select hands back. The
  // closed list is enforced by the options it is given and by the DTO at the
  // other end, and widening here is cheaper than casting at every edge.
  const [status, setStatus] = useState<string>(student?.status ?? 'enrolled');
  const [medicalNotes, setMedicalNotes] = useState(student?.medicalNotes ?? '');
  const [counsellorNotes, setCounsellorNotes] = useState(student?.counsellorNotes ?? '');

  /*
   * Which notes this person may write.
   *
   * The record says what was withheld from it, and a field somebody cannot
   * read is one they cannot write either - the API refuses it. Hiding it is
   * kinder than offering a box whose contents are thrown back: the withheld
   * line below says the field exists and is not theirs, which is the same
   * thing the list says.
   */
  const withheld = new Set(student?.withheldFields ?? []);

  const first = useRef<HTMLInputElement>(null);
  useEffect(() => {
    first.current?.focus();
  }, []);

  // Escape closes. A panel that traps somebody who opened it by accident is a
  // panel they learn not to open.
  useEffect(() => {
    const onKey = (e: KeyboardEvent) => {
      if (e.key === 'Escape') onClose();
    };
    globalThis.addEventListener('keydown', onKey);
    return () => globalThis.removeEventListener('keydown', onKey);
  }, [onClose]);

  const sections = classes.flatMap((c) =>
    c.sections.map((s) => ({ value: s.id, label: `${c.label} ${s.label}` })),
  );

  /*
   * The chosen file, and a local preview of it.
   *
   * The preview is an object URL over the file the browser already holds, so
   * it appears instantly and without a round trip. It is revoked on unmount:
   * an object URL pins the whole file in memory until it is, and a clerk
   * admitting thirty students in a sitting would pin thirty photographs.
   */
  const [photo, setPhoto] = useState<File | null>(null);
  const [preview, setPreview] = useState<string | null>(null);

  /*
   * The gender list, from Settings.
   *
   * Fetched by the form rather than passed in, because every form that offers
   * a school-configurable list will want the same thing and threading each one
   * through the screen above would make adding a field a change in three
   * files. A failure leaves the array empty and the field is not rendered:
   * a dropdown with nothing in it is worse than no dropdown.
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

  useEffect(() => {
    if (!photo) return setPreview(null);
    const url = URL.createObjectURL(photo);
    setPreview(url);
    return () => URL.revokeObjectURL(url);
  }, [photo]);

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

  return (
    <div className="student-form-scrim" role="presentation" onClick={onClose}>
      <motion.div
        className="student-form"
        role="dialog"
        aria-modal="true"
        aria-label={editing ? t.students.editTitle : t.students.addTitle}
        initial={{ opacity: 0, y: 8 }}
        animate={{ opacity: 1, y: 0 }}
        transition={{ duration: 0.18, ease: [0.22, 1, 0.36, 1] }}
        // The scrim closes; the panel must not close when somebody clicks
        // inside their own form.
        onClick={(e) => e.stopPropagation()}
      >
        <h2 className="ais-type-page-title student-form-title">
          {editing ? t.students.editTitle : t.students.addTitle}
        </h2>

        <form className="student-form-body" onSubmit={submit}>
          {/*
            The photograph first, because it is what a person recognises the
            record by. `key` on the img is the record's own: without it, moving
            from one student's form to another reuses the element and shows the
            previous face until the new one loads.
          */}
          <div className="student-photo-row">
            <span className="student-photo-frame">
              {preview ? (
                <img className="student-photo" src={preview} alt="" />
              ) : photoUrl ? (
                <img key={student?.id} className="student-photo" src={photoUrl} alt="" />
              ) : (
                <span className="student-photo-empty ais-type-meta" aria-hidden="true">
                  {initials(fullName)}
                </span>
              )}
            </span>
            <Field label={t.students.fieldPhoto} hint={t.students.photoHint}>
              <input
                className="student-input student-file ais-type-body"
                type="file"
                accept="image/jpeg,image/png,image/webp"
                onChange={(e) => setPhoto(e.target.files?.[0] ?? null)}
              />
            </Field>
          </div>

          <Field label={t.students.fieldName}>
            <input
              ref={first}
              className="student-input ais-type-body"
              value={fullName}
              onChange={(e) => setFullName(e.target.value)}
              required
              maxLength={120}
            />
          </Field>

          {editing ? null : (
            <Field label={t.students.fieldAdmissionNo} hint={t.students.admissionHint}>
              <input
                className="student-input ais-type-body"
                value={admissionNo}
                onChange={(e) => setAdmissionNo(e.target.value)}
                required
                maxLength={40}
                placeholder="ADM-0042"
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

          <div className="student-form-row">
            <Field label={t.students.fieldDob}>
              <input
                className="student-input ais-type-body"
                type="date"
                value={dateOfBirth}
                onChange={(e) => setDateOfBirth(e.target.value)}
              />
            </Field>
            {/*
              The options come from Settings, not from here.

              This was `Male` and `Female` typed into the component, which is
              the same mistake as a hardcoded permission check: what a school
              may choose from is that school's data. A school adds, relabels or
              retires an option in Settings and this form follows, with no
              deploy. While the list is loading the field is simply absent -
              a dropdown with nothing in it reads as broken.
            */}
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
          </div>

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

          {withheld.has('medicalNotes') ? null : (
            <Field label={t.students.fieldMedical}>
              <textarea
                className="student-input student-textarea ais-type-body"
                value={medicalNotes}
                onChange={(e) => setMedicalNotes(e.target.value)}
                rows={2}
                maxLength={2000}
              />
            </Field>
          )}

          {withheld.has('counsellorNotes') ? null : (
            <Field label={t.students.fieldCounsellor}>
              <textarea
                className="student-input student-textarea ais-type-body"
                value={counsellorNotes}
                onChange={(e) => setCounsellorNotes(e.target.value)}
                rows={2}
                maxLength={2000}
              />
            </Field>
          )}

          {withheld.size > 0 ? (
            <p className="student-form-withheld ais-type-meta">
              {t.students.withheldFromYou([...withheld].join(', '))}
            </p>
          ) : null}

          {error ? (
            <p className="student-form-error ais-type-body" role="alert">
              {error}
            </p>
          ) : null}

          <div className="student-form-actions">
            <Button type="button" variant="secondary" onClick={onClose}>
              {t.students.cancel}
            </Button>
            <Button type="submit" disabled={busy}>
              {busy ? t.students.saving : editing ? t.students.save : t.students.admit}
            </Button>
          </div>
        </form>
      </motion.div>
    </div>
  );
}

/**
 * Initials, for a record with no photograph.
 *
 * Not a silhouette icon: nineteen hundred identical grey heads is a roster
 * nobody can scan. Two letters at least distinguish the rows from each other
 * while the school gets round to taking photographs.
 */
function initials(name: string): string {
  const parts = name.trim().split(/\s+/).filter(Boolean);
  if (parts.length === 0) return '·';
  const first = parts[0]?.[0] ?? '';
  const last = parts.length > 1 ? (parts[parts.length - 1]?.[0] ?? '') : '';
  return (first + last).toUpperCase();
}

function Field({
  label,
  hint,
  children,
}: {
  label: string;
  hint?: string;
  children: React.ReactNode;
}) {
  return (
    <label className="student-field">
      <span className="student-label ais-type-section-label">{label}</span>
      {children}
      {hint ? <span className="student-hint ais-type-meta">{hint}</span> : null}
    </label>
  );
}


