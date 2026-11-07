import { useCallback, useEffect, useRef, useState } from 'react';
import { Screen, type ScreenStatus } from '../components/index.js';
import { Button, Card, Field, Input, Skeleton, Textarea } from '../ui/index.js';
import { useLanguage, useStrings } from '../i18n/context.js';
import { useTenant } from '../shell/tenant-context.js';
import { BannerView } from '../shell/AnnouncementBanner.js';
import { isOffline } from '../lms/LibraryPanel.js';
import { cn } from '../lib/cn.js';
import { day } from './PlatformTenantsScreen.js';
import { AnnouncementsError } from './announcements.source.js';
import type { Announcement, AnnouncementsSource, CreateAnnouncement } from './announcements.source.js';
import { DateTimeInput } from '../ui/index.js';

/**
 * Announcements to every school (owner, 2026-11-01, S4-PLT-17): write one
 * with a live preview of the banner, publish it now or from a moment, until a
 * moment or until withdrawn; and every one so far, with its state.
 */
export interface PlatformAnnouncementsScreenProps {
  source: AnnouncementsSource;
}

type Tone = NonNullable<CreateAnnouncement['tone']>;
const TONES: Tone[] = ['info', 'maintenance', 'feature'];

/** The form as the API's body, or the first thing wrong with it. */
export function announcementFromDraft(draft: {
  title: string;
  body: string;
  tone: Tone;
  starts: string;
  ends: string;
}): { body: CreateAnnouncement } | { problem: 'heading' | 'body' | 'ends' } {
  const title = draft.title.trim();
  if (title.length < 3) return { problem: 'heading' };
  const body = draft.body.trim();
  if (body.length < 3) return { problem: 'body' };
  const starts = draft.starts ? new Date(draft.starts) : null;
  const ends = draft.ends ? new Date(draft.ends) : null;
  if (ends && ends.getTime() <= (starts ?? new Date()).getTime()) return { problem: 'ends' };
  return {
    body: {
      title,
      body,
      tone: draft.tone,
      ...(starts ? { startsAt: starts.toISOString() } : {}),
      ...(ends ? { endsAt: ends.toISOString() } : {}),
    },
  };
}

export function PlatformAnnouncementsScreen({ source }: PlatformAnnouncementsScreenProps) {
  const t = useStrings();
  const locale = useLanguage()?.locale ?? 'en';
  const { user } = useTenant();
  const a = t.announcements;
  const [list, setList] = useState<Announcement[] | null>(null);
  const [failure, setFailure] = useState<number | null>(null);
  const [message, setMessage] = useState<string | null>(null);
  const [draft, setDraft] = useState({ title: '', body: '', tone: 'info' as Tone, starts: '', ends: '' });
  const [busy, setBusy] = useState(false);
  const [refused, setRefused] = useState<string | null>(null);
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
        if (mine === token.current) setFailure(error instanceof AnnouncementsError ? error.status : 0);
      });
  }, [source]);
  useEffect(() => load(), [load]);

  const publish = async () => {
    const made = announcementFromDraft(draft);
    if ('problem' in made) return setRefused(a.problems[made.problem]);
    if (isOffline()) return setRefused(a.offline);
    setBusy(true);
    setRefused(null);
    try {
      await source.create(made.body);
      setDraft({ title: '', body: '', tone: 'info', starts: '', ends: '' });
      setMessage(a.published);
      load();
    } catch {
      setRefused(a.failed);
    } finally {
      setBusy(false);
    }
  };

  const status: ScreenStatus =
    failure === 403
      ? { kind: 'noPermission', module: a.module, roles: [...user.roles], onRefused: () => undefined }
      : failure !== null
        ? { kind: 'error', what: failure === 0 || isOffline() ? a.offline : a.failed, wrote: 'nothing', traceId: `announcements-${failure}`, onRetry: load }
        : list === null
          ? { kind: 'loading' }
          : { kind: 'ready' };

  const stateTone: Record<Announcement['state'], string> = {
    live: 'bg-[#DCFCE7] text-[#15803D]',
    scheduled: 'bg-[#FEF3C7] text-[#92400E]',
    ended: 'bg-muted text-muted-foreground',
    withdrawn: 'bg-[#FFE4E6] text-[#BE123C]',
  };

  return (
    <div className="flex min-w-0 flex-col gap-4" data-screen="announcements">
      <header className="flex flex-col gap-1">
        <h1 className="cos-type-page-title m-0">{a.title}</h1>
        <p className="cos-type-body m-0 max-w-3xl text-muted-foreground">{a.lead}</p>
      </header>
      {message ? (
        <p className="m-0 rounded-2xl bg-[#EEF2FF] px-4 py-3 text-body text-[#3730A3]" role="status" data-part="news-message">
          {message}
        </p>
      ) : null}

      <div className="grid grid-cols-1 gap-4 xl:grid-cols-5">
        <Card pad="default" className="flex flex-col gap-4 rounded-[20px] xl:col-span-3" data-form="announcement">
          <h2 className="m-0 text-[18px] font-bold text-foreground">{a.newTitle}</h2>
          <Field label={a.heading}>
            <Input value={draft.title} maxLength={120} data-field="title" onChange={(e) => setDraft((d) => ({ ...d, title: e.target.value }))} />
          </Field>
          <Field label={a.body}>
            <Textarea rows={3} maxLength={1000} value={draft.body} data-field="body" onChange={(e) => setDraft((d) => ({ ...d, body: e.target.value }))} />
          </Field>
          <div className="grid grid-cols-1 gap-2 sm:grid-cols-3" role="radiogroup" aria-label={a.tone}>
            {TONES.map((tone) => (
              <label
                key={tone}
                className={cn(
                  'flex cursor-pointer flex-col gap-1 rounded-2xl border-2 p-3',
                  draft.tone === tone ? 'border-[#0A66FF] bg-[#F5F9FF]' : 'border-border bg-card hover:border-[#93C5FD]',
                )}
              >
                <span className="flex items-center gap-2 text-body font-semibold text-foreground">
                  <input type="radio" name="tone" checked={draft.tone === tone} data-tone={tone} onChange={() => setDraft((d) => ({ ...d, tone }))} />
                  {a.tones[tone]}
                </span>
                <span className="text-meta text-muted-foreground">{a.toneText[tone]}</span>
              </label>
            ))}
          </div>
          <div className="grid grid-cols-1 gap-4 sm:grid-cols-2">
            <Field label={a.starts} hint={a.startsHint}>
              <DateTimeInput value={draft.starts} data-field="starts" onChange={(v) => setDraft((d) => ({ ...d, starts: v }))} />
            </Field>
            <Field label={a.ends} hint={a.endsHint}>
              <DateTimeInput value={draft.ends} data-field="ends" onChange={(v) => setDraft((d) => ({ ...d, ends: v }))} />
            </Field>
          </div>
          {refused ? (
            <p className="m-0 text-meta text-destructive" role="alert" data-part="refused">
              {refused}
            </p>
          ) : null}
          <span className="flex justify-end">
            <Button disabled={busy} data-part="publish" onClick={() => void publish()}>
              {busy ? a.publishing : a.publish}
            </Button>
          </span>
        </Card>

        <Card pad="default" className="flex flex-col gap-3 rounded-[20px] xl:col-span-2" data-part="preview">
          <h2 className="m-0 text-[16px] font-bold text-foreground">{a.preview}</h2>
          <BannerView
            item={{ title: draft.title || a.heading, body: draft.body || a.body, tone: draft.tone }}
            dismissLabel={a.dismiss}
            onDismiss={() => undefined}
          />
        </Card>
      </div>

      <Screen
        status={status}
        skeleton={
          <Card pad="default" aria-hidden="true">
            <Skeleton style={{ width: '50%', height: 20 }} />
          </Card>
        }
      >
        {list && list.length === 0 ? (
          <p className="m-0 rounded-[20px] border border-dashed border-border p-8 text-center text-muted-foreground" data-part="none">
            {a.none}
          </p>
        ) : (
          <ol className="m-0 flex list-none flex-col gap-3 p-0">
            {(list ?? []).map((n) => (
              <li
                key={n.id}
                className="flex items-start gap-4 rounded-[20px] border border-border bg-card p-5 shadow-[0_18px_40px_-30px_rgba(15,23,42,0.55)]"
                data-announcement={n.id}
              >
                <span className="flex min-w-0 flex-1 flex-col gap-1">
                  <span className="flex flex-wrap items-center gap-2">
                    <span className="text-[16px] font-bold text-foreground">{n.title}</span>
                    <span className={cn('rounded-full px-2.5 py-0.5 text-meta font-semibold', stateTone[n.state])} data-part="state">
                      {a.states[n.state]}
                    </span>
                    <span className="rounded-full bg-[#EEF2FF] px-2.5 py-0.5 text-meta font-semibold text-[#3730A3]">{a.tones[n.tone]}</span>
                    {/* A notice to one school only, from Renewals or Billing (S4-PLT-27). */}
                    {n.schoolId ? (
                      <span className="rounded-full bg-[#FEF3C7] px-2.5 py-0.5 text-meta font-semibold text-[#92400E]" data-part="one-school">
                        {a.onlySchool(n.schoolName ?? '')}
                      </span>
                    ) : null}
                  </span>
                  <span className="text-body text-foreground">{n.body}</span>
                  <span className="text-meta text-muted-foreground">
                    {a.from(day(n.startsAt, locale))}
                    {n.endsAt ? `, ${a.until(day(n.endsAt, locale))}` : ''}, {a.by(n.createdBy)}
                  </span>
                </span>
                {n.state === 'live' || n.state === 'scheduled' ? (
                  <Button
                    size="sm"
                    variant="secondary"
                    data-part="withdraw"
                    onClick={() =>
                      void source
                        .withdraw(n.id)
                        .then(() => {
                          setMessage(a.withdrawn);
                          load();
                        })
                        .catch(() => setMessage(a.failed))
                    }
                  >
                    {a.withdraw}
                  </Button>
                ) : null}
              </li>
            ))}
          </ol>
        )}
      </Screen>
    </div>
  );
}
