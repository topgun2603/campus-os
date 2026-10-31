/**
 * The rangoli behind sign-in (S4-WEB-30).
 *
 * The owner chose it from twelve mockups as "Diwali night": a rangoli glowing
 * on the ink, ringed with lamps. Two things about the first cut were rejected
 * and are held here on purpose. Both rings carry sixteen petals, each inner one
 * sitting in the gap between two outer ones - the first cut had sixteen over
 * twelve, and the rings fell out of step and read as a heap. And the inner ring
 * stops short of the outer, so no petal lies across another.
 *
 * Every colour is a token. The petals are the tints' on-rail colours, which
 * are the ones drawn to be read on the ink, so the rangoli sits on whatever ink
 * a school's palette chose without a second set of values.
 *
 * Decoration only: hidden from assistive technology, and nothing in it is
 * something a person needs to read.
 */
const HUES = [
  "var(--ais-tint-rose-on-rail)",
  "var(--ais-tint-amber-on-rail)",
  "var(--ais-tint-teal-on-rail)",
  "var(--ais-tint-purple-on-rail)",
];

const OUTER = Array.from({ length: 16 }, (_, i) => ({
  angle: i * 22.5,
  hue: HUES[i % 4],
}));
const INNER = Array.from({ length: 16 }, (_, i) => ({
  angle: i * 22.5 + 11.25,
  hue: HUES[(i + 2) % 4],
}));
const LAMPS = Array.from({ length: 8 }, (_, i) => i * 45 + 22.5);

export function Rangoli({ className }: { className?: string }) {
  return (
    <svg
      className={className}
      viewBox="0 0 900 900"
      aria-hidden="true"
      focusable="false"
    >
      <defs>
        <filter
          id="signin-rangoli-glow"
          x="-50%"
          y="-50%"
          width="200%"
          height="200%"
        >
          <feGaussianBlur stdDeviation="10" result="blur" />
          <feMerge>
            <feMergeNode in="blur" />
            <feMergeNode in="SourceGraphic" />
          </feMerge>
        </filter>
        <radialGradient id="signin-rangoli-flame" cx="50%" cy="60%" r="50%">
          <stop
            offset="0%"
            style={{ stopColor: "var(--ais-color-text-on-ink)" }}
          />
          <stop
            offset="60%"
            style={{ stopColor: "var(--ais-tint-amber-on-rail)" }}
          />
          <stop
            offset="100%"
            style={{ stopColor: "var(--ais-tint-amber-solid)", stopOpacity: 0 }}
          />
        </radialGradient>
      </defs>

      <g transform="translate(450 450)" filter="url(#signin-rangoli-glow)">
        {OUTER.map((p) => (
          <ellipse
            key={`o${p.angle}`}
            cx="0"
            cy="-322"
            rx="40"
            ry="88"
            transform={`rotate(${p.angle})`}
            style={{ fill: p.hue, opacity: 0.9 }}
          />
        ))}
        {INNER.map((p) => (
          <ellipse
            key={`i${p.angle}`}
            cx="0"
            cy="-186"
            rx="24"
            ry="50"
            transform={`rotate(${p.angle})`}
            style={{ fill: p.hue }}
          />
        ))}
        <circle r="110" style={{ fill: "var(--ais-tint-rose-on-rail)" }} />
        <circle
          r="110"
          strokeWidth="5"
          strokeDasharray="3 12"
          style={{ fill: "none", stroke: "var(--ais-color-text-on-ink)" }}
        />
        <circle r="56" style={{ fill: "var(--ais-tint-amber-on-rail)" }} />
      </g>

      {/* The lamps: a diya's bowl and its flame, in the gaps between the
          outer petals so none sits on one. */}
      <g transform="translate(450 450)">
        {LAMPS.map((angle) => (
          <g key={angle} transform={`rotate(${angle}) translate(0 -450)`}>
            <circle r="26" fill="url(#signin-rangoli-flame)" />
            <path
              d="M-14 4 Q 0 18, 14 4 Z"
              style={{ fill: "var(--ais-tint-amber-ink)" }}
            />
            <path
              d="M0 -14 Q 6 -4, 0 2 Q -6 -4, 0 -14 Z"
              style={{ fill: "var(--ais-color-text-on-ink)" }}
            />
          </g>
        ))}
      </g>
    </svg>
  );
}

/**
 * Welcome, in the order the owner set: English, Tamil, Hindi.
 *
 * A greeting rather than a locale. The console ships English and Hindi; Tamil
 * is said here because the schools it is for say it, and promising a Tamil
 * console through a language switch would be a promise the strings do not
 * keep. Each line is marked with its language so a screen reader says it in
 * the right voice.
 */
export const GREETING = [
  { lang: "en", text: "Welcome" },
  { lang: "ta", text: "வணக்கம்" },
  { lang: "hi", text: "स्वागत है" },
] as const;
