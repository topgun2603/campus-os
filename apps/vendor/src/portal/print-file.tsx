'use client';

import { Download } from 'lucide-react';
import { useState } from 'react';
import { Button } from '../ui/button.tsx';
import { Spinner } from '../ui/motion.tsx';
import type { OrderLine, VendorOrder } from '../vendor/model.ts';

/** Saves the buyer's file on this device, or says why it cannot, in place. */
export function OpenFileButton({ order, line }: { order: VendorOrder; line: OrderLine }) {
  const [busy, setBusy] = useState(false);
  const [problem, setProblem] = useState<string | null>(null);
  const print = line.print;
  if (!print) return null;
  if (!print.fileId) return <span className="text-[13px] text-muted-foreground">File deleted</span>;
  if (order.status === 'cancelled' || order.status === 'refunded') return <span className="text-[13px] text-muted-foreground">Order called off</span>;
  const open = async () => {
    setBusy(true);
    setProblem(null);
    try {
      const r = await fetch(`/api/vendor/orders/${order.id}/print-files/${print.fileId}`, { credentials: 'same-origin', cache: 'no-store' });
      if (!r.ok) {
        setProblem(r.status === 401 ? 'You have been signed out. Sign in again to open this file.' : 'This file is not available. It may have been deleted.');
        return;
      }
      const url = URL.createObjectURL(await r.blob());
      const a = document.createElement('a');
      a.href = url;
      a.download = print.fileName ?? 'print-job';
      document.body.append(a);
      a.click();
      a.remove();
      // Long enough for the browser to take it; the buyer's document stays no longer than it must.
      setTimeout(() => URL.revokeObjectURL(url), 60_000);
    } catch {
      setProblem(navigator.onLine === false ? 'You are offline. The file needs a connection.' : 'The file did not come through. Try again.');
    } finally {
      setBusy(false);
    }
  };
  return (
    <span className="contents" onClick={(e) => e.stopPropagation()}>
      <Button size="xs" variant="outline" onClick={() => void open()} disabled={busy} data-action="open-file">
        {busy ? <Spinner /> : <Download aria-hidden="true" />}
        Open file
      </Button>
      {problem ? (
        <span role="alert" className="basis-full text-[13px] text-destructive">
          {problem}
        </span>
      ) : null}
    </span>
  );
}
