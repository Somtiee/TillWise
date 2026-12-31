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
| Operations manager in test mode (answers, evidence, drafts with previews, history) | Working from real records without AI, covered by tests. Questions, drafts, cancel, confirm and history passed on the live site on 2026-12-29, in the demo shop. See [COPILOT.md](COPILOT.md) |
| Gemini, through the Sprites `gemini` connector | Working. On 2026-12-29 it answered real questions on the live site, in the demo shop, on Google's free plan: its figures were checked against the records, and it drafted an expense that waited for a person. Free models are sometimes too busy, so TILLWISE moves between three |
| Each business's own yes or no to AI | Working and covered by tests. On the live site only the demo shop uses a model |
| Claude: adapter, tool loop, streaming, failure states | Tested against a stand-in server only. No connector attached and no real call yet: it needs a paid Claude organisation, which the owner has not authorised |
| Sprites connector gateway | Working. Its list is read on the real Sprite, and Gemini is called through it |
| Business engine: products, stock ledger, sales, returns, payments, expenses, accounts, transfers, deliveries, taxes | Working on real records, covered by tests. See [ACCOUNTING.md](ACCOUNTING.md) |
| Procurement: quotations and comparison, purchase orders with owner approval, part deliveries, supplier invoices, debts and payables, enquiries, attention list | Working on real records, covered by tests. The owner journey passed on the live site on 2026-12-28, in the demo shop |
| Interface for all of the above, with printing and CSV export | Working. The owner journey was run in a browser at desktop and phone size |
| Document vault: upload, checks, reading, review, links, search, ZIP | Working on real files, covered by tests. The upload, review, link and bill journey passed on the live site on 2026-12-28, in the demo shop. New files are kept in Box. Pictures and scans are stored, not read. See [DOCUMENTS.md](DOCUMENTS.md) |
| Spreadsheet imports: products, opening stock, customers, suppliers, past sales, past expenses | Working, covered by tests. A product import passed on the live site on 2026-12-28; the other kinds were tested locally |
| Reports and papers as PDF, XLSX and CSV | Working from real records. Totals are tested against the database. Monthly report, invoice, statement, order and ZIP made on the live site on 2026-12-28 |
| Public page | Live. Illustrations are labelled sample data |
| Fly.io Sprite deployment | App and Postgres run on a Sprite with a public URL. The owner's journey (products, a part-paid sale, stock, expense, finance, ledger, export, return) passed there on 2026-12-28, in the demo shop. Connectors attached so far: Gemini (2026-12-29), Box and Pinecone (2026-12-30), Deepgram (2026-12-31). Restart after idling not tested |
| WorkOS sign-in | Working. A real Google sign-in on the live site completed on 2026-12-28 and that account created its business. Sign-in by emailed code and sign-out were also checked on the live site that day |
| Box: folders, upload, versions, download, checks, moving files in | Working. On 2026-12-29 files uploaded on the live site were found in Box unchanged and downloaded again, in the demo shop. Missing files and refused permissions were tried against a stand-in only. See [DOCUMENTS.md](DOCUMENTS.md) |
| Pinecone: indexing and search by meaning | Working. On 2026-12-29 nine demo documents were indexed on the live site and found by meaning, and Gemini answered three questions from them, naming the document. Off for a real business until its owner agrees |
| Search inside documents by number and words, with the passage and page | Working on real files, covered by tests. Checked on the live site on 2026-12-29, in the demo shop: a search showed the passage and page, and Gemini answered a question from an invoice, naming the file and page |
| Deepgram | Working. Attached to the tillwise sprite on 2026-12-31. A real `/v1/listen` call through the sprite gateway transcribed Deepgram's "Life moves pretty fast" sample that day, and a real `/v1/speak` call returned 24 KB of valid MP3 (aura-2-thalia-en). The owner journey through the TILLWISE recorder on the live site is still to be done |

## Next: prove the Sprite (biggest risk, do this first)

1. ~~Create the Sprite~~, add the ~~Gemini, Box, Pinecone~~ and Deepgram connectors, with access limited to that Sprite's name or label.
2. ~~Install Postgres and the app on it~~, then run `pnpm connectors:check`. It lists the connectors the Sprite can use and asks each
   connected model provider for its list of models, which is free.
3. ~~Have one real copilot conversation.~~

## Then, in order

| Step | Outcome | Prize |
|---|---|---|
| 02 WorkOS and deployment | ~~Google sign-in~~, ~~create a business~~, invite the team, public URL | WorkOS |
| 03 Copilot | ~~Tools, evidence, previews, saved chats, test mode~~. A real conversation with Gemini on the Sprite. Left: business memory | Main prize |
| 04 Document vault | ~~Vault, text extraction, imports~~. ~~Search and answers that cite the file and page~~. ~~Box and Pinecone~~. Left: read pictures | Box, Pinecone |
| 05 Voice | Record a voice note, transcribe with Deepgram, send to the copilot | Deepgram |
| 06 Business engine | ~~Products, stock, sales, returns, expenses, accounts, finance, ledger, export~~ | |
| 07 Suppliers | ~~Deliveries, payments, what is owed, quotation comparison, purchase orders~~ | |
| 08 Reports and briefings | ~~Report centre and papers~~. Left: scheduled morning briefing | Box |
| 09 Submission | Demo data, video, description, final security review | |

If time runs short, cut from 07 and 08 first. Steps 02 to 05 are the demo.
