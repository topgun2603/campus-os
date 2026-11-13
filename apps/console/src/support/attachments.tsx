import { useCallback, useEffect, useRef, useState, type ClipboardEvent, type DragEvent } from 'react';
import { ImagePlus, RotateCw, X } from 'lucide-react';
import { Button, Skeleton } from '../ui/index.js';
import { FilePreview, type PreviewTarget } from '../ui/file-preview.js';
import { cn } from '../lib/cn.js';
import { useStrings } from '../i18n/context.js';
import { isOffline } from '../lms/LibraryPanel.js';
import { shrinkPhoto } from '../students/photo.js';
import type { TicketAttachment } from '../platform/support.source.js';

/**
 * Images on a support message (S4-WEB-79; the API is S4-API-84).
 *
 * Two halves. The composer — an Attach button, paste into the message box, drop
 * onto it — gathers up to five pictures, shrinks each the way a photograph is
 * shrunk before upload, and shows them as thumbnails that can be taken off
 * again. The conversation half draws a message's pictures as thumbnails fetched
 * with the token (an `<img>` cannot send one), and a click opens the same
 * preview dialog the staff documents use.
 */

export const MAX_IMAGES = 5;
export const MAX_IMAGE_BYTES = 10 * 1024 * 1024;
export const IMAGE_TYPES = ['image/jpeg', 'image/png', 'image/webp'] as const;

export interface Picked {
  key: string;
  file: File;
  /** An object URL for the thumbnail; revoked when the picture is removed or the composer goes. */
  url: string;
}

/** `online` follows the browser's own events; the first value is what it says now. */
function useOnline(): boolean {
  const [online, setOnline] = useState(!isOffline());
  useEffect(() => {
    const up = () => setOnline(true);
    const down = () => setOnline(false);
    window.addEventListener('online', up);
    window.addEventListener('offline', down);
    return () => {
      window.removeEventListener('online', up);
      window.removeEventListener('offline', down);
    };
  }, []);
  return online;
}

export interface ImageComposer {
  picked: Picked[];
  problems: string[];
  working: boolean;
  online: boolean;
  full: boolean;
  /** The files to send, in the order they were chosen. */
  files: File[];
  add: (incoming: Iterable<File>) => Promise<void>;
  remove: (key: string) => void;
  clear: () => void;
  /** Spread on the box that holds the message field: paste and drop land here. */
  bind: {
    onPaste: (event: ClipboardEvent<HTMLElement>) => void;
    onDragOver: (event: DragEvent<HTMLElement>) => void;
    onDragLeave: () => void;
    onDrop: (event: DragEvent<HTMLElement>) => void;
  };
  dragging: boolean;
}

export function useImageComposer(): ImageComposer {
  const s = useStrings().supportImages;
  const online = useOnline();
  const [picked, setPicked] = useState<Picked[]>([]);
  const [problems, setProblems] = useState<string[]>([]);
  const [working, setWorking] = useState(0);
  const [dragging, setDragging] = useState(false);
  const held = useRef<Picked[]>([]);
  held.current = picked;

  // Whatever is still held when the composer goes has its object URLs let go.
  useEffect(
    () => () => {
      for (const p of held.current) URL.revokeObjectURL(p.url);
    },
    [],
  );

  const add = useCallback(
    async (incoming: Iterable<File>) => {
      const list = [...incoming];
      if (list.length === 0) return;
      if (isOffline()) {
        setProblems([s.offline]);
        return;
      }
      const found: string[] = [];
      const accepted: File[] = [];
      for (const file of list) {
        if (!(IMAGE_TYPES as readonly string[]).includes(file.type)) found.push(s.notImage(file.name || '?'));
        else accepted.push(file);
      }
      setProblems(found);
      if (accepted.length === 0) return;
      setWorking((n) => n + 1);
      try {
        const ready: File[] = [];
        for (const file of accepted) {
          const { file: shrunk } = await shrinkPhoto(file);
          if (shrunk.size > MAX_IMAGE_BYTES) found.push(s.tooBig(file.name || '?'));
          else ready.push(shrunk);
        }
        // Room is read when the pictures are ready, from what is held now.
        const room = Math.max(0, MAX_IMAGES - held.current.length);
        if (ready.length > room) found.push(s.tooMany);
        const made = ready.slice(0, room).map((file) => ({
          key: `${Date.now()}-${Math.random().toString(36).slice(2)}`,
          file,
          url: URL.createObjectURL(file),
        }));
        held.current = [...held.current, ...made];
        setPicked(held.current);
        setProblems([...found]);
      } finally {
        setWorking((n) => n - 1);
      }
    },
    [s],
  );

  const remove = useCallback((key: string) => {
    setPicked((current) => {
      const gone = current.find((p) => p.key === key);
      if (gone) URL.revokeObjectURL(gone.url);
      return current.filter((p) => p.key !== key);
    });
    setProblems([]);
  }, []);

  const clear = useCallback(() => {
    setPicked((current) => {
      for (const p of current) URL.revokeObjectURL(p.url);
      return [];
    });
    setProblems([]);
  }, []);

  const bind: ImageComposer['bind'] = {
    onPaste: (event) => {
      const pasted = [...(event.clipboardData?.files ?? [])].filter((f) => f.type.startsWith('image/'));
      // Text pastes carry no files and go through to the field untouched.
      if (pasted.length === 0) return;
      event.preventDefault();
      void add(pasted);
    },
    onDragOver: (event) => {
      if ([...(event.dataTransfer?.types ?? [])].includes('Files')) {
        event.preventDefault();
        setDragging(true);
      }
    },
    onDragLeave: () => setDragging(false),
    onDrop: (event) => {
      setDragging(false);
      const dropped = [...(event.dataTransfer?.files ?? [])];
      if (dropped.length === 0) return;
      event.preventDefault();
      void add(dropped);
    },
  };

  return {
    picked,
    problems,
    working: working > 0,
    online,
    full: picked.length >= MAX_IMAGES,
    files: picked.map((p) => p.file),
    add,
    remove,
    clear,
    bind,
    dragging,
  };
}

/**
 * The Attach button, the chosen pictures as thumbnails with a × each, and what
 * went wrong with any that were refused. The message field itself stays the
 * caller's; give its wrapper `composer.bind` for paste and drop.
 */
export function ImageComposerView({ composer }: { composer: ImageComposer }) {
  const s = useStrings().supportImages;
  const input = useRef<HTMLInputElement>(null);
  const canAttach = composer.online && !composer.full && !composer.working;
  return (
    <div className="flex flex-col gap-2" data-part="image-composer">
      <input
        ref={input}
        type="file"
        hidden
        multiple
        accept={IMAGE_TYPES.join(',')}
        data-field="images"
        onChange={(event) => {
          const chosen = [...(event.target.files ?? [])];
          event.target.value = '';
          void composer.add(chosen);
        }}
      />
      <span className="flex flex-wrap items-center gap-x-3 gap-y-1">
        <Button type="button" size="sm" variant="secondary" disabled={!canAttach} data-part="attach-image" onClick={() => input.current?.click()}>
          <ImagePlus aria-hidden="true" className="size-4" />
          {s.attach}
        </Button>
        <span className="text-meta text-muted-foreground" data-part="image-hint">
          {composer.online ? s.hint(composer.picked.length, MAX_IMAGES) : s.offline}
        </span>
      </span>
      {composer.working ? (
        <span className="flex gap-2" aria-busy="true" data-part="image-working">
          <Skeleton style={{ width: 64, height: 64 }} />
        </span>
      ) : null}
      {composer.picked.length > 0 ? (
        <ul className="m-0 flex list-none flex-wrap gap-2 p-0" data-part="picked-images">
          {composer.picked.map((p) => (
            <li key={p.key} className="relative" data-part="picked-image" data-name={p.file.name}>
              <img src={p.url} alt={p.file.name} className="size-16 rounded-inner border border-border object-cover" />
              <button
                type="button"
                aria-label={s.remove(p.file.name)}
                data-part="remove-image"
                className="absolute -right-1.5 -top-1.5 flex size-5 cursor-pointer items-center justify-center rounded-full border border-border bg-card text-foreground shadow-sm"
                onClick={() => composer.remove(p.key)}
              >
                <X aria-hidden="true" className="size-3" />
              </button>
            </li>
          ))}
        </ul>
      ) : null}
      {composer.problems.map((problem) => (
        <p key={problem} className="m-0 text-meta text-destructive" role="alert" data-part="image-problem">
          {problem}
        </p>
      ))}
    </div>
  );
}

/** The wrapper around a message field that takes a paste or a drop, with a ring while a file is over it. */
export function dropClass(composer: ImageComposer): string {
  return cn('flex flex-col gap-2 rounded-2xl transition-shadow', composer.dragging ? 'ring-2 ring-primary' : '');
}

// ------------------------------------------------------------ in the thread

/**
 * A message's pictures as thumbnails; a click opens one full size. `load`
 * fetches an attachment's bytes with the token; without it the names are shown
 * and nothing is fetched.
 */
export function MessageImages({
  attachments,
  load,
}: {
  attachments: readonly TicketAttachment[];
  load?: ((attachmentId: string) => Promise<Blob>) | undefined;
}) {
  const s = useStrings().supportImages;
  const [preview, setPreview] = useState<PreviewTarget | null>(null);
  if (attachments.length === 0) return null;
  return (
    <>
      <ul className="m-0 flex list-none flex-wrap gap-2 p-0" aria-label={s.messageImages} data-part="message-images">
        {attachments.map((a) =>
          load ? (
            <Thumb
              key={a.id}
              attachment={a}
              load={load}
              onOpen={() => setPreview({ name: a.fileName, contentType: a.contentType, load: () => load(a.id) })}
            />
          ) : (
            <li key={a.id} className="text-meta text-muted-foreground" data-attachment={a.id}>
              {a.fileName}
            </li>
          ),
        )}
      </ul>
      <FilePreview target={preview} onClose={() => setPreview(null)} />
    </>
  );
}

function Thumb({ attachment, load, onOpen }: { attachment: TicketAttachment; load: (id: string) => Promise<Blob>; onOpen: () => void }) {
  const s = useStrings().supportImages;
  const [state, setState] = useState<{ status: 'loading' } | { status: 'error' } | { status: 'ready'; url: string }>({ status: 'loading' });
  const [attempt, setAttempt] = useState(0);

  useEffect(() => {
    let live = true;
    let made: string | null = null;
    setState({ status: 'loading' });
    load(attachment.id).then(
      (blob) => {
        if (!live) return;
        made = URL.createObjectURL(blob);
        setState({ status: 'ready', url: made });
      },
      () => live && setState({ status: 'error' }),
    );
    return () => {
      live = false;
      if (made) URL.revokeObjectURL(made);
    };
  }, [attachment.id, load, attempt]);

  return (
    <li data-attachment={attachment.id} data-state={state.status}>
      {state.status === 'loading' ? (
        <Skeleton style={{ width: 96, height: 96 }} data-part="thumb-loading" />
      ) : state.status === 'error' ? (
        <span
          className="flex size-24 flex-col items-center justify-center gap-1 rounded-inner border border-dashed border-destructive p-1 text-center text-meta text-destructive"
          role="alert"
          data-part="thumb-error"
        >
          {s.imageFailed}
          <button type="button" className="inline-flex cursor-pointer items-center gap-1 border-0 bg-transparent p-0 font-semibold underline" data-part="thumb-retry" onClick={() => setAttempt((n) => n + 1)}>
            <RotateCw aria-hidden="true" className="size-3" />
            {s.retry}
          </button>
        </span>
      ) : (
        <button type="button" aria-label={s.open(attachment.fileName)} data-part="open-image" className="cursor-pointer border-0 bg-transparent p-0" onClick={onOpen}>
          <img src={state.url} alt={attachment.fileName} className="size-24 rounded-inner border border-border object-cover" />
        </button>
      )}
    </li>
  );
}
