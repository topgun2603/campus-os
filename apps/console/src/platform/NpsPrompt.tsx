import { useEffect, useState } from 'react';
import { AnimatePresence, motion } from 'framer-motion';
import { Smile } from 'lucide-react';
import type { ApiClient, components } from '@ai-school/api-client';
import { Button } from '../ui/button.js';
import { Card } from '../ui/card.js';
import { Checkbox } from '../ui/checkbox.js';
import { Textarea } from '../ui/input.js';
import { tintSolid, tintWash, type Tint } from '../ui/tint.js';
import { useStrings } from '../i18n/context.js';
import { cn } from '../lib/cn.js';

/**
 * The quarter's question, in every school console's shell (S4-PLT-41): 0 to 10,
 * a comment, "you may call me", or "not now", for whoever the API says to ask
 * (the `support` cell at W). Apart from NpsScreen, which is the Platform team's
 * and so is not in a school's bundle (S4-WEB-34).
 */
export type AnswerNps = components['schemas']['AnswerNps'];

export class NpsError extends Error {
  constructor(
    readonly status: number,
    readonly said?: string,
  ) {
    super(said ?? `nps ${status}`);
  }
}

export interface MyNpsSource {
  mine(): Promise<{ ask: boolean; quarter: string }>;
  answer(body: Omit<AnswerNps, 'app'>): Promise<unknown>;
}

const said = (error: unknown): string | undefined => {
  const m = (error as { message?: unknown } | undefined)?.message;
  return typeof m === 'string' ? m : Array.isArray(m) ? m.join(' ') : undefined;
};

export async function call<T>(run: () => Promise<{ data?: T; error?: unknown; response: Response }>): Promise<T> {
  let result;
  try {
    result = await run();
  } catch {
    throw new NpsError(0);
  }
  if (!result.response.ok || !result.data) throw new NpsError(result.response.status, said(result.error));
  return result.data;
}

export function apiMyNpsSource(client: ApiClient): MyNpsSource {
  return {
    mine: () => call(() => client.GET('/v1/me/nps', { params: { query: { app: 'console' } } })),
    answer: (body) => call(() => client.POST('/v1/me/nps', { body: { app: 'console', ...body } })),
  };
}

let promptSource: MyNpsSource | null = null;
/** Set once by the routes, as the announcement banner's is; absent in tests of the shell. */
export const setNpsPromptSource = (source: MyNpsSource | null): void => {
  promptSource = source;
};

/** A score's colour: red to amber to green, as the scale reads. */
export const scoreTint = (n: number): Tint => (n >= 9 ? 'green' : n >= 7 ? 'amber' : 'rose');

const isOffline = (): boolean => typeof navigator !== 'undefined' && navigator.onLine === false;

/** The quarter's question in a school's console. Renders nothing unless asked. */
export function NpsPrompt({ source: given }: { source?: MyNpsSource | undefined } = {}) {
  const s = useStrings().nps;
  const source = given ?? promptSource;
  const [ask, setAsk] = useState(false);
  const [score, setScore] = useState<number | null>(null);
  const [comment, setComment] = useState('');
  const [mayContact, setMayContact] = useState(false);
  const [busy, setBusy] = useState(false);
  const [done, setDone] = useState(false);
  const [refused, setRefused] = useState<string | null>(null);

  useEffect(() => {
    if (!source) return;
    let alive = true;
    source.mine().then(
      (m) => alive && setAsk(m.ask),
      () => undefined,
    );
    return () => {
      alive = false;
    };
  }, [source]);

  const send = async (body: Omit<AnswerNps, 'app'>) => {
    if (!source) return;
    if (isOffline()) return setRefused(s.offline);
    setBusy(true);
    setRefused(null);
    try {
      await source.answer(body);
      setDone(true);
      window.setTimeout(() => setAsk(false), body.score === undefined ? 0 : 2500);
    } catch (error) {
      const e = error as NpsError;
      if (e.status === 409) setAsk(false);
      else setRefused(e.status === 0 ? s.offline : s.failedSave);
    } finally {
      setBusy(false);
    }
  };

  return (
    <AnimatePresence initial={false}>
      {ask ? (
        <motion.div
          key="nps"
          className="px-[var(--ais-space-base)] pt-[var(--ais-space-base)]"
          initial={{ opacity: 0, y: -6 }}
          animate={{ opacity: 1, y: 0 }}
          exit={{ opacity: 0, y: -6 }}
          transition={{ duration: 0.2 }}
        >
          <Card pad="default" className="flex flex-col gap-3 border-[color-mix(in_srgb,var(--ais-tint-purple-solid)_25%,var(--ais-color-border-hairline))]" data-part="nps-prompt">
            {done ? (
              <span className="flex items-center gap-2 text-body font-semibold text-foreground" role="status">
                <Smile className="size-5 text-[var(--ais-tint-green-ink)]" /> {s.thanks}
              </span>
            ) : (
              <>
                <span className="flex flex-wrap items-start justify-between gap-2">
                  <span className="flex flex-col">
                    <span className="text-body font-bold text-foreground">{s.question}</span>
                    <span className="text-meta text-muted-foreground">{s.questionHint}</span>
                  </span>
                  <Button size="sm" variant="secondary" disabled={busy} data-part="nps-not-now" onClick={() => void send({})}>
                    {s.notNow}
                  </Button>
                </span>
                <span className="flex flex-wrap gap-1.5" role="group" aria-label={s.question}>
                  {Array.from({ length: 11 }, (_, n) => (
                    <button
                      key={n}
                      type="button"
                      aria-pressed={score === n}
                      data-score={n}
                      className={cn(
                        'size-9 rounded-xl text-body font-bold transition-transform hover:scale-105',
                        score === n ? tintSolid({ tint: scoreTint(n) }) : tintWash({ tint: scoreTint(n) }),
                      )}
                      onClick={() => setScore(n)}
                    >
                      {n}
                    </button>
                  ))}
                </span>
                <span className="flex justify-between text-meta text-muted-foreground" style={{ maxWidth: 11 * 42 }}>
                  <span>{s.unlikely}</span>
                  <span>{s.likely}</span>
                </span>
                {score !== null ? (
                  <div className="flex flex-col gap-2">
                    <Textarea rows={2} maxLength={1000} placeholder={s.commentPlaceholder} value={comment} data-field="nps-comment" onChange={(e) => setComment(e.currentTarget.value)} />
                    <label className="flex items-center gap-2 text-meta text-foreground">
                      <Checkbox checked={mayContact} data-field="nps-contact" onCheckedChange={(v) => setMayContact(v === true)} />
                      {s.mayContact}
                    </label>
                    <span>
                      <Button size="sm" disabled={busy} data-part="nps-send" onClick={() => void send({ score, ...(comment.trim() ? { comment: comment.trim() } : {}), mayContact })}>
                        {s.send}
                      </Button>
                    </span>
                  </div>
                ) : null}
                {refused ? (
                  <p className="m-0 text-meta text-destructive" role="alert" data-part="nps-refused">
                    {refused}
                  </p>
                ) : null}
              </>
            )}
          </Card>
        </motion.div>
      ) : null}
    </AnimatePresence>
  );
}
