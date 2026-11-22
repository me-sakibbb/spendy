---
name: new-screen
description: >-
  Adds a shared Spendy screen in packages/app and mounts it on both apps (Next.js web routes and
  Expo Router Android routes). Use when a feature needs a new page, stack screen, tab or modal.
---

# New shared screen

## 1. Screen and hooks (packages/app)

- Folder: `packages/app/src/features/<feature>/`.
  - `hooks.ts`: all data fetching (TanStack Query via the `Ledger` in `src/data/`) and
    derivation. Forms go in `form-hooks.ts` using `useZodForm` with a schema from
    `packages/core`.
  - `<name>-screen.tsx` (or `screen.tsx`): renders only. Doc comment names the feature ID and
    route, e.g. `/** Reconcile (F5). Route /accounts/[id]/reconcile on both apps. */`
  - `components.tsx`: feature-only pieces. Reusable ones belong in `packages/ui`.
  - `index.ts`: export the screen; re-export from `packages/app/src/index.ts`.
- Build from `@spendy/ui` (`Screen`, `ScreenHeader`, `ListRow`, `Button`, `Field`, `Text`, ...)
  and `packages/app/src/components` (`status-views`, `form-input`, ...). Colors only via design
  tokens (`docs/design.md`).
- Navigation: `useAppRouter()` from `src/lib/navigation`, paths from `ROUTES` in
  `src/lib/routes.ts` (add the new path there).

## 2. Mount on web (apps/web/src/app)

Signed-in stack screens go in `(app)/`, tab roots in `(app)/(tabs)/`, auth screens in `(auth)/`.

```tsx
// apps/web/src/app/(app)/<path>/page.tsx
'use client'

import { MyScreen } from '@spendy/app'

export default MyScreen
```

Read `apps/web/AGENTS.md` before using any Next.js API beyond this.

## 3. Mount on Android (apps/mobile/src/app)

Same group and path, Expo Router naming (`index.tsx`, `[id].tsx`):

```tsx
// apps/mobile/src/app/(app)/<path>.tsx
import { MyScreen } from '@spendy/app'

export default MyScreen
```

Modals or special presentation: add a `Stack.Screen` in `apps/mobile/src/app/(app)/_layout.tsx`.
New tabs also need `AppTabBar` and both `(tabs)` layouts (see architecture.md "Tabs").

## 4. Platform differences

If a component needs different code on web, add `foo.web.tsx` beside `foo.tsx`. Never import
platform SDKs in shared code; pass them through `SpendyProvider` services instead.

## 5. Verify

`pnpm lint && pnpm typecheck`, then open the route on web (`pnpm dev:web`) and, if possible, on
Android (`pnpm dev:mobile`).
