import { useState } from 'react';
import { motion } from 'framer-motion';
import type { ApiClient, components } from '@campus-os/api-client';
import { Button, Input } from '../ui/index.js';
import { useLanguage, useStrings } from '../i18n/context.js';
import { useTenant } from '../shell/tenant-context.js';
import { Screen } from '../components/index.js';
import { GoLink } from '../lib/go.js';
import { cn } from '../lib/cn.js';
import { intlTag } from '../i18n/strings.js';

/**
 * Find a person across schools (owner, 2026-11-02, S4-PLT-31): one exact
 * phone number or email and a reason; the answer is which school, what kind of
 * account and its state, the name masked. Audited in the platform and in every
 * school it found someone in.
 */
export type PersonSearch = components['schemas']['PersonSearch'];

export class FindError extends Error {
  constructor(
    readonly status: number,
    readonly said?: string,
  ) {
    super(said ?? `find ${status}`);
  }
}

export interface FindSource {
  find(term: { phone?: string; email?: string }, reason: string): Promise<PersonSearch>;
}

export function apiFindSource(client: ApiClient): FindSource {
  return {
    async find(term, reason) {
      let result;
      try {
        result = await client.POST('/v1/platform/people/find', { body: { ...term, reason } });
      } catch {
        throw new FindError(0);
      }
      if (!result.response.ok || !result.data) {
        const m = (result.error as { message?: unknown } | undefined)?.message;
        throw new FindError(result.response.status, typeof m === 'string' ? m : Array.isArray(m) ? m.join(' ') : undefined);
      }
      return result.data;
    },
  };
}

/** An email if it has an @, a phone if it is mostly digits; anything else is neither. */
export function termFrom(raw: string): { phone?: string; email?: string } | null {
  const v = raw.trim();
  if (v.includes('@')) return { email: v };
  return /^\+?[\d\s-]{8,}$/.test(v) ? { phone: v } : null;
}

const KIND_PILL = {
  parent: 'bg-[#DCFCE7] text-[#15803D]',
  staff: 'bg-[#DBEAFE] text-[#1D4ED8]',
  pupil: 'bg-[#EDE9FE] text-[#6D28D9]',
  other: 'bg-muted text-muted-foreground',
} as const;

export function FindPersonScreen({ source }: { source: FindSource }) {
  const f = useStrings().findPerson;
  const locale = useLanguage()?.locale ?? 'en';
  const { user } = useTenant();
  const [term, setTerm] = useState('');
  const [reason, setReason] = useState('');
  const [busy, setBusy] = useState(false);
  const [result, setResult] = useState<PersonSearch | null>(null);
  const [refused, setRefused] = useState<string | null>(null);
  const [denied, setDenied] = useState(false);

  const search = async () => {
    const parsed = termFrom(term);
    if (!parsed) {
      setRefused(f.badTerm);
      return;
    }
    if (reason.trim().length < 8) {
      setRefused(f.needReason);
      return;
    }
    setBusy(true);
    setRefused(null);
    try {
      setResult(await source.find(parsed, reason.trim()));
    } catch (error) {
      const e = error as FindError;
      if (e.status === 403) setDenied(true);
      else setRefused(e.status === 0 ? f.offline : e.said ?? f.failed);
    } finally {
      setBusy(false);
    }
  };

  if (denied) {
    return (
      <div className="flex min-w-0 flex-col gap-4" data-screen="find-person">
        <Screen status={{ kind: 'noPermission', module: f.module, roles: [...user.roles], onRefused: () => undefined }} skeleton={null}>
          {null}
        </Screen>
      </div>
    );
  }

  return (
    <div className="flex min-w-0 flex-col gap-4" data-screen="find-person">
      <header className="flex flex-col gap-1">
        <h1 className="cos-type-page-title m-0">{f.title}</h1>
        <p className="cos-type-body m-0 max-w-3xl text-muted-foreground">{f.lead}</p>
      </header>
      <form
        className="flex flex-col gap-3 rounded-[20px] border border-border bg-card p-5 shadow-[0_18px_40px_-30px_rgba(15,23,42,0.55)]"
        onSubmit={(e) => {
          e.preventDefault();
          void search();
        }}
        data-part="search"
      >
        <div className="grid grid-cols-1 gap-3 md:grid-cols-[1fr_2fr_auto]">
          <Input placeholder={f.termPlaceholder} value={term} autoComplete="off" data-field="term" onChange={(e) => setTerm(e.currentTarget.value)} />
          <Input placeholder={f.reasonPlaceholder} value={reason} maxLength={300} data-field="reason" onChange={(e) => setReason(e.currentTarget.value)} />
          <Button type="submit" data-part="find" disabled={busy}>
            {busy ? f.finding : f.find}
          </Button>
        </div>
        <p className="m-0 text-meta text-muted-foreground">{f.rules}</p>
        {refused ? (
          <p className="m-0 text-meta text-destructive" role="alert" data-part="refused">
            {refused}
          </p>
        ) : null}
      </form>

      {result ? (
        <motion.section className="flex flex-col gap-3" initial={{ opacity: 0, y: 4 }} animate={{ opacity: 1, y: 0 }} transition={{ duration: 0.18 }} data-part="results">
          <span className="text-body font-semibold text-foreground" data-part="searched">
            {f.found(result.matches.length, result.searched)}
          </span>
          {result.matches.length === 0 ? (
            <p className="m-0 rounded-[20px] border border-dashed border-border p-8 text-center text-body text-muted-foreground" data-part="none">
              {f.none}
            </p>
          ) : (
            result.matches.map((m, i) => (
              <article
                key={`${m.schoolId}-${i}`}
                className="flex flex-wrap items-center gap-x-6 gap-y-2 rounded-[20px] border border-border bg-card p-5 shadow-[0_18px_40px_-30px_rgba(15,23,42,0.55)]"
                data-match={m.schoolId}
              >
                <span className="flex min-w-48 flex-col">
                  <GoLink to={`/platform/schools/${m.schoolId}`} className="text-[16px] font-bold text-foreground hover:text-[#0A66FF]">
                    {m.school}
                  </GoLink>
                  <span className="text-meta text-muted-foreground">{m.name}</span>
                </span>
                <span className={cn('rounded-full px-2.5 py-0.5 text-meta font-bold', KIND_PILL[m.kind])} data-part="kind">
                  {m.kind === 'parent' ? f.parentOf(m.children) : f.kinds[m.kind]}
                </span>
                <span className="text-meta text-muted-foreground">{m.roles || f.noRoles}</span>
                <span className={cn('text-meta font-semibold', m.status === 'active' ? 'text-[#15803D]' : 'text-[#BE123C]')} data-part="status">
                  {f.status(m.status)}
                </span>
                <span className="text-meta text-muted-foreground" data-part="last-sign-in">
                  {m.lastSignInAt
                    ? f.lastSignIn(new Date(m.lastSignInAt).toLocaleString(intlTag(locale), { day: 'numeric', month: 'short', year: 'numeric' }))
                    : f.neverSignedIn}
                </span>
              </article>
            ))
          )}
          <p className="m-0 text-meta text-muted-foreground">{f.audited}</p>
        </motion.section>
      ) : null}
    </div>
  );
}
