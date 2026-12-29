# The operations manager (copilot)

It answers from the business's own records, shows what each answer rests on, and drafts entries for a person to confirm. It works
with or without an AI model.

## Status, checked on the live Sprite on 29 December 2026

| Question | Answer |
|---|---|
| Is a model connected? | Yes: Google Gemini, on a free key held by Fly.io's `gemini` connector, limited to this Sprite |
| Has it really answered? | Yes, in the demo shop: sales and worries, slow stock, who to chase, and an expense drafted for a person to confirm. Its figures matched the records |
| Who uses it? | The demo shop. Every real business is off until its owner agrees |
| And Claude? | Written and tested against a stand-in only. It would cost money, and the owner has not authorised that |

## Who is answering

Every reply says which of these it is:

| Label on screen | `engine` | Meaning |
|---|---|---|
| Written by Gemini (or Claude), from your records | `model` | A model wrote it. Its tool results are shown underneath, built by the app |
| From your records. No AI used | `records` | `src/agent/records.ts` matched the question to a plan, called the tools and put the figures in a sentence |
| Test mode reply. No AI used | `test` | A question back, or a fixed reply such as "I can't answer that one" |

`providerStatus()` in `src/agent/provider.ts` is the one place that decides whether a model is in use. The screens read it from
`GET /api/copilot` and never guess. `businessStatus()` adds whether this business allows it. Its states:

| State | When |
|---|---|
| Connected | The gateway lists the connector as ready. If the switch below is off, nothing is sent to it |
| Not configured | There is no connector, or no model is named |
| Access restricted | The connector exists but its policy leaves this Sprite out, or the gateway answered 403 |
| Provider unavailable | The gateway did not answer, or the link has run out and must be renewed |
| Usage limit reached | The free questions or the monthly spending limit are used up. Questions are answered from the records until there are more |
| Temporary provider failure | Busy, rate limited or timed out |

A failure is remembered for five minutes or until the next answer. The person can always try again or press "Answer without AI".

## Each business decides

Nothing about a real business is sent to a model until its own owner has read what happens to it and ticked a box, under Settings, "AI
answers". `src/agent/terms.ts` holds the words they see and the check that every question passes.

- The yes is kept with the terms it was given for (`gemini-free`, `gemini-paid`, `claude`). Another provider or plan has to be asked about again.
- Only the owner can change it, both ways are in the audit log, and the copilot has no tool for it.
- The demo shop starts as a yes, because its records are invented.
- On Google's free plan, businesses in the EEA, Switzerland and the United Kingdom can't use it: Google requires the paid plan there.

## Switching Gemini on

Google's free plan costs nothing but is not private. In [Google's terms](https://ai.google.dev/gemini-api/terms) for unpaid use, content is used to improve its
products, people may read it, and personal or confidential information must not be sent. So it suits the demo shop. For a real shop, a paid
key is the right choice.

1. **Create a key** in [Google AI Studio](https://aistudio.google.com/api-keys), with billing left off. Google may ask the owner to verify the project by phone.
2. **Give it to Fly.io, not to TILLWISE.** Settings, Connections, "Open the Fly.io page". Paste the key there and allow only the `tillwise` Sprite.
3. **Check it for free**, on the Sprite: `pnpm connectors:check`.
4. **Turn it on** in the Sprite's `.env`: `COPILOT_PROVIDER=gemini`, and restart. If the project pays, add `COPILOT_GEMINI_PLAN=paid`.

One key serves every business, so they share its questions. When Google says there are none left, or `COPILOT_DAILY_LIMIT` is reached, TILLWISE
answers from the records and says so.

Google recommends its newer Interactions API, but the Sprites connector refuses it ("endpoint is not supported"), so the adapter uses
`streamGenerateContent`, with `store: false` so that no copy is kept in the project's logs.

**Which model.** Each free model has its own daily allowance and is sometimes too busy to answer. On 29 December 2026 `gemini-helium` allowed 20
requests a day, about five questions, and was often overloaded. `gemini-3.5-flash-lite` answered every time, so it goes first, then
`gemini-3.1-flash-lite` and `gemini-helium`. One can take over from another part-way through a question. On a paid plan, set
`COPILOT_MODEL=gemini-helium` for fuller answers.

## Switching Claude on

This costs money, so only the owner can decide it.

1. **Have a Claude organisation that pays Anthropic for the API** (prepaid credit or invoicing) at platform.claude.com. A Claude Pro or Max
   chat subscription is refused by Fly's linking page.
2. **Link it to the Sprite.** In TILLWISE: Settings, Connections, "Open the Fly.io page". An Admin or Billing member of the Claude
   organisation approves it. Set a low monthly spending limit on that page, and limit access to the `tillwise` Sprite.
3. **Check it for free**, on the Sprite: `pnpm connectors:check` lists the connector and asks Claude only for its list of models.
4. **Turn on the switch** in the Sprite's `.env`: `COPILOT_PROVIDER=claude`, and restart the app. Before this, a ready connector is not used.

Three things limit the cost: the monthly limit set when linking, `COPILOT_DAILY_LIMIT` (50 questions a day for the whole server, counted in the
database) and 12 steps a question. To stop, remove `COPILOT_PROVIDER` and restart.

The default model is `claude-opus-5-6`. Anthropic keeps its requests for 30 days, and does not offer that model with zero data retention. The
adapter turns on Anthropic's own fallback for questions a model declines.

The app holds no key, connector id or gateway address. It does not use a Claude Code sign-in, and must not: that belongs to a person.

**Changing provider** keeps every conversation. The new model is given earlier questions and answers in words, without the other's workings.

**Any other provider** needs the same Messages interface and a connector of its own: `COPILOT_PROVIDER=compatible` with the
`COPILOT_COMPATIBLE_*` settings in `.env.example`. None has been tried.

## Tools

Tools are generated from `src/modules/registry.ts`, so there is no second list to keep in step. What Prompt 07 asked for, and what does it:

| Asked for | Tool |
|---|---|
| get_sales_summary, get_expense_summary | `business_summary`, `compare_periods`, `daily_totals`, `list_sales`, `list_expenses` |
| get_cash_position | `list_accounts`, `business_summary` |
| get_inventory_status, get_low_stock_products | `stock_overview`, `list_products` (`lowStockOnly`), `product_performance`, `slow_products` |
| get_customer_balances, get_purchase_history | `customer_debts`, `list_customers`, `get_customer`, `list_sales` |
| get_supplier_payables | `supplier_payables`, `list_purchase_orders` |
| compare_supplier_quotations | `compare_quotations`, `quotation_price_history`, `last_prices_paid` |
| search_business_documents, retrieve_document_content | `list_documents`, `get_document`, `read_document_text`, `compare_documents` |
| search_documents, retrieve_document | The same names. They answer with the passage, its page and a link |
| find_supplier_invoice, find_customer_receipt, compare_uploaded_quotations | The same names. They use the figures read from each file, never a similar passage |
| index_business_document, reindex_document | The same names. They run at once, because they change no record |
| generate_business_report, prepare_invoice | `generate_report` |
| prepare_purchase_order | `create_purchase_order` (a draft) |
| prepare_customer_followup | `create_reminder` (`follow_up`), with the wording in the reply. TILLWISE sends no messages |

Every call goes through `callTool`: a known name, the tool's own input rules, then the signed-in person's business and role from the
session. Nothing in the arguments can change those. There is no tool for SQL, files or the server.

## Changes

A read, and a report for the business's own use, runs at once. Everything else becomes a proposal, whoever asked for it. The proposal shows
what it is, the records it touches, and each balance and stock level before and after. That preview is not a guess: `src/core/preview.ts`
runs the command inside a savepoint, compares the balances and undoes it. A proposal that could not work is refused there and then.
Confirming runs exactly the stored request, once. No tool confirms anything.

## Limits of test mode

- It understands a set of questions and ways of asking, not free conversation. It does not remember the question before.
- It lays out what a document says. It cannot summarise its wording.
- It can draft sales, expenses, payments, stock counts and losses, purchase orders, invoices and reminders. Other changes are made on their own pages.
