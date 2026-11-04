'use client';

/**
 * Opening a PDF in the browser, so its pages can be counted and shown without
 * the file going anywhere (S4-PUB-35). Loaded only when a buyer picks a PDF: it
 * is a large library, and no other page needs it.
 */
import type { PDFDocumentProxy } from 'pdfjs-dist';

export type OpenedPdf = { ok: true; doc: PDFDocumentProxy } | { ok: false; reason: 'locked' | 'unreadable' | 'unavailable' };

export async function openPdf(file: File): Promise<OpenedPdf> {
  let pdfjs: typeof import('pdfjs-dist');
  try {
    pdfjs = await import('pdfjs-dist');
    pdfjs.GlobalWorkerOptions.workerSrc = new URL('pdfjs-dist/build/pdf.worker.min.mjs', import.meta.url).toString();
  } catch {
    return { ok: false, reason: 'unavailable' };
  }
  try {
    // A PDF can carry scripts and fonts built to attack a reader: nothing in one is evaluated.
    const doc = await pdfjs.getDocument({ data: new Uint8Array(await file.arrayBuffer()), isEvalSupported: false }).promise;
    return { ok: true, doc };
  } catch (error) {
    return { ok: false, reason: (error as Error)?.name === 'PasswordException' ? 'locked' : 'unreadable' };
  }
}
