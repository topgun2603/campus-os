import { Check } from 'lucide-react';
import { Icon } from '../shell/icons.js';
import type { IconName } from '../shell/icons.js';
import type { Strings } from '../i18n/strings.js';
import { cn } from '../lib/cn.js';

/**
 * The modules a plan includes, as cards grouped by what a school does with
 * them (owner, 2026-11-01: "design more modular"). Each card is the module's
 * icon, its name and one line on what it is for; included is a blue card with
 * a tick. Every group says how many of its modules are in and can take or
 * drop them all at once.
 */
type Group = {
  key: keyof Strings['planModules']['groups'];
  tone: string;
  modules: { key: string; icon: IconName }[];
};

const GROUPS: Group[] = [
  {
    key: 'people',
    tone: 'from-[#A855F7] to-[#6D28D9]',
    modules: [
      { key: 'student_records', icon: 'students' },
      { key: 'staff_hr_payroll', icon: 'staff' },
      { key: 'appraisal', icon: 'appraisal' },
      { key: 'consent', icon: 'consent' },
    ],
  },
  {
    key: 'academics',
    tone: 'from-[#22C55E] to-[#15803D]',
    modules: [
      { key: 'attendance', icon: 'attendance' },
      { key: 'exams_grading', icon: 'exams' },
      { key: 'homework_submissions', icon: 'review' },
      { key: 'events', icon: 'events' },
    ],
  },
  {
    key: 'learning',
    tone: 'from-[#38BDF8] to-[#0A66FF]',
    modules: [
      { key: 'smart_lms', icon: 'learning' },
      { key: 'learning_progress', icon: 'analytics' },
      { key: 'course_purchases', icon: 'courses' },
      { key: 'ai_student_insights', icon: 'sparkle' },
    ],
  },
  {
    key: 'money',
    tone: 'from-[#F59E0B] to-[#C2410C]',
    modules: [
      { key: 'fee_structure', icon: 'fees' },
      { key: 'invoicing_payments', icon: 'invoices' },
      { key: 'fee_payments', icon: 'ledger' },
      { key: 'school_store', icon: 'payouts' },
    ],
  },
  {
    key: 'operations',
    tone: 'from-[#14B8A6] to-[#0F766E]',
    modules: [
      { key: 'transport', icon: 'transport' },
      { key: 'transport_requests', icon: 'transport' },
      { key: 'library', icon: 'library' },
      { key: 'hostel', icon: 'facilities' },
      { key: 'facilities', icon: 'facilities' },
    ],
  },
  {
    key: 'community',
    tone: 'from-[#F43F5E] to-[#BE123C]',
    modules: [
      { key: 'alumni', icon: 'alumni' },
      { key: 'donations', icon: 'community' },
      { key: 'careers', icon: 'community' },
      { key: 'support', icon: 'support' },
    ],
  },
  {
    key: 'admin',
    tone: 'from-[#64748B] to-[#1E293B]',
    modules: [
      { key: 'roles_audit', icon: 'governance' },
      { key: 'group_benchmarking', icon: 'benchmark' },
      { key: 'group_finance', icon: 'ledger' },
    ],
  },
];

export function ModulePicker({
  available,
  selected,
  onChange,
  t,
}: {
  /** The module keys a plan may include, from the API. */
  available: readonly string[];
  selected: readonly string[];
  onChange: (next: string[]) => void;
  t: Strings;
}) {
  const m = t.planModules;
  const known = new Set(GROUPS.flatMap((g) => g.modules.map((x) => x.key)));
  // A module the API offers that no group names yet still gets a card.
  const groups: Group[] = [
    ...GROUPS.map((g) => ({ ...g, modules: g.modules.filter((x) => available.includes(x.key)) })),
    {
      key: 'other' as const,
      tone: 'from-[#94A3B8] to-[#475569]',
      modules: available.filter((k) => !known.has(k)).map((k) => ({ key: k, icon: 'settings' as IconName })),
    },
  ].filter((g) => g.modules.length > 0);

  const toggle = (key: string) =>
    onChange(selected.includes(key) ? selected.filter((k) => k !== key) : [...selected, key]);

  return (
    <div className="flex flex-col gap-4" data-part="plan-modules">
      <div className="flex flex-wrap items-center justify-between gap-2">
        <span className="ais-type-section-label">{t.platformTenants.modulesLabel}</span>
        <span className="flex items-center gap-2">
          <span className="rounded-full bg-[#E0EAFF] px-3 py-1 text-meta font-semibold text-[#1D4ED8]" data-part="module-count">
            {m.selectedCount(selected.length, available.length)}
          </span>
          <button
            type="button"
            className="text-meta font-semibold text-[#0A66FF] hover:underline"
            data-part="modules-all"
            onClick={() => onChange(selected.length === available.length ? [] : [...available])}
          >
            {selected.length === available.length ? m.clearAll : m.selectAll}
          </button>
        </span>
      </div>

      {groups.map((group) => {
        const keys = group.modules.map((x) => x.key);
        const inGroup = keys.filter((k) => selected.includes(k)).length;
        const all = inGroup === keys.length;
        return (
          <section key={group.key} className="flex flex-col gap-2" data-group={group.key}>
            <div className="flex items-center justify-between gap-2">
              <h3 className="m-0 flex items-center gap-2 text-body font-bold">
                <span className={cn('size-2.5 rounded-full bg-gradient-to-br', group.tone)} aria-hidden="true" />
                {m.groups[group.key]}
                <span className="text-meta font-medium text-muted-foreground">
                  {m.groupCount(inGroup, keys.length)}
                </span>
              </h3>
              <button
                type="button"
                className="text-meta font-semibold text-[#0A66FF] hover:underline"
                onClick={() =>
                  onChange(
                    all
                      ? selected.filter((k) => !keys.includes(k))
                      : [...selected, ...keys.filter((k) => !selected.includes(k))],
                  )
                }
              >
                {all ? m.clearGroup : m.selectGroup}
              </button>
            </div>
            <div className="grid grid-cols-1 gap-2 sm:grid-cols-2 xl:grid-cols-4">
              {group.modules.map(({ key, icon }) => {
                const on = selected.includes(key);
                const info = m.items[key];
                return (
                  <label
                    key={key}
                    className={cn(
                      'relative flex cursor-pointer items-start gap-3 rounded-2xl border bg-card p-3 transition-colors',
                      on
                        ? 'border-[#0A66FF] bg-[#F5F9FF] shadow-[0_6px_18px_-10px_#0A66FF]'
                        : 'border-border hover:border-[#93C5FD]',
                    )}
                  >
                    <input
                      type="checkbox"
                      className="sr-only"
                      checked={on}
                      data-module={key}
                      onChange={() => toggle(key)}
                    />
                    <span
                      aria-hidden="true"
                      className={cn(
                        'flex size-10 flex-none items-center justify-center rounded-xl bg-gradient-to-br text-white [&_svg]:size-5',
                        group.tone,
                      )}
                    >
                      <Icon name={icon} />
                    </span>
                    <span className="flex min-w-0 flex-col">
                      <span className="text-body font-semibold">{info?.name ?? key}</span>
                      <span className="text-meta text-muted-foreground">{info?.text ?? ''}</span>
                    </span>
                    <span
                      aria-hidden="true"
                      className={cn(
                        'absolute right-2.5 top-2.5 flex size-5 items-center justify-center rounded-full border',
                        on ? 'border-[#0A66FF] bg-[#0A66FF] text-white' : 'border-border bg-card',
                      )}
                    >
                      {on ? <Check className="size-3.5" strokeWidth={3} /> : null}
                    </span>
                  </label>
                );
              })}
            </div>
          </section>
        );
      })}
    </div>
  );
}
