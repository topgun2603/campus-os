import { wholeUnits } from './inventory.js';
import type { HandoutStrings } from '../i18n/handout.strings.js';
import type { PendingList, SheetLine, SheetRow } from './kits.source.js';

/** One line of the Hand over dialog: ticked or not, and how many. */
export interface HandLine {
  kitLineId: string;
  itemName: string;
  pending: number;
  ticked: boolean;
  qty: string;
}

/** What is still pending for a person, ticked with the whole of it: what the dialog opens on. */
export function handLines(lines: readonly SheetLine[], row: SheetRow): HandLine[] {
  return lines.map((l) => {
    const pending = row.cells.find((c) => c.kitLineId === l.kitLineId)?.pendingQty ?? 0;
    return { kitLineId: l.kitLineId, itemName: l.itemName, pending, ticked: pending > 0, qty: String(pending) };
  });
}

export type HandProblem = { kind: 'lines' } | { kind: 'qty'; item: string; max: number };

/** The ticked lines as the API's body, or what is wrong. Never more than is pending. */
export function handInput(lines: readonly HandLine[]): { lines: { kitLineId: string; qty: number }[] } | { problem: HandProblem } {
  const out: { kitLineId: string; qty: number }[] = [];
  for (const l of lines) {
    if (!l.ticked || l.pending === 0) continue;
    const qty = wholeUnits(l.qty);
    if (!(qty >= 1 && qty <= l.pending)) return { problem: { kind: 'qty', item: l.itemName, max: l.pending } };
    out.push({ kitLineId: l.kitLineId, qty });
  }
  return out.length === 0 ? { problem: { kind: 'lines' } } : { lines: out };
}

const cell = (value: string | number): string => {
  const s = String(value);
  // A leading = + - @ is a formula to a spreadsheet; a name is never one.
  const safe = /^[=+\-@]/.test(s) ? `'${s}` : s;
  return /[",\n\r]/.test(safe) ? `"${safe.replaceAll('"', '""')}"` : safe;
};

/** The pending list as CSV: one row per person per item still owed, with a header. */
export function pendingCsv(list: PendingList, h: HandoutStrings['csvHead']): string {
  const rows: (string | number)[][] = [[h.name, h.label, h.section, h.item, h.pending]];
  for (const p of list.items) {
    for (const l of p.lines) rows.push([p.holder.name, p.holder.label ?? '', p.sectionName ?? '', l.itemName, l.pendingQty]);
  }
  return `${rows.map((r) => r.map(cell).join(',')).join('\r\n')}\r\n`;
}

/** A file name from words: "Grade 10 A - Term 1" is "grade-10-a-term-1". */
export function fileSlug(...parts: (string | null | undefined)[]): string {
  return (
    parts
      .filter(Boolean)
      .join(' ')
      .toLowerCase()
      .replace(/[^a-z0-9ऀ-ॿ]+/g, '-')
      .replace(/^-+|-+$/g, '') || 'kit'
  );
}

/** Hand a text file to the browser to save. */
export function downloadText(name: string, text: string, type = 'text/csv'): void {
  const url = URL.createObjectURL(new Blob([`﻿${text}`], { type: `${type};charset=utf-8` }));
  const a = document.createElement('a');
  a.href = url;
  a.download = name;
  document.body.append(a);
  a.click();
  a.remove();
  setTimeout(() => URL.revokeObjectURL(url), 0);
}
