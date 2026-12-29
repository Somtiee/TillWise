# The operations manager (copilot)

It answers from the business's own records, shows what each answer rests on, and drafts entries for a person to confirm. It works
with or without an AI model.

## Status, checked on the live Sprite on 29 December 2026

| Question | Answer |
|---|---|
| Is there a Claude connector to use? | Fly.io offers two: "Claude (linked billing)" and "Anthropic" (API key). Neither has been set up |
| Is one connected to this Sprite? | No. The gateway lists 0 connected and 0 restricted |
| Has a real Claude answer been tested? | No. It would cost money, and the owner has not authorised that |
| What answers now? | Test mode: TILLWISE itself, from the records, with no model |

The adapter for Claude is written and tested against a stand-in server only.

## Who is answering

Every reply says which of these it is:

| Label on screen | `engine` | Meaning |
|---|---|---|
| Written by Claude, from your records | `model` | A model wrote it. Its tool results are shown underneath, built by the app |
| From your records. No AI used | `records` | `src/agent/records.ts` matched the question to a plan, called the tools and put the figures in a sentence |
| Test mode reply. No AI used | `test` | A question back, or a fixed reply such as "I can't answer that one" |

`providerStatus()` in `src/agent/provider.ts` is the one place that decides whether a model is in use. The screens read it from
`GET /api/copilot` and never guess. Its states:

| State | When |
|---|---|
| Connected | The gateway lists the connector as ready. If the switch below is off, nothing is sent to it |
| Not configured | There is no connector, or no model is named |
| Access restricted | The connector exists but its policy leaves this Sprite out, or the gateway answered 403 |
| Provider unavailable | The gateway did not answer, or the link has run out and must be renewed |
| Usage limit reached | The provider answered 402, or its monthly spending limit was reached |
| Temporary provider failure | Busy, rate limited or timed out |

A failure is remembered for five minutes or until the next answer. The person can always try again or press "Answer without AI".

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

**Another provider** needs the same Messages interface and a connector of its own: `COPILOT_PROVIDER=compatible` with the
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
