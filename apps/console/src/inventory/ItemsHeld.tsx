import { useEffect, useState } from 'react';
import { Badge, Card } from '../ui/index.js';
import { useLanguage, useStrings } from '../i18n/context.js';
import { InventoryError } from './inventory.source.js';
import type { HandoutView, KitSource } from './kits.source.js';

/**
 * "Items held" on a pupil's profile (S4-WEB-81): what they have received from
 * kits, from `GET /v1/inventory/kits/handouts`. It reads on its own and draws
 * its own states, so the profile stays usable for somebody who may read the
 * pupil and not the store: a 403 is one quiet line, not a broken page.
 */
type State = { kind: 'loading' } | { kind: 'denied' } | { kind: 'failed' } | { kind: 'ready'; items: HandoutView[] };

export function ItemsHeld({ source, studentId }: { source: KitSource; studentId: string }) {
  const t = useStrings();
  const locale = useLanguage()?.locale ?? 'en';
  const c = t.handout.held;
  const [state, setState] = useState<State>({ kind: 'loading' });

  useEffect(() => {
    let live = true;
    setState({ kind: 'loading' });
    source
      .handouts({ kind: 'student', id: studentId })
      .then((items) => {
        if (live) setState({ kind: 'ready', items: items.filter((h) => h.state === 'handed') });
      })
      .catch((e: unknown) => {
        if (live) setState({ kind: e instanceof InventoryError && e.status === 403 ? 'denied' : 'failed' });
      });
    return () => {
      live = false;
    };
  }, [source, studentId]);

  const day = (d: string) => new Date(`${d}T00:00:00Z`).toLocaleDateString(locale, { day: 'numeric', month: 'short', timeZone: 'UTC' });

  return (
    <Card className="flex flex-col gap-3" data-section="items-held" data-state={state.kind}>
      <div>
        <h2 className="m-0 text-card-title font-bold">{c.title}</h2>
        <p className="m-0 text-meta text-muted-foreground">{c.lead}</p>
      </div>
      {state.kind === 'loading' ? (
        <p className="m-0 text-body text-muted-foreground">{c.loading}</p>
      ) : state.kind === 'denied' ? (
        <p className="m-0 text-body text-muted-foreground">{c.denied}</p>
      ) : state.kind === 'failed' ? (
        <p role="alert" className="m-0 text-body text-destructive">
          {c.failed}
        </p>
      ) : state.items.length === 0 ? (
        <p className="m-0 text-body text-muted-foreground">{c.none}</p>
      ) : (
        <ul className="m-0 flex list-none flex-col gap-1 p-0">
          {state.items.map((h) => (
            <li key={h.id} className="flex items-center justify-between gap-2 text-body" data-held={h.id}>
              <span>
                {t.handout.receivedDialog.item(h.itemName, h.qty, h.unit)}{' '}
                <span className="text-meta text-muted-foreground">
                  · {h.kitName} · {t.handout.receivedDialog.on(day(h.handedOn))}
                </span>
              </span>
              {h.dueOn ? <Badge tone="pending">{t.handout.receivedDialog.dueBack(day(h.dueOn))}</Badge> : null}
            </li>
          ))}
        </ul>
      )}
    </Card>
  );
}
