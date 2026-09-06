import { useCallback, useEffect, useMemo, useState } from 'react';
import { Button, Pill, Screen, SkeletonRow, type ScreenStatus } from '../components/index.js';
import { useTenant } from '../shell/tenant-context.js';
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
          module: 'roles and audit',
          roles: [...user.roles],
          onRefused: () => undefined,
        }
      : {
          kind: 'error',
          what: 'The permission matrix could not be loaded.',
          wrote: 'nothing',
          traceId: `web_${Date.now().toString(36)}`,
          onRetry: run,
        }
    : !data
      ? { kind: 'loading' }
      : data.items.length === 0
        ? { kind: 'empty', what: 'This school has no roles yet', action: 'Ask us for the presets' }
        : { kind: 'ready' };

  return (
    <div className="matrix">
      <header>
        <h1 className="ais-type-page-title">Roles</h1>
        <p className="matrix-lead ais-type-body">
          What each role may open, and which fields it may not see. Changing a row changes it
          for everyone holding that role, at once.
        </p>
      </header>

      <Screen
        status={status}
        skeleton={
          <div className="matrix-list">
            {Array.from({ length: 4 }, (_, i) => (
              <SkeletonRow key={i} />
            ))}
          </div>
        }
      >
        {data ? (
          <div className="matrix-list">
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
  return (
    <article className="matrix-role">
      <div className="matrix-role-head">
        <div>
          <h2 className="ais-type-card-title">{role.name}</h2>
          <span className="matrix-key ais-type-meta">{role.key}</span>
        </div>
        <span className="matrix-held ais-type-meta">
          {role.grantCount === 0
            ? 'Held by nobody'
            : `${role.grantCount} ${role.grantCount === 1 ? 'person holds' : 'people hold'} this`}
        </span>
      </div>

      <div className="matrix-cells">
        {role.permissions.length === 0 ? (
          <span className="ais-type-meta">Opens nothing</span>
        ) : (
          role.permissions.map((cell) => (
            <span key={cell.module} className="matrix-cell">
              <Pill tone={cell.level === 'A' ? 'selected' : cell.level === 'W' ? 'paid' : 'read'}>
                {cell.module.replaceAll('_', ' ')} {cell.level}
              </Pill>
              {cell.deny && cell.deny.length > 0 ? (
                <span className="matrix-deny ais-type-meta">
                  without {cell.deny.map((f) => f.replaceAll('_', ' ')).join(', ')}
                </span>
              ) : null}
            </span>
          ))
        )}
      </div>

      <Button variant="secondary" onClick={onEdit}>
        Change what {role.name} may open
      </Button>
    </article>
  );
}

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
  return (
    <section className="matrix-editor" aria-label={`Permissions for ${role.name}`}>
      <h2 className="ais-type-card-title">{role.name}</h2>
      <p className="matrix-warn ais-type-body">
        {role.grantCount === 0
          ? 'Nobody holds this role, so nothing changes for anybody today.'
          : `This changes what ${role.grantCount} ${
              role.grantCount === 1 ? 'person' : 'people'
            } can open, the moment you save.`}
      </p>

      <table className="matrix-table">
        <thead>
          <tr>
            <th className="ais-type-section-label">Module</th>
            <th className="ais-type-section-label">Level</th>
            <th className="ais-type-section-label">Cannot see</th>
          </tr>
        </thead>
        <tbody>
          {modules.map((module) => (
            <tr key={module}>
              <td className="ais-type-row-title">{module.replaceAll('_', ' ')}</td>
              <td>
                <span className="matrix-levels" role="group" aria-label={module}>
                  {LEVELS.map((level) => (
                    <button
                      key={level}
                      type="button"
                      className={`matrix-level${draft[module] === level ? ' matrix-level--on' : ''}`}
                      aria-pressed={draft[module] === level}
                      onClick={() => onLevel(module, level)}
                    >
                      {level}
                    </button>
                  ))}
                </span>
              </td>
              <td>
                {/* Only where the level grants something. "Cannot see" beside
                    a module the role cannot open at all is a question with no
                    meaning. */}
                {draft[module] !== 'N' && MASKABLE[module] ? (
                  MASKABLE[module].map((field) => (
                    <label key={field.column} className="matrix-deny-field ais-type-meta">
                      <input
                        type="checkbox"
                        checked={(deny[module] ?? []).includes(field.column)}
                        onChange={(e) => onDeny(module, field.column, e.target.checked)}
                      />
                      {field.label}
                    </label>
                  ))
                ) : (
                  <span className="ais-type-meta matrix-nothing">—</span>
                )}
              </td>
            </tr>
          ))}
        </tbody>
      </table>

      <label className="matrix-reason">
        <span className="ais-type-section-label">Why (optional, but it goes on the record)</span>
        <input
          className="matrix-reason-input ais-type-body"
          value={reason}
          onChange={(e) => onReason(e.target.value)}
          placeholder="Heads of year need attendance across their whole form"
        />
      </label>

      <div className="matrix-actions">
        <Button onClick={onSave} disabled={saving}>
          {saving ? 'Saving' : 'Save this row'}
        </Button>
        <Button variant="secondary" onClick={onCancel}>
          Cancel
        </Button>
      </div>
    </section>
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
