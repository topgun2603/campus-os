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
 */
export interface EnrolFormProps {
  /** Who is being enrolled, for a heading that names them. */
  name: string;
  /** What they applied for, so the section list opens on the right class. */
  seekingClass?: string | null | undefined;
  sections: readonly { id: string; label: string }[];
  busy: boolean;
  error?: string | null | undefined;
  onEnrol: (body: { admissionNo: string; sectionId?: string }) => void;
  onClose: () => void;
}

export function EnrolForm({
  name,
  seekingClass,
  sections,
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

          {sections.length > 0 ? (
            <Field
              label={t.admissions.placeIn}
              hint={
                seekingClass
                  ? t.admissions.appliedForHint(seekingClass)
                  : t.admissions.placeInHint
              }
            >
              <Select
                label={t.admissions.placeIn}
                value={sectionId}
                onChange={setSectionId}
                clearable
                placeholder={t.admissions.decideLater}
                options={sections.map((s) => ({ value: s.id, label: s.label }))}
              />
            </Field>
          ) : null}

          {error ? (
            <p className="m-0 text-[12.5px] text-destructive" role="alert">
              {error}
            </p>
          ) : null}

          {/*
            Said plainly, because it is the one move on this screen that
            creates a record somewhere else. A registrar should know the child
            is about to appear on the roster before pressing it, not discover
            it afterwards.
          */}
          <p className="m-0 rounded-inner bg-[var(--ais-state-loading-bg)] px-3 py-2 text-[11.5px] text-muted-foreground">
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
