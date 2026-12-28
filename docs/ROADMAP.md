# Roadmap

Hack-mas closes **before midnight PST on Friday 1 January 2027**. Checked against https://fly.io/hackmas/ on 28 December:

- The project must be an agent that runs on a Sprite and uses at least one connector, built during Hack-mas.
- Post it on X, Bluesky, LinkedIn or Reddit with a short demo, tagging @flydotio, then submit the code link, demo link and a
  sentence or two about it.
- Partner prizes: Box $1,500, Pinecone AirPods Pro 3, WorkOS M5Stack StopWatch, Deepgram Startup Program.
- The page asks for a "personal agent", so the pitch should lead with one owner and their operations manager.

## Integration status

"Working" means a real call to the real service has succeeded.

| Integration | Status |
|---|---|
| Postgres: schema, isolation, approvals, audit | Working, covered by tests |
| Copilot loop, tools, streaming | Tested against a stand-in server only. No real Claude call yet |
| Sprites connector gateway | Written from Fly's docs, tested against a stand-in only |
| Business engine: products, stock ledger, sales, returns, payments, expenses, accounts, transfers, deliveries, taxes | Working on real records, covered by tests. See [ACCOUNTING.md](ACCOUNTING.md) |
| Procurement: quotations and comparison, purchase orders with owner approval, part deliveries, supplier invoices, debts and payables, enquiries, attention list | Working on real records, covered by tests. Journey run in a browser on a local copy on 2026-12-28 |
| Interface for all of the above, with printing and CSV export | Working. The owner journey was run in a browser at desktop and phone size |
| Documents page | Labelled sample data only. No module behind it yet |
| Reports page | Month totals are real. Generated reports are labelled sample data |
| Public page | Live. Illustrations are labelled sample data; paperwork and reports are marked "Coming next" |
| Fly.io Sprite deployment | App and Postgres run on a Sprite with a public URL. The owner's journey (products, a part-paid sale, stock, expense, finance, ledger, export, return) passed there on 2026-12-28, in the demo shop. No connector attached yet. Restart after idling not tested |
| WorkOS sign-in | Working. A real Google sign-in on the live site completed on 2026-12-28 and that account created its business. Sign-in by emailed code and sign-out were also checked on the live site that day |
| Box, Pinecone, Deepgram | Not started |

## Next: prove the Sprite (biggest risk, do this first)

1. Create the Sprite and add the Claude, Box, Pinecone and Deepgram connectors, with access limited to that Sprite's name or label.
2. Install Postgres and the app on it, then run `pnpm connectors:check`. It lists the connectors the Sprite can use and makes a
   free call to Claude.
3. Have one real copilot conversation.

## Then, in order

| Step | Outcome | Prize |
|---|---|---|
| 02 WorkOS and deployment | ~~Google sign-in~~, ~~create a business~~, invite the team, public URL | WorkOS |
| 03 Copilot | Screen built and tested against a stand-in. Left: a real conversation on the Sprite, saved chats, business memory | Main prize |
| 04 Document vault | Upload to Box, extract text, index in Pinecone, cited answers | Box, Pinecone |
| 05 Voice | Record a voice note, transcribe with Deepgram, send to the copilot | Deepgram |
| 06 Business engine | ~~Products, stock, sales, returns, expenses, accounts, finance, ledger, export~~ | |
| 07 Suppliers | ~~Deliveries, payments, what is owed, quotation comparison, purchase orders~~ | |
| 08 Reports and briefings | Monthly report filed to Box, scheduled morning briefing | Box |
| 09 Submission | Demo data, video, description, final security review | |

If time runs short, cut from 07 and 08 first. Steps 02 to 05 are the demo.
