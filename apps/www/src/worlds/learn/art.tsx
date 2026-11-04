/**
 * The Learn world's drawing kit: a mango tree in the flat colours of a printed
 * poster. Everything is deterministic (a seeded generator and rounded numbers)
 * so the server and the browser draw exactly the same leaves.
 */

export function seeded(seed: number): () => number {
  let s = seed;
  return () => {
    s = (s * 9301 + 49297) % 233280;
    return s / 233280;
  };
}

const round = (n: number) => Math.round(n * 10) / 10;

/** A mango leaf: long, narrow and pointed. Drawn from its stalk at the origin. */
export const LEAF = 'M0 0C7-9 22-13 38-8 46-5 53-2 60 0 53 3 46 6 38 8 22 13 7 9 0 0Z';

const FILLS = [
  'var(--ink)',
  'var(--primary)',
  'var(--hero-to)',
  'color-mix(in oklab, color-mix(in oklab, var(--hero-to) 72%, white) 78%, var(--cta))',
  'color-mix(in oklab, color-mix(in oklab, var(--hero-to) 60%, white) 52%, var(--cta))',
];

export type Leafy = { x: number; y: number; r: number; s: number; f: number };

/**
 * A cloud of leaves in an ellipse. `shades` picks from dark (0) to sunlit (4);
 * the top right of the cloud catches the sun.
 */
export function leafCloud(
  cx: number,
  cy: number,
  rx: number,
  ry: number,
  n: number,
  seed: number,
  shades: readonly number[] = [1, 2, 2, 3, 4],
  size = 1,
): Leafy[] {
  const rand = seeded(seed);
  const out: Leafy[] = [];
  for (let i = 0; i < n; i++) {
    const a = rand() * Math.PI * 2;
    const d = Math.pow(rand(), 0.6);
    const lit = Math.min(0.999, Math.max(0, rand() * 0.75 + (Math.cos(a) * d + -Math.sin(a) * d) * 0.17));
    out.push({
      x: round(cx + Math.cos(a) * d * rx),
      y: round(cy + Math.sin(a) * d * ry),
      r: round(rand() * 360),
      s: round((0.72 + rand() * 0.56) * size * 100) / 100,
      f: shades[Math.floor(lit * shades.length)]!,
    });
  }
  return out;
}

export function Leaves({ items }: { items: readonly Leafy[] }) {
  return (
    <>
      {items.map((l, i) => (
        <path key={i} d={LEAF} fill={FILLS[l.f]} transform={`translate(${l.x} ${l.y}) rotate(${l.r}) scale(${l.s})`} />
      ))}
    </>
  );
}

/** A ripe mango on its stalk, hung from (x, y). */
export function Mango({ x, y, s = 1, stem = 26 }: { x: number; y: number; s?: number; stem?: number }) {
  return (
    <g transform={`translate(${x} ${y}) scale(${s})`}>
      <path d={`M0 0Q3 ${stem / 2} 0 ${stem}`} fill="none" stroke="var(--ink)" strokeWidth={3} strokeLinecap="round" />
      <g transform={`translate(0 ${stem})`}>
        <path
          d="M0 0C15-3 29 12 28 33 27 53 12 66-3 62-19 58-27 39-20 21-16 9-9 1 0 0Z"
          fill="var(--cta)"
          stroke="var(--ink)"
          strokeWidth={2.5}
          strokeLinejoin="round"
        />
        <path d="M17 12C25 22 25 38 19 48 13 57 5 60-3 59 8 53 18 34 17 12Z" fill="color-mix(in oklab, var(--cta) 62%, var(--cover4-to))" />
        <path d="M-11 18C-15 26-15 34-13 40" fill="none" stroke="white" strokeOpacity={0.75} strokeWidth={4} strokeLinecap="round" />
      </g>
    </g>
  );
}

export function Cloud({ x, y, s = 1, opacity = 0.9 }: { x: number; y: number; s?: number; opacity?: number }) {
  return (
    <path
      transform={`translate(${x} ${y}) scale(${s})`}
      d="M-140 30C-170 30-180-6-150-14-150-46-104-58-82-34-70-74-6-82 14-40 36-62 84-54 88-18 124-24 150 6 130 30Z"
      fill="white"
      opacity={opacity}
    />
  );
}

/** A patang on its long string. */
export function Kite({ x, y, s = 1 }: { x: number; y: number; s?: number }) {
  return (
    <g transform={`translate(${x} ${y}) scale(${s}) rotate(14)`}>
      <path d="M0-60 46 0 0 74-46 0Z" fill="var(--cover5-from)" />
      <path d="M0-60 46 0H-46Z" fill="var(--cover4-from)" />
      <path d="M0-60V74M-46 0H46" stroke="var(--ink)" strokeWidth={1.5} />
      <path d="M0 74-16 92H16Z" fill="var(--cta)" stroke="var(--ink)" strokeWidth={1.5} />
      <path d="M0 8C-60 110-30 240-170 420" fill="none" stroke="var(--ink)" strokeOpacity={0.55} strokeWidth={1.5} />
    </g>
  );
}

/** Birds, a stroke each. */
export function Birds({ x, y, s = 1 }: { x: number; y: number; s?: number }) {
  return (
    <g transform={`translate(${x} ${y}) scale(${s})`} fill="none" stroke="var(--ink)" strokeWidth={3} strokeLinecap="round">
      <path d="M0 0Q12-14 22 0 32-14 46 0" />
      <path d="M62-26Q72-38 80-26 90-38 100-26" />
      <path d="M44-52Q51-60 58-52 65-60 72-52" />
    </g>
  );
}

/** A school slate leaning on the tree, with the first question on it. */
export function Slate({ x, y, s = 1 }: { x: number; y: number; s?: number }) {
  return (
    <g transform={`translate(${x} ${y}) scale(${s}) rotate(-7)`}>
      <rect x={-92} y={-64} width={184} height={128} rx={10} fill="var(--cover1-to)" stroke="var(--ink)" strokeWidth={3} />
      <rect x={-78} y={-50} width={156} height={100} rx={5} fill="var(--ink)" />
      <text x={0} y={16} textAnchor="middle" fill="white" className="font-serif" fontStyle="italic" fontSize={58}>
        why?
      </text>
    </g>
  );
}
