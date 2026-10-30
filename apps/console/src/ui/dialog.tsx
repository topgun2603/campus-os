import * as DialogPrimitive from '@radix-ui/react-dialog';
import { X } from 'lucide-react';
import { forwardRef } from 'react';
import { cn } from '../lib/cn.js';
import { HostsLayers, escapeIsNested } from './layer-host.js';

/**
 * Modal panels, on Radix.
 *
 * The hand-rolled version this replaces got the visible parts right and none of
 * the invisible ones: no focus trap, no return of focus on close, no
 * aria-describedby, and a scrim that closed on any click including the one that
 * ended a drag inside the form. Radix does all four, which is the actual reason
 * shadcn builds on it rather than on divs.
 */
export const Dialog = DialogPrimitive.Root;
export const DialogTrigger = DialogPrimitive.Trigger;
export const DialogClose = DialogPrimitive.Close;

export const DialogOverlay = forwardRef<
  React.ElementRef<typeof DialogPrimitive.Overlay>,
  React.ComponentPropsWithoutRef<typeof DialogPrimitive.Overlay>
>(({ className, ...props }, ref) => (
  <DialogPrimitive.Overlay
    ref={ref}
    className={cn(
      'fixed inset-0 z-50 bg-[rgb(15_18_24/46%)]',
      'data-[state=open]:animate-in data-[state=closed]:animate-out',
      'data-[state=open]:fade-in-0 data-[state=closed]:fade-out-0',
      className,
    )}
    {...props}
  />
));
DialogOverlay.displayName = 'DialogOverlay';

export const DialogContent = forwardRef<
  React.ElementRef<typeof DialogPrimitive.Content>,
  React.ComponentPropsWithoutRef<typeof DialogPrimitive.Content> & { hideClose?: boolean }
>(({ className, children, hideClose = false, ...props }, ref) => (
  <DialogPrimitive.Portal>
    <DialogOverlay />
    <DialogPrimitive.Content
      ref={ref}
      className={cn(
        'fixed left-1/2 top-1/2 z-50 w-full max-w-lg -translate-x-1/2 -translate-y-1/2',
        // A long form on a short laptop scrolls inside itself rather than
        // taking the page with it.
        'max-h-[88vh] overflow-y-auto',
        'rounded-section border border-border bg-card p-6 shadow-modal',
        'focus:outline-none',
        className,
      )}
      {...props}
      onEscapeKeyDown={(event) => {
        if (escapeIsNested(event)) event.preventDefault();
        else props.onEscapeKeyDown?.(event);
      }}
    >
      <HostsLayers>{children}</HostsLayers>
      {hideClose ? null : (
        <DialogPrimitive.Close
          className={cn(
            'absolute right-4 top-4 rounded-full p-1 text-muted-foreground',
            'transition-colors hover:bg-muted hover:text-foreground',
            'focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring',
          )}
        >
          <X className="size-4" />
          <span className="sr-only">Close</span>
        </DialogPrimitive.Close>
      )}
    </DialogPrimitive.Content>
  </DialogPrimitive.Portal>
));
DialogContent.displayName = 'DialogContent';

export function DialogHeader({
  className,
  ...props
}: React.HTMLAttributes<HTMLDivElement>): React.ReactElement {
  return <div className={cn('flex flex-col gap-1 pb-4 pr-8', className)} {...props} />;
}

export const DialogTitle = forwardRef<
  React.ElementRef<typeof DialogPrimitive.Title>,
  React.ComponentPropsWithoutRef<typeof DialogPrimitive.Title>
>(({ className, ...props }, ref) => (
  <DialogPrimitive.Title
    ref={ref}
    /*
     * Card-title scale, not page-title.
     *
     * `type.pageTitle` is one per screen, at the top, naming where you are.
     * A dialog is a card that arrived on top of one, and setting its heading
     * at the page scale makes the modal shout over the screen that opened it.
     * The card step sits above the fields and below the page, which is the
     * rank a dialog actually holds.
     */
    className={cn('text-card-title font-bold tracking-card-title m-0', className)}
    {...props}
  />
));
DialogTitle.displayName = 'DialogTitle';

export const DialogDescription = forwardRef<
  React.ElementRef<typeof DialogPrimitive.Description>,
  React.ComponentPropsWithoutRef<typeof DialogPrimitive.Description>
>(({ className, ...props }, ref) => (
  <DialogPrimitive.Description
    ref={ref}
    className={cn('text-body text-muted-foreground m-0', className)}
    {...props}
  />
));
DialogDescription.displayName = 'DialogDescription';

export function DialogFooter({
  className,
  ...props
}: React.HTMLAttributes<HTMLDivElement>): React.ReactElement {
  return (
    <div
      className={cn('flex items-center justify-end gap-2 pt-4 border-t border-border', className)}
      {...props}
    />
  );
}
