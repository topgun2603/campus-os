'use client';

import * as DialogPrimitive from '@radix-ui/react-dialog';
import { AnimatePresence, motion } from 'framer-motion';
import { X } from 'lucide-react';
import { useState, type ReactNode } from 'react';
import { cn } from '../lib/cn.ts';

/**
 * shadcn/ui Sheet: a Radix Dialog that slides in from the side. The slide is
 * Framer Motion's, not a CSS keyframe, so reduced motion (MotionConfig in the
 * layout) turns it into a plain fade in one place with everything else.
 * Controlled (`open` and `onOpenChange`, the cart drawer) or not (a trigger).
 */
export function Sheet({
  trigger,
  title,
  description,
  side = 'left',
  children,
  footer,
  className,
  closeLabel,
  open: openProp,
  onOpenChange,
}: {
  trigger?: ReactNode;
  title: ReactNode;
  description?: ReactNode;
  side?: 'left' | 'right' | 'bottom';
  children: ReactNode;
  footer?: ReactNode;
  className?: string | undefined;
  closeLabel: string;
  open?: boolean;
  onOpenChange?: (open: boolean) => void;
}) {
  const [inner, setInner] = useState(false);
  const open = openProp ?? inner;
  const setOpen = onOpenChange ?? setInner;
  const from = side === 'left' ? { x: '-100%' } : side === 'right' ? { x: '100%' } : { y: '100%' };
  return (
    <DialogPrimitive.Root open={open} onOpenChange={setOpen}>
      {trigger ? <DialogPrimitive.Trigger asChild>{trigger}</DialogPrimitive.Trigger> : null}
      <AnimatePresence>
        {open ? (
          <DialogPrimitive.Portal forceMount>
            <DialogPrimitive.Overlay asChild forceMount>
              <motion.div
                className="fixed inset-0 z-50 bg-ink/40 backdrop-blur-[3px]"
                initial={{ opacity: 0 }}
                animate={{ opacity: 1 }}
                exit={{ opacity: 0 }}
                transition={{ duration: 0.22 }}
              />
            </DialogPrimitive.Overlay>
            <DialogPrimitive.Content asChild forceMount>
              <motion.div
                data-slot="sheet-content"
                className={cn(
                  'fixed z-50 flex flex-col gap-0 bg-card shadow-lift outline-none',
                  side === 'left' && 'inset-y-0 left-0 h-full w-[90%] max-w-sm rounded-r-sheet',
                  side === 'right' && 'inset-y-0 right-0 h-full w-full max-w-[440px] sm:rounded-l-sheet',
                  side === 'bottom' && 'inset-x-0 bottom-0 max-h-[88dvh] rounded-t-sheet',
                  className,
                )}
                initial={{ ...from, opacity: 0.6 }}
                animate={{ x: 0, y: 0, opacity: 1 }}
                exit={{ ...from, opacity: 0.6 }}
                transition={{ type: 'spring', stiffness: 380, damping: 40 }}
              >
                <div className="flex items-start justify-between gap-4 border-b px-6 pb-4 pt-6">
                  <div className="flex min-w-0 flex-col gap-1">
                    <DialogPrimitive.Title className="text-lg font-semibold tracking-tight">{title}</DialogPrimitive.Title>
                    {description ? (
                      <DialogPrimitive.Description className="text-sm text-muted-foreground">{description}</DialogPrimitive.Description>
                    ) : (
                      <DialogPrimitive.Description className="sr-only">{title}</DialogPrimitive.Description>
                    )}
                  </div>
                  <DialogPrimitive.Close
                    className="-mr-2 -mt-1 inline-flex size-10 flex-none items-center justify-center rounded-button text-muted-foreground hover:bg-muted hover:text-foreground focus-visible:outline-none focus-visible:ring-[3px] focus-visible:ring-ring/40"
                    aria-label={closeLabel}
                  >
                    <X className="size-5" aria-hidden="true" />
                  </DialogPrimitive.Close>
                </div>
                <div className="flex-1 overflow-y-auto px-6 py-5">{children}</div>
                {footer ? <div className="border-t bg-card px-6 py-5">{footer}</div> : null}
              </motion.div>
            </DialogPrimitive.Content>
          </DialogPrimitive.Portal>
        ) : null}
      </AnimatePresence>
    </DialogPrimitive.Root>
  );
}
