import { useCallback, useEffect, useState } from 'react';
import { motion } from 'framer-motion';
import { Button, Pill, Screen } from '../components/index.js';
import type { ScreenStatus } from '../components/index.js';
import { useStrings } from '../i18n/context.js';
import { useTenant } from '../shell/tenant-context.js';
import { SettingsError } from './settings.source.js';
import type { LookupList, OptionDraft, SettingsSource } from './settings.source.js';

/**
 * Settings: the lists this school picks from.
 *
 * Every dropdown in the product that is not an application state is one of
 * these. Gender, category, blood group, designation, guardian relationship -
 * they differ between schools, between boards and between states, and shipping
 * them as literals in a component is what made adding one a deploy.
 *
 * What is deliberately NOT here: payroll run status, invoice status, student
 * status. Code branches on those words, so renaming 'paid' would not rename the
 * code that reads it. They live in CHECK constraints and are ours, not the
 * school's - see the head of migration 0026.
 */
export interface SettingsScreenProps {
  source: SettingsSource;
}

interface Row extends OptionDraft {
  /** Local key, so a new row has something stable to render by before it saves. */
  rowId: string;
}

export function SettingsScreen({ source }: SettingsScreenProps) {
  const t = useStrings();
  const { user } = useTenant();
  const [lists, setLists] = useState<LookupList[] | null>(null);
  const [failure, setFailure] = useState<{ status: number } | null>(null);
  const [selected, setSelected] = useState<string | null>(null);
  const [rows, setRows] = useState<Row[]>([]);
  const [dirty, setDirty] = useState(false);
  const [saving, setSaving] = useState(false);
  const [saved, setSaved] = useState(false);
  const [error, setError] = useState<string | null>(null);

  const load = useCallback(() => {
    setFailure(null);
    source
      // Retired options included: this is the one screen that should show what
      // was turned off, because turning it back on is something only this
      // screen can do.
      .lists(true)
      .then((items) => {
        setLists(items);
        setSelected((current) => current ?? items[0]?.key ?? null);
      })
      .catch((e: unknown) => {
        setLists(null);
        setFailure({ status: e instanceof SettingsError ? e.status : 0 });
      });
  }, [source]);

  useEffect(load, [load]);

  const list = lists?.find((l) => l.key === selected);

  // The editor holds its own copy. Editing the fetched list in place would
  // make "discard" impossible and leave the screen unable to say what changed.
  useEffect(() => {
    if (!list) return;
    setRows(
      list.options.map((o, index) => ({
        rowId: o.id,
        id: o.id,
        value: o.value,
        label: o.label,
        ordinal: index,
        active: o.active,
      })),
    );
    setDirty(false);
    setSaved(false);
    setError(null);
  }, [list]);

  const patch = (rowId: string, change: Partial<Row>) => {
    setRows((current) => current.map((r) => (r.rowId === rowId ? { ...r, ...change } : r)));
    setDirty(true);
    setSaved(false);
  };

  const move = (rowId: string, by: number) => {
    setRows((current) => {
      const index = current.findIndex((r) => r.rowId === rowId);
      const to = index + by;
      if (index < 0 || to < 0 || to >= current.length) return current;
      const next = [...current];
      const [row] = next.splice(index, 1);
      // `index` came from findIndex on this same array, so the splice returned
      // a row - but the type does not know that, and an assertion here would
      // be a claim rather than a check.
      if (!row) return current;
      next.splice(to, 0, row);
      return next.map((r, i) => ({ ...r, ordinal: i }));
    });
    setDirty(true);
    setSaved(false);
  };

  const add = () => {
    setRows((current) => [
      ...current,
      {
        rowId: `new-${current.length}-${Date.now()}`,
        value: '',
        label: '',
        ordinal: current.length,
        active: true,
      },
    ]);
    setDirty(true);
    setSaved(false);
  };

  const save = async () => {
    if (!selected) return;
    setSaving(true);
    setError(null);
    try {
      const updated = await source.saveOptions(
        selected,
        rows.map((r, index) => ({
          ...(r.id ? { id: r.id } : {}),
          value: r.value.trim(),
          label: r.label.trim(),
          ordinal: index,
          active: r.active ?? true,
        })),
      );
      setLists((current) =>
        (current ?? []).map((l) => (l.key === updated.key ? updated : l)),
      );
      setDirty(false);
      setSaved(true);
    } catch (e: unknown) {
      setError(e instanceof SettingsError ? e.message : t.settings.saveFailed);
    } finally {
      setSaving(false);
    }
  };

  const status: ScreenStatus = failure
    ? failure.status === 403
      ? {
          kind: 'noPermission',
          module: t.settings.title.toLowerCase(),
          roles: [...user.roles],
          onRefused: () => undefined,
        }
      : { kind: 'error', what: t.settings.loadFailed, wrote: 'nothing', traceId: `web_${Date.now().toString(36)}`, onRetry: load }
    : lists
      ? { kind: 'ready' }
      : { kind: 'loading' };

  return (
    <div className="settings">
      <header className="settings-head">
        <h1 className="ais-type-page-title">{t.settings.title}</h1>
        <p className="settings-lead ais-type-body">{t.settings.lead}</p>
      </header>

      <Screen status={status} skeleton={<div className="settings-skeleton" />}>
        {lists ? (
          <div className="settings-body">
            <nav className="settings-lists" aria-label={t.settings.title}>
              {lists.map((l) => (
                <button
                  key={l.key}
                  type="button"
                  className="settings-list-button"
                  aria-current={l.key === selected}
                  onClick={() => setSelected(l.key)}
                >
                  <span className="ais-type-row-title">{l.name}</span>
                  <span className="settings-list-count ais-type-meta">
                    {t.settings.optionCount(l.options.filter((o) => o.active).length)}
                  </span>
                </button>
              ))}
            </nav>

            {list ? (
              <section className="settings-editor" aria-label={list.name}>
                <header className="settings-editor-head">
                  <div>
                    <h2 className="ais-type-card-title">{list.name}</h2>
                    {list.description ? (
                      <p className="settings-desc ais-type-meta">{list.description}</p>
                    ) : null}
                  </div>
                  {/*
                    The key, shown deliberately. A school editing "Gender" should
                    be able to see that a screen asks for it by `gender`, because
                    that is why the list cannot be deleted.
                  */}
                  <code className="settings-key ais-type-meta">{list.key}</code>
                </header>

                <ol className="settings-options">
                  {rows.map((row, index) => (
                    <motion.li
                      key={row.rowId}
                      className="settings-option"
                      data-retired={row.active === false}
                      layout
                      transition={{ duration: 0.16, ease: [0.22, 1, 0.36, 1] }}
                    >
                      <span className="settings-order">
                        <button
                          type="button"
                          aria-label={t.settings.moveUp}
                          disabled={index === 0}
                          onClick={() => move(row.rowId, -1)}
                        >
                          ↑
                        </button>
                        <button
                          type="button"
                          aria-label={t.settings.moveDown}
                          disabled={index === rows.length - 1}
                          onClick={() => move(row.rowId, 1)}
                        >
                          ↓
                        </button>
                      </span>

                      <label className="settings-cell">
                        <span className="sr-only">{t.settings.label}</span>
                        <input
                          className="settings-input ais-type-body"
                          value={row.label}
                          placeholder={t.settings.label}
                          onChange={(e) => patch(row.rowId, { label: e.target.value })}
                        />
                      </label>

                      <label className="settings-cell settings-cell--value">
                        <span className="sr-only">{t.settings.value}</span>
                        <input
                          className="settings-input settings-value ais-type-body"
                          value={row.value}
                          placeholder={t.settings.value}
                          // Existing values are locked. Changing one does not
                          // rewrite the records that hold it, so an edit here
                          // would silently orphan every student whose category
                          // was the old word.
                          disabled={Boolean(row.id)}
                          onChange={(e) => patch(row.rowId, { value: e.target.value })}
                        />
                      </label>

                      {row.active === false ? (
                        <Pill tone="skipped">{t.settings.retired}</Pill>
                      ) : null}

                      <button
                        type="button"
                        className="settings-retire"
                        onClick={() => patch(row.rowId, { active: !(row.active ?? true) })}
                      >
                        {row.active === false ? t.settings.restore : t.settings.retire}
                      </button>
                    </motion.li>
                  ))}
                </ol>

                <div className="settings-actions">
                  <Button variant="secondary" onClick={add}>
                    {t.settings.addOption}
                  </Button>
                  <span className="settings-spacer" />
                  {error ? (
                    <span className="settings-error ais-type-body" role="alert">
                      {error}
                    </span>
                  ) : null}
                  <Button
                    onClick={() => void save()}
                    disabled={!dirty || saving}
                    done={saved}
                    doneLabel={t.settings.saved}
                  >
                    {saving ? t.settings.saving : t.settings.save}
                  </Button>
                </div>

                <p className="settings-note ais-type-meta">{t.settings.retireNote}</p>
              </section>
            ) : null}
          </div>
        ) : null}
      </Screen>
    </div>
  );
}
