import { useState } from 'react';
import { GraduationCap, Loader2 } from 'lucide-react';
import {
  Button,
  Dialog,
  DialogContent,
  DialogDescription,
  DialogFooter,
  DialogHeader,
  DialogTitle,
  Field,
  Input,
  Select,
} from '../ui/index.js';
import { useStrings } from '../i18n/context.js';

/**
 * Enrolling: the moment an application becomes a child on the roll.
 *
 * A dialog rather than another button on the stage strip, because this is the
 * only move that needs something the application does not already hold. Name,
 * date of birth, campus, guardian - all of it was taken at the counter weeks
 * ago and is carried across untouched. What is missing is the number the
 * school will write on everything, and there is no inventing one: schools
 * number their own way, and a number we made up would be wrong on the first
 * certificate printed.
 *
 * The section is offered and optional. A child can be enrolled before anyone
 * has decided which room they sit in, which is an ordinary August and not a
 * mistake.
 *
 * Only the sections at the application's campus that the caller may place a
 * child in are offered (S2-WEB-16). The server refuses the rest, so offering
 * them was offering a choice that could only fail.
 */
export type Places =
  | { kind: 'loading' }
  | { kind: 'ready'; sections: readonly { id: string; label: string }[] }
  | { kind: 'failed' };

export interface EnrolFormProps {
  /** Who is being enrolled, for a heading that names them. */
  name: string;
  /** What they applied for, so the section list opens on the right class. */
  seekingClass?: string | null | undefined;
  /** The sections at this application's campus the caller may place into. */
  places: Places;
  busy: boolean;
  error?: string | null | undefined;
  onEnrol: (body: { admissionNo: string; sectionId?: string }) => void;
  onClose: () => void;
}

export function EnrolForm({
  name,
  seekingClass,
  places,
  busy,
  error,
  onEnrol,
  onClose,
}: EnrolFormProps) {
  const t = useStrings();
  const [admissionNo, setAdmissionNo] = useState('');
  const [sectionId, setSectionId] = useState('');

  return (
    <Dialog open onOpenChange={(next) => (next ? undefined : onClose())}>
      <DialogContent className="max-w-md">
        <DialogHeader>
          <DialogTitle className="flex items-center gap-2">
            <span className="flex size-8 shrink-0 items-center justify-center rounded-full bg-accent text-accent-foreground">
              <GraduationCap className="size-4" />
            </span>
            {t.admissions.enrolTitle}
          </DialogTitle>
          <DialogDescription>{t.admissions.enrolLead(name)}</DialogDescription>
        </DialogHeader>

        <form
          className="flex flex-col gap-4"
          onSubmit={(event) => {
            event.preventDefault();
            if (!admissionNo.trim() || busy) return;
            onEnrol({
              admissionNo: admissionNo.trim(),
              ...(sectionId ? { sectionId } : {}),
            });
          }}
        >
          <Field label={t.admissions.admissionNo} hint={t.admissions.admissionNoHint}>
            <Input
              autoFocus
              value={admissionNo}
              onChange={(e) => setAdmissionNo(e.target.value)}
              required
              maxLength={40}
              placeholder="ADM-2026-0042"
              className="font-mono"
            />
          </Field>

          <PlaceField
            places={places}
            seekingClass={seekingClass}
            value={sectionId}
            onChange={setSectionId}
          />


          {error ? (
            <p className="m-0 text-body text-destructive" role="alert">
              {error}
            </p>
          ) : null}

          {/*
            Said plainly, because it is the one move on this screen that
            creates a record somewhere else. A registrar should know the child
            is about to appear on the roster before pressing it, not discover
            it afterwards.
          */}
          <p className="m-0 rounded-inner bg-[var(--cos-state-loading-bg)] px-3 py-2 text-meta text-muted-foreground">
            {t.admissions.enrolNote}
          </p>

          <DialogFooter>
            <Button type="button" variant="ghost" onClick={onClose}>
              {t.students.cancel}
            </Button>
            <Button type="submit" disabled={busy || !admissionNo.trim()}>
              {busy ? <Loader2 className="animate-spin" /> : null}
              {t.admissions.enrolAction}
            </Button>
          </DialogFooter>
        </form>
      </DialogContent>
    </Dialog>
  );
}

/**
 * Where the child will sit: a picker of the sections the caller may place
 * into, or a sentence saying why there is none.
 *
 * Exported so it can be rendered on its own: the dialog around it portals,
 * and a test that renders the dialog sees nothing.
 */
export function PlaceField({
  places,
  seekingClass,
  value,
  onChange,
}: {
  places: Places;
  seekingClass?: string | null | undefined;
  value: string;
  onChange: (sectionId: string) => void;
}) {
  const t = useStrings();

  if (places.kind === 'loading') {
    return (
      <p className="m-0 flex items-center gap-2 text-meta text-muted-foreground" role="status">
        <Loader2 className="size-3.5 animate-spin" aria-hidden="true" />
        {t.admissions.placeLoading}
      </p>
    );
  }
  if (places.kind === 'failed') {
    return <p className="m-0 text-meta text-muted-foreground">{t.admissions.placeFailed}</p>;
  }
  if (places.sections.length === 0) {
    return (
      <p className="m-0 text-meta text-muted-foreground" data-place="none">
        {t.admissions.placeNone}
      </p>
    );
  }

  return (
    <Field
      label={t.admissions.placeIn}
      hint={seekingClass ? t.admissions.appliedForHint(seekingClass) : t.admissions.placeInHint}
    >
      <Select
        label={t.admissions.placeIn}
        value={value}
        onChange={onChange}
        clearable
        placeholder={t.admissions.decideLater}
        options={places.sections.map((s) => ({ value: s.id, label: s.label }))}
      />
    </Field>
  );
}
