import { useEffect, useState } from 'react';
import { Loader2 } from 'lucide-react';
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
import { useStrings } from '../i18n/context.js';
import type { LookupOption, SettingsSource } from '../settings/settings.source.js';
import type { NewApplication } from './admissions.source.js';

/**
 * An application entered at the counter.
 *
 * The other way in is the public enquiry form on the school's website, filled
 * in by a parent. This is the same record from the other side: a family who
 * telephoned, walked in, or posted a form, and somebody in the office typing
 * what they said.
 *
 * Which is why the fields are not the same as the public form's. That one asks
 * the least it can get away with, because every extra box loses a parent
 * halfway. This one is a person with the answers in front of them, so it asks
 * for everything the record can hold and marks only what the pipeline needs.
 */
export interface ApplicationFormProps {
  branches: readonly { id: string; label: string }[];
  classes: readonly { id: string; label: string }[];
  /** The school's own lists, for the dropdowns that are its data rather than ours. */
  lookups: SettingsSource;
  onSave: (application: NewApplication) => Promise<void>;
  onClose: () => void;
  error?: string | null | undefined;
  busy?: boolean;
}

/**
 * Where the family came from, and where the application starts.
 *
 * Both deliberately short. `source` is a lookup everywhere else in this
 * product, and it should be one here too - but it is a CHECK constraint on the
 * column, so a school adding "school fair" to a list would meet a database
 * refusal. That is a migration and an item, not something to fake in a form.
 */
const SOURCES = ['walk_in', 'phone', 'website', 'referral', 'event'] as const;
const STAGES = ['enquiry', 'applied'] as const;

export function ApplicationForm({
  branches,
  classes,
  lookups,
  onSave,
  onClose,
  error,
  busy = false,
}: ApplicationFormProps) {
  const t = useStrings();

  const [branchId, setBranchId] = useState(branches[0]?.id ?? '');
  const [fullName, setFullName] = useState('');
  const [dateOfBirth, setDateOfBirth] = useState('');
  const [gender, setGender] = useState('');
  const [seekingClassId, setSeekingClassId] = useState('');
  const [guardianName, setGuardianName] = useState('');
  const [guardianPhone, setGuardianPhone] = useState('+91');
  const [guardianEmail, setGuardianEmail] = useState('');
  const [source, setSource] = useState<(typeof SOURCES)[number]>('walk_in');
  const [stage, setStage] = useState<(typeof STAGES)[number]>('enquiry');
  const [notes, setNotes] = useState('');

  // The school's own gender list, as on the student form. Absent while it
  // loads: a dropdown with nothing in it reads as broken.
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

  const submit = (event: React.FormEvent) => {
    event.preventDefault();
    void onSave({
      branchId,
      fullName: fullName.trim(),
      guardianName: guardianName.trim(),
      guardianPhone: guardianPhone.trim(),
      ...(dateOfBirth ? { dateOfBirth } : {}),
      ...(gender ? { gender } : {}),
      ...(seekingClassId ? { seekingClassId } : {}),
      ...(guardianEmail.trim() ? { guardianEmail: guardianEmail.trim() } : {}),
      source,
      stage,
      ...(notes.trim() ? { notes: notes.trim() } : {}),
    });
  };

  return (
    <Dialog open onOpenChange={(next) => (next ? undefined : onClose())}>
      <DialogContent className="max-w-2xl">
        <DialogHeader>
          <DialogTitle>{t.admissions.newTitle}</DialogTitle>
          <DialogDescription>{t.admissions.newLead}</DialogDescription>
        </DialogHeader>

        <form className="flex flex-col gap-5" onSubmit={submit}>
          <section className="flex flex-col gap-3">
            <h3 className="m-0 text-label font-bold uppercase tracking-label text-[var(--ais-color-text-faint)]">
              {t.admissions.theChild}
            </h3>
            <div className="grid gap-4 sm:grid-cols-2">
              <Field label={t.admissions.childName} className="sm:col-span-2">
                <Input
                  autoFocus
                  value={fullName}
                  onChange={(e) => setFullName(e.target.value)}
                  required
                  maxLength={120}
                />
              </Field>

              <Field label={t.admissions.dob} htmlFor="applicant-dob">
                <DatePicker
                  id="applicant-dob"
                  label={t.admissions.dob}
                  value={dateOfBirth}
                  onChange={setDateOfBirth}
                  clearLabel={t.calendarsUi.clearDate}
                  max={dateToDay(new Date())}
                  years={{ from: new Date().getFullYear() - 25, to: new Date().getFullYear() }}
                />
              </Field>

              {genders.length > 0 ? (
                <Field label={t.admissions.gender}>
                  <Select
                    label={t.admissions.gender}
                    value={gender}
                    onChange={setGender}
                    clearable
                    placeholder={t.admissions.choose}
                    options={genders.map((o) => ({ value: o.value, label: o.label }))}
                  />
                </Field>
              ) : null}

              <Field label={t.admissions.seekingClass} hint={t.admissions.seekingHint}>
                <Select
                  label={t.admissions.seekingClass}
                  value={seekingClassId}
                  onChange={setSeekingClassId}
                  clearable
                  placeholder={t.admissions.notDecided}
                  options={classes.map((c) => ({ value: c.id, label: c.label }))}
                />
              </Field>

              {/* Only where there is a choice to make. */}
              {branches.length > 1 ? (
                <Field label={t.admissions.campus}>
                  <Select
                    label={t.admissions.campus}
                    value={branchId}
                    onChange={setBranchId}
                    options={branches.map((b) => ({ value: b.id, label: b.label }))}
                  />
                </Field>
              ) : null}
            </div>
          </section>

          <section className="flex flex-col gap-3">
            <h3 className="m-0 text-label font-bold uppercase tracking-label text-[var(--ais-color-text-faint)]">
              {t.admissions.theGuardian}
            </h3>
            <div className="grid gap-4 sm:grid-cols-2">
              <Field label={t.admissions.guardianName}>
                <Input
                  value={guardianName}
                  onChange={(e) => setGuardianName(e.target.value)}
                  required
                  maxLength={120}
                />
              </Field>

              <Field label={t.admissions.guardianPhone} hint={t.admissions.phoneHint}>
                <Input
                  type="tel"
                  value={guardianPhone}
                  onChange={(e) => setGuardianPhone(e.target.value)}
                  required
                  // The same shape the server insists on, so a wrong number is
                  // caught in the box rather than after the round trip.
                  pattern="\+[1-9][0-9]{7,14}"
                  placeholder="+919876500000"
                  className="font-mono"
                />
              </Field>

              <Field label={t.admissions.guardianEmail} className="sm:col-span-2">
                <Input
                  type="email"
                  value={guardianEmail}
                  onChange={(e) => setGuardianEmail(e.target.value)}
                  maxLength={160}
                />
              </Field>
            </div>
          </section>

          <section className="flex flex-col gap-3">
            <h3 className="m-0 text-label font-bold uppercase tracking-label text-[var(--ais-color-text-faint)]">
              {t.admissions.theApplication}
            </h3>
            <div className="grid gap-4 sm:grid-cols-2">
              <Field label={t.admissions.sourceLabel}>
                <Select
                  label={t.admissions.sourceLabel}
                  value={source}
                  onChange={(next) => setSource(next as (typeof SOURCES)[number])}
                  options={SOURCES.map((s) => ({ value: s, label: t.admissions.sources[s] }))}
                />
              </Field>

              {/*
                Only the first two stages.

                A form that arrived in the post has genuinely been applied for,
                so "applied" is honest. Anything past that is a decision the
                school has not taken yet - and decisions are taken on the
                applicant's own panel, where they are recorded with a reason
                and show up on the timeline.
              */}
              <Field label={t.admissions.startAt} hint={t.admissions.startHint}>
                <Select
                  label={t.admissions.startAt}
                  value={stage}
                  onChange={(next) => setStage(next as (typeof STAGES)[number])}
                  options={STAGES.map((s) => ({ value: s, label: t.admissions.stages[s] }))}
                />
              </Field>

              <Field label={t.admissions.notes} className="sm:col-span-2">
                <Textarea
                  value={notes}
                  onChange={(e) => setNotes(e.target.value)}
                  rows={2}
                  maxLength={2000}
                />
              </Field>
            </div>
          </section>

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
              {busy ? t.admissions.creating : t.admissions.createIt}
            </Button>
          </DialogFooter>
        </form>
      </DialogContent>
    </Dialog>
  );
}
