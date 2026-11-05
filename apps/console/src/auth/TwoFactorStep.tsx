import { useEffect, useState } from 'react';
import { motion } from 'framer-motion';
import { Check, Copy, KeyRound, ShieldCheck } from 'lucide-react';
import { Button } from '../ui/button.js';
import { Input } from '../ui/input.js';
import type { Strings } from '../i18n/strings.js';

/**
 * The second half of a platform operator's sign-in (S4-PLT-46): the API has the
 * first proof and answered with a challenge. The first time, this sets up an
 * authenticator app and shows the recovery codes once; after that, it asks for a
 * code. A school's staff never see it.
 */
export interface TwoFactorChallenge {
  challenge: string;
  stage: 'enrol' | 'enter';
}

/** The 401 that means "one more step" rather than "wrong password". */
export async function twoFactorAsked(response: Response): Promise<TwoFactorChallenge | null> {
  if (response.status !== 401) return null;
  try {
    const body = (await response.clone().json()) as { reason?: string; challenge?: string; stage?: TwoFactorChallenge['stage'] };
    return body.reason === 'two_factor' && body.challenge && body.stage ? { challenge: body.challenge, stage: body.stage } : null;
  } catch {
    return null;
  }
}

export interface TokenPair {
  accessToken: string;
  refreshToken: string;
  expiresIn: number;
}

const FIELD = 'min-h-12 rounded-xl border-[#E2E8F0] text-center font-mono text-[20px] tracking-[0.3em]';
const PRIMARY = 'min-h-12 w-full rounded-full bg-[linear-gradient(90deg,#0647D9,#0A66FF_50%,#38BDF8)] text-white';

export function TwoFactorStep({
  t,
  step,
  post,
  offline,
  onDone,
  onBack,
}: {
  t: Strings;
  step: TwoFactorChallenge;
  /** Null when the API could not be reached, having said so itself. */
  post: (path: string, body: unknown) => Promise<Response | null>;
  offline: boolean;
  onDone: (pair: TokenPair) => void | Promise<void>;
  onBack: () => void;
}) {
  const c = t.signIn.twoFactor;
  const [code, setCode] = useState('');
  const [busy, setBusy] = useState(false);
  const [problem, setProblem] = useState<string | null>(null);
  const [setup, setSetup] = useState<{ secret: string; qr: string } | null>(null);
  const [setupFailed, setSetupFailed] = useState(false);
  const [saved, setSaved] = useState<(TokenPair & { recoveryCodes: string[] }) | null>(null);
  const [copied, setCopied] = useState(false);

  useEffect(() => {
    if (step.stage !== 'enrol') return undefined;
    let alive = true;
    void (async () => {
      const response = await post('/v1/auth/two-factor/setup', { challenge: step.challenge });
      if (!alive) return;
      if (!response?.ok) return setSetupFailed(true);
      const body = (await response.json()) as { secret: string; otpauthUrl: string };
      // Only an operator setting up an authenticator ever draws one (S4-WEB-34).
      const { default: QRCode } = await import('qrcode');
      const qr = await QRCode.toString(body.otpauthUrl, { type: 'svg', margin: 1, width: 176 });
      if (alive) setSetup({ secret: body.secret, qr });
    })().catch(() => {
      if (alive) setSetupFailed(true);
    });
    return () => {
      alive = false;
    };
  }, [step, post]);

  const submit = async (event: React.FormEvent) => {
    event.preventDefault();
    if (!code.trim()) return setProblem(c.needCode);
    setBusy(true);
    setProblem(null);
    const enrolling = step.stage === 'enrol';
    const response = await post(enrolling ? '/v1/auth/two-factor/confirm' : '/v1/auth/two-factor/verify', {
      challenge: step.challenge,
      code: code.trim(),
    });
    setBusy(false);
    if (!response) return;
    if (!response.ok) {
      const body = (await response.json().catch(() => null)) as { message?: string } | null;
      setCode('');
      return setProblem(response.status === 401 && /expired/.test(body?.message ?? '') ? c.expired : response.status === 401 ? c.wrong : c.failed);
    }
    const pair = (await response.json()) as TokenPair & { recoveryCodes?: string[] };
    if (pair.recoveryCodes) return setSaved({ ...pair, recoveryCodes: pair.recoveryCodes });
    await onDone(pair);
  };

  if (saved) {
    return (
      <motion.div className="flex flex-col gap-4" initial={{ opacity: 0, y: 8 }} animate={{ opacity: 1, y: 0 }} data-part="recovery-codes">
        <div>
          <h1 className="m-0 font-display text-[26px] font-extrabold tracking-tight">{c.savedTitle}</h1>
          <p className="mx-0 mb-0 mt-1 text-[14px] text-[#475569]">{c.savedLead}</p>
        </div>
        <ul className="m-0 grid list-none grid-cols-2 gap-2 rounded-2xl bg-[#F5F9FF] p-4 font-mono text-[13px] text-[#0B1B3B]">
          {saved.recoveryCodes.map((r) => (
            <li key={r} data-recovery={r}>
              {r}
            </li>
          ))}
        </ul>
        <Button
          variant="secondary"
          className="min-h-11 rounded-full"
          data-action="copy-codes"
          onClick={() => {
            void navigator.clipboard?.writeText(saved.recoveryCodes.join('\n')).then(() => setCopied(true));
          }}
        >
          {copied ? <Check aria-hidden="true" /> : <Copy aria-hidden="true" />}
          {copied ? c.copied : c.copy}
        </Button>
        <Button size="lg" className={PRIMARY} data-action="codes-saved" onClick={() => void onDone(saved)}>
          {c.savedDone}
        </Button>
      </motion.div>
    );
  }

  const enrolling = step.stage === 'enrol';
  return (
    <motion.form className="flex flex-col gap-4" initial={{ opacity: 0, y: 8 }} animate={{ opacity: 1, y: 0 }} onSubmit={(e) => void submit(e)} data-part="two-factor" data-stage={step.stage}>
      <div>
        <span className="mb-2 grid size-11 place-items-center rounded-2xl bg-[linear-gradient(135deg,#0647D9,#38BDF8)] text-white">
          {enrolling ? <ShieldCheck className="size-5" aria-hidden="true" /> : <KeyRound className="size-5" aria-hidden="true" />}
        </span>
        <h1 className="m-0 font-display text-[26px] font-extrabold tracking-tight">{enrolling ? c.enrolTitle : c.enterTitle}</h1>
        <p className="mx-0 mb-0 mt-1 text-[14px] text-[#475569]">{enrolling ? c.enrolLead : c.enterLead}</p>
      </div>

      {offline ? (
        <p className="ais-type-meta m-0 rounded-inner bg-[var(--ais-state-offline-bg)] px-3 py-2" data-state="offline" role="status">
          {t.signIn.offline}
        </p>
      ) : null}

      {enrolling ? (
        setup ? (
          <div className="flex flex-col items-center gap-2 rounded-2xl bg-[#F5F9FF] p-4">
            <span className="block size-[176px] overflow-hidden rounded-xl bg-white" role="img" aria-label={c.qrLabel} data-part="qr" dangerouslySetInnerHTML={{ __html: setup.qr }} />
            <span className="text-[12px] text-[#475569]">{c.manual}</span>
            <code className="break-all text-center font-mono text-[13px] font-semibold text-[#0B1B3B]" data-part="secret">
              {setup.secret}
            </code>
          </div>
        ) : setupFailed ? (
          <p className="m-0 rounded-xl bg-[#FFF1F2] px-3 py-2 text-[13px] text-[#BE123C]" role="alert" data-part="setup-failed">
            {c.setupFailed}
          </p>
        ) : (
          <div className="mx-auto size-[176px] animate-pulse rounded-xl bg-[#F5F9FF]" data-part="qr-loading" aria-hidden="true" />
        )
      ) : null}

      <label className="flex flex-col gap-1.5 text-[13px] font-semibold text-[#0B1B3B]">
        {enrolling ? c.codeLabel : c.codeOrRecovery}
        <Input
          className={FIELD}
          autoComplete="one-time-code"
          autoFocus={!enrolling}
          maxLength={enrolling ? 6 : 24}
          inputMode={enrolling ? 'numeric' : 'text'}
          value={code}
          onChange={(e) => setCode(e.target.value)}
          data-field="two-factor-code"
        />
      </label>

      {problem ? (
        <p className="m-0 rounded-xl bg-[#FFF1F2] px-3 py-2 text-[13px] text-[#BE123C]" role="alert" data-part="two-factor-problem">
          {problem}
        </p>
      ) : null}

      <Button type="submit" size="lg" disabled={busy || (enrolling && !setup)} className={PRIMARY} data-action="two-factor-submit">
        {busy ? t.signIn.signingIn : c.submit}
      </Button>
      <button type="button" className="cursor-pointer border-0 bg-transparent text-[13px] font-semibold text-[#0A66FF]" onClick={onBack} data-action="two-factor-back">
        {c.back}
      </button>
    </motion.form>
  );
}
