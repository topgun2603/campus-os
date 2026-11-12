import { Dialog, DialogContent, DialogDescription, DialogHeader, DialogTitle } from './dialog.js';

/**
 * A form that a button opens, opened over the page and never under it (S4-WEB-62).
 *
 * One frame for every school-console form: header with the title and what the
 * form does, a scrolling body, and an optional footer with the refusal on the
 * left and the actions on the right. Same layout as the package dialogs on the
 * platform side. The children render only while `open`, so a form starts fresh
 * each time it is opened.
 */
export function FormDialog({
  open,
  onClose,
  name,
  title,
  description,
  width = 640,
  footer,
  children,
}: {
  open: boolean;
  onClose: () => void;
  /** The `data-dialog` value tests and the stylesheet find the panel by. */
  name: string;
  title: React.ReactNode;
  description?: React.ReactNode;
  width?: number;
  footer?: React.ReactNode;
  children: React.ReactNode;
}): React.ReactElement {
  return (
    <Dialog open={open} onOpenChange={(o) => (o ? undefined : onClose())}>
      <DialogContent
        className="flex max-h-[min(90vh,820px)] w-[calc(100vw-2rem)] flex-col gap-0 overflow-hidden p-0"
        style={{ maxWidth: width }}
        data-dialog={name}
      >
        <DialogHeader className="border-b border-border px-6 pb-4 pt-5">
          <DialogTitle className="text-[20px] font-extrabold tracking-tight">{title}</DialogTitle>
          <DialogDescription>{description ?? ''}</DialogDescription>
        </DialogHeader>
        <div className="flex min-h-0 flex-1 flex-col gap-5 overflow-y-auto p-6">{open ? children : null}</div>
        {footer ? (
          <footer className="flex flex-wrap items-center justify-between gap-3 border-t border-border bg-card px-6 py-4">
            {footer}
          </footer>
        ) : null}
      </DialogContent>
    </Dialog>
  );
}
