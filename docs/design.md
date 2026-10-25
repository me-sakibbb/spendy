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
| `foreground`         | #0B0F0E           | #EEF3F0           | Primary text, expense amounts        |
| `muted-foreground`   | #56635D           | #93A09A           | Secondary text, inactive tabs        |
| `border`             | #E1E8E4           | #232C29           | Hairlines, card borders              |
| `secondary`          | #EAF1ED           | #1D2522           | Inputs, icon wells, chips            |
| `hero` / `-muted`    | #0B0F0E / #93A09A | #141A18 / #93A09A | Safe-to-spend card                   |
| `primary`            | #3DDC97           | #3DDC97           | Fills: add button, progress, badges  |
| `primary-foreground` | #0B0F0E           | #0B0F0E           | Text/icons on mint                   |
| `link` / `income`    | #0E7A4F           | #3DDC97           | Mint as text (links, income amounts) |

Rules:

- Mint is a **fill** on light backgrounds. Text in mint on light must use `link` (#0E7A4F).
- Spending is shown in plain ink, not red. Red (`destructive`) is reserved for overspend and errors.
- Every text pair meets WCAG 4.5:1 (3:1 for 24px+).

## Type

- **Manrope** (400, 500, 600, 700, 800). Load via `next/font` on web and
  `@expo-google-fonts/manrope` on Android (one family per weight on Android). Not wired yet;
  falls back to the system font until the first UI work adds it.
- Money always uses `tabular-nums` so digits don't shift while counting.
- Scale: hero amount 60/800, screen title 20/700, section title 16/700, body 15/600,
  secondary 13/400, tab label 11/600.

## Shape and spacing

- Radius: hero 24px (`rounded-xl`), tiles and buttons 18px (`rounded-lg`), icon wells
  14px (`rounded-md`), pills full.
- Screen gutter 20px, vertical rhythm 16px between blocks, 10px inside groups.
- Touch targets at least 44px; primary actions 56px.

## Motion and feel (targets)

- 60fps everywhere: Reanimated for animations on Android; avoid layout-thrashing animations on web.
- Press feedback within one frame (opacity/scale), haptics on add/confirm (Android).
- Numbers animate (count up/down) when safe-to-spend changes; no decorative motion.
