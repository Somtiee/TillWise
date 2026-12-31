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
| Fly.io Sprite deployment | Working. App, agent, scheduled work and Postgres run on one Sprite with a public URL. Starting again after sleep, a stop and a cold stop was tried on 2026-12-31, and a lost service definition was fixed. See [DEPLOYMENT.md](DEPLOYMENT.md) |
| Scheduled checks, by a Sprite automation | Working. Rounds ran on the live Sprite on 2026-12-31, one from a cold stop. They send nothing to anyone |
| WorkOS sign-in | Working. A real Google sign-in on the live site completed on 2026-12-28 and that account created its business. Sign-in by emailed code and sign-out were also checked on the live site that day |
| Box: folders, upload, versions, download, checks, moving files in | Working. On 2026-12-29 files uploaded on the live site were found in Box unchanged and downloaded again, in the demo shop. Missing files and refused permissions were tried against a stand-in only. See [DOCUMENTS.md](DOCUMENTS.md) |
| Pinecone: indexing and search by meaning | Working. On 2026-12-29 nine demo documents were indexed on the live site and found by meaning, and Gemini answered three questions from them, naming the document. Off for a real business until its owner agrees |
| Search inside documents by number and words, with the passage and page | Working on real files, covered by tests. Checked on the live site on 2026-12-29, in the demo shop: a search showed the passage and page, and Gemini answered a question from an invoice, naming the file and page |
| Deepgram | Working on the live site: the owner used the recorder and the read-aloud on 2026-12-31, and the log shows both succeeding. Four earlier recordings were refused as corrupt; recording in one piece instead of 250 ms slices ended that |
| WorkOS team invitations | Built and tested against a stand-in only. No real invitation has been sent. The link in the email needs the "Initiate login URI" set in the WorkOS dashboard, see [AUTH.md](AUTH.md) |

## Left for later

Nothing here is promised in the submission.

- Reading pictures and scans.
- A choice of time for each business's checks, and messages outside the app when an owner asks for them.
- A memory of what the owner has told the operations manager, beyond the records and saved conversations.
- A real team invitation, end to end.
