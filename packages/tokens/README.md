# @campus-os/tokens

The design system, written down once.

Every colour, type style, radius and spacing value in the product comes from
`src/tokens.json`. The React console consumes the generated CSS custom
properties; the Flutter apps consume `CosTokens`, a `ThemeExtension` generated
from the same file into `packages/mobile_core/lib/theme/cos_tokens.dart`
(`pnpm --filter @campus-os/tokens build:dart`, committed, checked in CI). Choosing Flutter for mobile means the design system is implemented
twice — this package is what stops it being *decided* twice.

## Use it

```css
/* once, at the app root */
@import "@campus-os/tokens/tokens.css";

.card {
  background: var(--cos-color-surface-card);
  border: 1px solid var(--cos-color-border-hairline);
  border-radius: var(--cos-radius-card);
  padding: var(--cos-space-loose);
}
```

Type styles travel as a set of four values, so use the utility class rather than
assembling them by hand:

```html
<div class="cos-type-metric">₹3.56 Cr</div>
```

In TypeScript, only where CSS cannot reach — a canvas drawing, an SVG chart
series, a value handed to a charting library:

```ts
import { tokens, cssVar } from '@campus-os/tokens';

const series = tokens.color.accent.indigo;      // '#4F46E5'
const border = cssVar('color', 'border', 'hairline');  // 'var(--cos-color-border-hairline)'
```

## Change it

Edit `src/tokens.json`, rebuild, and run `build:dart` so the Flutter copy
follows. Nothing else. A colour written directly into
a component is a bug, because Flutter will never see it.

Keys beginning with `$` are documentation — they explain intent to the next
reader and are skipped by every generator.

## What the tests enforce

These are design rules, not plumbing checks. They fail on purpose when someone
widens the system without arguing for it:

| Test | Rule it defends |
| --- | --- |
| the palette has not silently grown | Two surfaces, four module tints, four semantic colours. The design system says "Nothing else." |
| radius never exceeds 22px | Nothing above 22px except phone frames |
| every colour is uppercase hex or spaced rgba | One notation, so diffs stay readable |
| every type style carries all four values | A type style is size, weight, leading and tracking together |
| documentation keys never reach the CSS | `$` keys are for humans |
| the phone's type scale descends, and reads at arm's length | `mobile.type`: body never under 15px, leading never under 1.3 where Hindi wraps |
| a phone target is a thumb, not a mouse | `mobile.layout.touchTarget` is at least 48 |
| the phone adds no colour | The apps are built from the palette, not beside it |
| Hindi has a face of its own in both stacks | Noto Sans Devanagari is second in `font.sans` and `font.mono` |

`mobile` is the phone's register (S3-MOB-15): a larger type scale, layout,
corners and durations. `build-dart.mjs` emits it as `CosMobileType`,
`CosMobileLayout`, `CosMobileRadius` and `CosMobileMotion`, and emits the eight
school accents as `CosAccents` with `CosTokens.withAccent` - the same five
overrides `[data-accent]` makes, from one table (`scripts/accent-fields.mjs`).

Adding a fifth module tint should fail CI. If the product genuinely needs one,
change the test in the same PR and say why in the description — that is the
argument the guard exists to force.
