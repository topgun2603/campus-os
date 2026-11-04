'use client';

/**
 * A xerox shop's rate card (S4-PUB-36). What a buyer is charged is worked out from these
 * figures on the server, so the sums shown here are the ones a buyer sees. With no card a
 * shop takes no print jobs, and turning printing off leaves paid jobs where they are.
 */
import { useQuery, useQueryClient } from '@tanstack/react-query';
import { ArrowLeft, FileText, Image as ImageIcon, Printer } from 'lucide-react';
import { useEffect, useState } from 'react';
import { postJson } from '../auth/client.ts';
import { cn } from '../lib/cn.ts';
import { Button } from '../ui/button.tsx';
import { Dialog } from '../ui/dialog.tsx';
import { Alert, CheckboxField, Field } from '../ui/form.tsx';
import { Input } from '../ui/input.tsx';
import { Spinner, useOnline } from '../ui/motion.tsx';
import { Skeleton } from '../ui/skeleton.tsx';
import { StateView, stateOf } from '../ui/states.tsx';
import { rupees, type VendorShop } from '../vendor/model.ts';
import { IMAGE_SIZES, IMAGE_SIZE_LABEL, IMAGE_SIZE_MM, imageSizeText, quoteJob, type DocumentJob, type ImageJob } from '../vendor/print-job.ts';
import { checkRates, formOf, type RateField, type RateForm } from '../vendor/print-rates.ts';
import { errorKind, getJson, useSignInOnExpiry } from './data.ts';
import { PageHead, Panel } from './parts.tsx';

const READY: [number, string][] = [
  [15, '15 min'],
  [30, '30 min'],
  [60, '1 hour'],
  [120, '2 hours'],
  [240, '4 hours'],
  [1440, 'Next day'],
];

const chip = (on: boolean) => cn('min-h-10 rounded-[12px] border px-3 py-1.5 text-[14px] font-medium', on ? 'border-primary bg-primary text-primary-foreground' : 'bg-card text-ink hover:border-primary/40');

const NOTES: DocumentJob = { kind: 'document', pages: 20, colour: 'bw', sides: 'single', paper: 'a4', binding: 'staple' };
const PHOTO: ImageJob = { kind: 'image', size: 'r4x6', widthMm: 102, heightMm: 152, colour: 'colour', finish: 'plain', fit: 'fit' };

export function PrintRatesApp() {
  const client = useQueryClient();
  const online = useOnline();
  const q = useQuery({ queryKey: ['shop'], queryFn: () => getJson<VendorShop>('/api/vendor/shop') });
  useSignInOnExpiry(q.error);
  const [form, setForm] = useState<RateForm | null>(null);
  const [problems, setProblems] = useState<Partial<Record<RateField, string>>>({});
  const [busy, setBusy] = useState(false);
  const [notice, setNotice] = useState<{ tone: 'success' | 'error'; text: string } | null>(null);
  const [stopping, setStopping] = useState(false);

  useEffect(() => {
    if (q.data && !form) setForm(formOf(q.data.printRates ?? null, q.data.readyMinutes));
  }, [q.data, form]);

  if (q.isError) {
    const kind = stateOf(errorKind(q.error, online));
    return (
      <div data-view="print-rates">
        <PageHead title="Your print rates" />
        <div className="rounded-card border bg-card shadow-soft">
          <StateView kind={kind} onRetry={kind === 'forbidden' ? undefined : () => void q.refetch()} />
        </div>
      </div>
    );
  }
  if (!form || !q.data) return <RatesSkeleton />;

  const set = <K extends keyof RateForm>(k: K, v: RateForm[K]) => {
    setForm((f) => (f ? { ...f, [k]: v } : f));
    setProblems((p) => {
      const { [k as RateField]: _gone, ...rest } = p;
      return rest;
    });
    setNotice(null);
  };

  const send = async (rates: unknown, done: string): Promise<boolean> => {
    setBusy(true);
    setNotice(null);
    const r = await postJson<VendorShop>('/api/vendor/shop/print-rates', { rates });
    setBusy(false);
    if (r.ok) {
      client.setQueryData(['shop'], r.data);
      setForm(formOf(r.data.printRates ?? null, r.data.readyMinutes));
      setNotice({ tone: 'success', text: done });
      return true;
    }
    setNotice({ tone: 'error', text: r.error === 'offline' ? 'You are offline. Nothing was saved.' : r.error === 'forbidden' ? 'Your account cannot change this shop.' : 'That did not save. Check the figures and try again.' });
    return false;
  };

  const save = async () => {
    const checked = checkRates(form);
    if (!checked.ok) {
      setProblems(checked.problems);
      setNotice({ tone: 'error', text: 'Some figures need another look. They are marked below.' });
      return;
    }
    setProblems({});
    await send(checked.rates, 'Saved. Buyers near you see these prices now.');
  };

  const money = (id: RateField, label: string, value: string, onChange: (v: string) => void, hint?: string) => (
    <Field id={`rate-${id}`} label={label} hint={hint} error={problems[id]}>
      <div className="relative">
        <span className="pointer-events-none absolute left-3.5 top-1/2 -translate-y-1/2 text-muted-foreground">₹</span>
        <Input id={`rate-${id}`} inputMode="decimal" className="pl-8 tabular" maxLength={8} value={value} onChange={(e) => onChange(e.target.value)} placeholder="0.00" />
      </div>
    </Field>
  );
  const percent = (id: RateField, label: string, value: string, onChange: (v: string) => void, hint?: string) => (
    <Field id={`rate-${id}`} label={label} hint={hint} error={problems[id]}>
      <div className="relative">
        <Input id={`rate-${id}`} inputMode="numeric" className="pr-8 tabular" maxLength={3} value={value} onChange={(e) => onChange(e.target.value.replace(/\D/g, ''))} placeholder="0" />
        <span className="pointer-events-none absolute right-3.5 top-1/2 -translate-y-1/2 text-muted-foreground">%</span>
      </div>
    </Field>
  );

  const checked = checkRates(form);
  const notes = checked.ok ? quoteJob(NOTES, checked.rates) : null;
  const photo = checked.ok && form.photos ? quoteJob(PHOTO, checked.rates) : null;
  const taking = Boolean(q.data.printRates);

  return (
    <div data-view="print-rates" className="pb-24 lg:pb-0">
      <PageHead
        title="Your print rates"
        body="Buyers see these prices, with GST in them. The file reaches you once they have paid."
        actions={
          <Button asChild variant="outline" size="sm">
            <a href="/print">
              <ArrowLeft aria-hidden="true" />
              Print jobs
            </a>
          </Button>
        }
      />
      {!online ? (
        <Alert tone="offline" className="mb-5">
          You are offline. You can keep editing, but saving needs a connection.
        </Alert>
      ) : null}
      <div className="grid gap-5">
        <Panel title="Documents" description="Per printed side on A4, with GST in the price.">
          <div className="grid grid-cols-2 items-start gap-4">
            {money('bw', 'Black and white, one side', form.bw, (v) => set('bw', v))}
            {money('bwDouble', 'Black and white, both sides', form.bwDouble, (v) => set('bwDouble', v))}
          </div>
          <div className="mt-4">
            <CheckboxField id="rate-no-colour" checked={form.noColour} onChange={(v) => set('noColour', v)}>
              <span className="text-[14.5px] font-medium text-ink">I have no colour machine</span>
            </CheckboxField>
          </div>
          {form.noColour ? null : (
            <div className="mt-4 grid grid-cols-2 items-start gap-4">
              {money('colour', 'Colour, one side', form.colour, (v) => set('colour', v))}
              {money('colourDouble', 'Colour, both sides', form.colourDouble, (v) => set('colourDouble', v))}
            </div>
          )}
          <div className="mt-4 grid grid-cols-2 items-start gap-4">
            {percent('legalPct', 'Legal paper adds', form.legalPct, (v) => set('legalPct', v))}
            {percent('a3Pct', 'A3 paper adds', form.a3Pct, (v) => set('a3Pct', v))}
          </div>
        </Panel>

        <Panel title="Binding" description="Per copy. Enter 0 if it is free.">
          <div className="grid grid-cols-3 items-start gap-3">
            {money('staple', 'Staple', form.staple, (v) => set('staple', v))}
            {money('spiral', 'Spiral', form.spiral, (v) => set('spiral', v))}
            {money('soft', 'Soft cover', form.soft, (v) => set('soft', v))}
          </div>
        </Panel>

        <Panel title="Photos">
          <CheckboxField id="rate-photos" checked={form.photos} onChange={(v) => set('photos', v)}>
            <span className="text-[14.5px] font-medium text-ink">I print photos</span>
          </CheckboxField>
          {form.photos ? (
            <div className="mt-4 grid gap-4">
              <p className="text-[14px] text-muted-foreground">A colour print on plain paper, per size. A size in between is charged as the next size up.</p>
              <div className="grid grid-cols-2 items-start gap-4 sm:grid-cols-3">
                {IMAGE_SIZES.map((s) => (
                  <div key={s}>{money(`image.${s}`, IMAGE_SIZE_LABEL[s], form.image[s], (v) => set('image', { ...form.image, [s]: v }), imageSizeText(IMAGE_SIZE_MM[s][0], IMAGE_SIZE_MM[s][1]))}</div>
                ))}
              </div>
              <div className="grid grid-cols-2 gap-4">{percent('imageBwPct', 'Black and white is', form.imageBwPct, (v) => set('imageBwPct', v), 'Of the colour price')}</div>
              <CheckboxField id="rate-glossy" checked={form.glossy} onChange={(v) => set('glossy', v)}>
                <span className="text-[14.5px] font-medium text-ink">I keep glossy photo paper</span>
              </CheckboxField>
              {form.glossy ? <div className="grid grid-cols-2 gap-4">{percent('glossyPct', 'Glossy paper adds', form.glossyPct, (v) => set('glossyPct', v))}</div> : null}
            </div>
          ) : null}
        </Panel>

        <Panel title="How soon is a print job ready?">
          <div className="flex flex-wrap gap-2">
            {READY.map(([m, label]) => (
              <button key={m} type="button" aria-pressed={form.readyMinutes === m} onClick={() => set('readyMinutes', m)} className={chip(form.readyMinutes === m)}>
                {label}
              </button>
            ))}
          </div>
        </Panel>

        <Panel title="What a buyer pays" description="Worked out from your figures above, before the platform fee.">
          <div className="grid gap-3 sm:grid-cols-2" data-part="rate-preview">
            <Example Icon={FileText} title="20 pages, black and white, one side, stapled" paise={notes?.perCopyPaise ?? null} />
            {form.photos ? <Example Icon={ImageIcon} title="A 4 × 6 in colour photo" paise={photo?.perCopyPaise ?? null} /> : null}
          </div>
        </Panel>

        {taking ? (
          <p className="text-[14px] text-muted-foreground">
            Not printing for a while?{' '}
            <button type="button" className="font-medium text-primary underline underline-offset-2" onClick={() => setStopping(true)} data-action="stop-printing">
              Stop taking print jobs
            </button>
          </p>
        ) : null}
      </div>

      <div className="fixed inset-x-0 bottom-0 z-30 border-t bg-card p-3 pb-[max(0.75rem,env(safe-area-inset-bottom))] lg:static lg:mt-5 lg:rounded-card lg:border lg:p-4">
        {notice ? (
          <Alert tone={notice.tone} className="mb-3">
            {notice.text}
          </Alert>
        ) : null}
        <Button size="lg" className="w-full lg:w-auto" onClick={() => void save()} disabled={busy} data-action="save-rates">
          {busy ? <Spinner /> : <Printer aria-hidden="true" />}
          {taking ? 'Save your rates' : 'Start taking print jobs'}
        </Button>
      </div>

      <Dialog
        open={stopping}
        onOpenChange={setStopping}
        title="Stop taking print jobs?"
        description="Buyers stop seeing your shop on the print page. Jobs already paid for stay here for you to finish."
        closeLabel="Close"
        footer={
          <>
            <Button variant="ghost" onClick={() => setStopping(false)} disabled={busy}>
              Keep printing
            </Button>
            <Button
              disabled={busy}
              onClick={() => {
                void send(null, 'You are no longer taking print jobs.').then(() => setStopping(false));
              }}
            >
              {busy ? <Spinner /> : null}
              Stop taking jobs
            </Button>
          </>
        }
      >
        <p className="text-[15px] text-muted-foreground">Your figures are cleared, so you enter them again to start.</p>
      </Dialog>
    </div>
  );
}

function Example({ Icon, title, paise }: { Icon: typeof FileText; title: string; paise: number | null }) {
  return (
    <div className="flex items-center gap-3 rounded-[14px] bg-accent/60 p-3.5">
      <Icon className="size-5 flex-none text-primary" aria-hidden="true" />
      <p className="min-w-0 flex-1 text-[14px] text-ink">{title}</p>
      <p className="text-[17px] font-semibold text-ink tabular">{paise === null ? '-' : rupees(paise)}</p>
    </div>
  );
}

function RatesSkeleton() {
  return (
    <div data-view="print-rates" data-state="loading">
      <PageHead title="Your print rates" body="Buyers see these prices, with GST in them. The file reaches you once they have paid." />
      <div className="grid gap-5">
        <Skeleton className="h-96 w-full rounded-card" />
        <Skeleton className="h-36 w-full rounded-card" />
        <Skeleton className="h-28 w-full rounded-card" />
      </div>
    </div>
  );
}
