import { useCallback, useEffect, useRef, useState } from 'react';
import { AnimatePresence, motion } from 'framer-motion';
import { Button, Field, Screen, Skeleton, StatCard, Textarea } from '../ui/index.js';
import { useStrings } from '../i18n/context.js';
import { useTenant } from '../shell/tenant-context.js';
import { Icon } from '../shell/icons.js';
import { isOffline } from '../lms/LibraryPanel.js';
import { ModuleTile, ProductGroups, modulesStatus } from '../platform/ModuleTiles.js';
import { ModulesError } from '../platform/modules.source.js';
import type { MyModule, MyModules, MyModulesSource, PlugInModuleKey } from '../platform/modules.source.js';

/**
 * The school's own modules (S4-PLT-09, on S4-API-42): the same tiles the
 * operator sees, read-only, and "Ask for this module" on one that is off,
 * which raises a support ticket in the operator's queue. On the school's
 * `support` cell, because asking is a ticket.
 */
export function ModulesScreen({ source }: { source: MyModulesSource }) {
  const t = useStrings();
  const { user } = useTenant();
  const [loaded, setLoaded] = useState<MyModules | null>(null);
  const [failure, setFailure] = useState<number | null>(null);
  const [asking, setAsking] = useState<MyModule | null>(null);
  const [message, setMessage] = useState<string | null>(null);
  const token = useRef(0);

  const load = useCallback(() => {
    const mine = ++token.current;
    setFailure(null);
    setLoaded(null);
    source
      .mine()
      .then((data) => {
        if (mine === token.current) setLoaded(data);
      })
      .catch((error: unknown) => {
        if (mine === token.current) setFailure(error instanceof ModulesError ? error.status : 0);
      });
  }, [source]);

  useEffect(() => load(), [load]);

  const status = modulesStatus({ t, loaded, failure, roles: user.roles, onRetry: load, module: t.moduleTiles.myTitle });
  const count = (state: MyModule['state']) => loaded?.items.filter((m) => m.state === state).length ?? 0;

  return (
    <div className="flex min-w-0 flex-col gap-[var(--cos-space-base)]" data-screen="my-modules">
      <header className="flex flex-col gap-1">
        <h1 className="cos-type-page-title m-0">{t.moduleTiles.myTitle}</h1>
        <p className="cos-type-body m-0 text-muted-foreground">{t.moduleTiles.myLead}</p>
      </header>
      {message ? (
        <p className="m-0 rounded-2xl bg-[#DCFCE7] px-4 py-2.5 text-body font-semibold text-[#166534]" role="status" data-part="asked">
          {message}
        </p>
      ) : null}
      <Screen status={status} skeleton={<MySkeleton />}>
        {loaded ? (
          <motion.div
            className="flex min-w-0 flex-col gap-[var(--cos-space-base)]"
            initial={{ opacity: 0, y: 4 }}
            animate={{ opacity: 1, y: 0 }}
            transition={{ duration: 0.18, ease: [0.22, 1, 0.36, 1] }}
          >
            <div className="grid grid-cols-1 gap-4 sm:grid-cols-3" data-part="my-stats">
              <StatCard label={t.moduleTiles.statOn} value={String(count('on'))} tint="green" icon={<Icon name="plans" />} />
              <StatCard label={t.moduleTiles.statOff} value={String(count('off'))} tint="rose" icon={<Icon name="plug" />} note={t.moduleTiles.statOffNote} />
              <StatCard label={t.moduleTiles.statComing} value={String(count('coming'))} tint="amber" icon={<Icon name="rocket" />} />
            </div>
            <div className="rounded-[20px] border border-border bg-card p-5 shadow-[0_18px_40px_-30px_rgba(15,23,42,0.55)]">
              <ProductGroups
                items={loaded.items}
                t={t}
                render={(m) => (
                  <ModuleTile
                    key={m.key}
                    moduleKey={m.key}
                    product={m.product}
                    state={m.state === 'coming' ? 'coming' : m.state}
                    t={t}
                    detail={<span>{m.core ? t.moduleTiles.coreNote : t.moduleTiles.optionalNote}</span>}
                  >
                    {m.state === 'off' ? (
                      <Button size="xs" data-part="ask" onClick={() => setAsking(m)}>
                        {t.moduleTiles.ask}
                      </Button>
                    ) : null}
                  </ModuleTile>
                )}
              />
            </div>
            <AnimatePresence initial={false}>
              {asking ? (
                <motion.div
                  key={asking.key}
                  initial={{ opacity: 0, height: 0 }}
                  animate={{ opacity: 1, height: 'auto' }}
                  exit={{ opacity: 0, height: 0 }}
                  transition={{ duration: 0.18, ease: [0.22, 1, 0.36, 1] }}
                  className="overflow-hidden"
                >
                  <AskForm
                    moduleKey={asking.key}
                    source={source}
                    onCancel={() => setAsking(null)}
                    onDone={(said) => {
                      setAsking(null);
                      setMessage(said);
                    }}
                  />
                </motion.div>
              ) : null}
            </AnimatePresence>
          </motion.div>
        ) : null}
      </Screen>
    </div>
  );
}

function MySkeleton() {
  return (
    <div className="flex flex-col gap-4" aria-hidden="true" data-skeleton="my-modules">
      <div className="grid grid-cols-1 gap-4 sm:grid-cols-3">
        {[0, 1, 2].map((i) => (
          <Skeleton key={i} style={{ height: 88 }} />
        ))}
      </div>
      <div className="grid grid-cols-1 gap-3 sm:grid-cols-2 xl:grid-cols-4">
        {[0, 1, 2, 3, 4, 5, 6, 7].map((i) => (
          <Skeleton key={i} style={{ height: 110 }} />
        ))}
      </div>
    </div>
  );
}

function AskForm({
  moduleKey,
  source,
  onCancel,
  onDone,
}: {
  moduleKey: PlugInModuleKey;
  source: MyModulesSource;
  onCancel: () => void;
  onDone: (said: string) => void;
}) {
  const t = useStrings();
  const [note, setNote] = useState('');
  const [busy, setBusy] = useState(false);
  const [refused, setRefused] = useState<string | null>(null);
  const name = t.moduleTiles.names[moduleKey];

  const send = async () => {
    if (isOffline()) {
      setRefused(t.moduleTiles.offlineAction);
      return;
    }
    setBusy(true);
    setRefused(null);
    try {
      const made = await source.request(moduleKey, note);
      onDone(t.moduleTiles.asked(name, made.number));
    } catch (error) {
      if (error instanceof ModulesError && error.status === 0) setRefused(t.moduleTiles.offlineAction);
      else if (error instanceof ModulesError && error.status === 403) setRefused(t.moduleTiles.mayNotAsk);
      else if (error instanceof ModulesError && error.status === 422) setRefused(error.said || t.moduleTiles.failed);
      else setRefused(t.moduleTiles.failed);
    } finally {
      setBusy(false);
    }
  };

  return (
    <div className="flex flex-col gap-3 rounded-[20px] border border-border bg-card p-5" data-form="ask-module" data-module={moduleKey}>
      <span className="text-body font-bold text-foreground">{t.moduleTiles.askTitle(name)}</span>
      <span className="text-meta text-muted-foreground">{t.moduleTiles.askLead}</span>
      <Field label={t.moduleTiles.noteLabel}>
        <Textarea rows={2} maxLength={1000} value={note} data-field="note" onChange={(e) => setNote(e.target.value)} />
      </Field>
      {refused ? (
        <p className="m-0 text-meta text-destructive" role="alert" data-part="refused">
          {refused}
        </p>
      ) : null}
      <span className="flex justify-end gap-2">
        <Button variant="secondary" size="sm" disabled={busy} onClick={onCancel}>
          {t.moduleTiles.cancel}
        </Button>
        <Button size="sm" disabled={busy} data-part="send-ask" onClick={() => void send()}>
          {busy ? t.moduleTiles.working : t.moduleTiles.sendAsk}
        </Button>
      </span>
    </div>
  );
}
