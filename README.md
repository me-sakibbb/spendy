# Spendy

Log income and spending in seconds and always know what you can still spend today.

Monorepo: Next.js (mobile-first PWA) + Expo (Android) + Supabase, with shared screens, UI and logic.

## Setup

1. Node 24 and pnpm 12: `pnpm install`
2. Link Supabase: `pnpm exec supabase login` then `pnpm exec supabase link --project-ref <ref>`
3. Copy `apps/web/.env.example` to `apps/web/.env.local` and `apps/mobile/.env.example` to `apps/mobile/.env`, then fill them in.
4. Auth setup (once per Supabase project), see "Auth setup" below.
5. `pnpm dev:web` or `pnpm dev:mobile`. Android needs a dev build (`pnpm --filter @spendy/mobile android`) because of native modules.

## Auth setup

- **Email codes:** the app expects 6-digit codes, so the Confirm signup and Reset password email templates must include `{{ .Token }}` (see `supabase/templates/`). Supabase only allows template edits with custom SMTP (e.g. Resend), which real use needs anyway because the built-in sender allows a few emails per hour. Configure SMTP in Dashboard > Auth > SMTP, then run `pnpm exec supabase config push`.
- **Google:** create OAuth clients in Google Cloud: a _Web_ client (redirect URI `https://<ref>.supabase.co/auth/v1/callback`) and an _Android_ client (package `com.spendy.app` + your SHA-1). Export `SUPABASE_AUTH_EXTERNAL_GOOGLE_CLIENT_ID` (`<web id>,<android id>`, web first) and `SUPABASE_AUTH_EXTERNAL_GOOGLE_SECRET`, set `[auth.external.google] enabled = true` in `supabase/config.toml`, run `pnpm exec supabase config push`, and put the web client id in `apps/mobile/.env` as `EXPO_PUBLIC_GOOGLE_WEB_CLIENT_ID`.
- **Production URLs:** add your deployed `https://<domain>/auth/callback` to Auth > URL Configuration.

See [docs/architecture.md](docs/architecture.md) for decisions and [docs/features/](docs/features/README.md) for the feature spec and status (one file per section). Agent setup for Claude Code and Antigravity: [AGENTS.md](AGENTS.md).

## License

Spendy is licensed under the [PolyForm Noncommercial License 1.0.0](LICENSE) (`PolyForm-Noncommercial-1.0.0`). You may use, modify, and share this code for noncommercial purposes only. Commercial use requires a separate license from the author.

Required Notice: Copyright (c) 2026 Sakib UL Hasan

