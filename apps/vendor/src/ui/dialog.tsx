'use client';

import * as DialogPrimitive from '@radix-ui/react-dialog';
import { AnimatePresence, motion } from 'framer-motion';
import { X } from 'lucide-react';
import type { ReactNode } from 'react';
import { cn } from '../lib/cn.ts';

/**
 * shadcn/ui Dialog: a Radix Dialog in the middle of the screen, controlled by
 * its caller. On a phone it rises from the bottom edge as a sheet, which is
 * where a thumb is. The motion is Framer's, like the Sheet's, so reduced
 * motion is honoured in one place.
 */
export function Dialog({
  open,
  onOpenChange,
  title,
  description,
  children,
  footer,
  closeLabel,
  className,
}: {
  open: boolean;
  onOpenChange: (open: boolean) => void;
  title: ReactNode;
  description?: ReactNode;
  children: ReactNode;
  footer?: ReactNode;
  closeLabel: string;
  className?: string;
}) {
  return (
    <DialogPrimitive.Root open={open} onOpenChange={onOpenChange}>
      <AnimatePresence>
        {open ? (
          <DialogPrimitive.Portal forceMount>
            <DialogPrimitive.Overlay asChild forceMount>
              <motion.div
                className="fixed inset-0 z-50 bg-ink/45 backdrop-blur-[2px]"
                initial={{ opacity: 0 }}
                animate={{ opacity: 1 }}
                exit={{ opacity: 0 }}
                transition={{ duration: 0.2 }}
              />
            </DialogPrimitive.Overlay>
            <div className="pointer-events-none fixed inset-0 z-50 flex items-end justify-center sm:items-center sm:p-6">
              <DialogPrimitive.Content asChild forceMount>
                <motion.div
                  data-slot="dialog-content"
                  className={cn(
                    'pointer-events-auto flex max-h-[92dvh] w-full flex-col overflow-hidden rounded-t-sheet bg-card shadow-card outline-none sm:max-w-lg sm:rounded-card',
                    className,
                  )}
                  initial={{ opacity: 0, y: 28, scale: 0.98 }}
                  animate={{ opacity: 1, y: 0, scale: 1 }}
                  exit={{ opacity: 0, y: 20, scale: 0.98 }}
                  transition={{ type: 'spring', stiffness: 460, damping: 38 }}
                >
                  <div className="flex items-start justify-between gap-4 px-6 pb-2 pt-6 sm:px-7 sm:pt-7">
                    <div className="flex min-w-0 flex-col gap-1.5">
                      <DialogPrimitive.Title className="text-xl font-extrabold tracking-tight">{title}</DialogPrimitive.Title>
                      {description ? (
                        <DialogPrimitive.Description className="text-pretty text-[15px] text-muted-foreground">{description}</DialogPrimitive.Description>
                      ) : (
                        <DialogPrimitive.Description className="sr-only">{title}</DialogPrimitive.Description>
                      )}
                    </div>
                    <DialogPrimitive.Close
                      className="-mr-2 -mt-1 inline-flex size-10 flex-none items-center justify-center rounded-button text-muted-foreground transition-colors hover:bg-accent hover:text-accent-foreground focus-visible:outline-none focus-visible:ring-[3px] focus-visible:ring-ring/40"
                      aria-label={closeLabel}
                    >
                      <X className="size-5" aria-hidden="true" />
                    </DialogPrimitive.Close>
                  </div>
                  <div className="flex-1 overflow-y-auto px-6 py-4 sm:px-7">{children}</div>
                  {footer ? <div className="flex flex-col-reverse gap-2 border-t bg-muted/40 px-6 py-4 sm:flex-row sm:justify-end sm:px-7">{footer}</div> : null}
                </motion.div>
              </DialogPrimitive.Content>
            </div>
          </DialogPrimitive.Portal>
        ) : null}
      </AnimatePresence>
    </DialogPrimitive.Root>
  );
}
