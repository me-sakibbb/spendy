# Spendy: Visual Design

Theme: **Midnight Mint**, chosen 2026-10-25 from eight explored directions
(canvas: https://claude.ai/artifact/5eqCFvuuG59jvXkqSTXBT4, private to the owner).
Tokens live in `packages/ui/src/global.css` and are mapped to Tailwind classes by
`packages/config/tailwind/preset.js`. Never hard-code colors in components.

## Character

Calm, precise, premium. One accent (mint) used sparingly, a midnight hero card that
looks the same in light and dark mode, generous spacing, big tabular numbers.

## Color

| Token                | Light             | Dark              | Use                                  |
| -------------------- | ----------------- | ----------------- | ------------------------------------ |
| `background`         | #F4F7F5           | #0B0F0E           | Screen                               |
| `card`               | #FFFFFF           | #141A18           | Tiles, sheets                        |
| `foreground`         | #0B0F0E           | #EEF3F0           | Primary text                         |
| `muted-foreground`   | #56635D           | #93A09A           | Secondary text, inactive tabs        |
| `border`             | #E1E8E4           | #232C29           | Hairlines, card borders              |
| `secondary`          | #EAF1ED           | #1D2522           | Inputs, icon wells, chips            |
| `hero` / `-muted`    | #0B0F0E / #93A09A | #141A18 / #93A09A | Safe-to-spend card                   |
| `primary`            | #3DDC97           | #3DDC97           | Fills: add button, progress, badges  |
| `primary-foreground` | #0B0F0E           | #0B0F0E           | Text/icons on mint                   |
| `link` / `income`    | #0E7A4F           | #3DDC97           | Mint as text (links, income amounts) |
| `expense`            | #C32222           | #FF8A7A           | Expense amounts                      |

Rules:

- Mint is a **fill** on light backgrounds. Text in mint on light must use `link` (#0E7A4F).
- Amounts are colored by direction: income in `income` (green), expenses in `expense` (red),
  other movements (adjustments) muted. Otherwise red (`destructive`) is reserved for overspend and
  errors. (Changed 2026-11-01; expenses were plain ink.)
- Every text pair meets WCAG 4.5:1 (3:1 for 24px+).

## Type

- **Manrope** (400, 500, 600, 700, 800). Web loads it with `next/font` (`--font-manrope`, mapped to
  `font-sans` in `apps/web/tailwind.config.js`). Android bundles the static weights through the
  `expo-font` config plugin as one `Manrope` family, so `font-sans` + `font-semibold` etc. work the
  same on both platforms. `Text` and `Input` apply `font-sans` by default.
- Money always uses `tabular-nums` so digits don't shift while counting.
- Headings are smooth, not heavy: 600 weight with slight negative tracking. Scale (decided
  2026-10-25): welcome headline 30/600, auth title 26/600, step title 22/600, screen title 20/600,
  section title 16/600, body 15/400, labels 14/500, secondary 13/400, tab label 11/600.
  Hero amounts are the only bold numbers (44-60/700).

## Shape and spacing

- Radius: hero 24px (`rounded-xl`), tiles and buttons 18px (`rounded-lg`), icon wells
  14px (`rounded-md`), pills full.
- Screen gutter 20px, vertical rhythm 16px between blocks, 10px inside groups.
- Touch targets at least 44px; primary actions 56px.

## Navigation chrome

- **Tab bar:** 4 tabs (icon 22px + 11/600 label; active `link`, inactive `muted-foreground`) around a
  56px mint `primary` circle for Add in the center slot. `card` background with a top hairline.
- **Top bar (tab roots):** 20/600 title (Home: greeting + 13/400 date), trailing 44px controls, with the
  avatar (initials in a `secondary` circle) last.
- **Month switcher:** `‹ October 2026 ›` under the title, 16/600 label, 44px chevrons; next is dimmed on
  the current month.

## Motion and feel (targets)

- 60fps everywhere: Reanimated for animations on Android; avoid layout-thrashing animations on web.
- Press feedback within one frame (opacity/scale), haptics on add/confirm (Android).
- Numbers animate (count up/down) when safe-to-spend changes; no decorative motion.

## Brand icon & loading motion

- **App icon (chosen 2026-12-28):** Frameless Midnight Mint wallet (`#0B0F0E`, `#232C29` hairline)
  with fanned crisp white (`#FFFFFF`, `#CBE0D5` hairline) and mint (`#3DDC97`) cards peeking out,
  finished with an emerald (`#0E7A4F`) clasp and white dot. Adaptive Android icon background uses
  `#F4F7F5`.
- **Loading reveal (`SpendyLoader`):**
  - **Splash (`variant="splash"`):** Logo appears centered, performs a Peacock Fan + Clasp Snap
    choreography (emerald clasp retracts, cards fan out from inside the pocket slot and fold back as
    the clasp snaps shut), then glides left as the `Spendy` wordmark springs into view, followed by
    the stacked tagline _"What can I still spend today?"_ rising beneath `Spendy`, settling into a
    calm card breathe while loading continues.
  - **In-app (`variant="inline"`):** Compact wallet mark (`32px`) with the calm card breathe and
    optional label, exported as `LoadingView` in `@spendy/app`.
