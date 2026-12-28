# TILLWISE

Next.js 16 + TypeScript + Postgres (Drizzle), deployed as one app on a Fly.io Sprite. Read
docs/ARCHITECTURE.md before structural changes and keep docs/ROADMAP.md's status table honest: an
integration is "working" only after a real call to the real service succeeded.

Rules that must hold:

- Every read or write is a `defineQuery` / `defineCommand` in `src/modules/*`, listed in `registry.ts`. The API and the
  copilot's tools are generated from that list. Do not write tables from routes, pages or agent code.
- Money is integer minor units, quantities are integer thousandths. Use `src/core/money.ts`; never do float arithmetic.
- Totals come from `business_summary`. The model never calculates or supplies a figure.
- Commands that touch money or stock set `financial: true`; `prepare` resolves all defaults and returns why it is sensitive.
- Never add a tool that decides approvals.
- Posted records are voided, not edited. Audit events and stock movements are append-only.
- New tenant table: add `business_id`, composite `(business_id, id)` foreign keys, and call
  `app_secure_tenant_table('name')` plus any UPDATE grants in its migration. `tests/isolation.test.ts` checks this.
- Partner APIs are called through Sprites connectors (`src/integrations/gateway.ts`), so no partner keys in the app.
- Identity enters at `src/auth/session.ts`. Pages use `pageCtx()` / `getAccount()`; never trust a user or business id from the request. WorkOS AuthKit in production, dev stub locally. See docs/AUTH.md.
- The copilot transcript is append-only and the registry order is part of its cached prefix: append new operations.
- Interface work follows docs/DESIGN.md: tokens not hex, container breakpoints, `<Figure>` for amounts, sample data only inside
  `<SampleFrame>`.

Before finishing: `pnpm typecheck && pnpm test && pnpm build`.
