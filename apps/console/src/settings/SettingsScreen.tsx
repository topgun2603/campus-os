import { useCallback, useEffect, useState } from 'react';
import {
  Archive,
  Pencil,
  Plus,
  RotateCcw,
  Save,
  Trash2,
} from 'lucide-react';
import {
  DndContext,
  KeyboardSensor,
  PointerSensor,
  TouchSensor,
  closestCenter,
  useSensor,
  useSensors,
} from '@dnd-kit/core';
import type { DragEndEvent } from '@dnd-kit/core';
import {
  SortableContext,
  arrayMove,
  sortableKeyboardCoordinates,
  verticalListSortingStrategy,
} from '@dnd-kit/sortable';
import { restrictToParentElement, restrictToVerticalAxis } from '@dnd-kit/modifiers';
import { Screen } from '../components/index.js';
import type { ScreenStatus } from '../components/index.js';
import { Badge, Button, ConfirmDelete, Input, StatusDot } from '../ui/index.js';
import { useStrings } from '../i18n/context.js';
import { useTenant } from '../shell/tenant-context.js';
import { cn } from '../lib/cn.js';
import { AccentPicker } from './AccentPicker.js';
import { ListRow, RetireNotice, SortableRow, listStyle, optionPill } from './SettingsParts.js';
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
/**
 * What is deliberately NOT here: classes, sections and subjects.
 *
 * They were a tab on this screen for about an hour and it was the wrong shape.
 * A lookup option is a label and an ordinal; a class carries an academic year
 * and a set of sections beneath it, and one page holding both has rows that
 * disagree about what a row is. They live at /settings/academic, which is also
 * an address somebody can be sent to - see AcademicScreen.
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
  /*
   * Which row is being renamed.
   *
   * A label is a pill until somebody presses the pencil, because a table of
   * seven text inputs reads as a form to fill in rather than a list to read.
   * A row with no id is new and has nothing to show yet, so it opens straight
   * into its input.
   */
  const [editingRow, setEditingRow] = useState<string | null>(null);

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

  /*
   * Three ways to pick a row up.
   *
   * Pointer for a mouse, touch for the tablet at the office counter, keyboard
   * for everybody else - tab to the handle, space to lift, arrows to move,
   * space to drop. The distance and delay are what stop a drag starting on an
   * ordinary click or a scroll: 6px of travel before the pointer counts, and
   * 180ms of hold before a finger does, so a thumb flicking down the list
   * scrolls it rather than dragging row four to row nine.
   */
  const sensors = useSensors(
    useSensor(PointerSensor, { activationConstraint: { distance: 6 } }),
    useSensor(TouchSensor, { activationConstraint: { delay: 180, tolerance: 6 } }),
    useSensor(KeyboardSensor, { coordinateGetter: sortableKeyboardCoordinates }),
  );

  const onDragEnd = (event: DragEndEvent) => {
    const { active, over } = event;
    // Dropped outside, or back where it started. Marking the list dirty for a
    // move that did not happen would offer a Save that changes nothing.
    if (!over || active.id === over.id) return;

    setRows((current) => {
      const from = current.findIndex((r) => r.rowId === active.id);
      const to = current.findIndex((r) => r.rowId === over.id);
      if (from < 0 || to < 0) return current;
      // The ordinal is the position, so it is rewritten from the new order
      // rather than nudged - otherwise a row dragged across five others would
      // leave five stale numbers behind it.
      return arrayMove(current, from, to).map((r, i) => ({ ...r, ordinal: i }));
    });
    setDirty(true);
    setSaved(false);
  };

  /*
   * Deleting a list the school added.
   *
   * The only irreversible thing on this screen, which is why it is the only
   * one that asks somebody to type a word. A system list refuses server-side
   * with a 409 - a screen asks for it by key - so the button is not offered
   * for one at all rather than offered and then refused.
   */
  /*
   * What is about to be deleted for good: a whole list, or one option.
   *
   * One piece of state for both, because there is one dialog. A row typed by
   * mistake and a list added by mistake are the same kind of decision, and two
   * dialogs would be two places to get the wording of an irreversible act
   * slightly differently wrong.
   */
  type Doomed =
    | { kind: 'list'; list: LookupList }
    | { kind: 'option'; rowId: string; id: string; label: string };

  const [confirming, setConfirming] = useState<Doomed | null>(null);
  const [deleting, setDeleting] = useState(false);
  const [deleteError, setDeleteError] = useState<string | null>(null);

  const remove = async () => {
    if (!confirming) return;
    setDeleting(true);
    setDeleteError(null);
    try {
      if (confirming.kind === 'list') {
        await source.deleteList(confirming.list.key);
        setLists((current) => (current ?? []).filter((l) => l.key !== confirming.list.key));
        // The panel was showing the list that no longer exists, so the rail's
        // first entry takes over rather than the screen going blank.
        setSelected((current) => (current === confirming.list.key ? null : current));
      } else if (selected) {
        const updated = await source.deleteOption(selected, confirming.id);
        setLists((current) => (current ?? []).map((l) => (l.key === updated.key ? updated : l)));
        // The row goes from the editor's own copy too. Waiting for the list
        // effect would leave it on screen for a frame, which on an
        // irreversible action reads as "it did not work".
        setRows((current) => current.filter((r) => r.rowId !== confirming.rowId));
      }
      setConfirming(null);
    } catch (e: unknown) {
      setDeleteError(e instanceof SettingsError ? e.message : t.settings.deleteFailed);
    } finally {
      setDeleting(false);
    }
  };

  /** What the dialog says, for whichever of the two is being removed. */
  const doomedName =
    confirming?.kind === 'list' ? confirming.list.name : (confirming?.label ?? '');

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
      setLists((current) => (current ?? []).map((l) => (l.key === updated.key ? updated : l)));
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
      : {
          kind: 'error',
          what: t.settings.loadFailed,
          wrote: 'nothing',
          traceId: `web_${Date.now().toString(36)}`,
          onRetry: load,
        }
    : lists
      ? { kind: 'ready' }
      : { kind: 'loading' };

  return (
    <div className="flex flex-col gap-6">
      <header>
        <h1 className="m-0 text-[25px] font-extrabold leading-tight tracking-[-0.6px]">
          {t.settings.title}
        </h1>
        <p className="m-0 mt-1 max-w-[62ch] text-[12.5px] text-muted-foreground">
          {t.settings.lead}
        </p>
      </header>

      {/*
        The school's colour, above the lists.

        In Settings rather than the header's toggle row, because it is not the
        reader's preference: light and dark belong to whoever is at the machine
        (a teacher may want dark at night on the clerk's daylight laptop), and
        the accent belongs to the school. Everyone sees the same one.
      */}
      <AccentPicker />

      <Screen
        status={status}
        skeleton={<div className="h-80 animate-pulse rounded-card bg-[var(--ais-state-loading-bg)]" />}
      >
        {lists ? (
          <div className="grid items-start gap-5 lg:grid-cols-[minmax(240px,320px)_1fr]">
            {/* The lists. A rail rather than tabs: seven of them wrap badly, and
                each one carries a count worth reading before choosing. */}
            <nav
              className="flex flex-col gap-1 rounded-section border border-border bg-card p-3"
              aria-label={t.settings.title}
            >
              {lists.map((l) => (
                <ListRow
                  key={l.key}
                  listKey={l.key}
                  name={l.name}
                  count={t.settings.optionCount(l.options.filter((o) => o.active).length)}
                  selected={l.key === selected}
                  onSelect={() => setSelected(l.key)}
                />
              ))}
            </nav>

            {list ? (
              <section
                className="flex min-w-0 flex-col gap-4 rounded-section border border-border bg-card p-5"
                aria-label={list.name}
              >
                <header className="flex items-start justify-between gap-4">
                  <span className="flex min-w-0 items-start gap-3">
                    <span
                      className={cn(
                        'flex size-11 shrink-0 items-center justify-center rounded-inner',
                        listStyle(list.key).bg,
                        listStyle(list.key).fg,
                      )}
                    >
                      {listStyle(list.key).icon}
                    </span>
                    <span className="min-w-0">
                      <h2 className="m-0 text-[17px] font-bold leading-tight">{list.name}</h2>
                      {list.description ? (
                        <p className="m-0 mt-0.5 max-w-[64ch] text-[11.5px] text-muted-foreground">
                          {list.description}
                        </p>
                      ) : null}
                    </span>
                  </span>
                  <span className="flex shrink-0 items-center gap-2">
                    <Badge tone="selected">
                      {t.settings.optionCount(rows.filter((r) => r.active !== false).length)}
                    </Badge>
                    {/*
                      Only for a list the school made. A system list is asked
                      for by key somewhere in the product, so deleting it would
                      leave a dropdown with nothing in it - the server refuses,
                      and offering a button that is always refused is worse
                      than not offering one.
                    */}
                    {list.system ? null : (
                      <Button
                        variant="ghost"
                        size="icon"
                        className="size-8 text-destructive"
                        aria-label={t.settings.deleteList(list.name)}
                        onClick={() => {
                          setDeleteError(null);
                          setConfirming({ kind: 'list', list });
                        }}
                      >
                        <Trash2 className="size-4" />
                      </Button>
                    )}
                  </span>
                </header>

                <RetireNotice>{t.settings.retireNote}</RetireNotice>

                {/*
                  The drag context wraps the table, not each row.

                  dnd-kit needs one place that knows the order and one that
                  knows which ids are in play, and the table is the only
                  element that is both.
                */}
                <DndContext
                  sensors={sensors}
                  collisionDetection={closestCenter}
                  // Vertical only, and inside the list: a row dragged sideways
                  // off the table is a row somebody has to chase back.
                  modifiers={[restrictToVerticalAxis, restrictToParentElement]}
                  onDragEnd={onDragEnd}
                >
                <SortableContext
                  items={rows.map((r) => r.rowId)}
                  strategy={verticalListSortingStrategy}
                >
                <div className="-mx-1 overflow-x-auto px-1">
                  <table className="w-full border-collapse text-[12.5px]">
                    <thead>
                      <tr className="border-b border-border">
                        <th className="w-8 px-2 py-2.5" aria-label={t.settings.reorder} />
                        <th className="w-10 px-2 py-2.5 text-left text-[10px] font-semibold uppercase tracking-[0.08em] text-[var(--ais-color-text-faint)]">
                          #
                        </th>
                        <th className="px-2 py-2.5 text-left text-[10px] font-semibold uppercase tracking-[0.08em] text-[var(--ais-color-text-faint)]">
                          {list.name}
                        </th>
                        <th className="px-2 py-2.5 text-left text-[10px] font-semibold uppercase tracking-[0.08em] text-[var(--ais-color-text-faint)]">
                          {t.settings.systemCode}
                        </th>
                        <th className="px-2 py-2.5 text-left text-[10px] font-semibold uppercase tracking-[0.08em] text-[var(--ais-color-text-faint)]">
                          {t.settings.status}
                        </th>
                        <th className="w-24 px-2 py-2.5 text-right text-[10px] font-semibold uppercase tracking-[0.08em] text-[var(--ais-color-text-faint)]">
                          {t.settings.actions}
                        </th>
                      </tr>
                    </thead>
                    <tbody>
                      {rows.map((row, index) => (
                        <SortableRow
                          key={row.rowId}
                          id={row.rowId}
                          handleLabel={t.settings.dragOption(row.label || t.settings.newOption)}
                        >
                          {(handle) => (
                            <>
                              <td className="px-2 py-2">{handle}</td>

                              <td className="px-2 py-2 font-mono text-[11px] text-muted-foreground">
                                {index + 1}
                              </td>

                              <td className="px-2 py-2">
                                {editingRow === row.rowId || !row.id ? (
                                  <Input
                                    autoFocus
                                    value={row.label}
                                    placeholder={t.settings.label}
                                    aria-label={t.settings.label}
                                    onChange={(e) => patch(row.rowId, { label: e.target.value })}
                                    onBlur={() => setEditingRow(null)}
                                    className="h-8 max-w-56"
                                  />
                                ) : (
                                  <span
                                    className={cn(
                                      'inline-flex items-center rounded-pill px-2.5 py-1 text-[11.5px] font-bold',
                                      optionPill(row.value || row.label),
                                      row.active === false && 'opacity-50',
                                    )}
                                  >
                                    {row.label}
                                  </span>
                                )}
                              </td>

                              <td className="px-2 py-2">
                                <Input
                                  value={row.value}
                                  placeholder={t.settings.value}
                                  aria-label={t.settings.systemCode}
                                  // Locked once saved. Changing it does not
                                  // rewrite the records that hold it, so an
                                  // edit here would silently orphan every
                                  // student whose category was the old word.
                                  disabled={Boolean(row.id)}
                                  onChange={(e) => patch(row.rowId, { value: e.target.value })}
                                  className="h-8 max-w-48 font-mono text-[11.5px]"
                                />
                              </td>

                              <td className="px-2 py-2">
                                <StatusDot
                                  status={row.active === false ? 'withdrawn' : 'enrolled'}
                                  label={
                                    row.active === false ? t.settings.retired : t.settings.active
                                  }
                                />
                              </td>

                              <td className="px-2 py-2">
                                <span className="flex items-center justify-end gap-1">
                                  <Button
                                    variant="ghost"
                                    size="icon"
                                    className="size-8"
                                    aria-label={t.settings.editOption(row.label)}
                                    onClick={() => setEditingRow(row.rowId)}
                                  >
                                    <Pencil className="size-3.5" />
                                  </Button>
                                  {/*
                                    Retire, and restore. The ordinary way to
                                    take an option out of a dropdown: the
                                    records that hold it keep reading
                                    correctly, and it comes back.
                                  */}
                                  <Button
                                    variant="ghost"
                                    size="icon"
                                    className={cn(
                                      'size-8',
                                      row.active === false
                                        ? 'text-[var(--ais-color-semantic-success)]'
                                        : 'text-muted-foreground',
                                    )}
                                    aria-label={
                                      row.active === false
                                        ? t.settings.restoreOption(row.label)
                                        : t.settings.retireOption(row.label)
                                    }
                                    onClick={() =>
                                      patch(row.rowId, { active: !(row.active ?? true) })
                                    }
                                  >
                                    {row.active === false ? (
                                      <RotateCcw className="size-3.5" />
                                    ) : (
                                      <Archive className="size-3.5" />
                                    )}
                                  </Button>

                                  {/*
                                    And the one that does not come back.

                                    Only for a row that is already saved - a
                                    new one has nothing on the server, so
                                    removing it is just taking it back out of
                                    the editor, which Save has not yet been
                                    pressed on anyway.
                                  */}
                                  {row.id ? (
                                    <Button
                                      variant="ghost"
                                      size="icon"
                                      className="size-8 text-destructive"
                                      aria-label={t.settings.deleteOption(row.label)}
                                      onClick={() => {
                                        setDeleteError(null);
                                        setConfirming({
                                          kind: 'option',
                                          rowId: row.rowId,
                                          id: row.id ?? '',
                                          label: row.label,
                                        });
                                      }}
                                    >
                                      <Trash2 className="size-3.5" />
                                    </Button>
                                  ) : (
                                    <Button
                                      variant="ghost"
                                      size="icon"
                                      className="size-8 text-destructive"
                                      aria-label={t.settings.deleteOption(row.label)}
                                      onClick={() =>
                                        setRows((current) =>
                                          current.filter((r) => r.rowId !== row.rowId),
                                        )
                                      }
                                    >
                                      <Trash2 className="size-3.5" />
                                    </Button>
                                  )}
                                </span>
                              </td>
                            </>
                          )}
                        </SortableRow>
                      ))}
                    </tbody>
                  </table>
                </div>
                </SortableContext>
                </DndContext>

                <div className="flex flex-wrap items-center gap-3 border-t border-border pt-4">
                  <Button variant="secondary" onClick={add}>
                    <Plus />
                    {t.settings.addTo(list.name.toLowerCase())}
                  </Button>
                  <span className="flex-1" />
                  {error ? (
                    <span className="text-[12.5px] text-destructive" role="alert">
                      {error}
                    </span>
                  ) : null}
                  {saved && !dirty ? (
                    <span className="text-[12.5px] font-semibold text-[var(--ais-color-semantic-success)]">
                      {t.settings.saved}
                    </span>
                  ) : null}
                  <Button onClick={() => void save()} disabled={!dirty || saving}>
                    <Save />
                    {saving ? t.settings.saving : t.settings.save}
                  </Button>
                </div>
              </section>
            ) : null}
          </div>
        ) : null}
      </Screen>

      {/*
        The one irreversible action on this screen, and the only one that asks
        for a word to be typed. Retiring an option is recoverable and asks for
        nothing - a ceremony in front of that would teach people to type past
        this one.
      */}
      <ConfirmDelete
        open={confirming !== null}
        title={
          confirming?.kind === 'option' ? t.settings.deleteOptionTitle : t.settings.deleteTitle
        }
        body={
          confirming?.kind === 'option'
            ? t.settings.deleteOptionBody(doomedName)
            : t.settings.deleteBody(doomedName)
        }
        confirmWord={doomedName}
        typePrompt={t.settings.typeToConfirm(doomedName)}
        confirmLabel={
          confirming?.kind === 'option' ? t.settings.deleteOptionConfirm : t.settings.deleteConfirm
        }
        cancelLabel={t.students.cancel}
        busy={deleting}
        error={deleteError}
        onConfirm={() => void remove()}
        onClose={() => setConfirming(null)}
      />
    </div>
  );
}
