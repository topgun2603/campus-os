import { useCallback, useEffect, useMemo, useState } from 'react';
import { Badge, Button, Card, Dialog, DialogContent, DialogDescription, DialogTitle, Input, Screen, SectionLabel, SkeletonRow } from '../ui/index.js';
import type { ScreenStatus } from '../ui/index.js';
import { cn } from '../lib/cn.js';
import { useTenant } from '../shell/tenant-context.js';
import { useStrings } from '../i18n/context.js';
import { api } from '../auth/session.js';
import type { components } from '@campus-os/api-client';

export type RoleList =components['schemas']['RoleList'];
export type Role =components['schemas']['RoleDto'];
type Cell = components['schemas']['RolePermissionDto'];
type Level = Cell['level'];

/** The handoff's N/R/W/A. N is the absence of a row, so it is not a stored level. */
const LEVELS: readonly (Level | 'N')[] = ['N', 'R', 'W', 'A'];

/**
 * Fields a school can hide per module, and what they are called out loud.
 *
 * A short list on purpose. The mask can name any column, but a designer that
 * offered every column of every table would be a designer nobody could use -
 * and these two are the ones the handoff singles out.
 */
const MASKABLE: Readonly<Record<string, { column: string; label: string }[]>> = {
  student_records: [
    { column: 'medical_notes', label: 'Medical notes' },
    { column: 'counsellor_notes', label: 'Counsellor notes' },
  ],
  // The text of a chat message somebody took back: kept for safeguarding, read
  // only by the principal (authz/default-matrix.json).
  smart_lms: [{ column: 'withdrawn_body', label: 'Withdrawn chat messages' }],
};

/** A module as a person reads it: its name, never its key (owner, 2026-11-12). */
export function moduleLabel(t: ReturnType<typeof useStrings>, key: string): string {
  const named = (t.approvals.modules as Record<string, string>)[key] ?? t.planModules.items[key]?.name;
  if (named) return named;
  const words = key.replaceAll('_', ' ');
  return words.charAt(0).toUpperCase() + words.slice(1);
}

/** A hidden field by its name; the column made readable for one not named above. */
const fieldLabel = (module: string, column: string): string =>
  MASKABLE[module]?.find((f) => f.column === column)?.label ?? column.replaceAll('_', ' ');

/** The badge colour each level wears, here and in the legend. */
const LEVEL_TONE = { R: 'read', W: 'paid', A: 'selected' } as const;

/**
 * The matrix a school edits.
 *
 * "We ship presets; schools clone and tighten per module." Tightening is the
 * word that matters: the common change is a school deciding a role sees less
 * than the preset gave it, and the screen should make that the easy direction.
 *
 * Nothing is saved as it is clicked. A permission change applies to everybody
 * holding the role at once, without their knowing, so it is confirmed
 * deliberately - and the confirmation asks why, because that sentence is the
 * only part of the record a person writes.
 */
export function PermissionDesigner({
  load = fetchRoles,
  save = saveRole,
}: {
  load?: () => Promise<RoleList>;
  save?: (id: string, body: SaveBody) => Promise<Role>;
} = {}) {
  const { user } = useTenant();
  const t = useStrings();
  const [data, setData] = useState<RoleList | null>(null);
  const [failure, setFailure] = useState<number | null>(null);
  const [editing, setEditing] = useState<string | null>(null);
  const [draft, setDraft] = useState<Record<string, Level | 'N'>>({});
  const [deny, setDeny] = useState<Record<string, string[]>>({});
  const [reason, setReason] = useState('');
  const [saving, setSaving] = useState(false);

  const run = useCallback(() => {
    setFailure(null);
    load()
      .then(setData)
      .catch((error: unknown) => setFailure(error instanceof RolesError ? error.status : 0));
  }, [load]);

  useEffect(run, [run]);

  const role = useMemo(
    () => data?.items.find((r) => r.id === editing) ?? null,
    [data, editing],
  );

  const begin = (picked: Role) => {
    setEditing(picked.id);
    setReason('');
    setDraft(
      Object.fromEntries(
        (data?.modules ?? []).map((module) => [
          module,
          picked.permissions.find((p) => p.module === module)?.level ?? 'N',
        ]),
      ),
    );
    setDeny(
      Object.fromEntries(picked.permissions.map((p) => [p.module, [...(p.deny ?? [])]])),
    );
  };

  const commit = async () => {
    if (!role) return;
    setSaving(true);
    const permissions: Cell[] = Object.entries(draft)
      // "None" is the absence of a row, so it is left out rather than sent as
      // a level. The API reads the whole list as the role's new row.
      .filter(([, level]) => level !== 'N')
      .map(([module, level]) => {
        const denied = deny[module] ?? [];
        return {
          module,
          level: level as Level,
          ...(denied.length > 0 ? { deny: denied } : {}),
        };
      });

    try {
      const saved = await save(role.id, {
        permissions,
        ...(reason.trim() ? { reason: reason.trim() } : {}),
      });
      setData((current) =>
        current
          ? { ...current, items: current.items.map((r) => (r.id === saved.id ? saved : r)) }
          : current,
      );
      setEditing(null);
    } catch {
      // Left open with the draft intact: a change that failed to save is a
      // change the person still means to make, and closing the editor would
      // throw it away.
      setFailure(null);
    } finally {
      setSaving(false);
    }
  };

  const status: ScreenStatus = failure
    ? failure === 403
      ? {
          kind: 'noPermission',
          module: t.roles.title.toLowerCase(),
          roles: [...user.roles],
          onRefused: () => undefined,
        }
      : {
          kind: 'error',
          what: t.roles.failed,
          wrote: 'nothing',
          traceId: `web_${Date.now().toString(36)}`,
          onRetry: run,
        }
    : !data
      ? { kind: 'loading' }
      : data.items.length === 0
        ? { kind: 'empty', what: t.roles.noRoles, action: t.roles.askPresets }
        : { kind: 'ready' };

  return (
    <div className={LIST}>
      <header>
        <h1 className="m-0 text-page-title font-extrabold tracking-page-title">{t.roles.title}</h1>
        <p className="mt-1 mb-0 max-w-[68ch] text-body text-muted-foreground">{t.roles.lead}</p>
      </header>

      {/* What the colours on each role mean (owner, 2026-11-12: "I need the legend"). */}
      <section
        className="flex flex-wrap items-start gap-x-6 gap-y-3 rounded-card border border-border bg-card px-5 py-4"
        aria-label={t.roles.legendTitle}
        data-part="level-legend"
      >
        <span className="text-label font-bold uppercase tracking-label text-muted-foreground">{t.roles.legendTitle}</span>
        {(['R', 'W', 'A'] as const).map((level) => (
          <span key={level} className="flex max-w-[260px] flex-col gap-1">
            <Badge tone={LEVEL_TONE[level]} className="self-start">
              {t.roles.levels[level]}
            </Badge>
            <span className="text-meta text-muted-foreground">{t.roles.levelHints[level]}</span>
          </span>
        ))}
        <span className="flex max-w-[260px] flex-col gap-1">
          <span className="self-start text-meta font-semibold text-[var(--cos-color-semantic-warning)]">{t.roles.without('…')}</span>
          <span className="text-meta text-muted-foreground">{t.roles.legendHidden}</span>
        </span>
      </section>

      <Screen
        status={status}
        skeleton={
          <div className={LIST}>
            {Array.from({ length: 4 }, (_, i) => (
              <SkeletonRow key={i} />
            ))}
          </div>
        }
      >
        {data ? (
          <div className={LIST}>
            {data.items.map((r) => (
              <RoleCard key={r.id} role={r} onEdit={() => begin(r)} />
            ))}
          </div>
        ) : null}
      </Screen>

      {/* The role opens over the list, never under it (CLAUDE.md: forms open in dialogs). */}
      <Dialog open={role !== null} onOpenChange={(open) => (open ? undefined : setEditing(null))}>
        <DialogContent
          className="flex max-h-[min(90vh,860px)] w-[calc(100vw-2rem)] max-w-[880px] flex-col gap-0 overflow-hidden p-0"
          data-dialog="role"
        >
          <DialogTitle className="sr-only">{role ? t.roles.edit(role.name) : t.roles.title}</DialogTitle>
          <DialogDescription className="sr-only">{t.roles.lead}</DialogDescription>
      {role ? (
        <Editor
          role={role}
          modules={data?.modules ?? []}
          draft={draft}
          deny={deny}
          reason={reason}
          saving={saving}
          onLevel={(module, level) => setDraft((d) => ({ ...d, [module]: level }))}
          onDeny={(module, column, denied) =>
            setDeny((d) => {
              const current = new Set(d[module] ?? []);
              if (denied) current.add(column);
              else current.delete(column);
              return { ...d, [module]: [...current] };
            })
          }
          onReason={setReason}
          onCancel={() => setEditing(null)}
          onSave={() => {
            void commit();
          }}
        />
      ) : null}
        </DialogContent>
      </Dialog>
    </div>
  );
}

/**
 * One role, and how many people it would change.
 *
 * The count is the first thing on the card because it is the first thing an
 * admin needs: a role held by nobody can be edited freely, and one held by
 * forty people cannot.
 */
export function RoleCard({ role, onEdit }: { role: Role; onEdit: () => void }) {
  const t = useStrings();
  return (
    <Card
      className="flex flex-col items-start gap-[var(--cos-space-tight)]"
    >
      <div className="flex w-full flex-wrap items-start justify-between gap-[var(--cos-space-base)]">
        <div>
          <h2 className="m-0 text-card-title font-bold tracking-card-title">{role.name}</h2>
          {/* A role key is a code, and the system reserves mono for codes. */}
          <span className="font-mono text-meta text-[var(--cos-color-text-faint)]">{role.key}</span>
        </div>
        <span className="text-meta text-muted-foreground">
          {role.grantCount === 0 ? t.roles.heldByNobody : t.roles.heldBy(role.grantCount)}
        </span>
      </div>

      <div className="flex flex-wrap items-center gap-[var(--cos-space-tight)]">
        {role.permissions.length === 0 ? (
          <span className="text-meta">{t.roles.opensNothing}</span>
        ) : (
          role.permissions.map((cell) => (
            <span key={cell.module} className="inline-flex items-center gap-1.5">
              <Badge tone={LEVEL_TONE[cell.level as 'R' | 'W' | 'A'] ?? 'read'}>
                {moduleLabel(t, cell.module)} · {t.roles.levels[cell.level as 'R' | 'W' | 'A'] ?? cell.level}
              </Badge>
              {cell.deny && cell.deny.length > 0 ? (
                <span className="text-meta text-[var(--cos-color-semantic-warning)]">
                  {t.roles.without(cell.deny.map((c) => fieldLabel(cell.module, c)).join(', '))}
                </span>
              ) : null}
            </span>
          ))
        )}
      </div>

      <Button variant="secondary" onClick={onEdit}>
        {t.roles.edit(role.name)}
      </Button>
    </Card>
  );
}

/** The page, the role list and the loading list all stack the same way. */
const LIST = 'flex flex-col gap-[var(--cos-space-base)]';

/** One row of the permission table. */
const CELL = 'border-b border-border py-[var(--cos-space-tight)] pr-[var(--cos-space-base)] align-middle';

export interface SaveBody {
  permissions: Cell[];
  reason?: string;
}

/**
 * The row being changed.
 *
 * Exported because it is where this screen's decisions live - the warning that
 * scales with who holds the role, the "none" level that is never stored, the
 * masks offered only where the role opens the module - and because effects do
 * not run under react-dom/server, so it cannot be reached through a click.
 */
export function Editor({
  role,
  modules,
  draft,
  deny,
  reason,
  saving,
  onLevel,
  onDeny,
  onReason,
  onCancel,
  onSave,
}: {
  role: Role;
  modules: readonly string[];
  draft: Record<string, Level | 'N'>;
  deny: Record<string, string[]>;
  reason: string;
  saving: boolean;
  onLevel: (module: string, level: Level | 'N') => void;
  onDeny: (module: string, column: string, denied: boolean) => void;
  onReason: (reason: string) => void;
  onCancel: () => void;
  onSave: () => void;
}) {
  const t = useStrings();
  /*
   * Drawn for the dialog it opens in: the role and what changing it touches on
   * top, the table scrolling in the middle, the reason and the buttons fixed at
   * the foot - so a long module list never pushes Save off the screen.
   */
  return (
    <div className="flex min-h-0 flex-1 flex-col" aria-label={`Permissions for ${role.name}`} role="group" data-form="role">
      <header className="flex flex-col gap-1 border-b border-border px-6 pb-4 pt-5 pr-14">
        <h2 className="m-0 text-[20px] font-extrabold tracking-tight">{role.name}</h2>
        {/* Not red. It is not an error, it is a consequence, and one the person
            deliberately came here to cause. */}
        <p className="m-0 text-body text-[var(--cos-color-semantic-warning)]">
          {role.grantCount === 0 ? t.roles.affectsNobody : t.roles.affects(role.grantCount)}
        </p>
      </header>

      <div className="min-h-0 flex-1 overflow-y-auto px-6 py-4">

      {/*
        A table, because it is one: modules down, level across, and a column
        for the fields a role may not see. Not the data table from `ui` - that
        one is a card of its own with a header band, and this is a form that
        lives inside the card already around it.
      */}
      <table className="w-full border-collapse text-left">
        <thead>
          <tr>
            {[t.roles.colModule, t.roles.colLevel, t.roles.colHidden].map((heading) => (
              <th
                key={heading}
                className="border-b border-border pb-[var(--cos-space-tight)] text-label font-bold uppercase tracking-label text-[var(--cos-color-text-faint)]"
              >
                {heading}
              </th>
            ))}
          </tr>
        </thead>
        <tbody>
          {modules.map((module) => (
            <tr key={module}>
              <td className={cn(CELL, 'text-row-title font-bold tracking-row-title')}>
                {moduleLabel(t, module)}
              </td>
              <td className={CELL}>
                <span className="inline-flex flex-wrap gap-1 rounded-pill bg-muted p-1" role="group" aria-label={module}>
                  {LEVELS.map((level) => (
                    <button
                      key={level}
                      type="button"
                      // The letter is the label; `data-level` is the hook, so
                      // a test does not have to read a class the design
                      // system owns.
                      data-level={level}
                      title={t.roles.levelHints[level]}
                      className={cn(
                        'h-8 cursor-pointer whitespace-nowrap rounded-pill border px-3 text-meta font-semibold transition-colors',
                        'focus-visible:outline focus-visible:outline-2',
                        'focus-visible:outline-offset-2 focus-visible:outline-ring',
                        draft[module] === level
                          ? 'border-primary bg-primary text-primary-foreground shadow-sm'
                          : 'border-border-strong bg-card text-muted-foreground hover:border-primary/50 hover:text-foreground',
                      )}
                      aria-pressed={draft[module] === level}
                      onClick={() => onLevel(module, level)}
                    >
                      {t.roles.levels[level]}
                    </button>
                  ))}
                </span>
              </td>
              <td className={CELL}>
                {/* Only where the level grants something. "Cannot see" beside
                    a module the role cannot open at all is a question with no
                    meaning. */}
                {draft[module] !== 'N' && MASKABLE[module] ? (
                  MASKABLE[module].map((field) => (
                    <label
                      key={field.column}
                      className="flex min-h-7 items-center gap-1.5 text-meta normal-case text-muted-foreground"
                    >
                      <input
                        type="checkbox"
                        checked={(deny[module] ?? []).includes(field.column)}
                        onChange={(e) => onDeny(module, field.column, e.target.checked)}
                      />
                      {field.label}
                    </label>
                  ))
                ) : (
                  <span
                    data-part="nothing-to-hide"
                    className="text-meta text-[var(--cos-color-text-disabled)]"
                  >
                    —
                  </span>
                )}
              </td>
            </tr>
          ))}
        </tbody>
      </table>
      </div>

      <footer className="flex flex-wrap items-end justify-between gap-3 border-t border-border bg-card px-6 py-4">
        <label className="flex min-w-[240px] flex-1 flex-col gap-1">
          <SectionLabel>{t.roles.why}</SectionLabel>
          <Input
            value={reason}
            onChange={(e) => onReason(e.target.value)}
            placeholder={t.roles.whyPlaceholder}
          />
        </label>
        <span className="flex gap-2">
          <Button variant="secondary" onClick={onCancel}>
            {t.roles.cancel}
          </Button>
          <Button onClick={onSave} disabled={saving} className="min-w-28 font-bold">
            {saving ? t.roles.saving : t.roles.save}
          </Button>
        </span>
      </footer>
    </div>
  );
}

export class RolesError extends Error {
  constructor(readonly status: number) {
    super(`roles returned ${status}`);
    this.name = 'RolesError';
  }
}

async function fetchRoles(): Promise<RoleList> {
  const { data, error, response } = await api.GET('/v1/roles', {});
  const status = response.status;
  if (error || !data) throw new RolesError(status);
  return data;
}

async function saveRole(id: string, body: SaveBody): Promise<Role> {
  const { data, error, response } = await api.PUT('/v1/roles/{id}', {
    params: { path: { id } },
    body,
  });
  const status = response.status;
  if (error || !data) throw new RolesError(status);
  return data;
}
