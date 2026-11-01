import { useCallback, useEffect, useRef, useState } from 'react';
import type { ApiClient, components } from '@ai-school/api-client';
import { Screen, type ScreenStatus } from '../components/index.js';
import { Button, Card, Field, Input, Skeleton } from '../ui/index.js';
import { useStrings } from '../i18n/context.js';
import type { Strings } from '../i18n/strings.js';
import { useTenant } from '../shell/tenant-context.js';
import { isOffline } from '../lms/LibraryPanel.js';
import { cn } from '../lib/cn.js';

/**
 * Feature flags per school (owner, 2026-11-01, S4-PLT-19): define a flag
 * with a default, then switch any school on or off against it - so a new
 * feature reaches a few schools first.
 */
export type FeatureFlag = components['schemas']['FeatureFlag'];
type Setting = 'default' | 'on' | 'off';

export interface FlagsSource {
  list(): Promise<FeatureFlag[]>;
  create(body: { key: string; name: string; description: string; defaultOn: boolean }): Promise<FeatureFlag>;
  setDefault(key: string, on: boolean): Promise<FeatureFlag>;
  setForSchool(key: string, schoolId: string, setting: Setting): Promise<FeatureFlag>;
}

class FlagsError extends Error {
  constructor(readonly status: number) {
    super(`The flags API returned ${status}`);
  }
}

async function call<T>(run: () => Promise<{ data?: T; response: Response }>): Promise<T> {
  let result;
  try {
    result = await run();
  } catch {
    throw new FlagsError(0);
  }
  if (!result.response.ok || !result.data) throw new FlagsError(result.response.status);
  return result.data;
}

export function apiFlagsSource(client: ApiClient): FlagsSource {
  return {
    list: () => call(() => client.GET('/v1/platform/flags')),
    create: (body) => call(() => client.POST('/v1/platform/flags', { body })),
    setDefault: (key, on) => call(() => client.PUT('/v1/platform/flags/{key}/default', { params: { path: { key } }, body: { on } })),
    setForSchool: (key, schoolId, setting) =>
      call(() => client.PUT('/v1/platform/flags/{key}/schools/{schoolId}', { params: { path: { key, schoolId } }, body: { setting } })),
  };
}

export function FlagsScreen({ source }: { source: FlagsSource }) {
  const t = useStrings();
  const { user } = useTenant();
  const f = t.flags;
  const [flags, setFlags] = useState<FeatureFlag[] | null>(null);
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
        if (mine === token.current) setFlags(l);
      })
      .catch((error: unknown) => {
        if (mine === token.current) setFailure(error instanceof FlagsError ? error.status : 0);
      });
  }, [source]);
  useEffect(() => load(), [load]);

  const replace = (next: FeatureFlag) => {
    setFlags((l) => (l ?? []).map((x) => (x.key === next.key ? next : x)));
    setMessage(f.saved);
  };

  const status: ScreenStatus =
    failure === 403
      ? { kind: 'noPermission', module: f.module, roles: [...user.roles], onRefused: () => undefined }
      : failure !== null
        ? { kind: 'error', what: failure === 0 || isOffline() ? f.offline : f.failed, wrote: 'nothing', traceId: `flags-${failure}`, onRetry: load }
        : flags === null
          ? { kind: 'loading' }
          : { kind: 'ready' };

  return (
    <div className="flex min-w-0 flex-col gap-4" data-screen="flags">
      <header className="flex flex-wrap items-end justify-between gap-3">
        <span className="flex flex-col gap-1">
          <h1 className="ais-type-page-title m-0">{f.title}</h1>
          <p className="ais-type-body m-0 max-w-3xl text-muted-foreground">{f.lead}</p>
        </span>
        {!adding ? (
          <Button data-part="add-flag" onClick={() => setAdding(true)}>
            {f.add}
          </Button>
        ) : null}
      </header>
      {message ? (
        <p className="m-0 rounded-2xl bg-[#EEF2FF] px-4 py-3 text-body text-[#3730A3]" role="status" data-part="flags-message">
          {message}
        </p>
      ) : null}
      {adding ? (
        <NewFlag
          source={source}
          t={t}
          onCancel={() => setAdding(false)}
          onMade={(made) => {
            setAdding(false);
            setFlags((l) => [made, ...(l ?? [])]);
            setMessage(f.saved);
          }}
        />
      ) : null}
      <Screen
        status={status}
        skeleton={
          <Card pad="default" aria-hidden="true" data-skeleton="flags">
            <Skeleton style={{ width: '50%', height: 22 }} />
          </Card>
        }
      >
        {flags && flags.length === 0 ? (
          <p className="m-0 rounded-[20px] border border-dashed border-border p-8 text-center text-muted-foreground" data-part="none">
            {f.none}
          </p>
        ) : (
          <div className="flex flex-col gap-4">
            {(flags ?? []).map((flag) => (
              <FlagCard key={flag.key} flag={flag} source={source} t={t} onChanged={replace} onFailed={() => setMessage(f.failed)} />
            ))}
          </div>
        )}
      </Screen>
    </div>
  );
}

function NewFlag({
  source,
  t,
  onCancel,
  onMade,
}: {
  source: FlagsSource;
  t: Strings;
  onCancel: () => void;
  onMade: (made: FeatureFlag) => void;
}) {
  const f = t.flags;
  const [key, setKey] = useState('');
  const [name, setName] = useState('');
  const [description, setDescription] = useState('');
  const [defaultOn, setDefaultOn] = useState(false);
  const [busy, setBusy] = useState(false);
  const [refused, setRefused] = useState<string | null>(null);
  const submit = async () => {
    if (!/^[a-z][a-z0-9_]{1,47}$/.test(key)) return setRefused(f.problems.key);
    if (name.trim().length < 2) return setRefused(f.problems.name);
    if (isOffline()) return setRefused(f.offline);
    setBusy(true);
    setRefused(null);
    try {
      onMade(await source.create({ key, name: name.trim(), description: description.trim(), defaultOn }));
    } catch (error) {
      setRefused(error instanceof FlagsError && error.status === 409 ? f.taken : f.failed);
    } finally {
      setBusy(false);
    }
  };
  return (
    <Card pad="default" className="flex flex-col gap-4 rounded-[20px]" data-form="flag">
      <div className="grid grid-cols-1 gap-4 md:grid-cols-3">
        <Field label={f.key} hint={f.keyHint}>
          <Input value={key} maxLength={48} data-field="key" onChange={(e) => setKey(e.target.value.toLowerCase())} />
        </Field>
        <Field label={f.name}>
          <Input value={name} maxLength={80} data-field="name" onChange={(e) => setName(e.target.value)} />
        </Field>
        <Field label={f.description}>
          <Input value={description} maxLength={400} data-field="description" onChange={(e) => setDescription(e.target.value)} />
        </Field>
      </div>
      <label className="flex items-center gap-2 text-body">
        <input type="checkbox" checked={defaultOn} data-field="default-on" onChange={() => setDefaultOn((v) => !v)} />
        {f.defaultOn}
      </label>
      {refused ? (
        <p className="m-0 text-meta text-destructive" role="alert" data-part="refused">
          {refused}
        </p>
      ) : null}
      <span className="flex justify-end gap-2">
        <Button variant="secondary" disabled={busy} onClick={onCancel}>
          {f.cancel}
        </Button>
        <Button disabled={busy} data-part="create-flag" onClick={() => void submit()}>
          {f.create}
        </Button>
      </span>
    </Card>
  );
}

function FlagCard({
  flag,
  source,
  t,
  onChanged,
  onFailed,
}: {
  flag: FeatureFlag;
  source: FlagsSource;
  t: Strings;
  onChanged: (next: FeatureFlag) => void;
  onFailed: () => void;
}) {
  const f = t.flags;
  const [busy, setBusy] = useState(false);
  const act = async (run: () => Promise<FeatureFlag>) => {
    setBusy(true);
    try {
      onChanged(await run());
    } catch {
      onFailed();
    } finally {
      setBusy(false);
    }
  };
  const share = flag.schools.length === 0 ? 0 : flag.onFor / flag.schools.length;
  return (
    <article className="flex flex-col gap-4 rounded-[20px] border border-border bg-card p-5 shadow-[0_18px_40px_-30px_rgba(15,23,42,0.55)]" data-flag={flag.key}>
      <header className="flex flex-wrap items-start justify-between gap-3">
        <span className="flex min-w-0 flex-col gap-1">
          <span className="flex items-center gap-2">
            <span className="text-[17px] font-bold text-foreground">{flag.name}</span>
            <code className="rounded-md bg-[#F1F5F9] px-2 py-0.5 text-meta text-[#334155]">{flag.key}</code>
          </span>
          {flag.description ? <span className="text-body text-muted-foreground">{flag.description}</span> : null}
        </span>
        <span className="flex items-center gap-2">
          <span className="text-meta font-semibold text-muted-foreground">{f.byDefault}</span>
          <button
            type="button"
            role="switch"
            aria-checked={flag.defaultOn}
            aria-label={f.byDefault}
            disabled={busy}
            data-part="default-switch"
            className={cn('relative h-7 w-12 cursor-pointer rounded-full border-0 transition-colors', flag.defaultOn ? 'bg-[#16A34A]' : 'bg-[#CBD5E1]')}
            onClick={() => void act(() => source.setDefault(flag.key, !flag.defaultOn))}
          >
            <span className={cn('absolute top-1 size-5 rounded-full bg-white shadow transition-all', flag.defaultOn ? 'left-6' : 'left-1')} />
          </button>
        </span>
      </header>
      <span className="flex flex-col gap-1.5">
        <span className="text-meta font-semibold text-foreground" data-part="on-for">
          {f.onFor(flag.onFor, flag.schools.length)}
        </span>
        <span className="h-2 overflow-hidden rounded-full bg-[#E2E8F0]" aria-hidden="true">
          <span className="block h-full rounded-full bg-gradient-to-r from-[#22C55E] to-[#15803D]" style={{ width: `${share * 100}%` }} />
        </span>
      </span>
      <ul className="m-0 grid list-none grid-cols-1 gap-2 p-0 md:grid-cols-2 xl:grid-cols-3">
        {flag.schools.map((s) => (
          <li key={s.schoolId} className="flex items-center justify-between gap-2 rounded-2xl bg-[#F6F8FC] px-3 py-2" data-school={s.schoolId}>
            <span className="flex min-w-0 items-center gap-2">
              <span aria-hidden="true" className={cn('size-2 flex-none rounded-full', s.enabled ? 'bg-[#16A34A]' : 'bg-[#94A3B8]')} />
              <span className="truncate text-body font-semibold text-foreground">{s.schoolName}</span>
            </span>
            <span className="flex rounded-full border border-border bg-card p-0.5" role="group" aria-label={s.schoolName}>
              {(['default', 'on', 'off'] as const).map((v) => (
                <button
                  key={v}
                  type="button"
                  aria-pressed={s.setting === v}
                  disabled={busy}
                  data-setting={v}
                  className={cn(
                    'rounded-full px-2.5 py-0.5 text-meta font-semibold',
                    s.setting === v ? (v === 'off' ? 'bg-[#475569] text-white' : v === 'on' ? 'bg-[#16A34A] text-white' : 'bg-[#0A66FF] text-white') : 'text-muted-foreground',
                  )}
                  onClick={() => s.setting !== v && void act(() => source.setForSchool(flag.key, s.schoolId, v))}
                >
                  {f.settings[v]}
                </button>
              ))}
            </span>
          </li>
        ))}
      </ul>
    </article>
  );
}
