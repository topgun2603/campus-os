import { useEffect, useId, useMemo, useRef, useState } from 'react';
import { motion } from 'framer-motion';
import { ImagePlus, Loader2, Upload } from 'lucide-react';
import { Button, Field, Input, Select, Textarea } from '../ui/index.js';
import { FormDialog } from '../ui/form-dialog.js';
import { cn } from '../lib/cn.js';
import { useStrings } from '../i18n/context.js';
import { readableSize, shrinkPhoto } from './photo.js';
import { usePhotoSrc } from './photo-src.js';
import type { ClassOption, StudentDraft, StudentRecord } from './students.source.js';
import type { LookupOption, SettingsSource } from '../settings/settings.source.js';
import { DateInput } from '../ui/index.js';
import {
  DETAIL_MAX,
  SOCIAL_CATEGORIES,
  checkDetails,
  detailDraft,
  detailValues,
  sectionOf,
  type DetailKey,
} from './student-details.js';

/**
 * Admitting a student, and correcting one.
 *
 * One form for both, because the fields are the same and a school correcting a
 * spelling should not meet a different screen from the one that took the name
 * down. What changes is which fields are offered: an admission number is set
 * once, and a status only exists on a record that already does.
 *
 * The whole child (S4-WEB-93): five sections - Personal, Contact, Health, IDs,
 * Background - as tabs in one FormDialog, so the record fits one screen with
 * the header and the save button always in view. Every detail is optional.
 * The PIN, phone, Aadhaar (Verhoeff) and APAAR checks are the API's, run here
 * first so a refusal sits beside the box rather than arriving as a 400. A
 * field the reader's role withholds is shown as hidden (an Aadhaar as its last
 * four) and never sent, so the API's 403 for writing it is not met by
 * accident. A correction sends only what changed.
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
  /**
   * What this role withholds, for an admission - where there is no record yet
   * to carry withheldFields. The roster page's list is the same mask.
   */
  withheld?: readonly string[] | undefined;
  /** The section to open on. Personal unless a caller has a reason. */
  initialSection?: FormSection | undefined;
}

const STATUSES = ['enrolled', 'suspended', 'withdrawn', 'alumni'] as const;

export const FORM_SECTIONS = ['personal', 'contact', 'health', 'ids', 'background'] as const;
export type FormSection = (typeof FORM_SECTIONS)[number];

type CoreProblem = 'fullName' | 'admissionNo';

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
  withheld: withheldList,
  initialSection = 'personal',
}: StudentFormProps) {
  const t = useStrings();
  const editing = Boolean(student);
  const formId = useId();

  /*
   * Which fields this person may write.
   *
   * A field somebody cannot read is one they cannot write either - the API
   * refuses it. The notes are left out; a withheld detail is shown as hidden,
   * so the reader knows the record has one and that it is not theirs.
   */
  const withheld = useMemo(
    () => new Set(student?.withheldFields ?? withheldList ?? []),
    [student, withheldList],
  );

  /*
   * The section the record is in, found by name.
   *
   * The record carries its class and section names rather than the section's
   * id, so the picker's id is found from the same names the roster shows - at
   * the record's own campus where two campuses share a class name.
   */
  const placed = useMemo(() => {
    if (!student?.className) return '';
    const klass = classes.find(
      (c) => c.label === student.className && (!c.branchId || c.branchId === student.branchId),
    );
    return klass?.sections.find((s) => s.name === student.sectionName)?.id ?? '';
  }, [classes, student]);

  /** What the record held when the form opened, to send only what changed. */
  // Taken once: re-deriving it as the props re-render would move the baseline
  // under somebody's edits.
  const [initial] = useState(() => ({
    fullName: student?.fullName ?? '',
    dateOfBirth: student?.dateOfBirth ?? '',
    gender: student?.gender ?? '',
    status: student?.status ?? 'enrolled',
    medicalNotes: student?.medicalNotes ?? '',
    counsellorNotes: student?.counsellorNotes ?? '',
    details: detailValues(student, withheld),
  }));

  const [tab, setTab] = useState<FormSection>(initialSection);
  const [tried, setTried] = useState(false);
  const [fullName, setFullName] = useState(initial.fullName);
  const [admissionNo, setAdmissionNo] = useState('');
  const [branchId, setBranchId] = useState(branches[0]?.id ?? '');
  /** Null until somebody picks one: the record's own section until then. */
  const [sectionChoice, setSectionChoice] = useState<string | null>(null);
  const sectionId = sectionChoice ?? placed;
  const [dateOfBirth, setDateOfBirth] = useState(initial.dateOfBirth);
  const [gender, setGender] = useState(initial.gender);
  const [status, setStatus] = useState<string>(initial.status);
  const [medicalNotes, setMedicalNotes] = useState(initial.medicalNotes);
  const [counsellorNotes, setCounsellorNotes] = useState(initial.counsellorNotes);
  const [details, setDetails] = useState(initial.details);
  const setDetail = (key: DetailKey) => (value: string) =>
    setDetails((current) => ({ ...current, [key]: value }));

  /*
   * The gender and blood group lists, from Settings.
   *
   * What a school may choose from is that school's data, so it comes from
   * `lookup_option` and a school that adds, relabels or retires one gets it
   * here with no deploy. The blood group is stored as the list's value, as
   * the staff record stores it.
   */
  const [genders, setGenders] = useState<LookupOption[]>([]);
  const [bloodGroups, setBloodGroups] = useState<LookupOption[]>([]);
  useEffect(() => {
    let live = true;
    lookups
      .list('gender')
      .then((list) => {
        if (live) setGenders(list.options);
      })
      .catch(() => undefined);
    lookups
      .list('blood_group')
      .then((list) => {
        if (live) setBloodGroups(list.options);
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
   * Shrunk when it is chosen, not when it is sent, so the preview is the image
   * that will be stored and the server's 5 MB limit is not met by a phone
   * photograph.
   */
  const take = (chosen: File | null | undefined) => {
    if (!chosen) return;
    setShrinking(true);
    shrinkPhoto(chosen)
      .then(({ file, from, to }) => {
        setPhoto(file);
        setWasBytes(to < from ? from : null);
      })
      // Not fatal: the original is uploaded and the server takes it or says why.
      .catch(() => {
        setPhoto(chosen);
        setWasBytes(null);
      })
      .finally(() => setShrinking(false));
  };

  // An object URL pins the file in memory until it is revoked.
  useEffect(() => {
    if (!photo) return setPreview(null);
    const url = URL.createObjectURL(photo);
    setPreview(url);
    return () => URL.revokeObjectURL(url);
  }, [photo]);

  const sections = classes.flatMap((c) =>
    c.sections.map((s) => ({ value: s.id, label: `${c.label} ${s.label}` })),
  );

  /*
   * What would be refused, worked out on every render once somebody has
   * tried to save, so a correction clears its message as it is typed.
   */
  const problems = checkDetails(details, withheld);
  const core: Partial<Record<CoreProblem, string>> = {
    ...(fullName.trim() ? {} : { fullName: t.students.nameRequired }),
    ...(editing || admissionNo.trim() ? {} : { admissionNo: t.students.admissionRequired }),
  };
  const sectionsWithErrors = new Set<FormSection>([
    ...(Object.keys(core).length ? (['personal'] as const) : []),
    ...(Object.keys(problems) as DetailKey[]).map(sectionOf),
  ]);

  const submit = (event: React.FormEvent) => {
    event.preventDefault();
    setTried(true);
    if (sectionsWithErrors.size > 0) {
      // To the first section with something to correct, since the others are
      // not on screen and a save that silently does nothing is a dead button.
      if (!sectionsWithErrors.has(tab)) {
        setTab(FORM_SECTIONS.find((s) => sectionsWithErrors.has(s)) ?? tab);
      }
      return;
    }

    /*
     * Admitting: only what was filled in. Correcting: only what changed.
     *
     * On a correction an empty box for a date or a section means "leave it
     * alone" - the API cannot clear those, and sending '' for a date is a 400
     * about something the person never touched.
     */
    const changed = (now: string, was: string) => !editing || now.trim() !== was.trim();
    const draft: StudentDraft = {
      ...(fullName.trim() && changed(fullName, initial.fullName) ? { fullName: fullName.trim() } : {}),
      ...(dateOfBirth && changed(dateOfBirth, initial.dateOfBirth) ? { dateOfBirth } : {}),
      ...(gender && changed(gender, initial.gender) ? { gender } : {}),
      ...(sectionId && changed(sectionId, placed) ? { sectionId } : {}),
      ...(!withheld.has('medicalNotes') &&
      (editing ? medicalNotes !== initial.medicalNotes : medicalNotes)
        ? { medicalNotes }
        : {}),
      ...(!withheld.has('counsellorNotes') &&
      (editing ? counsellorNotes !== initial.counsellorNotes : counsellorNotes)
        ? { counsellorNotes }
        : {}),
      ...(editing
        ? status !== initial.status
          ? { status }
          : {}
        : { branchId, admissionNo: admissionNo.trim() }),
      ...detailDraft(initial.details, details, editing, withheld),
    };

    // Nothing changed: closing is the honest answer, not an empty amendment.
    if (editing && Object.keys(draft).length === 0 && !photo) {
      onClose();
      return;
    }
    void onSave(draft, photo);
  };

  /*
   * The stored photograph, fetched rather than linked: `photoUrl` wants an
   * Authorization header, so an <img src> to it gets a 401.
   */
  const stored = usePhotoSrc(photoUrl);
  const shown = preview ?? stored ?? null;

  const problemLine = (key: string, text: string | undefined) =>
    tried && text ? (
      <span className="text-meta text-destructive" data-problem={key}>
        {text}
      </span>
    ) : null;

  /** A detail the role withholds: there, and not theirs. */
  const hidden = (key: DetailKey, className?: string) => {
    const masked = key === 'aadhaar' ? (student?.aadhaar ?? '') : '';
    return (
      <Field
        label={t.students.detailField[key]}
        {...(className ? { className } : {})}
        hint={masked ? t.students.aadhaarMaskedNote : undefined}
      >
        <Input
          value={masked}
          placeholder={t.students.hiddenFromRole}
          readOnly
          disabled
          data-field={key}
          data-withheld="true"
          className="font-mono"
        />
      </Field>
    );
  };

  const detail = (
    key: DetailKey,
    options: { hint?: string; multiline?: boolean; className?: string; inputMode?: 'numeric' | 'tel'; mono?: boolean } = {},
  ) => {
    if (withheld.has(key)) return hidden(key, options.className);
    const problem = problems[key];
    const common = {
      value: details[key],
      maxLength: DETAIL_MAX[key],
      'data-field': key,
      'aria-invalid': tried && problem ? true : undefined,
    };
    return (
      <div className={cn('flex flex-col gap-1.5', options.className)}>
        <Field label={t.students.detailField[key]} hint={options.hint}>
          {options.multiline ? (
            <Textarea {...common} rows={2} onChange={(e) => setDetail(key)(e.target.value)} />
          ) : (
            <Input
              {...common}
              onChange={(e) => setDetail(key)(e.target.value)}
              {...(options.inputMode ? { inputMode: options.inputMode } : {})}
              className={options.mono ? 'font-mono' : undefined}
            />
          )}
        </Field>
        {problemLine(key, problem ? t.students.detailProblem[problem] : undefined)}
      </div>
    );
  };

  const title = editing ? t.students.editTitle : t.students.addTitle;

  const personal = (
    <div className="flex flex-col gap-5">
      {/*
        The photograph, as a target rather than a form control: the frame
        itself is the button - click it, or drop a file on it.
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
            // 72x88: a school photograph is taken to a 35x45 standard.
            'group relative flex h-[88px] w-[72px] shrink-0 items-center justify-center',
            'overflow-hidden rounded-inner border border-border',
            'bg-[var(--cos-module-academics-bg)] transition-colors',
            'focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring',
            dragging && 'border-primary ring-2 ring-ring',
          )}
          aria-label={t.students.fieldPhoto}
        >
          {shown ? (
            <img key={student?.id ?? 'new'} src={shown} alt="" className="h-full w-full object-cover" />
          ) : (
            <span className="text-card-title font-bold tracking-card-title text-[var(--cos-module-academics-ink)]">
              {initials(fullName)}
            </span>
          )}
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
                ? t.students.photoResized(readableSize(wasBytes), readableSize(photo.size))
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
        <div className="flex flex-col gap-1.5 sm:col-span-2">
          <Field label={t.students.fieldName}>
            <Input
              autoFocus
              value={fullName}
              onChange={(e) => setFullName(e.target.value)}
              maxLength={120}
              data-field="fullName"
              aria-invalid={tried && core.fullName ? true : undefined}
            />
          </Field>
          {problemLine('fullName', core.fullName)}
        </div>

        {editing ? null : (
          <div className="flex flex-col gap-1.5">
            <Field label={t.students.fieldAdmissionNo} hint={t.students.admissionHint}>
              <Input
                value={admissionNo}
                onChange={(e) => setAdmissionNo(e.target.value)}
                maxLength={40}
                placeholder="ADM-0042"
                className="font-mono"
                data-field="admissionNo"
                aria-invalid={tried && core.admissionNo ? true : undefined}
              />
            </Field>
            {problemLine('admissionNo', core.admissionNo)}
          </div>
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

        <Field label={t.students.fieldDob}>
          <DateInput value={dateOfBirth} onChange={(v) => setDateOfBirth(v)} />
        </Field>

        {/* Absent while the list loads: a dropdown with nothing in it reads as broken. */}
        {genders.length > 0 ? (
          <Field label={t.students.fieldGender}>
            <Select
              label={t.students.fieldGender}
              value={gender}
              onChange={setGender}
              clearable
              placeholder={t.students.chooseGender}
              options={genders.map((o) => ({ value: o.value, label: o.label }))}
              data={{ 'data-field': 'gender' }}
            />
          </Field>
        ) : null}

        <Field label={t.students.fieldSection} hint={t.students.sectionHint}>
          <Select
            label={t.students.fieldSection}
            value={sectionId}
            onChange={setSectionChoice}
            clearable
            placeholder={t.students.notPlaced}
            options={sections}
            data={{ 'data-field': 'sectionId' }}
          />
        </Field>

        {editing ? (
          <Field label={t.students.fieldStatus} hint={t.students.statusHint}>
            <Select
              label={t.students.fieldStatus}
              value={status}
              onChange={setStatus}
              options={STATUSES.map((s) => ({ value: s, label: t.students.statuses[s] }))}
              data={{ 'data-field': 'status' }}
            />
          </Field>
        ) : null}
      </div>
    </div>
  );

  const contact = (
    <div className="grid gap-4 sm:grid-cols-2">
      {detail('addressLine', { multiline: true, className: 'sm:col-span-2' })}
      {detail('city')}
      {detail('state')}
      {detail('pinCode', { hint: t.students.pinHint, inputMode: 'numeric', mono: true })}
      <span className="hidden sm:block" aria-hidden="true" />
      {detail('emergencyContactName')}
      {detail('emergencyContactPhone', { hint: t.students.phoneHint, inputMode: 'tel', mono: true })}
    </div>
  );

  const health = (
    <div className="grid gap-4 sm:grid-cols-2">
      {withheld.has('bloodGroup') ? (
        hidden('bloodGroup')
      ) : bloodGroups.length > 0 ? (
        <Field label={t.students.detailField.bloodGroup}>
          <Select
            label={t.students.detailField.bloodGroup}
            value={details.bloodGroup}
            onChange={setDetail('bloodGroup')}
            clearable
            placeholder={t.students.chooseOne}
            options={[
              ...bloodGroups.map((o) => ({ value: o.value, label: o.label })),
              // A value the list has since retired is still the record's.
              ...(details.bloodGroup && !bloodGroups.some((o) => o.value === details.bloodGroup)
                ? [{ value: details.bloodGroup, label: details.bloodGroup }]
                : []),
            ]}
            data={{ 'data-field': 'bloodGroup' }}
          />
        </Field>
      ) : (
        detail('bloodGroup')
      )}
      {detail('allergies', { multiline: true, className: 'sm:col-span-2' })}
      {withheld.has('medicalNotes') ? null : (
        <Field label={t.students.fieldMedical}>
          <Textarea
            value={medicalNotes}
            onChange={(e) => setMedicalNotes(e.target.value)}
            rows={3}
            maxLength={2000}
            data-field="medicalNotes"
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
            data-field="counsellorNotes"
          />
        </Field>
      )}
    </div>
  );

  const ids = (
    <div className="grid gap-4 sm:grid-cols-2">
      {detail('aadhaar', { hint: t.students.aadhaarHint, inputMode: 'numeric', mono: true })}
      {detail('apaarId', { inputMode: 'numeric', mono: true })}
      {detail('pen', { mono: true })}
      {detail('rollNumber')}
    </div>
  );

  const background = (
    <div className="grid gap-4 sm:grid-cols-2">
      {detail('religion')}
      <div className="flex flex-col gap-1.5">
        <Field label={t.students.detailField.socialCategory}>
          <Select
            label={t.students.detailField.socialCategory}
            value={details.socialCategory}
            onChange={setDetail('socialCategory')}
            clearable
            placeholder={t.students.chooseOne}
            options={SOCIAL_CATEGORIES.map((c) => ({ value: c, label: t.students.socialCategories[c] }))}
            data={{ 'data-field': 'socialCategory' }}
          />
        </Field>
        {problemLine(
          'socialCategory',
          problems.socialCategory ? t.students.detailProblem[problems.socialCategory] : undefined,
        )}
      </div>
      {detail('motherTongue')}
      {detail('nationality')}
      {detail('previousSchool', { className: 'sm:col-span-2' })}
    </div>
  );

  const panels: Record<FormSection, React.ReactNode> = { personal, contact, health, ids, background };

  /** The withheld fields by their names on this screen, not the API's. */
  const withheldWords = [...withheld]
    .map((f) =>
      f === 'medicalNotes'
        ? t.students.fieldMedical
        : f === 'counsellorNotes'
          ? t.students.fieldCounsellor
          : f in t.students.detailField
            ? t.students.detailField[f as DetailKey]
            : f,
    )
    .join(', ');

  return (
    <FormDialog
      open
      onClose={onClose}
      name="student"
      width={760}
      title={title}
      description={editing ? t.students.editLead : t.students.addLead}
      footer={
        <>
          <div className="min-w-0 flex-1">
            {error ? (
              <p className="m-0 text-body text-destructive" role="alert">
                {error}
              </p>
            ) : withheld.size > 0 ? (
              <p className="m-0 text-meta text-muted-foreground" data-part="withheld">
                {t.students.withheldFromYou(withheldWords)}
              </p>
            ) : null}
          </div>
          <div className="flex items-center gap-2">
            <Button type="button" variant="ghost" onClick={onClose}>
              {t.students.cancel}
            </Button>
            <Button type="submit" form={formId} disabled={busy} data-part="save">
              {busy ? <Loader2 className="animate-spin" /> : null}
              {busy ? t.students.saving : editing ? t.students.save : t.students.admit}
            </Button>
          </div>
        </>
      }
    >
      <form id={formId} className="flex flex-col gap-5" onSubmit={submit} noValidate>
        {/*
          The sections, as a strip that stays at the top of the scrolling body
          so a long section never hides where the others are.
        */}
        <div
          role="tablist"
          aria-label={t.students.formSectionsLabel}
          className="sticky -top-6 z-10 -mx-6 -mt-6 flex gap-1 overflow-x-auto border-b border-border bg-card px-6 pb-2 pt-4 [scrollbar-width:none]"
        >
          {FORM_SECTIONS.map((x) => (
            <button
              key={x}
              type="button"
              role="tab"
              aria-selected={tab === x}
              data-tab={x}
              onClick={() => setTab(x)}
              className={cn(
                'flex shrink-0 items-center gap-2 rounded-chip px-3 py-1.5 text-body font-semibold',
                'outline-none focus-visible:ring-2 focus-visible:ring-ring',
                tab === x ? 'bg-accent text-foreground' : 'text-muted-foreground hover:text-foreground',
              )}
            >
              {t.students.formSections[x]}
              {tried && sectionsWithErrors.has(x) ? (
                <span
                  className="size-2 shrink-0 rounded-full bg-destructive"
                  data-part="tab-error"
                  role="img"
                  aria-label={t.students.sectionHasError}
                />
              ) : null}
            </button>
          ))}
        </div>

        <motion.div
          key={tab}
          initial={{ opacity: 0, y: 4 }}
          animate={{ opacity: 1, y: 0 }}
          transition={{ duration: 0.15 }}
          role="tabpanel"
          data-section={tab}
        >
          {panels[tab]}
        </motion.div>
      </form>
    </FormDialog>
  );
}

/**
 * Initials, for a record with no photograph: two letters tell the rows apart
 * where nineteen hundred identical grey heads would not.
 */
function initials(name: string): string {
  const parts = name.trim().split(/\s+/).filter(Boolean);
  if (parts.length === 0) return '·';
  const first = parts[0]?.[0] ?? '';
  const last = parts.length > 1 ? (parts[parts.length - 1]?.[0] ?? '') : '';
  return (first + last).toUpperCase();
}
