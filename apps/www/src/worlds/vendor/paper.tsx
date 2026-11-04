import type { ReactNode } from 'react';
import { cn } from '../../lib/cn.ts';

/**
 * The stationery of this page: till receipts, rubber stamps and the engraved
 * lines of a banknote. No hooks, so a server or a client component can use them.
 */

/** Line up, with the hanging indent of a printed invoice: a label and a figure. */
export function Line({ label, value, strong, className }: { label: ReactNode; value: ReactNode; strong?: boolean; className?: string }) {
  return (
    <div className={cn('flex items-baseline justify-between gap-4 font-mono text-[12.5px] leading-[1.75]', strong && 'text-[14px] font-bold', className)}>
      <span className="min-w-0">{label}</span>
      <span className="tabular flex-none">{value}</span>
    </div>
  );
}

export function Rule({ className }: { className?: string }) {
  return <div aria-hidden="true" className={cn('my-2 border-t border-dashed border-ink/35', className)} />;
}

export function Sheet({ children, className, inner }: { children: ReactNode; className?: string; inner?: string }) {
  return (
    <div className={cn('drop-shadow-[0_24px_30px_rgb(10_2_40/0.45)]', className)}>
      <div className={cn('vendor-paper vendor-perf px-5 py-6', inner)}>{children}</div>
    </div>
  );
}

const TONE = {
  violet: 'var(--primary)',
  mint: 'var(--highlight-ink)',
  glow: 'var(--cta)',
  ember: 'var(--cover1-from)',
  white: 'white',
} as const;

/** A rubber stamp. Double-ruled, slightly crooked and unevenly inked. */
export function Stamp({
  children,
  sub,
  tone = 'violet',
  rotate = -8,
  className,
  round = false,
}: {
  children: ReactNode;
  sub?: ReactNode;
  tone?: keyof typeof TONE;
  rotate?: number;
  className?: string;
  round?: boolean;
}) {
  const color = TONE[tone];
  return (
    <span
      className={cn(
        'vendor-ink inline-flex flex-col items-center justify-center border-[3px] px-3 py-1.5 text-center font-display font-extrabold uppercase leading-none tracking-[0.04em] outline-[1.5px] outline-offset-[2px] [outline-style:solid]',
        round ? 'aspect-square rounded-full px-4' : 'rounded-[6px]',
        className,
      )}
      style={{ color, borderColor: color, outlineColor: color, rotate: `${rotate}deg` }}
    >
      <span>{children}</span>
      {sub ? <span className="mt-1 font-mono text-[0.42em] font-bold tracking-[0.08em]">{sub}</span> : null}
    </span>
  );
}

/** Engraved banknote rosettes: pure maths, one path in the page, reused wherever it is wanted. */
function rosette(cx: number, cy: number, radius: number, petals: number, depth: number, turn: number): string {
  const steps = 108;
  const at = (i: number) => {
    const a = (i / steps) * Math.PI * 2;
    const r = radius * (1 + depth * Math.cos(petals * a + turn));
    return [cx + r * Math.cos(a), cy + r * Math.sin(a)] as const;
  };
  const mid = (i: number) => {
    const [x0, y0] = at(i);
    const [x1, y1] = at(i + 1);
    return `${((x0 + x1) / 2).toFixed(1)} ${((y0 + y1) / 2).toFixed(1)}`;
  };
  let d = `M${mid(0)}`;
  for (let i = 1; i <= steps; i++) {
    const [x, y] = at(i);
    d += `Q${x.toFixed(1)} ${y.toFixed(1)} ${mid(i)}`;
  }
  return `${d}Z`;
}

const ROSETTE = Array.from({ length: 12 }, (_, i) => rosette(300, 300, 150 + i * 11, 12, 0.1, (i * Math.PI) / 7)).join('');

/** Once per page, and every Guilloche draws it. */
export function GuillocheDefs() {
  return (
    <svg aria-hidden="true" className="absolute size-0" focusable="false">
      <defs>
        <path id="vendor-rosette" d={ROSETTE} />
      </defs>
    </svg>
  );
}

export function Guilloche({ className, style }: { className?: string; style?: React.CSSProperties }) {
  return (
    <svg aria-hidden="true" viewBox="0 0 600 600" className={cn('pointer-events-none', className)} style={style} fill="none">
      <use href="#vendor-rosette" stroke="currentColor" strokeWidth="0.8" />
    </svg>
  );
}

/** A rupee coin, milled round the edge. */
export function Coin({ size = 56, tone = 'mint', className }: { size?: number; tone?: 'mint' | 'pale'; className?: string }) {
  const fill = tone === 'mint' ? 'var(--cta)' : 'var(--mint)';
  const ink = tone === 'mint' ? 'var(--cta-foreground)' : 'var(--mint-ink)';
  return (
    <svg aria-hidden="true" viewBox="0 0 64 64" width={size} height={size} className={className}>
      <circle cx="32" cy="32" r="31" fill={ink} />
      <circle cx="32" cy="32" r="29.5" fill={fill} />
      <circle cx="32" cy="32" r="28" fill="none" stroke={ink} strokeWidth="2.4" strokeDasharray="1.6 2.4" opacity="0.55" />
      <circle cx="32" cy="32" r="23" fill="none" stroke={ink} strokeWidth="1" opacity="0.55" />
      <text x="32" y="44" textAnchor="middle" fontSize="34" fontWeight="800" fill={ink} style={{ fontFamily: 'var(--font-sans)' }}>
        ₹
      </text>
    </svg>
  );
}

/** The sample order every scene on this page is about. */
export const ORDER = {
  no: 'SO-20417',
  school: 'A sample school, Madurai',
  lines: [
    { name: 'Winter blazer, size 32', hsn: '6203', qty: 1, amount: '1,290.00' },
    { name: 'House T-shirt, red', hsn: '6109', qty: 2, amount: '640.00' },
    { name: 'School tie', hsn: '6215', qty: 1, amount: '150.00' },
  ],
  taxable: '2,080.00',
  cgst: '52.00',
  sgst: '52.00',
  total: '2,184.00',
  gstin: '33AAAAA0000A1Z5',
} as const;
