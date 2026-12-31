# Architecture

## Shape

One Next.js app, one Postgres database, one Fly.io Sprite.

```
 Phone / desktop
      │ HTTPS (Sprite service URL)
┌─────▼──────────────────────── Fly.io Sprite ─────────────────────────────┐
│  Next.js                                                                 │
│   pages ─────┐                                                           │
│   /api/* ────┼──► operations registry ──► Postgres (row-level security)  │
│   copilot ───┘    validate · permit · approve · audit                    │
│      │                                                                   │
│      └──► connector gateway  http://sprite.internal/v1/gateway           │
└─────────────────│────────────────────────────────────────────────────────┘
                  ├──► a model     copilot
                  ├──► Box         document files
                  ├──► Pinecone    document search
                  └──► Deepgram    voice notes
```

Why one Sprite: connector calls work only from inside a Sprite, and the contest requires the agent to run on one. A Sprite
has a durable disk, a public URL and supervised services, so a second host would add cost and a network boundary
without adding anything the product needs. Sprites 2 runs in one region (Virginia). `DATABASE_URL` can point at a managed
Postgres later without code changes.

| Choice | Reason |
|---|---|
| Next.js 16, React 19, Tailwind 4 | UI and API in one deployable, server-rendered pages for slow phones |
| Postgres 16 + Drizzle | Transactions, row-level security and column grants do the heavy lifting on safety |
| Zod | One schema validates the API, the tool call and the stored approval |
| Claude Messages API, own loop | The loop must run on the Sprite and stop for human approval |

## Code map

| Path | Responsibility |
|---|---|
| `src/db` | Schema, pool, `withTenant` (the only route to the database) |
| `src/core` | Money, context, errors, and the operations engine |
| `src/modules` | Business logic, one file per area, collected in `registry.ts`. What each figure means: [ACCOUNTING.md](ACCOUNTING.md) |
| `src/agent` | Copilot: prompt, tools, turn loop, figure check |
| `src/background` | Scheduled checks. They read as the owner and may change no business record |
| `src/integrations` | Partner services, through the connector gateway |
| `src/documents`, `src/storage` | Checking, reading and keeping files. See [DOCUMENTS.md](DOCUMENTS.md) |
| `src/imports` | Spreadsheets into records: column guesses and row checks |
| `src/reports` | Reports and papers: one builder, drawn on screen and as PDF, XLSX and CSV |
| `src/auth` | WorkOS AuthKit adapter and session → `Ctx`. The only place identity enters. See [AUTH.md](AUTH.md) |
| `src/app` | Pages and thin HTTP routes |
| `src/components`, `src/client` | Interface and its calls to the HTTP API. See [DESIGN.md](DESIGN.md) |
| `src/sample` | Invented figures for the public page's illustrations. Never a business record |

## The operations engine

Every read is a query and every write is a command (`src/core/operations.ts`). A command goes through:

1. **Role check**, then **validation** with its Zod schema.
2. **Idempotency**: the key is claimed in the same transaction, so a double tap or retry replays the first outcome.
3. **Prepare**: resolves dates and prices, and writes a plain summary from database values.
4. **Approval policy** (`approvalLevel`, a pure function):

   | | Routine | Sensitive |
   |---|---|---|
   | Owner, in the app | runs | runs |
   | Staff or manager, in the app | runs | owner approves |
   | Copilot, any change | requester confirms | owner approves |
   | Copilot, a report for the business's own use (`harmless`) | runs | runs |

   Sensitive means: voids, returns, discounts, changed prices or costs, stock corrections and write-offs, selling below zero stock,
   opening balances, purchase orders, and spending over the business's limit.

   `copilot: false` keeps an operation out of the copilot's tools altogether. Approving, sending, closing and cancelling a purchase order
   are all marked so: the copilot can draft an order and nothing more.

   A copilot request is first run inside a savepoint and undone, which gives the balances before and after (`src/core/preview.ts`).
5. **Run and audit** in one transaction. An approval runs exactly the stored, resolved input, once, under a row lock. If
   it no longer fits (stock has gone), it fails and stays pending.

## HTTP API

| Route | Purpose |
|---|---|
| `GET /api/queries/:name?input={json}` | Run any registered query |
| `POST /api/commands/:name` | Submit any registered command. Needs `Idempotency-Key: <uuid>` |
| `POST /api/approvals/:id` | `{ "decision": "approve" \| "reject" }`. People only |
| `POST /api/copilot` | `{ text, conversationId?, withoutAi? }`, streams newline-delimited JSON events (`src/agent/events.ts`) |
| `GET /api/copilot` | Whether a model is answering, and what stands in the way if not. Costs nothing |
| `POST /api/workspace` | `{ businessId }`. Switches between the signed-in person's own businesses |
| `GET /api/health` | Database check |
| `GET /api/export/:name` | `products`, `stock-movements` or `transactions` as CSV, with the same filters as the page |
| `GET /api/products/images/:id` | A product picture, for members of its business |
| `POST /api/workspace/demo` | Opens the signed-in person's demo shop, creating it the first time |
| `POST /api/documents` | One file as the raw body, with `Idempotency-Key` and an `X-File` header describing it |
| `GET /api/documents/:id/file`, `GET /api/documents/zip?ids=` | Files, always as attachments |
| `POST /api/documents/:id/read` | Read a document again |
| `POST /api/imports`, `GET /api/imports/:id/errors`, `GET /api/imports/template/:kind` | Start an import, its problem list, a sheet to fill in |
| `GET /api/reports/:id/:format`, `GET /api/reports/zip?ids=&formats=`, `POST /api/reports/:id/file` | A made report as `pdf`, `xlsx` or `csv`; several; put it in the vault |
| `GET /api/business/logo` | The business's own logo |

Success is `{ data }`, failure is `{ error: { code, message } }`. Files and the WorkOS callback have their own
routes, because they carry bytes and redirects. A route never writes a table: it calls an `internal` command, which the public command route refuses.

## Data model

Everything below `businesses` carries `business_id`.

- **Identity**: `users` ⟷ `memberships` (role) ⟷ `businesses` (currency, timezone, approval limit, WorkOS organisation id)
- **Catalogue and stock**: `product_categories` ← `products` ← `stock_movements`, `product_images`. Stock on hand is the sum of
  movements, never a stored number. `src/modules/stock.ts` is the only code that writes movements.
- **Sales**: `customers` ← `sales` ← `sale_items` (price, cost and name copied at the time of sale); `sale_returns` ←
  `sale_return_items`; `tax_rates`; `sale_drafts`, which touch neither stock nor money
- **Money**: `accounts` ← `payments` (in from customers, out to suppliers, refunds), `expenses`, `account_transfers`.
  `payment_allocations` ties each payment to the sales or bills it settles.
- **Balances are views** (`sale_balances`, `purchase_balances`, `customer_balances`, `supplier_balances`, `account_balances`), so no
  stored balance can drift from the records. They run with `security_invoker`, so row-level security applies to them.
- **Purchasing**: `suppliers` ← `quotations` ← `quotation_items`; `suppliers` ← `purchase_orders` ←
  `purchase_order_items`; `suppliers` ← `purchases` (goods received, optionally against an order) ← `purchase_items`. Order status goes
  draft → approved → sent → part received → received, or closed or voided. `src/modules/orders.ts` re-reads it under a row lock before every step.
  A quoted line keeps `base_milli`, what it holds in the product's own unit, and costs are compared only when that is known.
- **Relationships**: `customer_cases` (enquiries and complaints), `reminders`. `needs_attention` is worked out from the records each time,
  so nothing in it can go stale
- **Documents**: `documents` (metadata, fingerprint, which store and its id there) ← `document_extractions` (what was read, and what a person
  checked), `document_chunks` (text), `document_links` (to a sale, delivery, order, quotation, expense or product); `document_categories`;
  `imports` ← `import_rows` (what every row became); `reports` (figures frozen when made); `business_logos`
- **Copilot**: `conversations` ← `messages` (exact transcript, who answered, and what was shown); `paid_questions` (a daily count for the whole server); `memories` (business facts, never figures)
- **Control**: `approvals`, `audit_events`, `command_executions`, `notifications`, `counters`

Corrections void the original, with who, when and why, and record a new row.

## Copilot

How it works, its states and how to switch a model on: [COPILOT.md](COPILOT.md).

- `src/agent/turn.ts` runs one question. `provider.ts` decides whether a model may be asked, `records.ts` answers without one, and
  `evidence.ts` builds the cards under both. A model can neither write nor change a card.
- `gemini.ts` and `claude.ts` each speak one company's format. `model.ts` is what they have in common, and all that `turn.ts` knows.
- A model is asked only when `COPILOT_PROVIDER` is set, its connector is ready and the business's owner has allowed it (`terms.ts`).
- Messages answered without a model are left out of the history a model is sent.
- Tools are generated from the registry, so a tool can do nothing the signed-in person could not do.
- Tool results show formatted money (`₦1,500.50`), and amounts go in as decimal strings, so units can't be confused.
- There is no tool for deciding approvals, and `decideApproval` rejects the agent as a caller.
- After each answer, code checks every currency amount against the tool results and the user's words. Anything not
  found is returned as `unverifiedAmounts` for the UI to flag. This catches invented amounts; it does not prove that a
  real amount was described correctly.
- Record and document text is labelled as data. The real protection against injected instructions is that no tool can move
  money without a person.
- Model and effort are set by `COPILOT_MODEL` (defaults in `provider.ts`) and `COPILOT_EFFORT` (default `medium`).

## Security and tenant isolation

1. The business and role come from the session and `memberships`, never from request input.
2. Postgres row-level security filters every table by a transaction-local setting. With no tenant set, queries return
   nothing. The app refuses to start its pool on a login that would bypass this.
3. Foreign keys between tenant tables include `business_id`, so a row can't reference another business.
4. The runtime role has no DELETE (except `memories`) and can update only status columns on posted money.
5. Every business has its own folder in Box and its own namespace in Pinecone, but neither is trusted to keep them apart. A file is fetched only for a
   document found under the tenant's scope, and search hits are re-read from Postgres under that scope before anyone sees them.
6. Partner credentials stay in the Sprites gateway. The app needs only database and WorkOS secrets, held in environment
   variables. `.env` is git-ignored.
7. State-changing routes need a JSON content type (and a custom header for commands), which blocks cross-site form posts.

## Integration design

| Service | Use | Connection |
|---|---|---|
| Gemini | Copilot, on a free or paid key | `gemini` connector (API key): `POST /v1beta/models/{model}:streamGenerateContent`. The connector refuses the newer Interactions API |
| Claude | Copilot | Either Claude connector: "Claude (linked billing)" or "Anthropic" (API key) |
| Deepgram | Recorded voice notes to text; optional spoken answers | `deepgram` connector: `POST /v1/listen` and `/v1/speak`, 8 MB limit. Live streaming is not supported, so voice is record-then-send |
| Box | Original files: [DOCUMENTS.md](DOCUMENTS.md) | `Box` connector (OAuth, one Box account for the whole app). Upload limit 50 MiB, download 64 MiB. It cannot delete or share files, and it is **not** limited to a folder, so TILLWISE must check a document belongs to the business before using its Box id |
| Pinecone | Vector per passage, one namespace per business: [DOCUMENTS.md](DOCUMENTS.md) | `Pinecone` connector (API key). Covers vectors, documents and hosted embeddings, so no second embedding provider. Needs `X-Pinecone-Api-Version: 2026-10`. Indexes can be made through it, not deleted |
| WorkOS | Google sign-in, organisations | AuthKit SDK in the web app. Organisation maps to `businesses.workos_organization_id`. TILLWISE keeps its own roles |
| Sprites automations | Daily summary, low stock, overdue balances, supplier bills, documents, monthly report | Wakes the Sprite twice a day and runs `pnpm background:run`: [DEPLOYMENT.md](DEPLOYMENT.md) |
