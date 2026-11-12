import { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import { motion } from 'framer-motion';
import { Camera, Download, Eye, FileText, Image as ImageIcon, Trash2, Upload } from 'lucide-react';
import {
  Avatar,
  Badge,
  Button,
  DateInput,
  Dialog,
  DialogContent,
  DialogDescription,
  DialogHeader,
  DialogTitle,
  Field,
  Input,
  Select,
  Skeleton,
  Textarea,
} from '../ui/index.js';
import { cn } from '../lib/cn.js';
import { useStrings } from '../i18n/context.js';
import type { Strings } from '../i18n/strings.js';
import { useTenant } from '../shell/tenant-context.js';
import { usePhotoSrc } from '../students/photo-src.js';
import { readableSize, shrinkPhoto } from '../students/photo.js';
import { StaffError } from './staff.source.js';
import type {
  CreateStaff,
  StaffDocument,
  StaffFormOption,
  StaffFormOptions,
  StaffMember,
  StaffSource,
  UpdateStaff,
} from './staff.source.js';

/**
 * Adding or editing a member of staff (S4-WEB-71).
 *
 * A dialog and not a drawer, with the whole record in it: five sections on a
 * rail, a body that scrolls inside, a footer that stays put. Designation,
 * department, employment type, gender, blood group and the certificate types
 * are the school's own Settings lists, fetched from the API, so a school
 * names its posts once and every form says the same words.
 *
 * Saving is in two steps and the second can fail on its own. The record goes
 * first; then the photograph and any certificates chosen before the record
 * existed. If a file is refused after the record is saved, the dialog stays
 * open in edit mode for that record and says which file failed and why - the
 * record is never lost and the dialog never pretends it all worked.
 */

const CATEGORIES = ['teaching', 'administration', 'support', 'transport'] as const;
const MAX_PHOTO = 10 * 1024 * 1024;
const MAX_PDF = 20 * 1024 * 1024;
const PAN_SHAPE = /^[A-Za-z]{5}[0-9]{4}[A-Za-z]$/;

const today = (): string => new Date().toISOString().slice(0, 10);
const blank = (v: string): string | null => (v.trim() === '' ? null : v.trim());

/** What a refused write says, from the status and the server's sentence. */
export function refusalText(t: Strings, error: unknown): string {
  if (!(error instanceof StaffError)) return t.hr.decisionFailed;
  const said = error.message.startsWith('The staff API') ? '' : error.message;
  if (error.status === 403) return t.hr.noWrite;
  if (error.status === 409) return said || t.hr.staffDuplicate;
  if (error.status === 422 || error.status === 400) return said || t.hr.staffInvalid;
  if (error.status === 413) return t.hr.sd.tooBig;
  if (error.status === 415) return said || t.hr.sd.wrongType;
  return said || t.hr.decisionFailed;
}

type Section = 'personal' | 'job' | 'contact' | 'quals' | 'docs';
const SECTIONS: Section[] = ['personal', 'job', 'contact', 'quals', 'docs'];

interface FormState {
  fullName: string;
  gender: string;
  dateOfBirth: string;
  bloodGroup: string;
  fatherOrSpouseName: string;
  address: string;
  employeeNo: string;
  designation: string;
  department: string;
  category: string;
  employmentType: string;
  joinedOn: string;
  experienceYears: string;
  phone: string;
  altPhone: string;
  email: string;
  emergencyName: string;
  emergencyPhone: string;
  qualification: string;
  specialization: string;
  pan: string;
  uan: string;
  aadhaarLast4: string;
}

const fromMember = (m: StaffMember | null): FormState => ({
  fullName: m?.fullName ?? '',
  gender: m?.gender ?? '',
  dateOfBirth: m?.dateOfBirth ?? '',
  bloodGroup: m?.bloodGroup ?? '',
  fatherOrSpouseName: m?.fatherOrSpouseName ?? '',
  address: m?.address ?? '',
  employeeNo: m?.employeeNo ?? '',
  designation: m?.designation ?? '',
  department: m?.department ?? '',
  category: m?.category ?? '',
  employmentType: m?.employmentType ?? '',
  joinedOn: m?.joinedOn ?? today(),
  experienceYears: m?.experienceYears === null || m?.experienceYears === undefined ? '' : String(m.experienceYears),
  phone: m?.phone ?? '',
  altPhone: m?.altPhone ?? '',
  email: m?.email ?? '',
  emergencyName: m?.emergencyName ?? '',
  emergencyPhone: m?.emergencyPhone ?? '',
  qualification: m?.qualification ?? '',
  specialization: m?.specialization ?? '',
  pan: m?.pan ?? '',
  uan: m?.uan ?? '',
  aadhaarLast4: m?.aadhaarLast4 ?? '',
});

/** The edit body: every field, and an empty one clears the stored value. */
function patchOf(f: FormState): UpdateStaff {
  return {
    fullName: f.fullName.trim(),
    joinedOn: f.joinedOn,
    gender: blank(f.gender),
    dateOfBirth: blank(f.dateOfBirth),
    bloodGroup: blank(f.bloodGroup),
    fatherOrSpouseName: blank(f.fatherOrSpouseName),
    address: blank(f.address),
    designation: blank(f.designation),
    department: blank(f.department),
    category: blank(f.category),
    employmentType: blank(f.employmentType),
    experienceYears: blank(f.experienceYears) === null ? null : Number(f.experienceYears),
    phone: blank(f.phone),
    altPhone: blank(f.altPhone),
    email: blank(f.email),
    emergencyName: blank(f.emergencyName),
    emergencyPhone: blank(f.emergencyPhone),
    qualification: blank(f.qualification),
    specialization: blank(f.specialization),
    pan: blank(f.pan),
    uan: blank(f.uan),
    aadhaarLast4: blank(f.aadhaarLast4),
  } as UpdateStaff;
}

/** The add body: empty fields are left out rather than sent as nulls. */
function createOf(f: FormState, branchId: string): CreateStaff {
  const body: Record<string, unknown> = {
    branchId,
    employeeNo: f.employeeNo.trim(),
    fullName: f.fullName.trim(),
    joinedOn: f.joinedOn,
  };
  const patch = patchOf(f) as Record<string, unknown>;
  for (const [key, value] of Object.entries(patch)) {
    if (key === 'fullName' || key === 'joinedOn') continue;
    if (value !== null && value !== undefined) body[key] = value;
  }
  return body as unknown as CreateStaff;
}

/** A Settings list as select options, with a held value no longer on the list kept as the current one. */
function optionsWith(list: readonly StaffFormOption[], held: string, byLabel: boolean): StaffFormOption[] {
  const rows = list.map((o) => ({ value: byLabel ? o.label : o.value, label: o.label }));
  if (held && !rows.some((r) => r.value === held)) rows.push({ value: held, label: held });
  return rows;
}

interface Queued {
  key: number;
  file: File;
  docType: string;
  title: string;
  error?: string | undefined;
}

type Loaded<T> = { state: 'loading' } | { state: 'error' } | { state: 'ready'; data: T };

/** Add (no `staff`) or edit (with one). */
export function StaffDialog({
  open,
  staff,
  source,
  canWrite = true,
  onClose,
  onSaved,
}: {
  open: boolean;
  staff: StaffMember | null;
  source: StaffSource;
  /** False for a role that reads the register and may not change it. A 403 from the server also turns this off. */
  canWrite?: boolean;
  onClose: () => void;
  onSaved: () => void;
}) {
  return (
    <Dialog open={open} onOpenChange={(next) => (next ? undefined : onClose())}>
      <DialogContent
        className="flex h-[min(90vh,800px)] w-[calc(100vw-2rem)] max-w-[min(960px,94vw)] flex-col gap-0 overflow-hidden p-0"
        data-dialog="staff"
        aria-describedby={undefined}
      >
        {open ? (
          <StaffForm
            key={staff?.id ?? 'new-staff'}
            staff={staff}
            source={source}
            canWrite={canWrite}
            onClose={onClose}
            onSaved={onSaved}
          />
        ) : null}
      </DialogContent>
    </Dialog>
  );
}

function StaffForm({
  staff,
  source,
  canWrite,
  onClose,
  onSaved,
}: {
  staff: StaffMember | null;
  source: StaffSource;
  canWrite: boolean;
  onClose: () => void;
  onSaved: () => void;
}) {
  const t = useStrings();
  const s = t.hr.sd;
  const { branch, branches } = useTenant();
  const [form, setForm] = useState<FormState>(() => fromMember(staff));
  const [section, setSection] = useState<Section>('personal');
  const [tried, setTried] = useState(false);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [failures, setFailures] = useState<string[]>([]);
  const [forbidden, setForbidden] = useState(false);
  /** Set once an add has created the record: from then on this is an edit of it. */
  const [savedId, setSavedId] = useState<string | null>(null);

  const id = staff?.id ?? savedId;
  const editing = id !== null;
  const mayWrite = canWrite && !forbidden;

  // ---- the Settings lists
  const [options, setOptions] = useState<Loaded<StaffFormOptions>>({ state: 'loading' });
  const loadOptions = useCallback(() => {
    setOptions({ state: 'loading' });
    source.formOptions().then(
      (data) => setOptions({ state: 'ready', data }),
      () => setOptions({ state: 'error' }),
    );
  }, [source]);
  useEffect(loadOptions, [loadOptions]);

  // ---- the photograph: a chosen file is held until Save
  const [photoFile, setPhotoFile] = useState<File | null>(null);
  const [photoPreview, setPhotoPreview] = useState<string | null>(null);
  const [dropPhoto, setDropPhoto] = useState(false);
  const [photoError, setPhotoError] = useState<string | null>(null);
  useEffect(() => {
    if (!photoFile) {
      setPhotoPreview(null);
      return;
    }
    const url = URL.createObjectURL(photoFile);
    setPhotoPreview(url);
    return () => URL.revokeObjectURL(url);
  }, [photoFile]);
  const storedPhoto = usePhotoSrc(
    staff?.hasPhoto && !dropPhoto && id ? source.photoPath(id, staff.photoUpdatedAt) : undefined,
  );
  const shownPhoto = photoPreview ?? (dropPhoto ? undefined : storedPhoto);
  const hasAnyPhoto = photoPreview !== null || (!dropPhoto && staff?.hasPhoto === true);
  const photoInput = useRef<HTMLInputElement>(null);

  // ---- certificates
  const [docs, setDocs] = useState<Loaded<StaffDocument[]>>(editing ? { state: 'loading' } : { state: 'ready', data: [] });
  const loadDocs = useCallback(() => {
    if (!id) return;
    setDocs({ state: 'loading' });
    source.documents(id).then(
      (data) => setDocs({ state: 'ready', data }),
      () => setDocs({ state: 'error' }),
    );
  }, [id, source]);
  const loadedFor = useRef<string | null>(null);
  useEffect(() => {
    // Only on first sight of an id: an upload answers with the new list itself.
    if (id && loadedFor.current !== id && staff) {
      loadedFor.current = id;
      loadDocs();
    }
  }, [id, staff, loadDocs]);
  const [queue, setQueue] = useState<Queued[]>([]);
  const queueKey = useRef(1);
  const [docType, setDocType] = useState('');
  const [docTitle, setDocTitle] = useState('');
  const [docFile, setDocFile] = useState<File | null>(null);
  const [docError, setDocError] = useState<string | null>(null);
  const [docBusy, setDocBusy] = useState(false);
  const docInput = useRef<HTMLInputElement>(null);
  const [removing, setRemoving] = useState<string | null>(null);

  const [preview, setPreview] = useState<PreviewTarget | null>(null);

  // ---- derived
  const campus = branch ?? branches[0] ?? null;
  const recordBranch = staff ? branches.find((b) => b.id === staff.branchId) : undefined;
  const opts = options.state === 'ready' ? options.data : null;
  const set =
    (key: keyof FormState) =>
    (e: React.ChangeEvent<HTMLInputElement | HTMLTextAreaElement>) =>
      setForm((f) => ({ ...f, [key]: e.target.value }));
  const pick = (key: keyof FormState) => (v: string) => setForm((f) => ({ ...f, [key]: v }));

  const errors = useMemo(() => {
    const e: Partial<Record<keyof FormState, string>> = {};
    if (form.fullName.trim() === '') e.fullName = s.errName;
    if (!editing && form.employeeNo.trim() === '') e.employeeNo = s.errEmpNo;
    if (opts && opts.designations.length > 0 && form.designation.trim() === '') e.designation = s.errDesignation;
    if (form.joinedOn === '') e.joinedOn = s.errJoined;
    if (form.pan.trim() !== '' && !PAN_SHAPE.test(form.pan.trim())) e.pan = s.errPan;
    const aadhaar = form.aadhaarLast4.replace(/\s/g, '');
    if (aadhaar !== '' && !/^(\d{4}|\d{12})$/.test(aadhaar)) e.aadhaarLast4 = s.errAadhaar;
    if (form.experienceYears.trim() !== '') {
      const n = Number(form.experienceYears);
      if (!Number.isFinite(n) || n < 0 || n > 60) e.experienceYears = s.errExperience;
    }
    if (form.email.trim() !== '' && !/^\S+@\S+\.\S+$/.test(form.email.trim())) e.email = s.errEmail;
    return e;
  }, [form, opts, editing, s]);

  const sectionOf: Record<keyof FormState, Section> = {
    fullName: 'personal', gender: 'personal', dateOfBirth: 'personal', bloodGroup: 'personal',
    fatherOrSpouseName: 'personal', address: 'personal',
    employeeNo: 'job', designation: 'job', department: 'job', category: 'job', employmentType: 'job',
    joinedOn: 'job', experienceYears: 'job',
    phone: 'contact', altPhone: 'contact', email: 'contact', emergencyName: 'contact', emergencyPhone: 'contact',
    qualification: 'quals', specialization: 'quals', pan: 'quals', uan: 'quals', aadhaarLast4: 'quals',
  };
  const sectionsWithErrors = new Set<Section>(
    (Object.keys(errors) as (keyof FormState)[]).map((k) => sectionOf[k]),
  );
  const shown = (k: keyof FormState): string | undefined => (tried ? errors[k] : undefined);
  const hasErrors = Object.keys(errors).length > 0;
  const noCampus = !editing && campus === null;

  // ---- file choosing
  const chooseDoc = (file: File | undefined) => {
    setDocError(null);
    if (!file) return setDocFile(null);
    const isPdf = file.type === 'application/pdf';
    const isImage = file.type.startsWith('image/');
    if (!isPdf && !isImage) {
      setDocFile(null);
      return setDocError(s.wrongType);
    }
    if (file.size > (isPdf ? MAX_PDF : MAX_PHOTO)) {
      setDocFile(null);
      return setDocError(s.tooBig);
    }
    setDocFile(file);
  };

  const choosePhoto = async (file: File | undefined) => {
    setPhotoError(null);
    if (!file) return;
    if (!/^image\/(jpeg|png|webp)$/.test(file.type)) return setPhotoError(s.photoWrongType);
    if (file.size > MAX_PHOTO) return setPhotoError(s.tooBig);
    let ready = file;
    try {
      ready = (await shrinkPhoto(file)).file;
    } catch {
      ready = file;
    }
    setDropPhoto(false);
    setPhotoFile(ready);
  };


  /** Edit mode uploads at once; add mode queues until the record exists. */
  const addDoc = async () => {
    if (!docFile || docType === '' || docBusy) return;
    setDocError(null);
    if (!id) {
      setQueue((q) => [...q, { key: queueKey.current++, file: docFile, docType, title: docTitle.trim() }]);
    } else {
      setDocBusy(true);
      try {
        setDocs({ state: 'ready', data: await source.addDocument(id, docFile, docType, docTitle.trim() || undefined) });
      } catch (err: unknown) {
        if (err instanceof StaffError && err.status === 403) setForbidden(true);
        setDocError(refusalText(t, err));
        setDocBusy(false);
        return;
      }
      setDocBusy(false);
    }
    setDocFile(null);
    setDocTitle('');
    if (docInput.current) docInput.current.value = '';
  };

  const removeDoc = async (doc: StaffDocument) => {
    if (!id || removing) return;
    setRemoving(doc.id);
    setDocError(null);
    try {
      setDocs({ state: 'ready', data: await source.removeDocument(id, doc.id) });
    } catch (err: unknown) {
      if (err instanceof StaffError && err.status === 403) setForbidden(true);
      setDocError(refusalText(t, err));
    }
    setRemoving(null);
  };

  // ---- save
  const submit = async () => {
    if (busy || !mayWrite) return;
    setTried(true);
    if (hasErrors) {
      const first = SECTIONS.find((x) => sectionsWithErrors.has(x));
      if (first) setSection(first);
      return;
    }
    if (noCampus) return;
    setBusy(true);
    setError(null);
    setFailures([]);

    let target = id;
    try {
      if (target) {
        await source.updateStaff(target, patchOf(form));
      } else if (campus) {
        const created = await source.addStaff(createOf(form, campus.id));
        target = created.id;
        setSavedId(created.id);
      }
    } catch (err: unknown) {
      if (err instanceof StaffError && err.status === 403) setForbidden(true);
      setError(refusalText(t, err));
      setBusy(false);
      return;
    }
    if (!target) return setBusy(false);

    const failed: string[] = [];
    let leftover = false;
    if (photoFile) {
      try {
        await source.setPhoto(target, photoFile);
        setPhotoFile(null);
      } catch (err: unknown) {
        failed.push(s.failedFile(photoFile.name, refusalText(t, err)));
        leftover = true;
      }
    } else if (dropPhoto && staff?.hasPhoto) {
      try {
        await source.removePhoto(target);
      } catch (err: unknown) {
        failed.push(s.failedFile(s.photoTitle, refusalText(t, err)));
        leftover = true;
      }
    }
    const remaining: Queued[] = [];
    for (const item of queue) {
      try {
        const list = await source.addDocument(target, item.file, item.docType, item.title || undefined);
        setDocs({ state: 'ready', data: list });
      } catch (err: unknown) {
        const why = refusalText(t, err);
        failed.push(s.failedFile(item.file.name, why));
        remaining.push({ ...item, error: why });
      }
    }
    setQueue(remaining);
    onSaved();
    if (failed.length > 0 || leftover) {
      // The record is saved; stay open, now in edit mode for it.
      setFailures(failed);
      setBusy(false);
      setSection(remaining.length > 0 && failed.length === remaining.length ? 'docs' : section);
      return;
    }
    setBusy(false);
    onClose();
  };

  const listOf = (rows: readonly StaffFormOption[] | undefined, key: keyof FormState, byLabel: boolean) =>
    optionsWith(rows ?? [], form[key], byLabel);

  const fieldSelect = (
    key: keyof FormState,
    label: string,
    rows: readonly StaffFormOption[] | undefined,
    byLabel: boolean,
    listName: string,
  ) => (
    <div className="flex flex-col gap-1.5" data-field={key}>
      <Field label={label}>
        <Select
          label={label}
          value={form[key]}
          onChange={pick(key)}
          clearable={key !== 'designation'}
          disabled={!mayWrite}
          placeholder={s.choose}
          options={listOf(rows, key, byLabel)}
          data={{ 'data-field': key }}
        />
      </Field>
      {shown(key) ? <span className="text-meta text-destructive">{shown(key)}</span> : null}
      {mayWrite && (rows?.length ?? 0) === 0 ? <SettingsHint list={listName} onReload={loadOptions} /> : null}
    </div>
  );

  const text = (key: keyof FormState, label: string, extra: Partial<React.ComponentProps<typeof Input>> = {}, hint?: string) => (
    <Field label={label} hint={hint}>
      <Input
        value={form[key]}
        onChange={set(key)}
        disabled={!mayWrite}
        data-field={key}
        aria-invalid={shown(key) ? true : undefined}
        {...extra}
      />
      {shown(key) ? <span className="text-meta text-destructive">{shown(key)}</span> : null}
    </Field>
  );

  const title = editing ? t.hr.editTitle(form.fullName.trim() || staff?.fullName || '') : s.addTitle;
  const subtitle = editing
    ? `${staff?.employeeNo ?? form.employeeNo}${recordBranch ? ` · ${recordBranch.name}` : ''}`
    : campus
      ? `${t.hr.addLead} (${campus.name})`
      : t.hr.pickACampus;

  return (
    <form
      className="flex min-h-0 flex-1 flex-col"
      onSubmit={(e) => {
        e.preventDefault();
        void submit();
      }}
      noValidate
    >
      <DialogHeader className="flex-row items-center gap-4 border-b border-border px-6 pb-4 pt-5">
        <Avatar name={form.fullName || '+'} {...(shownPhoto ? { src: shownPhoto } : {})} className="size-14 text-card-title" />
        <span className="flex min-w-0 flex-col gap-0.5">
          <DialogTitle className="truncate text-[20px] font-extrabold tracking-tight">{title}</DialogTitle>
          <DialogDescription className="truncate">{subtitle}</DialogDescription>
        </span>
      </DialogHeader>

      <div className="grid min-h-0 flex-1 grid-cols-1 md:grid-cols-[208px_minmax(0,1fr)]">
        <nav
          role="tablist"
          aria-orientation="vertical"
          aria-label={s.sections}
          className="flex gap-1 overflow-x-auto border-b border-border bg-muted/40 p-2 md:flex-col md:overflow-y-auto md:border-b-0 md:border-r"
        >
          {SECTIONS.map((x) => (
            <button
              key={x}
              type="button"
              role="tab"
              aria-selected={section === x}
              data-tab={x}
              onClick={() => setSection(x)}
              className={cn(
                'flex shrink-0 items-center justify-between gap-2 rounded-chip px-3 py-2 text-left text-body font-semibold',
                'outline-none focus-visible:ring-2 focus-visible:ring-ring',
                section === x ? 'bg-card text-foreground shadow-card' : 'text-muted-foreground hover:text-foreground',
              )}
            >
              <span>{s.tabs[x]}</span>
              {tried && sectionsWithErrors.has(x) ? (
                <span
                  className="size-2 shrink-0 rounded-full bg-destructive"
                  data-part="tab-error"
                  role="img"
                  aria-label={s.tabHasError}
                />
              ) : x === 'docs' && queue.length + (docs.state === 'ready' ? docs.data.length : 0) > 0 ? (
                <span className="rounded-pill bg-muted px-1.5 text-label tabular-nums text-muted-foreground">
                  {queue.length + (docs.state === 'ready' ? docs.data.length : 0)}
                </span>
              ) : null}
            </button>
          ))}
        </nav>

        <motion.div
          key={section}
          initial={{ opacity: 0, y: 4 }}
          animate={{ opacity: 1, y: 0 }}
          transition={{ duration: 0.15 }}
          role="tabpanel"
          data-section={section}
          className="min-h-0 overflow-y-auto p-6"
        >
          {!mayWrite ? (
            <p className="mb-4 rounded-inner bg-muted px-3 py-2 text-meta text-muted-foreground" data-part="read-only">
              {t.hr.noWrite}
            </p>
          ) : null}

          {section !== 'docs' && options.state === 'loading' ? (
            <div className="flex flex-col gap-4" data-part="options-loading" aria-busy="true">
              {Array.from({ length: 5 }, (_, i) => (
                <Skeleton key={i} height={36} />
              ))}
            </div>
          ) : section !== 'docs' && options.state === 'error' ? (
            <div className="flex flex-col items-start gap-3" role="alert" data-part="options-error">
              <p className="m-0 text-body text-destructive">{s.optionsFailed}</p>
              <Button type="button" variant="secondary" onClick={loadOptions}>
                {t.hr.refresh}
              </Button>
            </div>
          ) : section === 'personal' ? (
            <div className="grid grid-cols-1 gap-4 sm:grid-cols-2">
              <div className="flex items-center gap-4 rounded-inner border border-border p-4 sm:col-span-2" data-part="photo">
                <Avatar name={form.fullName || '+'} {...(shownPhoto ? { src: shownPhoto } : {})} className="size-20 text-card-title" />
                <span className="flex min-w-0 flex-1 flex-col gap-1">
                  <span className="text-body font-semibold">{s.photoTitle}</span>
                  <span className="text-meta text-muted-foreground">{s.photoHint}</span>
                  {photoFile ? (
                    <span className="truncate text-meta text-muted-foreground">
                      {photoFile.name} · {readableSize(photoFile.size)}
                    </span>
                  ) : null}
                  {photoError ? <span className="text-meta text-destructive" role="alert">{photoError}</span> : null}
                </span>
                {mayWrite ? (
                  <span className="flex flex-col gap-2 sm:flex-row">
                    <input
                      ref={photoInput}
                      type="file"
                      accept="image/jpeg,image/png,image/webp"
                      className="sr-only"
                      data-field="photo"
                      aria-label={s.photoTitle}
                      onChange={(e) => void choosePhoto(e.target.files?.[0])}
                    />
                    <Button type="button" variant="secondary" onClick={() => photoInput.current?.click()}>
                      <Camera className="size-4" aria-hidden="true" />
                      {hasAnyPhoto ? s.photoReplace : s.photoChoose}
                    </Button>
                    {hasAnyPhoto ? (
                      <Button
                        type="button"
                        variant="ghost"
                        data-part="photo-remove"
                        onClick={() => {
                          setPhotoFile(null);
                          setDropPhoto(true);
                          if (photoInput.current) photoInput.current.value = '';
                        }}
                      >
                        <Trash2 className="size-4" aria-hidden="true" />
                        {s.photoRemove}
                      </Button>
                    ) : null}
                  </span>
                ) : null}
              </div>
              <div className="sm:col-span-2">{text('fullName', `${t.hr.fldName} *`, { maxLength: 120, autoFocus: true })}</div>
              {fieldSelect('gender', s.fldGender, opts?.genders, false, s.listGender)}
              <Field label={s.fldDob}>
                <DateInput value={form.dateOfBirth} onChange={pick('dateOfBirth')} max={today()} />
              </Field>
              {fieldSelect('bloodGroup', s.fldBlood, opts?.bloodGroups, false, s.listBlood)}
              {text('fatherOrSpouseName', s.fldFather, { maxLength: 120 })}
              <div className="sm:col-span-2">
                <Field label={s.fldAddress}>
                  <Textarea rows={3} value={form.address} onChange={set('address')} maxLength={400} disabled={!mayWrite} data-field="address" />
                </Field>
              </div>
            </div>
          ) : section === 'job' ? (
            <div className="grid grid-cols-1 gap-4 sm:grid-cols-2">
              {editing ? (
                <Field label={t.hr.fldEmpNo}>
                  <Input value={staff?.employeeNo ?? form.employeeNo} readOnly disabled data-field="employeeNo" />
                </Field>
              ) : (
                text('employeeNo', `${t.hr.fldEmpNo} *`, { maxLength: 32 })
              )}
              <Field label={s.fldCampus}>
                <Input value={(editing ? recordBranch?.name : campus?.name) ?? ''} readOnly disabled data-field="campus" />
              </Field>
              {fieldSelect('designation', `${t.hr.fldDesignation}${opts && opts.designations.length > 0 ? ' *' : ''}`, opts?.designations, true, s.listDesignation)}
              {fieldSelect('department', t.hr.fldDepartment, opts?.departments, true, s.listDepartment)}
              <Field label={t.hr.fldCategory}>
                <Select
                  label={t.hr.fldCategory}
                  value={form.category}
                  onChange={pick('category')}
                  clearable
                  disabled={!mayWrite}
                  placeholder={t.hr.notRecorded}
                  options={CATEGORIES.map((c) => ({ value: c, label: t.hr.categories[c] ?? c }))}
                />
              </Field>
              {fieldSelect('employmentType', s.fldEmpType, opts?.employmentTypes, true, s.listEmpType)}
              <div className="flex flex-col gap-1.5" data-field="joinedOn">
                <Field label={`${t.hr.fldJoined} *`}>
                  <DateInput value={form.joinedOn} onChange={pick('joinedOn')} required />
                </Field>
                {shown('joinedOn') ? <span className="text-meta text-destructive">{shown('joinedOn')}</span> : null}
              </div>
              {text('experienceYears', s.fldExperience, { inputMode: 'decimal', maxLength: 4 }, s.hintExperience)}
            </div>
          ) : section === 'contact' ? (
            <div className="grid grid-cols-1 gap-4 sm:grid-cols-2">
              {text('phone', t.hr.fldPhone, { inputMode: 'tel', maxLength: 32 })}
              {text('altPhone', s.fldAltPhone, { inputMode: 'tel', maxLength: 32 })}
              <div className="sm:col-span-2">{text('email', t.hr.fldEmail, { type: 'email', maxLength: 160 })}</div>
              <p className="m-0 text-meta font-semibold text-muted-foreground sm:col-span-2">{s.emergency}</p>
              {text('emergencyName', s.fldEmergencyName, { maxLength: 120 })}
              {text('emergencyPhone', s.fldEmergencyPhone, { inputMode: 'tel', maxLength: 32 })}
            </div>
          ) : section === 'quals' ? (
            <div className="grid grid-cols-1 gap-4 sm:grid-cols-2">
              {text('qualification', s.fldQualification, { maxLength: 160 })}
              {text('specialization', s.fldSpecialization, { maxLength: 160 })}
              {text('pan', s.fldPan, { maxLength: 10, className: 'uppercase' })}
              {text('uan', s.fldUan, { inputMode: 'numeric', maxLength: 20 })}
              {text('aadhaarLast4', s.fldAadhaar, { inputMode: 'numeric', maxLength: 14 }, s.hintAadhaar)}
            </div>
          ) : (
            <div className="flex flex-col gap-4" data-part="documents">
              {mayWrite ? (
                <div className="flex flex-col gap-3 rounded-inner border border-border p-4" data-part="doc-form">
                  <div className="grid grid-cols-1 gap-3 sm:grid-cols-2">
                    <div className="flex flex-col gap-1.5">
                      <Field label={s.docType}>
                        <Select
                          label={s.docType}
                          value={docType}
                          onChange={setDocType}
                          placeholder={s.choose}
                          options={(opts?.documentTypes ?? []).map((o) => ({ value: o.label, label: o.label }))}
                          data={{ 'data-field': 'docType' }}
                        />
                      </Field>
                      {opts && opts.documentTypes.length === 0 ? <SettingsHint list={s.listDocType} onReload={loadOptions} /> : null}
                    </div>
                    <Field label={s.docTitle}>
                      <Input value={docTitle} onChange={(e) => setDocTitle(e.target.value)} maxLength={160} placeholder={s.docTitleHint} data-field="docTitle" />
                    </Field>
                  </div>
                  <div className="flex flex-wrap items-center gap-3">
                    <input
                      ref={docInput}
                      type="file"
                      accept="application/pdf,image/*"
                      className="sr-only"
                      data-field="docFile"
                      aria-label={s.docFile}
                      onChange={(e) => chooseDoc(e.target.files?.[0])}
                    />
                    <Button type="button" variant="secondary" onClick={() => docInput.current?.click()}>
                      <FileText className="size-4" aria-hidden="true" />
                      {s.docChoose}
                    </Button>
                    <span className="min-w-0 flex-1 truncate text-meta text-muted-foreground">
                      {docFile ? `${docFile.name} · ${readableSize(docFile.size)}` : s.docLimits}
                    </span>
                    <Button type="button" data-part="doc-add" disabled={!docFile || docType === '' || docBusy} onClick={() => void addDoc()}>
                      <Upload className="size-4" aria-hidden="true" />
                      {docBusy ? t.hr.saving : editing ? s.docUpload : s.docQueueAdd}
                    </Button>
                  </div>
                  {docError ? <p className="m-0 text-meta text-destructive" role="alert" data-part="doc-error">{docError}</p> : null}
                  {!editing ? <p className="m-0 text-meta text-muted-foreground">{s.docQueueNote}</p> : null}
                </div>
              ) : null}

              {docs.state === 'loading' ? (
                <div className="flex flex-col gap-2" data-part="docs-loading" aria-busy="true">
                  <Skeleton height={48} />
                  <Skeleton height={48} />
                </div>
              ) : docs.state === 'error' ? (
                <div className="flex flex-col items-start gap-3" role="alert" data-part="docs-error">
                  <p className="m-0 text-body text-destructive">{s.docsFailed}</p>
                  <Button type="button" variant="secondary" onClick={loadDocs}>
                    {t.hr.refresh}
                  </Button>
                </div>
              ) : docs.data.length + queue.length === 0 ? (
                <div className="flex flex-col items-center gap-1 rounded-inner border border-dashed border-border px-4 py-10 text-center" data-part="docs-empty">
                  <FileText className="size-8 text-muted-foreground" aria-hidden="true" />
                  <p className="m-0 text-body font-semibold">{s.docsEmpty}</p>
                  <p className="m-0 text-meta text-muted-foreground">{mayWrite ? s.docsEmptyLine : s.docsEmptyRead}</p>
                </div>
              ) : (
                <ul className="m-0 flex list-none flex-col gap-2 p-0" aria-label={s.docsTitle}>
                  {docs.data.map((d) => (
                    <li key={d.id} data-doc={d.id} className="flex items-center gap-3 rounded-inner border border-border px-3 py-2.5">
                      <DocIcon kind={d.kind} />
                      <span className="flex min-w-0 flex-1 flex-col">
                        <span className="truncate text-body font-semibold">{d.title || d.fileName}</span>
                        <span className="truncate text-meta text-muted-foreground">
                          {d.docType} · {readableSize(d.byteSize)} · {d.createdAt.slice(0, 10)}
                        </span>
                      </span>
                      <Button
                        type="button"
                        variant="ghost"
                        size="sm"
                        data-part="doc-preview"
                        onClick={() =>
                          id &&
                          setPreview({
                            name: d.fileName,
                            contentType: d.contentType,
                            load: () => source.documentFile(id, d.id),
                          })
                        }
                      >
                        <Eye className="size-4" aria-hidden="true" />
                        {s.preview}
                      </Button>
                      {mayWrite ? (
                        <Button type="button" variant="ghost" size="sm" data-part="doc-remove" disabled={removing === d.id} onClick={() => void removeDoc(d)}>
                          <Trash2 className="size-4" aria-hidden="true" />
                          {s.docRemove}
                        </Button>
                      ) : null}
                    </li>
                  ))}
                  {queue.map((q) => (
                    <li key={q.key} data-doc="queued" className="flex items-center gap-3 rounded-inner border border-dashed border-border px-3 py-2.5">
                      <DocIcon kind={q.file.type === 'application/pdf' ? 'pdf' : 'photo'} />
                      <span className="flex min-w-0 flex-1 flex-col">
                        <span className="truncate text-body font-semibold">{q.title || q.file.name}</span>
                        <span className={cn('truncate text-meta', q.error ? 'text-destructive' : 'text-muted-foreground')}>
                          {q.error ?? `${q.docType} · ${readableSize(q.file.size)}`}
                        </span>
                      </span>
                      <Badge tone={q.error ? 'highRisk' : 'pending'}>{q.error ? s.docFailed : s.docQueued}</Badge>
                      <Button
                        type="button"
                        variant="ghost"
                        size="sm"
                        data-part="doc-preview"
                        onClick={() => setPreview({ name: q.file.name, contentType: q.file.type, load: async () => q.file })}
                      >
                        <Eye className="size-4" aria-hidden="true" />
                        {s.preview}
                      </Button>
                      <Button type="button" variant="ghost" size="sm" data-part="doc-remove" onClick={() => setQueue((all) => all.filter((x) => x.key !== q.key))}>
                        <Trash2 className="size-4" aria-hidden="true" />
                        {s.docRemove}
                      </Button>
                    </li>
                  ))}
                </ul>
              )}
            </div>
          )}
        </motion.div>
      </div>

      <footer className="flex flex-wrap items-center justify-between gap-3 border-t border-border bg-card px-6 py-4">
        <span className="min-w-0 flex-1" role="alert" aria-live="polite">
          {error ? <p className="m-0 text-meta font-medium text-destructive" data-part="save-error">{error}</p> : null}
          {failures.length > 0 ? (
            <span className="flex flex-col gap-0.5 text-meta font-medium text-destructive" data-part="upload-failures">
              <span>{s.savedButFiles}</span>
              {failures.map((f) => (
                <span key={f}>{f}</span>
              ))}
            </span>
          ) : null}
          {!error && failures.length === 0 && tried && hasErrors ? (
            <p className="m-0 text-meta font-medium text-destructive">{s.fixTheMarked}</p>
          ) : null}
        </span>
        <span className="flex gap-2">
          <Button type="button" variant="ghost" onClick={onClose}>
            {mayWrite ? t.hr.cancel : s.close}
          </Button>
          {mayWrite ? (
            <Button type="submit" data-part="save" disabled={busy || noCampus}>
              {busy ? t.hr.saving : t.hr.save}
            </Button>
          ) : null}
        </span>
      </footer>

      <FilePreview target={preview} onClose={() => setPreview(null)} />
    </form>
  );
}

function DocIcon({ kind }: { kind: 'photo' | 'pdf' }) {
  const Icon = kind === 'pdf' ? FileText : ImageIcon;
  return (
    <span className="flex size-9 shrink-0 items-center justify-center rounded-chip bg-muted text-muted-foreground">
      <Icon className="size-4" aria-hidden="true" />
    </span>
  );
}

/** The empty-list hint: where to add the options, and a way to pick them up without losing the form. */
function SettingsHint({ list, onReload }: { list: string; onReload: () => void }) {
  const s = useStrings().hr.sd;
  return (
    <span className="flex flex-wrap items-center gap-x-2 text-meta text-muted-foreground" data-part="settings-hint">
      {/* A new tab, not GoLink: navigating this tab would throw away the half-filled form. */}
      <button
        type="button"
        className="cursor-pointer border-0 bg-transparent p-0 text-meta font-semibold text-primary underline"
        onClick={() => window.open('/settings', '_blank', 'noopener')}
      >
        {s.addInSettings(list)}
      </button>
      <button type="button" className="cursor-pointer border-0 bg-transparent p-0 text-meta font-semibold text-primary underline" onClick={onReload}>
        {s.reloadLists}
      </button>
    </span>
  );
}

interface PreviewTarget {
  name: string;
  contentType: string;
  load: () => Promise<Blob>;
}

/**
 * A second dialog over the first: the file fitted to the screen.
 *
 * Fetched with the token and shown from a blob URL, because neither an
 * `<img>` nor an `<iframe>` can carry an Authorization header. The URL is
 * revoked when the preview closes.
 */
export function FilePreview({ target, onClose }: { target: PreviewTarget | null; onClose: () => void }) {
  const s = useStrings().hr.sd;
  const [state, setState] = useState<{ status: 'loading' } | { status: 'error' } | { status: 'ready'; url: string; image: boolean }>({
    status: 'loading',
  });

  useEffect(() => {
    if (!target) return;
    let live = true;
    let made: string | null = null;
    setState({ status: 'loading' });
    target.load().then(
      (blob) => {
        if (!live) return;
        made = URL.createObjectURL(blob);
        const type = blob.type || target.contentType;
        setState({ status: 'ready', url: made, image: type.startsWith('image/') });
      },
      () => live && setState({ status: 'error' }),
    );
    return () => {
      live = false;
      if (made) URL.revokeObjectURL(made);
    };
  }, [target]);

  return (
    <Dialog open={target !== null} onOpenChange={(next) => (next ? undefined : onClose())}>
      <DialogContent
        className="z-[60] flex h-[min(92vh,900px)] w-[calc(100vw-2rem)] max-w-[min(1100px,96vw)] flex-col gap-0 overflow-hidden p-0"
        data-dialog="staff-preview"
        aria-describedby={undefined}
      >
        <DialogHeader className="border-b border-border px-6 pb-3 pt-4">
          <DialogTitle className="truncate text-[18px] font-extrabold">{target?.name ?? ''}</DialogTitle>
        </DialogHeader>
        <div className="flex min-h-0 flex-1 items-center justify-center overflow-auto bg-muted/40 p-4" aria-busy={state.status === 'loading'}>
          {state.status === 'loading' ? (
            <Skeleton className="h-full w-full" data-part="preview-loading" />
          ) : state.status === 'error' ? (
            <p className="m-0 text-body text-destructive" role="alert" data-part="preview-error">
              {s.previewFailed}
            </p>
          ) : state.image ? (
            <img src={state.url} alt={target?.name ?? ''} className="max-h-full max-w-full object-contain" data-part="preview-image" />
          ) : (
            <iframe title={target?.name ?? ''} src={state.url} className="h-full w-full rounded-inner border border-border bg-card" data-part="preview-pdf" />
          )}
        </div>
        <footer className="flex items-center justify-end gap-2 border-t border-border bg-card px-6 py-3">
          {state.status === 'ready' ? (
            <Button asChild variant="secondary">
              <a href={state.url} download={target?.name ?? 'file'} data-part="preview-download">
                <Download className="size-4" aria-hidden="true" />
                {s.download}
              </a>
            </Button>
          ) : null}
          <Button type="button" data-part="preview-close" onClick={onClose}>
            {s.close}
          </Button>
        </footer>
      </DialogContent>
    </Dialog>
  );
}
