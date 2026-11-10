'use client';

/**
 * The studio's client half (S4-PUB-05). The access token only ever reaches
 * this site's /api routes, so the studio reads through them from the browser:
 * the skeleton first, then the page, or the state that stopped it - offline,
 * an error with a retry, a session that ended (back to sign-in), or an
 * account that is not a teacher's.
 */
import { CheckCircle2, X } from 'lucide-react';
import { useCallback, useEffect, useState } from 'react';
import type { Locale } from '../i18n.ts';
import { Button } from '../ui/button.tsx';
import { Alert } from '../ui/form.tsx';
import { Appear, Reveal, useOnline } from '../ui/motion.tsx';
import type { StudioOverview } from './bff.ts';
import { getJson } from './client.ts';
import type { StudioKyc } from './kyc.ts';
import { kycFormOpen, payoutsView } from './kyc.ts';
import { ConnectPayouts, KycStepper } from './kyc-form.tsx';
import { studioStrings } from './strings.ts';
import type { StudioPage, StudioStateKind } from './views.tsx';
import { DashboardView, KycPageHead, KycStatusCard, KycWhy, OnFile, StudioSkeleton, StudioState } from './views.tsx';
import { ProfileEditor } from './profile.tsx';

type Load = { kind: 'loading' } | { kind: 'ok'; data: StudioOverview } | { kind: 'state'; state: StudioStateKind };

export function StudioApp({ locale, page }: { locale: Locale; page: StudioPage }) {
  const s = studioStrings(locale);
  const online = useOnline();
  const [load, setLoad] = useState<Load>({ kind: 'loading' });

  const fetchOverview = useCallback(async () => {
    setLoad({ kind: 'loading' });
    const r = await getJson<StudioOverview>('/api/studio/overview');
    if (r.ok) {
      setLoad({ kind: 'ok', data: r.data });
      return;
    }
    switch (r.error) {
      case 'expired':
        window.location.assign(`/sign-in?as=teacher&reason=expired&next=${encodeURIComponent(location.pathname)}`);
        return;
      case 'forbidden':
        setLoad({ kind: 'state', state: 'learner' });
        return;
      case 'offline':
        setLoad({ kind: 'state', state: 'offline' });
        return;
      case 'busy':
        setLoad({ kind: 'state', state: 'busy' });
        return;
      default:
        setLoad({ kind: 'state', state: 'error' });
    }
  }, []);

  useEffect(() => {
    void fetchOverview();
  }, [fetchOverview]);

  // Back online after an offline start: load without being asked.
  useEffect(() => {
    if (online && load.kind === 'state' && load.state === 'offline') void fetchOverview();
  }, [online, load, fetchOverview]);

  if (load.kind === 'loading') return <StudioSkeleton s={s} page={page} />;
  if (load.kind === 'state') return <StudioState s={s} kind={!online ? 'offline' : load.state} onRetry={() => void fetchOverview()} />;

  const { profile, kyc } = load.data;
  if (page === 'dashboard') return <DashboardView s={s} profile={profile} kyc={kyc} />;
  if (page === 'profile') return <ProfileEditor s={s} initial={profile} />;
  return (
    <KycScreen
      locale={locale}
      initial={kyc}
      legalName={kyc.legalName ?? profile.legalName}
    />
  );
}

function KycScreen({ locale, initial, legalName }: { locale: Locale; initial: StudioKyc; legalName: string }) {
  const s = studioStrings(locale);
  const [kyc, setKyc] = useState(initial);
  const [sent, setSent] = useState(false);
  const [changing, setChanging] = useState(false);

  // The form shows when there is something to send: nothing yet, more asked
  // for, or Route refused. Active shows it only on "change bank account".
  // When payouts are simply not set up, the saved details need no retyping:
  // the form opens only if the creator asks to send them again.
  const [resubmit, setResubmit] = useState(false);
  const formOpen = kycFormOpen(kyc, { changing, resubmit });
  const view = payoutsView(kyc);

  return (
    <div data-view="kyc">
      <KycPageHead s={s} state={kyc.state} />
      <Appear show={sent} id="sent">
        <Alert tone="success" title={s.sentTitle} className="mb-6" action={null}>
          <span className="flex items-start justify-between gap-3">
            {s.sentBody}
            <button type="button" className="-mr-1 -mt-1 rounded-full p-1 text-foreground/60 hover:bg-accent" onClick={() => setSent(false)} aria-label={s.cancel}>
              <X className="size-4" aria-hidden="true" />
            </button>
          </span>
        </Alert>
      </Appear>
      <Reveal>
        <KycStatusCard s={s} kyc={kyc} />
      </Reveal>
      {view === 'notConfigured' ? (
        <ConnectPayouts
          s={s}
          again={resubmit}
          onAgain={() => setResubmit(true)}
          onDone={(next) => {
            setKyc(next);
            setSent(next.routeSetUp);
            setResubmit(false);
          }}
          onKyc={setKyc}
          onNotKept={() => setResubmit(true)}
        />
      ) : null}
      <div className="mt-6 grid gap-6 xl:grid-cols-[minmax(0,1.5fr)_minmax(0,1fr)] xl:items-start">
        {formOpen ? (
          <div className="min-w-0">
            {kyc.state === 'active' ? (
              <Alert tone="info" className="mb-4">
                {s.changeBankWarn}
              </Alert>
            ) : null}
            <KycStepper
              s={s}
              legalName={legalName}
              again={kyc.state !== 'draft'}
              onDone={(next) => {
                setKyc(next);
                setSent(true);
                setChanging(false);
                setResubmit(false);
                window.scrollTo({ top: 0, behavior: 'smooth' });
              }}
              onKyc={setKyc}
            />
            {kyc.state === 'active' ? (
              <Button variant="ghost" className="mt-3" onClick={() => setChanging(false)}>
                {s.cancel}
              </Button>
            ) : null}
          </div>
        ) : null}
        <div className={formOpen ? 'grid min-w-0 gap-6' : 'min-w-0 xl:col-span-2'}>
          <OnFile s={s} kyc={kyc} />
          {formOpen ? <KycWhy s={s} /> : null}
          {kyc.state === 'active' && !changing ? (
            <Button variant="outline" className="mt-4" onClick={() => setChanging(true)}>
              {s.changeBank}
            </Button>
          ) : null}
          {kyc.state === 'submitted' && !kyc.routeError ? (
            <p className="mt-4 flex items-center gap-2 text-sm text-muted-foreground">
              <CheckCircle2 className="size-4 text-primary" aria-hidden="true" />
              {s.canAuthorBody}
            </p>
          ) : null}
        </div>
      </div>
    </div>
  );
}
