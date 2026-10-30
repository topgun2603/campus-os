import type { ReactNode } from 'react';
import { motion } from 'framer-motion';
import { cn } from '../lib/cn.js';
import { Button } from './button.js';
import { Card } from './card.js';
import { tintEdge, tintSolid, tintWash } from './tint.js';
import type { Tint } from './tint.js';

/**
 * An empty screen that looks like a beginning rather than a fault (S4-WEB-20).
 *
 * The owner's complaint was a tiny card in a narrow column beside a blank one -
 * on the first morning, the one moment a school is deciding whether this
 * product works. So this fills the content width, draws a picture of the thing
 * that is missing, says one line, and offers ONE button: the action that makes
 * the screen not empty. Never "Refresh": refreshing an empty list gives back
 * the same empty list, and a button that cannot help is worse than none.
 *
 * Card and Button underneath, the tint as cva variants, so the picture follows
 * the colour theme and the dark switch like everything else. Its motion is
 * transforms only, which MotionConfig stills for a reduced-motion reader.
 *
 * components/ScreenState's EmptyState is still the one Screen draws inside a
 * panel; this is for a whole screen with nothing in it.
 */
export function EmptyState({
  icon,
  title,
  line,
  action,
  tint = 'blue',
  className,
  ...rest
}: {
  /** The glyph in the middle of the picture: what this screen holds when it is not empty. */
  icon: ReactNode;
  /** The school's words: "No courses to author yet". */
  title: string;
  /** One short line. */
  line: string;
  /** The one thing to do. Absent only where this person may do nothing about it. */
  action?: { label: string; onClick: () => void; icon?: ReactNode } | null | undefined;
  tint?: Tint;
  className?: string;
} & Omit<React.HTMLAttributes<HTMLDivElement>, 'title'>) {
  return (
    <Card
      data-state="empty"
      pad="lg"
      className={cn('flex w-full flex-col items-center justify-center gap-[var(--ais-space-base)] py-14 text-center', className)}
      {...rest}
    >
      <div className="relative mb-6 mt-4 h-[150px] w-[240px]" aria-hidden="true">
        <span className={cn('absolute left-[45px] top-0 size-[150px] rounded-full', tintWash({ tint }))} />
        <span className={cn('absolute left-[25px] top-[-20px] size-[190px] rounded-full border border-dashed', tintEdge({ tint }))} />
        {/* Two sheets behind the tile: the records that will be here. */}
        {[
          { left: 'left-[22px] top-[38px]', r: -12, d: 0.05 },
          { left: 'left-[142px] top-[30px]', r: 10, d: 0.1 },
        ].map((sheet) => (
          <motion.span
            key={sheet.left}
            className={cn(
              'absolute flex h-[86px] w-[76px] flex-col gap-2 rounded-inner border border-border bg-card p-2.5 shadow-raised',
              sheet.left,
            )}
            initial={{ rotate: 0, scale: 0.9 }}
            animate={{ rotate: sheet.r, scale: 1 }}
            transition={{ duration: 0.45, delay: sheet.d, ease: [0.22, 1, 0.36, 1] }}
          >
            <span className={cn('h-2 w-3/4 rounded-full', tintWash({ tint }))} />
            <span className="h-1.5 w-full rounded-full bg-muted" />
            <span className="h-1.5 w-5/6 rounded-full bg-muted" />
            <span className="h-1.5 w-2/3 rounded-full bg-muted" />
          </motion.span>
        ))}
        {/* The tile, centred by Framer's own x/y so the spring's scale composes with it. */}
        <motion.span
          className={cn(
            'absolute left-1/2 top-1/2 flex size-16 items-center justify-center rounded-[18px] shadow-raised [&_svg]:size-8',
            tintSolid({ tint }),
          )}
          style={{ x: '-50%', y: '-38%' }}
          initial={{ scale: 0.6 }}
          animate={{ scale: 1 }}
          transition={{ type: 'spring', stiffness: 420, damping: 22, delay: 0.12 }}
        >
          {icon}
        </motion.span>
      </div>

      <h2 className="m-0 max-w-[40ch] text-page-title font-extrabold [text-wrap:balance]">{title}</h2>
      <p className="m-0 max-w-[52ch] text-body text-muted-foreground [text-wrap:pretty]">{line}</p>
      {action ? (
        <Button size="lg" className="mt-2" onClick={action.onClick} data-part="empty-action">
          {action.icon ? <span aria-hidden="true" className="flex">{action.icon}</span> : null}
          {action.label}
        </Button>
      ) : null}
    </Card>
  );
}
