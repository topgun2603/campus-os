import { useCallback, useEffect, useMemo, useState } from 'react';
import { Screen, type ScreenStatus } from '../components/index.js';
import { Badge, Button, Card, Input, SectionLabel, Skeleton } from '../ui/index.js';
import { cn } from '../lib/cn.js';
import { useTenant } from '../shell/tenant-context.js';
import { useStrings } from '../i18n/context.js';
import { api } from '../auth/session.js';
import type { components } from '@ai-school/api-client';

type RoleList = components['schemas']['RoleList'];
type Role = components['schemas']['RoleDto'];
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
};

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

      <Screen
        status={status}
        skeleton={
          <div className={LIST}>
            {Array.from({ length: 4 }, (_, i) => (
              <Skeleton key={i} className="h-14 w-full rounded-card" />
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
      className="flex flex-col items-start gap-[var(--ais-space-tight)]"
    >
      <div className="flex w-full flex-wrap items-start justify-between gap-[var(--ais-space-base)]">
        <div>
          <h2 className="m-0 text-card-title font-bold tracking-card-title">{role.name}</h2>
          {/* A role key is a code, and the system reserves mono for codes. */}
          <span className="font-mono text-meta text-[var(--ais-color-text-faint)]">{role.key}</span>
        </div>
        <span className="text-meta text-muted-foreground">
          {role.grantCount === 0 ? t.roles.heldByNobody : t.roles.heldBy(role.grantCount)}
        </span>
      </div>

      <div className="flex flex-wrap items-center gap-[var(--ais-space-tight)]">
        {role.permissions.length === 0 ? (
          <span className="text-meta">{t.roles.opensNothing}</span>
        ) : (
          role.permissions.map((cell) => (
            <span key={cell.module} className="inline-flex items-center gap-1.5">
              <Badge tone={cell.level === 'A' ? 'selected' : cell.level === 'W' ? 'paid' : 'read'}>
                {cell.module.replaceAll('_', ' ')} {cell.level}
              </Badge>
              {cell.deny && cell.deny.length > 0 ? (
                <span className="text-meta text-[var(--ais-color-semantic-warning)]">
                  {t.roles.without(cell.deny.map((f) => f.replaceAll('_', ' ')).join(', '))}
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
const LIST = 'flex flex-col gap-[var(--ais-space-base)]';

/** One row of the permission table. */
const CELL = 'border-b border-border py-[var(--ais-space-tight)] pr-[var(--ais-space-base)] align-middle';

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
  return (
    <Card
      surface="raised"
      className="flex flex-col gap-[var(--ais-space-base)] border-border-strong"
      aria-label={`Permissions for ${role.name}`}
      role="group"
    >
      <h2 className="m-0 text-card-title font-bold tracking-card-title">{role.name}</h2>
      {/* Not red. It is not an error, it is a consequence, and one the person
          deliberately came here to cause. */}
      <p className="m-0 text-body text-[var(--ais-color-semantic-warning)]">
        {role.grantCount === 0 ? t.roles.affectsNobody : t.roles.affects(role.grantCount)}
      </p>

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
                className="border-b border-border pb-[var(--ais-space-tight)] text-label font-bold uppercase tracking-label text-[var(--ais-color-text-faint)]"
              >
                {heading}
              </th>
            ))}
          </tr>
        </thead>
        <tbody>
          {modules.map((module) => (
            <tr key={module}>
              <td className={cn(CELL, 'text-row-title font-bold tracking-row-title capitalize')}>
                {module.replaceAll('_', ' ')}
              </td>
              <td className={CELL}>
                <span className="inline-flex gap-1" role="group" aria-label={module}>
                  {LEVELS.map((level) => (
                    <button
                      key={level}
                      type="button"
                      // The letter is the label; `data-level` is the hook, so
                      // a test does not have to read a class the design
                      // system owns.
                      data-level={level}
                      className={cn(
                        'size-8 cursor-pointer rounded-pill border font-mono text-meta font-semibold',
                        'focus-visible:outline focus-visible:outline-2',
                        'focus-visible:outline-offset-2 focus-visible:outline-ring',
                        draft[module] === level
                          ? 'border-ink bg-ink text-ink-foreground'
                          : 'border-border-strong bg-card text-muted-foreground',
                      )}
                      aria-pressed={draft[module] === level}
                      onClick={() => onLevel(module, level)}
                    >
                      {level}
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
                    className="text-meta text-[var(--ais-color-text-disabled)]"
                  >
                    —
                  </span>
                )}
              </td>
            </tr>
          ))}
        </tbody>
      </table>

      <label className="flex flex-col gap-1">
        <SectionLabel>{t.roles.why}</SectionLabel>
        <Input
          value={reason}
          onChange={(e) => onReason(e.target.value)}
          placeholder={t.roles.whyPlaceholder}
        />
      </label>

      <div className="flex gap-[var(--ais-space-tight)]">
        <Button onClick={onSave} disabled={saving}>
          {saving ? t.roles.saving : t.roles.save}
        </Button>
        <Button variant="secondary" onClick={onCancel}>
          {t.roles.cancel}
        </Button>
      </div>
    </Card>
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
