# Spendy

Log income and spending in seconds and always know what you can still spend today.

Monorepo: Next.js (mobile-first PWA) + Expo (Android) + Supabase, with shared screens, UI and logic.

## Setup

1. Node 24 and pnpm 12: `pnpm install`
2. Link Supabase: `pnpm exec supabase login` then `pnpm exec supabase link --project-ref <ref>`
3. Copy `apps/web/.env.example` to `apps/web/.env.local` and `apps/mobile/.env.example` to `apps/mobile/.env`, then fill them in.
4. `pnpm dev:web` or `pnpm dev:mobile`

See [docs/architecture.md](docs/architecture.md) for decisions and [docs/spendy-features.md](docs/spendy-features.md) for the feature spec.
