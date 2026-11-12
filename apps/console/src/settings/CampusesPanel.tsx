import { useCallback, useEffect, useRef, useState } from 'react';
import type { ApiClient, components } from '@campus-os/api-client';
import { Screen, type ScreenStatus } from '../components/index.js';
import { Button, Card, Field, Input, Skeleton } from '../ui/index.js';
import { useStrings } from '../i18n/context.js';
import type { Strings } from '../i18n/strings.js';
import { FormDialog } from '../ui/form-dialog.js';
import { useTenant } from '../shell/tenant-context.js';
import { Icon } from '../shell/icons.js';
import { isOffline } from '../lms/LibraryPanel.js';
import { cn } from '../lib/cn.js';

/**
 * A school's campuses (owner, 2026-11-02: "we can have multiple campus of
 * the same school, how to create that"). Add a campus, rename it or change
 * its address, close one (never delete: what is filed there stays) or reopen
 * it. The same panel serves the school's own Settings and the platform's
 * school page; only the source differs.
 */
export type Campus = components['schemas']['Campus'];
export type AddCampus = components['schemas']['AddCampus'];
export type ChangeCampus = components['schemas']['ChangeCampus'];

export interface CampusesSource {
  list(): Promise<Campus[]>;
  add(body: AddCampus): Promise<Campus>;
  change(id: string, body: ChangeCampus): Promise<Campus>;
}

export class CampusesError extends Error {
  constructor(
    readonly status: number,
    readonly said: string = '',
  ) {
    super(said || `The campuses API returned ${status}`);
  }
}

async function call<T>(run: () => Promise<{ data?: T; error?: unknown; response: Response }>): Promise<T> {
  let result;
  try {
    result = await run();
  } catch {
    throw new CampusesError(0);
  }
  if (!result.response.ok || !result.data) {
    const body = result.error as { message?: string | string[] } | undefined;
    throw new CampusesError(result.response.status, Array.isArray(body?.message) ? body.message.join('. ') : (body?.message ?? ''));
  }
  return result.data;
}

/** The school's own campuses: /v1/campuses. */
export const apiCampusesSource = (client: ApiClient): CampusesSource => ({
  list: () => call(() => client.GET('/v1/campuses')),
  add: (body) => call(() => client.POST('/v1/campuses', { body })),
  change: (id, body) => call(() => client.PATCH('/v1/campuses/{id}', { params: { path: { id } }, body })),
});

/** One school's campuses, for the platform. */
export const apiSchoolCampusesSource = (client: ApiClient, schoolId: string): CampusesSource => ({
  list: () => call(() => client.GET('/v1/platform/schools/{schoolId}/campuses', { params: { path: { schoolId } } })),
  add: (body) => call(() => client.POST('/v1/platform/schools/{schoolId}/campuses', { params: { path: { schoolId } }, body })),
  change: (id, body) =>
    call(() => client.PATCH('/v1/platform/schools/{schoolId}/campuses/{id}', { params: { path: { schoolId, id } }, body })),
});

interface Draft {
  name: string;
  code: string;
  address: string;
  stateCode: string;
}

/** The form as the API's body, or the first thing wrong with it. */
export function campusFromDraft(d: Draft, editing: boolean): { body: AddCampus } | { problem: keyof Strings['campuses']['problems'] } {
  const name = d.name.trim();
  if (name.length < 2) return { problem: 'name' };
  const code = d.code.trim().toUpperCase();
  if (!editing && code && !/^[A-Z0-9][A-Z0-9-]{0,15}$/.test(code)) return { problem: 'code' };
  if (d.stateCode && !/^\d{2}$/.test(d.stateCode)) return { problem: 'state' };
  return {
    body: {
      name,
      ...(!editing && code ? { code } : {}),
      ...(d.address.trim() ? { address: d.address.trim() } : {}),
      ...(d.stateCode ? { stateCode: d.stateCode } : {}),
    },
  };
}

/** The panel alone: a heading, the add button, the cards. */
export function CampusesPanel({
  source,
  heading = true,
  onChanged,
}: {
  source: CampusesSource;
  heading?: boolean;
  /** After a campus is added or changed: the school's own console reloads its campus picker. */
  onChanged?: (() => void) | undefined;
}) {
  const t = useStrings();
  const { user } = useTenant();
  const c = t.campuses;
  const [list, setList] = useState<Campus[] | null>(null);
  const [failure, setFailure] = useState<number | null>(null);
  const [message, setMessage] = useState<string | null>(null);
  const [adding, setAdding] = useState(false);
  const token = useRef(0);

  const load = useCallback(() => {
    const mine = ++token.current;
    setFailure(null);
    source
      .list()
      .then((l) => {
        if (mine === token.current) setList(l);
      })
      .catch((error: unknown) => {
        if (mine === token.current) setFailure(error instanceof CampusesError ? error.status : 0);
      });
  }, [source]);
  useEffect(() => load(), [load]);

  const status: ScreenStatus =
    failure === 403
      ? { kind: 'noPermission', module: c.module, roles: [...user.roles], onRefused: () => undefined }
      : failure !== null
        ? { kind: 'error', what: failure === 0 || isOffline() ? c.offline : c.failed, wrote: 'nothing', traceId: `campuses-${failure}`, onRetry: load }
        : list === null
          ? { kind: 'loading' }
          : { kind: 'ready' };

  const open = (list ?? []).filter((x) => x.status !== 'closed').length;
  return (
    <section className="flex min-w-0 flex-col gap-4" data-part="campuses">
      <header className="flex flex-wrap items-end justify-between gap-3">
        {heading ? (
          <span className="flex flex-col gap-1">
            <h2 className="m-0 text-[18px] font-bold text-foreground">{c.title}</h2>
            <p className="m-0 max-w-3xl text-body text-muted-foreground">{c.lead}</p>
          </span>
        ) : (
          <span />
        )}
        <span className="flex items-center gap-3">
          {list ? (
            <span className="text-meta text-muted-foreground" data-part="campus-count">
              {c.count(open, list.length - open)}
            </span>
          ) : null}
          {!adding ? (
            <Button data-part="add-campus" onClick={() => setAdding(true)}>
              {c.add}
            </Button>
          ) : null}
        </span>
      </header>
      {message ? (
        <p className="m-0 rounded-2xl bg-[#EEF2FF] px-4 py-3 text-body text-[#3730A3]" role="status" data-part="campus-message">
          {message}
        </p>
      ) : null}
      <FormDialog
        open={adding}
        onClose={() => setAdding(false)}
        name="campus"
        width={640}
        title={c.formTitle}
        description={t.formDialogs.campusAdd}
      >
        <CampusForm
          t={t}
          onCancel={() => setAdding(false)}
          onSave={async (body) => {
            const made = await source.add(body);
            setAdding(false);
            setMessage(c.added(made.name));
            load();
            onChanged?.();
          }}
        />
      </FormDialog>
      <Screen
        status={status}
        skeleton={
          <div className="grid grid-cols-1 gap-4 md:grid-cols-2 xl:grid-cols-3" aria-hidden="true" data-skeleton="campuses">
            {[0, 1].map((i) => (
              <Card key={i} pad="default">
                <Skeleton style={{ width: '60%', height: 22 }} />
              </Card>
            ))}
          </div>
        }
      >
        <div className="grid grid-cols-1 gap-4 md:grid-cols-2 xl:grid-cols-3">
          {(list ?? []).map((campus) => (
            <CampusCard
              key={campus.id}
              campus={campus}
              t={t}
              source={source}
              onChanged={(said) => {
                setMessage(said);
                load();
                onChanged?.();
              }}
            />
          ))}
        </div>
      </Screen>
    </section>
  );
}

/** The school's own page: Settings → Campuses. */
export function CampusesScreen({ source, onChanged }: { source: CampusesSource; onChanged?: () => void }) {
  const t = useStrings();
  return (
    <div className="flex min-w-0 flex-col gap-4" data-screen="campuses">
      <header className="flex flex-col gap-1">
        <h1 className="cos-type-page-title m-0">{t.campuses.title}</h1>
        <p className="cos-type-body m-0 max-w-3xl text-muted-foreground">{t.campuses.lead}</p>
      </header>
      <CampusesPanel source={source} heading={false} onChanged={onChanged} />
    </div>
  );
}

function CampusForm({
  t,
  initial,
  editing = false,
  onSave,
  onCancel,
}: {
  t: Strings;
  initial?: Campus;
  editing?: boolean;
  onSave: (body: AddCampus) => Promise<void>;
  onCancel: () => void;
}) {
  const c = t.campuses;
  const [draft, setDraft] = useState<Draft>({
    name: initial?.name ?? '',
    code: initial?.code ?? '',
    address: initial?.address ?? '',
    stateCode: initial?.stateCode ?? '',
  });
  const [busy, setBusy] = useState(false);
  const [refused, setRefused] = useState<string | null>(null);
  const set = (key: keyof Draft) => (e: { target: { value: string } }) => setDraft((d) => ({ ...d, [key]: e.target.value }));
  const submit = async () => {
    const made = campusFromDraft(draft, editing);
    if ('problem' in made) return setRefused(c.problems[made.problem]);
    if (isOffline()) return setRefused(c.offline);
    setBusy(true);
    setRefused(null);
    try {
      await onSave(made.body);
    } catch (error) {
      setRefused(error instanceof CampusesError && error.status === 409 ? error.said || c.taken : c.failed);
    } finally {
      setBusy(false);
    }
  };
  return (
    <div className="flex flex-col gap-5" data-form="campus">
      <div className="grid grid-cols-1 gap-4 md:grid-cols-2">
        <Field label={c.name}>
          <Input value={draft.name} maxLength={80} data-field="campus-name" onChange={set('name')} />
        </Field>
        {!editing ? (
          <Field label={c.code} hint={c.codeHint}>
            <Input value={draft.code} maxLength={16} data-field="campus-code" onChange={(e) => set('code')({ target: { value: e.target.value.toUpperCase() } })} />
          </Field>
        ) : null}
        <Field label={c.address}>
          <Input value={draft.address} maxLength={300} data-field="campus-address" onChange={set('address')} />
        </Field>
        <Field label={c.stateCode} hint={c.stateCodeHint}>
          <Input value={draft.stateCode} maxLength={2} inputMode="numeric" data-field="campus-state" onChange={set('stateCode')} />
        </Field>
      </div>
      {refused ? (
        <p className="m-0 text-meta text-destructive" role="alert" data-part="refused">
          {refused}
        </p>
      ) : null}
      <span className="flex justify-end gap-2">
        <Button variant="secondary" disabled={busy} onClick={onCancel}>
          {c.cancel}
        </Button>
        <Button disabled={busy} data-part="save-campus" onClick={() => void submit()}>
          {busy ? c.saving : c.save}
        </Button>
      </span>
    </div>
  );
}

function CampusCard({
  campus,
  t,
  source,
  onChanged,
}: {
  campus: Campus;
  t: Strings;
  source: CampusesSource;
  onChanged: (said: string) => void;
}) {
  const c = t.campuses;
  const [editing, setEditing] = useState(false);
  const [busy, setBusy] = useState(false);
  const [refused, setRefused] = useState<string | null>(null);
  const closed = campus.status === 'closed';

  const toggle = async () => {
    if (isOffline()) return setRefused(c.offline);
    setBusy(true);
    setRefused(null);
    try {
      await source.change(campus.id, { status: closed ? 'active' : 'closed' });
      onChanged(closed ? c.reopenedSaid(campus.name) : c.closedSaid(campus.name));
    } catch (error) {
      // The API says why it will not close: the only open campus, or children still there.
      setRefused(error instanceof CampusesError && error.said ? error.said : c.failed);
    } finally {
      setBusy(false);
    }
  };

  return (
    <>
    <article
      className={cn('flex flex-col gap-4 rounded-[20px] border border-border bg-card p-5 shadow-[0_18px_40px_-30px_rgba(15,23,42,0.55)]', closed && 'opacity-70')}
      data-campus={campus.code}
    >
      <header className="flex items-start gap-3">
        <span
          aria-hidden="true"
          className={cn(
            'flex size-11 flex-none items-center justify-center rounded-2xl bg-gradient-to-br text-white [&_svg]:size-5',
            closed ? 'from-[#94A3B8] to-[#475569]' : 'from-[#14B8A6] to-[#0F766E]',
          )}
        >
          <Icon name="school" />
        </span>
        <span className="flex min-w-0 flex-1 flex-col">
          <span className="truncate text-[16px] font-bold text-foreground">{campus.name}</span>
          <span className="flex items-center gap-2 text-meta text-muted-foreground">
            <code className="rounded bg-[#F1F5F9] px-1.5 py-0.5 text-[#334155]">{campus.code}</code>
            {campus.address ? <span className="truncate">{campus.address}</span> : null}
          </span>
        </span>
        <span
          className={cn('rounded-full px-2.5 py-0.5 text-meta font-semibold', closed ? 'bg-muted text-muted-foreground' : 'bg-[#DCFCE7] text-[#15803D]')}
          data-part="campus-status"
        >
          {closed ? c.closed : c.open}
        </span>
      </header>
      <dl className="m-0 grid grid-cols-3 gap-2 rounded-2xl bg-[#F6F8FC] p-3 text-center">
        {(
          [
            [c.students, campus.students],
            [c.staff, campus.staff],
            [c.classes, campus.classes],
          ] as const
        ).map(([label, n]) => (
          <span key={label} className="flex flex-col">
            <dd className="m-0 text-[20px] font-extrabold tabular-nums text-foreground">{n}</dd>
            <dt className="text-meta text-muted-foreground">{label}</dt>
          </span>
        ))}
      </dl>
      {refused ? (
        <p className="m-0 text-meta text-destructive" role="alert" data-part="refused">
          {refused}
        </p>
      ) : null}
      <span className="mt-auto flex flex-wrap gap-2 border-t border-dashed border-border pt-3">
        {!closed ? (
          <Button size="sm" variant="secondary" disabled={busy} data-part="edit-campus" onClick={() => setEditing(true)}>
            {c.edit}
          </Button>
        ) : null}
        <Button size="sm" variant={closed ? 'default' : 'ghost'} disabled={busy} data-part="toggle-campus" onClick={() => void toggle()}>
          {closed ? c.reopen : c.close}
        </Button>
      </span>
    </article>
    <FormDialog
      open={editing}
      onClose={() => setEditing(false)}
      name="campus-edit"
      width={640}
      title={campus.name}
      description={t.formDialogs.campusAdd}
    >
      <CampusForm
        t={t}
        initial={campus}
        editing
        onCancel={() => setEditing(false)}
        onSave={async (body) => {
          await source.change(campus.id, { name: body.name, ...(body.address ? { address: body.address } : {}), ...(body.stateCode ? { stateCode: body.stateCode } : {}) });
          setEditing(false);
          onChanged(c.changed(body.name));
        }}
      />
    </FormDialog>
    </>
  );
}
