import { Check, Copy, KeyRound } from 'lucide-react';
import { useState } from 'react';
import { Button } from '../ui/index.js';
import type { Strings } from '../i18n/strings.js';

/**
 * The sign-in to hand over (S4-WEB-65): the console address, the school code,
 * the login and a temporary password, each with its own Copy, and one button
 * that copies all four as a message ready to send. The password exists only on
 * this screen: the API returns it once and keeps nothing readable.
 */
type T = Strings['people'];

export interface Handover {
  name: string;
  address: string;
  /** Empty when it is not known (the platform before the school has loaded): the row is left out. */
  code: string;
  login: string;
  password: string;
}

/** The clipboard where the browser allows it; false when it does not, so the screen can say so. */
export async function copyText(text: string): Promise<boolean> {
  try {
    await navigator.clipboard.writeText(text);
    return true;
  } catch {
    return false;
  }
}

export function handoverMessage(h: Handover, t: T): string {
  return t.handoverMessage(h.name, h.address, h.code, h.login, h.password);
}

function Row({ label, value, id, t, mono }: { label: string; value: string; id: string; t: T; mono?: boolean }) {
  const [state, setState] = useState<'idle' | 'copied' | 'failed'>('idle');
  const copy = async () => {
    setState((await copyText(value)) ? 'copied' : 'failed');
    setTimeout(() => setState('idle'), 2500);
  };
  return (
    <div className="flex items-center gap-3 rounded-2xl border border-border bg-card px-4 py-3" data-handover={id}>
      <span className="flex min-w-0 flex-1 flex-col">
        <span className="text-meta text-muted-foreground">{label}</span>
        <span className={mono ? 'select-all break-all font-mono text-body font-semibold' : 'select-all break-all text-body font-semibold'} data-part="handover-value">
          {value}
        </span>
      </span>
      <Button variant="outline" size="sm" data-part="copy" aria-label={`${t.copy}: ${label}`} onClick={copy}>
        {state === 'copied' ? <Check aria-hidden="true" /> : <Copy aria-hidden="true" />}
        {state === 'copied' ? t.copied : t.copy}
      </Button>
      {state === 'failed' ? (
        <span className="sr-only" role="alert">
          {t.copyFailed}
        </span>
      ) : null}
    </div>
  );
}

export function HandoverPanel({ handover, t }: { handover: Handover; t: T }) {
  const [all, setAll] = useState<'idle' | 'copied' | 'failed'>('idle');
  const copyAll = async () => {
    setAll((await copyText(handoverMessage(handover, t))) ? 'copied' : 'failed');
    setTimeout(() => setAll('idle'), 2500);
  };
  return (
    <div className="flex flex-col gap-3" data-part="handover">
      <p className="m-0 text-body text-muted-foreground">{t.handoverLead}</p>
      <Row id="address" label={t.handoverAddress} value={handover.address} t={t} />
      {handover.code ? <Row id="code" label={t.handoverCode} value={handover.code} t={t} mono /> : null}
      <Row id="login" label={t.handoverLogin} value={handover.login} t={t} />
      <Row id="password" label={t.handoverPassword} value={handover.password} t={t} mono />
      <p
        className="m-0 flex items-center gap-2 rounded-2xl bg-[var(--cos-tint-amber-bg)] px-4 py-3 text-body font-medium text-[var(--cos-tint-amber-ink)]"
        role="note"
        data-part="handover-once"
      >
        <KeyRound className="size-4 shrink-0" aria-hidden="true" />
        <span>
          {t.handoverOnce} {t.handoverMustChange}
        </span>
      </p>
      <Button variant="secondary" className="self-start" data-part="copy-all" onClick={copyAll}>
        {all === 'copied' ? <Check aria-hidden="true" /> : <Copy aria-hidden="true" />}
        {all === 'copied' ? t.copiedAll : t.copyAll}
      </Button>
      {all === 'failed' ? (
        <p className="m-0 text-meta text-destructive" role="alert">
          {t.copyFailed}
        </p>
      ) : null}
    </div>
  );
}
