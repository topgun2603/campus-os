# Mobile design rules

The owner's rules for every phone app we build: the Learn app, the school
apps, white-label builds, and any app that comes after them. Set by the owner
on 2026-11-01 after reviewing the Learn app on a real phone (S4-MOB-22).

These rules are the design decision. A new screen or app follows them, and
nobody re-decides them screen by screen. Changing a rule is a decision for the
owner, recorded here.

The bar is a 2026 app that sells, not a 2010 one. "It works" is not done. It
is done when it looks like a product a school or a learner would pay for, on
a real 360 dp phone.

## 0. The Learn app's reference design

[learn-app-design-system.png](learn-app-design-system.png) is the owner's
showcase of how the Learn app looks, screen by screen: onboarding, sign-in,
the home dashboard, explore, course details, the course player, shorts,
profile and the bottom navigation. A Learn screen is built to match it. Where
the showcase shows a feature the product does not have yet (live classes,
tests, downloads, certificates), the screen leaves it out rather than faking
it, and the gap is a backlog item.

The palette, set by the owner (2026-11-01), lives in
`packages/tokens/src/tokens.json` under `brand.learn`:

| Name          | Hex       | Where                                                                    |
| ------------- | --------- | ------------------------------------------------------------------------ |
| Forest green  | `#005B2A` | Brand. Hero cards, green words, the selected tab and chip.               |
| Emerald       | `#00A651` | Brightness on fills only: gradients, progress, icons. Never text on white. |
| Golden yellow | `#FFC107` | The one call to action: the main button, the raised play button. Dark ink on it. |
| White         | `#FFFFFF` | Cards, bars and sheets.                                                  |

The app icon is [learn-app-icon.png](learn-app-icon.png): the graduation cap
on a play mark.

## 1. Every inner screen has a real top bar

- Back on the left, the screen's name on one line (ellipsis if long), actions
  on the right. In Flutter that is `AppBar`; in the Learn app it is
  `LearnTopBar`.
- Never a lone back button floating over an empty band, and never a floating
  round back button on a cover.
- The top bar stays. It does not scroll away.

## 2. The top bar and the hero stay; the content scrolls inside

- A screen with a hero (a course header, a lesson's video player, a profile)
  pins the top bar and the hero. Only the content under them scrolls.
- A lesson's player never scrolls off when the learner moves through its
  lessons.
- Keep the hero short, so most of the screen is the content that scrolls.

## 3. Nothing touches the phone's own buttons

- Android 15+ draws apps edge to edge. Every bottom bar, sheet and last list
  item leaves room for the system navigation (`SafeArea`, or
  `MediaQuery.viewPadding.bottom`) plus breathing space of at least 12 dp.
- Test with 3-button navigation, not only gestures.

## 4. Bottom navigation is floating and detached

- This is style 03 of the owner's reference, "Floating (Detached)": a white bar
  with rounded ends (about a 24 dp radius) and a soft shadow, inset from the
  screen's sides and standing clear of the phone's navigation.
- Each tab has an icon and a short label. The active tab is clear in shape,
  colour and weight at once.
- Four or five tabs at most, with 48 dp tap areas.

## 5. Compact type that fits, in every language

- Body text is 14. Titles are about 20–24 on a page, section headings about
  17, and card titles about 15. Prices are prominent but not a poster: about
  20–30.
- In the Learn app this is enforced in one place, `LearnTextScaler`: body text
  stays as written and larger sizes are compressed.
- Tamil steps every size down a further 8%. Tamil and Hindi must fit a 360 dp
  screen: wrap or ellipsise, never overflow, never two or three words per line.
- The phone's own font-size setting is always honoured on top.

## 6. Buttons and spacing

- Primary buttons are 48 dp tall with 12–16 dp radii (no 56 dp slabs), and the
  label is about 15, semi-bold.
- Labels say the action: "Buy now", not "Buy · ₹942.82". The price sits beside
  the button, aligned, never strung onto the label with a dot.
- No dots as separators anywhere in the UI. Use small icons with labels, or
  line breaks.
- Use consistent spacing on a 4/8 dp grid: a 20 dp gutter, 16 dp card padding,
  and even gaps between sections.
- Cards have 16 dp radii, light shadows and hairline borders. No heavy drop
  shadows.

## 7. Motion is the platform's

- Use the platform's own page transitions: Android fade-forwards, iOS slide
  with swipe-back. No custom transition that makes a page rise or crawl up.
- Micro-interactions (a tab highlight sliding, a button press) are welcome.
  "Remove animations" must turn them all off.

## 8. How a design is checked before it ships

- Install it on the owner's phone (the Realme RMX3842) and look at it there.
  Goldens alone are not proof.
- Check English, Hindi and Tamil at 360 dp, and the five screen states
  (loading, empty, offline, error, no permission).
- If a screen breaks one of these rules, it isn't done, whatever the tests say.
