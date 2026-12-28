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
                  ├──► Claude      copilot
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
| `src/integrations` | Partner services, through the connector gateway |
| `src/auth` | WorkOS AuthKit adapter and session → `Ctx`. The only place identity enters. See [AUTH.md](AUTH.md) |
| `src/app` | Pages and thin HTTP routes |
| `src/components`, `src/client` | Interface and its calls to the HTTP API. See [DESIGN.md](DESIGN.md) |
| `src/sample` | Presentation data for modules that do not exist yet. Never a business record |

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
   | Copilot, money or stock | requester confirms | owner approves |
   | Copilot, other (e.g. add a customer) | runs | owner approves |

   Sensitive means: voids, returns, discounts, changed prices or costs, stock corrections and write-offs, selling below zero stock,
   opening balances, purchase orders, and spending over the business's limit.

   `copilot: false` keeps an operation out of the copilot's tools altogether. Approving, sending, closing and cancelling a purchase order
   are all marked so: the copilot can draft an order and nothing more.
5. **Run and audit** in one transaction. An approval runs exactly the stored, resolved input, once, under a row lock. If
   it no longer fits (stock has gone), it fails and stays pending.

## HTTP API

| Route | Purpose |
|---|---|
| `GET /api/queries/:name?input={json}` | Run any registered query |
| `POST /api/commands/:name` | Submit any registered command. Needs `Idempotency-Key: <uuid>` |
| `POST /api/approvals/:id` | `{ "decision": "approve" \| "reject" }`. People only |
| `POST /api/copilot` | `{ text, conversationId? }`, streams newline-delimited JSON events |
| `POST /api/workspace` | `{ businessId }`. Switches between the signed-in person's own businesses |
| `GET /api/health` | Database check |

| `GET /api/export/:name` | `products`, `stock-movements` or `transactions` as CSV, with the same filters as the page |
| `GET /api/products/images/:id` | A product picture, for members of its business |
| `POST /api/workspace/demo` | Opens the signed-in person's demo shop, creating it the first time |

Success is `{ data }`, failure is `{ error: { code, message } }`. Document upload and the WorkOS callback will be their own
routes, because they carry files and redirects.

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
- **Documents**: `documents` (metadata and Box file id) ← `document_chunks` (extracted text, same id as the Pinecone
  vector); `reports` (figures frozen when generated)
- **Copilot**: `conversations` ← `messages` (exact transcript); `memories` (business facts, never figures)
- **Control**: `approvals`, `audit_events`, `command_executions`, `notifications`, `counters`

Corrections void the original, with who, when and why, and record a new row.

## Copilot

- Tools are generated from the registry, so a tool can do nothing the signed-in person could not do.
- Tool results show formatted money (`₦1,500.50`), and amounts go in as decimal strings, so units can't be confused.
- There is no tool for deciding approvals, and `decideApproval` rejects the agent as a caller.
- After each answer, code checks every currency amount against the tool results and the user's words. Anything not
  found is returned as `unverifiedAmounts` for the UI to flag. This catches invented amounts; it does not prove that a
  real amount was described correctly.
- Record and document text is labelled as data. The real protection against injected instructions is that no tool can move
  money without a person.
- Model and effort are set by `COPILOT_MODEL` (default `claude-opus-5-6`) and `COPILOT_EFFORT` (default `medium`).

Planned tools, by module: `compare_quotations`, `search_documents`, `generate_report`, `remember`, `forget`.

## Security and tenant isolation

1. The business and role come from the session and `memberships`, never from request input.
2. Postgres row-level security filters every table by a transaction-local setting. With no tenant set, queries return
   nothing. The app refuses to start its pool on a login that would bypass this.
3. Foreign keys between tenant tables include `business_id`, so a row can't reference another business.
4. The runtime role has no DELETE (except `memories`) and can update only status columns on posted money.
5. Box folders and Pinecone namespaces will be per business. Search hits are re-read from Postgres under the tenant's scope
   before anyone sees them.
6. Partner credentials stay in the Sprites gateway. The app needs only database and WorkOS secrets, held in environment
   variables. `.env` is git-ignored.
7. State-changing routes need a JSON content type (and a custom header for commands), which blocks cross-site form posts.

## Integration design

| Service | Use | Connection |
|---|---|---|
| Claude | Copilot | Either Claude connector: "Claude (linked billing)" or "Anthropic" (API key) |
| Deepgram | Recorded voice notes to text; optional spoken answers | `deepgram` connector: `POST /v1/listen` and `/v1/speak`, 8 MB limit. Live streaming is not supported, so voice is record-then-send |
| Box | Original files, one folder per business | `Box` connector (OAuth, one Box account for the whole app). Upload limit 50 MiB, download 64 MiB. It cannot delete or share files, and it is **not** limited to a folder, so TILLWISE must check a document belongs to the business before using its Box id |
| Pinecone | Vector per document chunk, one namespace per business | `Pinecone` connector (API key). Covers vectors, documents and hosted embeddings, so no second embedding provider. Paths look like `/indexes/{name}/query`. Document endpoints need `X-Pinecone-Api-Version: 2026-10` |
| WorkOS | Google sign-in, organisations | AuthKit SDK in the web app. Organisation maps to `businesses.workos_organization_id`. TILLWISE keeps its own roles |
| Sprites automations | Morning briefing, low-stock and overdue checks | Cron on the Sprite runs a script |
