import { useEffect, useState } from 'react';
import { Download } from 'lucide-react';
import { Button, Dialog, DialogContent, DialogHeader, DialogTitle, Skeleton } from './index.js';
import { useStrings } from '../i18n/context.js';

export interface PreviewTarget {
  name: string;
  contentType: string;
  load: () => Promise<Blob>;
}

/**
 * A second dialog over the first: the file fitted to the screen.
 *
 * Fetched with the token and shown from a blob URL, because neither an
 * `<img>` nor an `<iframe>` can carry an Authorization header. The URL is
 * revoked when the preview closes.
 *
 * Moved out of the staff dialog (S4-WEB-79) so a support message's images open
 * in the same preview; the behaviour is unchanged.
 */
export function FilePreview({ target, onClose }: { target: PreviewTarget | null; onClose: () => void }) {
  const s = useStrings().hr.sd;
  const [state, setState] = useState<{ status: 'loading' } | { status: 'error' } | { status: 'ready'; url: string; image: boolean }>({
    status: 'loading',
  });

  useEffect(() => {
    if (!target) return;
    let live = true;
    let made: string | null = null;
    setState({ status: 'loading' });
    target.load().then(
      (blob) => {
        if (!live) return;
        made = URL.createObjectURL(blob);
        const type = blob.type || target.contentType;
        setState({ status: 'ready', url: made, image: type.startsWith('image/') });
      },
      () => live && setState({ status: 'error' }),
    );
    return () => {
      live = false;
      if (made) URL.revokeObjectURL(made);
    };
  }, [target]);

  return (
    <Dialog open={target !== null} onOpenChange={(next) => (next ? undefined : onClose())}>
      <DialogContent
        className="z-[60] flex h-[min(92vh,900px)] w-[calc(100vw-2rem)] max-w-[min(1100px,96vw)] flex-col gap-0 overflow-hidden p-0"
        data-dialog="staff-preview"
        aria-describedby={undefined}
      >
        <DialogHeader className="border-b border-border px-6 pb-3 pt-4">
          <DialogTitle className="truncate text-[18px] font-extrabold">{target?.name ?? ''}</DialogTitle>
        </DialogHeader>
        <div className="flex min-h-0 flex-1 items-center justify-center overflow-auto bg-muted/40 p-4" aria-busy={state.status === 'loading'}>
          {state.status === 'loading' ? (
            <Skeleton className="h-full w-full" data-part="preview-loading" />
          ) : state.status === 'error' ? (
            <p className="m-0 text-body text-destructive" role="alert" data-part="preview-error">
              {s.previewFailed}
            </p>
          ) : state.image ? (
            <img src={state.url} alt={target?.name ?? ''} className="max-h-full max-w-full object-contain" data-part="preview-image" />
          ) : (
            <iframe title={target?.name ?? ''} src={state.url} className="h-full w-full rounded-inner border border-border bg-card" data-part="preview-pdf" />
          )}
        </div>
        <footer className="flex items-center justify-end gap-2 border-t border-border bg-card px-6 py-3">
          {state.status === 'ready' ? (
            <Button asChild variant="secondary">
              <a href={state.url} download={target?.name ?? 'file'} data-part="preview-download">
                <Download className="size-4" aria-hidden="true" />
                {s.download}
              </a>
            </Button>
          ) : null}
          <Button type="button" data-part="preview-close" onClick={onClose}>
            {s.close}
          </Button>
        </footer>
      </DialogContent>
    </Dialog>
  );
}
