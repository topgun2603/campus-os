# The apps' design language

How the parent, student and teacher apps look, move and speak, and the kit
every screen is built from (`lib/src/ui/`, S3-MOB-15). Read this before
building a mobile screen. If the kit lacks something your feature needs, add
it to the kit - with a gallery entry and a golden - rather than building it
inside the feature.

```dart
import '../ui/kit.dart';
```

Open the gallery to see every piece in every state:

```bash
flutter run --flavor parent -d <device> --dart-define-from-file=env/dev.json --dart-define=COS_GALLERY=true
```

or, in any debug build, account menu → *Design kit*. Its pinned switches flip
flavour, light/dark, English/Hindi, text size (1×, 1.3×, 2×) and reduced
motion while you look at a section. The route does not exist in a release
build.

## Principles

1. **Glanceable first, detail on tap.** A home leads with two to four insight
   cards in plain language. A parent opens the app for seconds.
2. **Insight over data.** A number always comes with what it is compared to -
   last week, the class average, the target. A sentence plus a small picture,
   never a bare table.
3. **Playful, not childish.** Rounded shapes, friendly illustrations, motion
   that marks a change of state. Celebrations are for students; parents and
   teachers get calm.
4. **One product.** The three apps share every component. Only the accent and
   the tabs differ.
5. **Trust is visible.** Who can read a chat, why a button is disabled, which
   item brings a missing screen - said kindly, on the screen.
6. **Offline is normal.** Every screen has its offline state; anything queued
   says so.
7. **Accessible by construction.** 48dp targets, TalkBack labels, 200% text
   without overflow, AA contrast, reduced motion honoured. Tests enforce all
   five (`test/ui/`).
8. **Hindi parity.** Every string in both `.arb` files; every layout holds
   Devanagari, which is taller and longer.

## Where values come from

`packages/tokens/src/tokens.json` is the only place a design value is written
down. `node packages/tokens/scripts/build-dart.mjs` generates
`lib/src/theme/cos_tokens.dart`; CI fails if it is stale.

| You need | Use |
| --- | --- |
| A colour | `context.tokens.*` (the `CosTokens` ThemeExtension, accent already applied) |
| A tone's colours (good / attention / alert / info / neutral / accent) | `CosTone.x.bg(t)`, `.ink(t)`, `.mark(t)` |
| A colour that means nothing (an avatar, a subject) | `CosHue` - the four module tints, `CosHueColors.of(name)` is stable per name |
| Type | `CosMobileType.*` through `context.style(style, colour)` |
| Spacing | `CosSpace.tight/base/loose/section` (8/12/20/32) |
| Phone layout | `CosMobileLayout.gutter` 20, `cardPadding` 16, `touchTarget` 48, `contentMax` 600 |
| Corners | `CosMobileRadius.card` 20, `sheet` 22, `bubble` 18, `control` 14; `CosRadius.*` for chips and inner boxes |
| Durations | `CosMotion.fast/base/slow`, `CosMobileMotion.enter/stagger/fill/shimmer/celebrate`; one curve, `CosMotion.ease` |

A literal colour, size or duration in a widget is a bug. The `mobile` token
group adds no colours, and a test (`packages/tokens/test`) keeps it that way.

### The flavours

| App | Accent | Ink header | Why |
| --- | --- | --- | --- |
| Parent | plum `#8B2C7E` | `#4A2145` | Warm and reassuring, and clear of every semantic colour. Amber was the obvious warm pick and sits a shade from "pending" - the one colour a parent must never confuse with the app's own. |
| Student | indigo `#4F46E5` | `#2E3A69` | The product's own action colour: the most vivid of the six, and lime celebrates best against it. |
| Teacher | teal `#0C767F` | `#1B4145` | Calm and professional, for a screen read between two classes. |

They are three of the six school accents in `tokens.json`; `Flavor.accent`
picks one and `cosTheme(brightness, accent:)` lays it over the theme with
`CosTokens.withAccent` - the same five overrides the console's
`[data-accent]` makes (`packages/tokens/scripts/accent-fields.mjs`).

Lime is reserved: what the AI proposes, and the one call to action on an ink
card (and the selected child on the ink header). Never decoration.

### Type

Plus Jakarta Sans, with Noto Sans Devanagari as its fallback for Hindi, and
JetBrains Mono for overlines - all bundled (`assets/fonts`, SIL OFL, licences
registered in `main.dart`), so the first screen on a weak signal never
renders in a stand-in face.

| Style | Size/weight | For |
| --- | --- | --- |
| `display` | 32/800 | The one big thing a screen leads with |
| `metric` | 28/800, tabular | A stat's figure |
| `headline` | 24/800 | A screen title drawn in the page |
| `title` | 18/700 | Card headings, insight sentences, app bar titles |
| `subtitle` | 16/700 | The name a row leads with |
| `body` | 15/500 | Sentences, messages |
| `label` | 14/700 | Buttons, chips, tabs |
| `caption` | 13/500 | The line under the thing |
| `overline` | 11/700 mono, upper case | Standing labels (`CosOverline`) |

Always go through `context.style(...)`: in Hindi it drops the display steps'
negative tracking, which collides Devanagari conjuncts. `CosOverline` drops
its letter-spacing for Devanagari too. Numbers that change or line up use
`fontFeatures: tabularFigures`.

## The kit

| File | Pieces | Notes |
| --- | --- | --- |
| `surfaces.dart` | `CosCard` (surface, tinted, ink, outline), `CosSectionHeader`, `CosOverline`, `CosListGroup`, `CosContent`, `CosStack` | One ink card per screen at most. `CosContent` is the gutter and the tablet width cap. |
| `buttons.dart` | `CosButton` (primary, secondary, tonal, onInk, ghostOnInk, text, destructive; small/medium/large; `busy`, `done`), `CosIconButton` | One primary per screen. A confirmed action becomes its own done state (`done: true`) - no toast. Destructive is never red-filled. |
| `pills.dart` | `StatusPill`, `CosChoiceChip`, `DeltaChip`, `CountBadge` | `DeltaChip.good` is decided by meaning, not by sign: attendance up is good, overdue up is not. A chip's label wraps inside the chip rather than overflowing it (a sentence-long phrase at 200%). |
| `rows.dart` | `CosListRow` | Mark, title, meta, trailing, chevron; the whole row is the target. `enabled: false` with a subtitle saying why, instead of hiding. |
| `identity.dart` | `CosAvatar`, `AvatarStack`, `ModuleMark`, `markOf` | Initials on a hue chosen from the name. Marks over icons for subjects. |
| `charts.dart` | `ProgressRing`, `ProgressBar`, `Sparkline`, `MiniBarChart`, `WeekStrip`, `SegmentBar` | CustomPainter, no package. One series, thin marks, text in text colours, status never colour-only. Every chart takes a `semanticLabel` sentence. |
| `insight.dart` | `InsightCard`, `StatTile`, `QuickTile` | See below. |
| `skeleton.dart` | `Shimmer`, `SkeletonBox`, `SkeletonText`, `SkeletonListRow`, `SkeletonInsightCard`, `SkeletonStatTile`, `SkeletonList` | Loading is a skeleton of the real layout, never a full-page spinner. |
| `states.dart` | `ScreenState`, `StatePanel` (full or `compact`), `TraceReference`, `InlineNotice`, `OfflineBanner`, `QueuedMarker`, `ComingSoon` | The five states, below. |
| `illustration.dart` | `CosIllustration` (empty, offline, error, noPermission, loading, search, success, family, messages) | Drawn in code from the state's own tint and ink, so dark mode and every flavour are free. |
| `feedback.dart` | `showAisToast`, `showAisSheet`, `CosSheet` | Toasts for what happened elsewhere or can be undone. |
| `celebrate.dart` | `showCelebration`, `CelebrationView`, `ConfettiBurst`, `AchievementBadge`, `StreakCounter` | Students only. 1.6s, a tap anywhere skips, no confetti under reduced motion. |
| `shell.dart` | `CosTabScaffold`, `CosShellScope`, `CosNavBar`, `CosDestination`, `CosHomeHeader`, `CosPageHeader`, `CosAppBar`, `AppMark` | See the shell, below. |
| `child_switcher.dart` | `ChildChoice`, `ChildSwitcherBar`, `ChildPickerList` | Visual only; `parent/child_switcher.dart` wires it to the children. |
| `chat.dart` | Messages' building blocks, below | No networking. |
| `attendance_calendar.dart` | `AttendanceDay`, `AttendanceDisc`, `AttendanceWeek`, `AttendanceMonth`, `AttendanceLegend` | A register's days, including the two `WeekStrip` cannot say: *not marked* (never drawn as present) and *part of the day*. The month is a picture, not a control - seven columns at 360dp are under 48dp - so a screen lists absences and their notes beneath it. (S3-MOB-06) |
| `motion.dart` | `Pressable`, `Appear`, `AnimatedFill`, `AnimatedCount`, `PopIn`, `Swap` | The only animation vocabulary. |
| `foundation.dart` | `context.tokens`, `context.style`, `context.reduceMotion`, `CosTone`, `CosHue`, `initialsOf`, `tabularFigures` | |

### Insight cards

```dart
InsightCard(
  label: l.attendanceThisWeek,            // overline: what and when
  icon: Icons.event_available_rounded,
  hue: CosHue.academics,                   // the module it belongs to
  sentence: l.presentEveryDay(child),      // the insight, in one sentence
  support: l.daysOfAverage(5, 5, 92),      // compared with what
  delta: DeltaChip(label: l.days(1), direction: 1, good: true),
  visual: WeekStrip(days: week, labels: weekdays, today: 4),
  placement: InsightVisualPlacement.below, // trailing for a ring
  action: l.seeAttendance,
  onTap: openAttendance,
)
```

The sentence says what happened in the reader's words; `support` says
compared with what; the delta says which way and whether that is good; the
visual never carries a fact the sentence does not. `tone:` tints the card
only when it needs attention (fees overdue). Parents get softened wording;
students see strengths and next steps, never a rank or a bare risk score.

### The five screen states

| State | How | Rule (design system) |
| --- | --- | --- |
| Loading | A `Shimmer` around skeletons with the real component's frame; key the region `state-loading` | Skeletons mirror the final layout, so nothing shifts. No full-page spinner. |
| Empty | `StatePanel(state: ScreenState.empty, ...)` with one action | Say what belongs here in the school's words. |
| Offline | `StatePanel(offline)` when nothing is cached; `OfflineBanner` over cached content; `QueuedMarker` on queued writes | Content stays readable with a timestamp; writes queue and are counted. |
| Error | `StatePanel(error, traceId: ...)`, message ending with `l.nothingWritten` where true | Say whether anything was written, show a copyable reference, never blame the connection. |
| No permission | `StatePanel(noPermission)` naming who can change it | Name the role and module; the request lands in the admin's queue (when that exists). |

Use `compact: true` for a state inside a card that has other content. A
screen that is not built yet is `ComingSoon(feature:, item:)`, naming the
backlog item in a debug build only: anything that would put an item id on
screen goes through `backlogItem()`, which is null in a profile or release
build, so a school sees "on its way" and never an id.

### The shell

`CosTabScaffold` is each app's frame: five tabs (from the prototype), built
lazily and kept, back from any tab goes home. `CosShellScope.maybeOf(context)
?.select('learn')` switches tab from inside one. Homes use `CosHomeHeader` -
the flavour's ink, rounded at the foot, brand line, who it is about, actions,
and an optional `bottom`. Other tab roots use `CosPageHeader`; pushed screens
use `CosAppBar` (a round back button).

The parent's child switcher is first-class: chips on the ink (lime is "this
one"), the name opens the full list in a sheet, and every parent screen
follows `selectedChildProvider`. With one child it draws nothing.

| App | Tabs |
| --- | --- |
| Parent | Home, Bus, Fees, Learn, Messages |
| Student | Today, Homework, Practice, Learn, Class |
| Teacher | Today, Attend, Homework, Library, Class |

### Chat building blocks (for S3-MOB-16)

`MessageBubble` (own/other, `BubblePosition` grouping, sender name in groups,
`ReplyQuote`, `Reaction`s, edited, withdrawn, failed → tap to retry),
`MessageTicks` (queued clock, sent, delivered, read in the read colour,
failed), `VoiceNoteBubble` (waveform), `ImageBubble`, `DocumentBubble`,
`BubbleFrame` for anything new, `DaySeparator`, `SystemNotice`,
`TypingIndicator`, `ChatComposer` (attach, text, mic that becomes send, reply
bar), `ModeratedBanner`, `AnnouncementBanner` (in place of the composer),
`ModeratorBadge`, `ChatListRow` (pinned, muted, unread, typing, draft, ticks),
`ChatHeaderTitle`. Own bubbles are the accent's tint, others the card - the
WhatsApp grammar people bring with them. Long-press menus, swipe-to-reply and
the data are the feature's.

## Motion

150-300ms on `CosMotion.ease`; a press is a spring (`Pressable`); arrivals
fade and rise 8px, staggered 40ms to the sixth (`Appear`); values fill once
(`AnimatedFill`, 700ms); state changes pop (`PopIn`) or cross-fade (`Swap`).
Nothing loops except a skeleton's shimmer and the typing dots.
`context.reduceMotion` (Android's "Remove animations") skips every one of
them to its end - tests run with it on, so `pumpAndSettle` settles.

## Accessibility

- Targets: 48dp minimum - `CosButton` small is 40 to the eye and 48 to the
  thumb: the band around the pill takes the tap, and the semantics node is
  the whole 48dp. `test/ui/kit_test.dart` runs `androidTapTargetGuideline`
  and `labeledTapTargetGuideline` on the gallery, and
  `test/ui/screens_scale_test.dart` on each app's home.
- TalkBack: buttons, chips and tabs carry their state (`selected`,
  `enabled`); charts carry a sentence; avatars their name; ticks their status.
- Large text: every gallery section is built at 200% in both languages with
  no overflow, and so are the restyled screens (`test/ui/`). Rows wrap; only
  nav labels clamp at 1.3× (TalkBack reads them whole).
- Contrast: every pair is checked in `packages/tokens/test`; the kit adds no
  colour of its own. `textContrastGuideline` runs on the insight cards.

## Goldens

`test/golden/` pins every gallery section and every restyled screen in light,
dark and Hindi, at 360dp with the real fonts. Windows and Linux rasterise
text differently (1-11% of a golden's pixels, measured), so there is one set
per platform - `goldens/windows` and `goldens/linux` - each compared
exactly. CI checks Linux's. After an intended change, regenerate both:

```bash
flutter test --update-goldens test/golden   # this machine's set
corepack pnpm mobile:goldens                # Linux's, in Docker (from the repo root)
```

and review the pictures in the diff. `GOLDEN_TOLERANCE` (a percentage)
loosens one run; a platform with no set (macOS) skips the comparison.

## Do and don't

| Do | Don't |
| --- | --- |
| Build from the kit; extend the kit when it lacks something | Style a widget inside a feature |
| `context.style(CosMobileType.title)` | `TextStyle(fontSize: 18, ...)` or `Theme.of(context).textTheme.titleLarge` in kit code |
| Say the comparison in `support:` | Show a number on its own |
| One primary button, one ink card per screen | Two loud things competing |
| Skeletons that mirror the layout | A spinner in the middle of the page |
| `StatePanel` for each of the five states | An empty list where the request failed |
| Name the item in `ComingSoon` | Hide a tab, or fill it with invented numbers |
| Put new strings in both `.arb` files | A string in a widget |
| Check the screen at 200% and in Hindi in the gallery | Trust a layout that only fits English at 1× |
| Celebrate a student's real achievement, briefly | Confetti for a parent paying fees |
