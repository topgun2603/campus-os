import { useEffect, useState } from 'react';
import { ArrowRight, ClipboardList } from 'lucide-react';
import { Link } from '@tanstack/react-router';
import { useStrings } from '../i18n/context.js';
import type { StudentAdmission, StudentSource } from './students.source.js';

/**
 * Where a child came from, on the page a roster row opens.
 *
 * The other end of the link an enrolled application points with. It sits
 * here rather than on the edit form because this is where a row click lands
 * and where somebody following that link arrives - the form is for changing
 * a record, and this is a fact about it that nobody edits.
 *
 * It renders nothing at all for a child who never applied, and that is the
 * common case rather than the edge one: a school arriving on this product
 * has a roll already, and direct admission and the spreadsheet import both
 * make children with no enquiry form behind them. An empty panel reading
 * "no application" on nineteen hundred records would be noise on every one
 * of them.
 *
 * It also renders nothing when the request fails. A provenance line is the
 * least important thing on a student's page, and a school whose admissions
 * module is refusing should still get the page.
 */
export function CameFrom({ source, studentId }: { source: StudentSource; studentId: string }) {
  const t = useStrings();
  const [admission, setAdmission] = useState<StudentAdmission | null>(null);

  useEffect(() => {
    let live = true;
    setAdmission(null);
    source
      .admission(studentId)
      .then((found) => {
        if (live) setAdmission(found);
      })
      .catch(() => {
        if (live) setAdmission(null);
      });
    return () => {
      live = false;
    };
  }, [source, studentId]);

  if (!admission) return null;

  return (
    <Link
      to="/admissions"
      search={{ application: admission.applicationId }}
      className="flex max-w-xl items-center gap-2.5 rounded-card border border-border bg-card px-3 py-2.5 text-[12.5px] text-[var(--ais-color-text-secondary)] no-underline shadow-card hover:bg-[var(--ais-pill-selected-bg)] hover:text-[var(--ais-pill-selected-ink)]"
      title={t.students.openApplication}
    >
      <ClipboardList className="size-4 shrink-0" aria-hidden="true" />
      <span className="flex min-w-0 flex-1 flex-wrap items-baseline gap-x-2">
        <span>{t.students.admittedVia}</span>
        <span className="font-mono font-semibold">{admission.reference}</span>
        <span className="text-[11px] opacity-75">
          {[
            admission.source ? t.students.cameFrom(admission.source) : null,
            t.students.tookDays(admission.daysToEnrol),
          ]
            .filter(Boolean)
            .join(' · ')}
        </span>
      </span>
      <ArrowRight className="size-3.5 shrink-0" aria-hidden="true" />
    </Link>
  );
}
