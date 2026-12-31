# Hack-mas 2026 submission

Copy from here. Entries close at midnight Pacific time on Friday 1 January 2027, which is 8:59 in the morning in Lagos on Saturday
2 January.

## Links

| | |
|---|---|
| Live app | https://tillwise-caph4.sprites.app |
| Code | https://github.com/Somtiee/TillWise |
| Demo video | `tillwise-demo.mp4`, 2 minutes 4 seconds, with captions. Add the address of the post that carries it |
| Tutorial | `tillwise-tutorial.mp4`, the whole app from sign-in to monthly report. Add its YouTube address |

## One or two sentences

TILLWISE is an AI operations manager for small shops, living on one Fly Sprite. Tell it what happened, by voice or text: it drafts the
sale, reads your invoices from Box, compares suppliers and shows the records behind every figure, and it changes nothing until
a person says yes.

## Longer description

Most small shops run on a notebook, a chat history and somebody's memory. TILLWISE keeps the sales, stock, customers, suppliers and
papers of a shop in one place, and puts an agent on top that works from all of it.

- **Say it.** "Sold three bags of rice to Bright Canteen, they have not paid yet." Deepgram writes it down, the agent drafts the sale,
  and a preview shows what would change: the balance, the stock, the sales. A person confirms, or it does not happen.
- **Ask it.** "Who owes us money, and how late are they?" The model picks what to look up. The database does the sums. Every amount in
  an answer is checked against the records it came from, and one that does not match is flagged.
- **File it.** Invoices, quotations and contracts are kept in Box through a Fly connector. TILLWISE reads them, shows the page each
  detail came from, and finds them by meaning with Pinecone: ask who pays for transport and it finds the haulage clause.
- **Buy with it.** It lines up quotations by total, delivery and price for each product, then drafts the purchase order. Only the
  owner can approve it.
- **Let it watch.** Twice a day an automation wakes the Sprite, looks over late customers, low stock, supplier bills and unread
  papers, files the monthly report in Box, and lets the Sprite sleep again.

## How it is built

One Sprite runs the web app, the agent and Postgres. The agent has its own loop: Gemini proposes, and TILLWISE's operations layer
checks the role, asks for approval where money or stock is touched, refuses repeats and writes the audit trail. No tool exists that
approves anything. Businesses are kept apart by row-level security in the database. Next.js, TypeScript, Drizzle.
See [ARCHITECTURE.md](ARCHITECTURE.md) and [DEPLOYMENT.md](DEPLOYMENT.md).

## Partners

| Partner | Used for | Through | Evidence |
|---|---|---|---|
| Fly.io | The Sprite, its public address, connectors and automations | | [DEPLOYMENT.md](DEPLOYMENT.md) |
| Box | Every document's file, its versions, and the monthly report | Sprites connector | [INTEGRATION-REPORT.md](INTEGRATION-REPORT.md) |
| Pinecone | Search by meaning, one namespace for each business | Sprites connector | [INTEGRATION-REPORT.md](INTEGRATION-REPORT.md) |
| Deepgram | Speech to text, the spoken briefing, and the voices in the video | Sprites connector | [VOICE.md](VOICE.md) |
| Gemini | Understanding questions and drafting entries | Sprites connector | [COPILOT.md](COPILOT.md) |
| WorkOS | Google sign-in with AuthKit | Its own SDK, not a connector | [AUTH.md](AUTH.md) |

## Features

Products and stock with a movement history; sales, part payments, returns, invoices and receipts; expenses and accounts; customers with
terms, balances, enquiries and complaints; suppliers, quotations, comparison, purchase orders, deliveries and bills; documents with
reading, review and search; reports as PDF, Excel and CSV; spreadsheet import; reminders; owner, manager and staff roles with
approvals; an audit trail; a demo shop that can be made fresh; scheduled checks; phone, tablet and desktop, light and dark.

## Known limits

- Pictures and scans are stored but not read.
- Team invitations through WorkOS were tested against a stand-in, not with a real email.
- Scheduled checks run at 6:12 and 18:12 Lagos time for every business, and message nobody.
- Everything is on free plans. A busy model means a plainer answer from the records, and it says so.

## Post

> Small shops run on a notebook, a chat history and somebody's memory.
>
> So I built TILLWISE, an AI operations manager on one @flydotio Sprite. Say what you sold and it drafts it. Nothing is saved until you
> say yes.
>
> Box, Pinecone, Deepgram and Gemini, all through connectors.

That is under 280 characters without a link. Put the video in the post and the live link in the first reply.

## Before you submit

- [x] The code is public, with setup steps, and no key in it or in its history
- [x] The live app answers and starts again by itself
- [x] The agent runs on the Sprite and uses a connector: [the evidence](INTEGRATION-REPORT.md)
- [x] Demo shop for judges: sign in with Google, then "Try a demo shop"
- [ ] Post the video on X, tagging @flydotio
- [ ] Send the form on the Hack-mas page with the code link, the post and the sentences above
