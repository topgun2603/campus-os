import { useStrings } from '../i18n/context.js';
import { useTenant } from '../shell/tenant-context.js';
import { useModules } from '../shell/modules-context.js';
import { AcademicPanel } from './AcademicPanel.js';
import type { AcademicSource } from './academic.source.js';

/**
 * Academic settings: the classes, sections and subjects a school runs.
 *
 * Its own screen at /settings/academic rather than a tab inside Settings. Two
 * reasons, and the second is the one that matters. The shapes disagree: a
 * lookup option is a label and an ordinal, while a class carries a year and a
 * set of sections beneath it, so one page would have rows that disagree about
 * what a row is. And a tab has no address - this is the screen somebody gets
 * sent to ("add 11-C before Monday"), and a link that opens the other half is a
 * link nobody can send.
 *
 * The screen owns the page furniture; the panel owns the editing. Split that
 * way because the panel is the part with state worth keeping to itself, and
 * because a heading belongs to a page rather than to a control.
 */
export interface AcademicScreenProps {
  source: AcademicSource;
}

export function AcademicScreen({ source }: AcademicScreenProps) {
  const t = useStrings();
  const { user } = useTenant();
  const modules = useModules();

  /*
   * Whether to draw the controls at all.
   *
   * The server decides either way; this only decides whether somebody is
   * offered a button that is going to refuse them. Writing needs roles_audit at
   * W - the same grant the lookup lists use, because both change what the whole
   * school may choose from.
   *
   * No modules context at all means a test or a context that failed to load,
   * and the same rule as `Gated` applies: show everything, as it did before
   * this existed, and let the API be the boundary it actually is.
   */
  const canAuthor =
    !modules ||
    modules.modules.some((m) => m.key === 'roles_audit' && (m.level === 'W' || m.level === 'A'));

  return (
    <div className="flex flex-col gap-6">
      <header>
        <h1 className="m-0 text-[25px] font-extrabold leading-tight tracking-[-0.6px]">
          {t.academic.title}
        </h1>
        <p className="m-0 mt-1 max-w-[74ch] text-[12.5px] text-muted-foreground">
          {t.academic.lead}
        </p>
      </header>

      <AcademicPanel source={source} canWrite={canAuthor} roles={[...user.roles]} />
    </div>
  );
}
