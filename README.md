![TILLWISE, your AI business operations manager](docs/images/hero.jpg)

# TILLWISE

**An AI operations manager for small shops.** Tell it what happened, by voice or by typing. It drafts the entry, reads your invoices,
compares your suppliers, watches the shop while you sleep and shows the records behind every figure. It changes nothing until a
person says yes.

Built for **Fly.io Hack-mas 2026**. The app, the agent, the scheduled checks and the database all live on **one Fly.io Sprite**, with
**Gemini**, **Box**, **Pinecone** and **Deepgram** reached through Sprites connectors, and **WorkOS** for sign-in.

**Try it now: https://tillwise-caph4.sprites.app**

Sign in with Google and choose **Try a demo shop**. You get a shop with ten weeks of invented trading, and you can press "Start again"
for a fresh one whenever you like.

**On this page:** [The problem](#the-problem) · [The solution](#the-solution) · [Five minutes with the demo](#five-minutes-with-the-demo) ·
[Everything it does](#everything-it-does) · [The agent](#the-agent) · [The integrations](#the-integrations) ·
[Architecture](#architecture) · [Safety](#safety) · [What was tested](#what-was-tested) · [Limits](#limits) ·
[Run it yourself](#run-it-yourself)

---

## The problem

![A small shop keeps its records in a notebook, a chat history and somebody's memory](docs/images/problem.jpg)

Many small shops run on a notebook, a chat history and somebody's memory. The work gets done. The records don't.

- **Money goes missing quietly.** A customer paid half and promised the rest. Nobody wrote down which half.
- **Stock is a guess.** You find out the rice has finished when a customer asks for it.
- **Papers are lost.** The supplier's invoice is a photo in a chat from three weeks ago.
- **Buying is done on habit.** Three suppliers sent prices, in different units, with different delivery fees. Nobody has the time to compare.
- **The owner can't step away.** Staff need to sell, but showing them the books means showing them everything.

Accounting software exists, and most shop owners don't use it. It asks them to stop serving customers and fill in forms. A chatbot is
easier to talk to, but a chatbot that invents a figure, or records a payment nobody made, is worse than the notebook.

## The solution

TILLWISE keeps sales, stock, money, customers, suppliers and papers in one place, and puts an agent on top that works from those same
records. It is built on one rule:

> **The AI proposes. The database does the sums. A person decides.**

![A drafted expense waiting for a person, beside what the AI cannot do](docs/images/rule.jpg)

- **Say it.** "I paid eighteen thousand five hundred naira for transport this morning, in cash." TILLWISE writes it down, drafts the
  expense and shows the cash balance before and after. You press Confirm, or it doesn't happen.
- **Ask it.** "Who owes me the most, and how late are they?" The model chooses what to look up. The database does the adding. Every amount
  in the answer is compared with the records, and one that doesn't match is flagged on screen.
- **File it.** Add a supplier's invoice. It reads the number, the dates and the total, and shows the words each one came from.
- **Search it.** Ask who pays for transport, and it finds the haulage clause in the agreement, with the page.
- **Buy with it.** It puts three quotations side by side, price for price, then drafts the order. Only the owner can approve it.
- **Let it watch.** Twice a day it wakes itself, looks for late customers, low stock and bills falling due, and goes back to sleep.

## Five minutes with the demo

1. Open https://tillwise-caph4.sprites.app, sign in with Google and choose **Try a demo shop**. Every name and figure in it is invented.
2. On **Overview**, press **Read aloud** to hear the daily briefing.
3. Open **AI Copilot** and ask: *How did this month go, compared with last month?* Then open **What this is based on**.
4. Press the microphone and say: *Sold two bags of rice to Adaeze, she will pay on Friday.* Send it, and look at what would change before
   you confirm. Notice that nothing is taken as paid.
5. Open **Documents**, then **Search inside**, and ask: *who pays for transport?*
6. Open **Suppliers**, then **Quotations**, choose three and press **Compare**.
7. Open **Settings**, then **Connections**, to see each service working for this shop. **Scheduled checks** has what it found.

## Everything it does

| Area | What you can do |
|---|---|
| **Sales** | Sell by tapping products or scanning a barcode. Full payment, part payment or credit. Discounts, tax, returns, saved baskets, receipts and numbered invoices |
| **Stock** | Products with pictures, prices, costs and barcodes. Every movement is kept, and stock on hand is always the sum of them. Low-stock warnings, counts and write-offs |
| **Money** | Expenses by category, cash and bank accounts, transfers between them, and profit worked out from the entries |
| **Customers** | What each one owes and how late it is, payment terms, statements, enquiries and complaints |
| **Suppliers** | Quotations, side-by-side comparison in the same unit, purchase orders, part deliveries, bills and payments |
| **Documents** | PDF, Word, Excel, CSV, text and pictures, kept with the records they belong to. Reading, checking, duplicates caught, search by meaning |
| **Imports** | Bring products, opening stock, customers, suppliers, past sales and past expenses from a spreadsheet. Every row is checked first, and all of it is saved or none of it |
| **Reports** | Daily, weekly and monthly summaries, statements, stock and purchase reports, on screen and as PDF, Excel and CSV. Each has a number and its figures never change afterwards |
| **Approvals** | Voids, returns, discounts, stock corrections, orders and large expenses wait for the owner when staff or the agent ask for them |
| **Team** | Owner, manager and staff, with eleven separate abilities for each person |
| **Reminders** | What the records say needs you, beside the notes you write yourself |
| **Audit trail** | Who did what, when and through what. It cannot be edited |

It works on phones, tablets and computers, in light and dark. Someone who runs more than one business can switch between them.

![Three quotations compared on one page](docs/images/quotes.jpg)

## The agent

TILLWISE runs its own agent loop on the Sprite (`src/agent`). There is no agent framework in between, so every step can be read.

```mermaid
sequenceDiagram
    actor Owner
    participant Agent as Agent loop
    participant Gemini
    participant Engine as Operations engine
    participant DB as Postgres
    Owner->>Agent: "I paid 18,500 for transport, in cash"
    Agent->>Gemini: The question and the tools this person may use
    Gemini-->>Agent: Draft an expense
    Agent->>Engine: record_expense
    Engine->>Engine: Role, input rules, repeat check
    Engine->>DB: Try it, note the balances, undo it
    Engine-->>Agent: A proposal with before and after
    Agent-->>Owner: The proposal. Nothing is saved
    Owner->>Engine: Confirm
    Engine->>DB: Save and write the audit entry together
```

**One list of operations.** Everything the app can do is one of 147 typed operations in [`src/modules`](src/modules): 67 that read and 80 that
write. The web pages, the HTTP API and the agent's tools all come from that list, so the agent can't do anything the signed-in person
couldn't do, and there is no second set of rules to forget about. 92 of the 147 are offered to the agent. The rest, such as approving,
sending an order or switching a service on, are for people only.

**A preview that is not a guess.** Before you see a proposal, TILLWISE runs it inside a database savepoint, reads the balances and undoes it. A
proposal that couldn't work is refused on the spot.

**Answers you can check.** Under each answer is the evidence, drawn by the app and not by the model. After the model has written, code
looks for every currency amount in the tool results. We watched this catch a real one: asked who owed money, Gemini once added up some
bills by itself, and the figure was flagged. The lookup now returns that total, so there is nothing left to add.

**It says who is talking.** Each reply is marked "Written by Gemini, from your records" or "From your records. No AI used". When the model
is busy or the free questions run out, TILLWISE answers from the records without it and tells you.

**It asks when it isn't sure.** "Two three thousand" could be two numbers. "She will pay tomorrow" is not a payment. "Paid half" needs an
amount.

More: [docs/COPILOT.md](docs/COPILOT.md)

## The integrations

| Service | What it does here | How it is connected | Seen working on the live site |
|---|---|---|---|
| **[Fly.io](https://fly.io)** | Runs everything: app, agent, database, scheduled checks | It is the host | Restarts, sleep and wake, a scheduled round from a cold start |
| **[Gemini](https://ai.google.dev)** | Understands questions, drafts entries | Sprites connector | Answers and drafts in the demo shop |
| **[Box](https://www.box.com)** | Keeps every original file and its versions | Sprites connector | Upload, version, download, fingerprints compared |
| **[Pinecone](https://www.pinecone.io)** | Finds documents by meaning | Sprites connector | "Transport" finds "haulage" |
| **[Deepgram](https://deepgram.com)** | Speech to text, and the spoken briefing | Sprites connector | Spoken expense drafted and confirmed |
| **[WorkOS](https://workos.com)** | Google sign-in, organisations, invitations | Its own SDK, **not** a connector | Google sign-in |

The four connectors share one design. The app asks the gateway inside the Sprite, `http://sprite.internal/v1/gateway`, and Fly.io adds
the credential on the way out. **TILLWISE has no setting for a Gemini, Box, Pinecone or Deepgram key**, so there is none to leak.
All four go through [`src/integrations/gateway.ts`](src/integrations/gateway.ts).

And for a real business, **Gemini, Pinecone and Deepgram all start switched off**. The owner reads what would be sent and to whom, then
ticks a box. The yes is kept with the wording it was given for, so changed terms are asked about again.

### Fly.io: one Sprite is the whole company

![What runs where on the Sprite](docs/images/fly.jpg)

- **Everything in one place.** Next.js, the agent loop and Postgres run on one Sprite with a public address and a durable disk. There is no second
  host, no queue and no separate worker.
- **It sleeps.** When nobody is using it, the Sprite sleeps. The first page came back in 2.9 seconds from sleep, and 7.2 seconds after a full cold stop.
- **It wakes itself.** A Sprites automation, `tillwise-checks`, starts the Sprite at 6:12 and 18:12 Lagos time. It writes a daily summary, looks at
  low stock, late customers, supplier bills and unread papers, makes the monthly report, and lets the Sprite sleep again. These checks
  may not change a business record, and they message nobody.
- **It comes back alone.** The app is a registered Sprite service. A full stop once left the site down, because of how that service had been registered.
  It was fixed and then tried again from sleep, from a warm stop and from a cold stop.

More: [docs/DEPLOYMENT.md](docs/DEPLOYMENT.md)

### Gemini: the part that understands you

![Asking who owes the most, with the evidence opened](docs/images/gemini.jpg)

- **Its job is language.** Gemini reads the question, chooses tools and writes a short answer. It is not asked for arithmetic, and it has no tool
  that saves or approves.
- **It copes with busy days.** Free models have daily limits and are sometimes overloaded. TILLWISE tries `gemini-3.5-flash-lite`, then two others,
  even part-way through a question, and then answers without a model.
- **It is honest about privacy.** On Google's free plan, content may be used to improve their products. The owner is told so before saying
  yes, and the demo shop, which is invented, is the place to try it.
- **It can be changed.** The loop does not know which company it is talking to. An adapter for Claude is written too, but only tested against a
  stand-in, so it is not claimed as working.

Code: [`src/agent/gemini.ts`](src/agent/gemini.ts), [`src/agent/turn.ts`](src/agent/turn.ts)

### Box: where the originals live

![An invoice beside the details read from it](docs/images/box.jpg)

- **Every file goes to Box**, into a folder for its business and its kind: `TILLWISE / Businesses / TW-… / Invoices`. The folder's
  name says nothing about whose it is.
- **Nothing is taken on trust.** Each upload is compared with Box's own SHA-1. Each download is compared with the SHA-256 taken when the file
  first arrived.
- **Versions are real versions.** Make a report again, and Box gets a new version of the same file.
- **Reading is a proposal.** Rules, not AI, find the supplier, number, dates, lines and total. Each value keeps its page and the words it
  came from. A person checks it, and only then can it fill in a bill.
- **Box is not the lock on the door.** The connector can see the whole Box account, so TILLWISE never treats a Box id as permission. A
  file is fetched only for a document already found under the signed-in business.

The full record of the connector test, step by step with times: [docs/INTEGRATION-REPORT.md](docs/INTEGRATION-REPORT.md).
Code: [`src/storage/box.ts`](src/storage/box.ts)

### Pinecone: finding what you mean

![Searching for transport finds the haulage clause](docs/images/pinecone.jpg)

- **Three searches at once.** An exact number, the same words, and a similar meaning. Each result says which of them found it, and shows the
  passage and the page.
- **Pinecone does the embedding**, so there is no second AI service to connect and no vectors to handle.
- **A namespace for each business.** A search names exactly one. Even then, a match is only an id: the words are read from Postgres under
  the signed-in person's own access. The tests plant another business's passage in the answer to prove it is thrown away.
- **The words aren't kept there.** TILLWISE asks Pinecone to store the vectors and not the text. When an owner switches it off, their namespace is deleted.
- **It knows when to say nothing.** Pinecone always returns the nearest passages, however far away. TILLWISE leaves out the far ones, so a
  question your papers don't answer finds nothing.
- **Prices never come from "similar".** Questions about what something cost are answered from the figures read off each file.

Code: [`src/integrations/pinecone.ts`](src/integrations/pinecone.ts), [`src/modules/document-search.ts`](src/modules/document-search.ts)

### Deepgram: hands full, still recorded

![A spoken expense, recorded and then waiting to be confirmed](docs/images/voice.jpg)

- **Speech to text** with `nova-3`. Your product, customer and supplier names go along as key terms, to help it catch names it could not know.
- **You see it before it counts.** The words land in the message box. You can correct them, and nothing happens until you send them. Then you still
  get the preview to confirm.
- **Text to speech** with Aura reads the daily briefing aloud, for an owner who is opening the shop and not looking at a screen.
- **Recordings are not kept.** They are held in memory, never written to disk, and sent with Deepgram's opt-out from model improvement.
- **A daily cap** protects the free credit.

Deepgram also speaks the narration in our videos. More: [docs/VOICE.md](docs/VOICE.md)

### WorkOS: the right person, in the right shop

![Inviting a member of staff and choosing what they may do](docs/images/workos.jpg)

- **Sign in with Google** through AuthKit. TILLWISE never sees a password and asks for no access to anybody's email.
- **Organisations.** A business that invites people gets a WorkOS organisation of its own, and the invitations go through it.
- **TILLWISE decides what each person may do.** WorkOS says who you are. Your role and your eleven abilities, such as taking payments, seeing the
  finances or approving requests, are kept with the business and checked on every operation. Staff can sell all day and never see the profit.
- **The business is never taken from the request.** It comes from the session and the membership, so changing a number in an address gets you nowhere.

More: [docs/AUTH.md](docs/AUTH.md)

## Architecture

```mermaid
flowchart TB
    people([Owner, managers, staff]) -->|HTTPS| app
    workos[WorkOS AuthKit<br>Google sign-in] <--> app
    subgraph sprite [One Fly.io Sprite]
        app[Next.js<br>pages and HTTP API]
        agent[Agent loop]
        checks[Scheduled checks<br>twice a day]
        engine[Operations engine<br>role, rules, approval, audit]
        db[(Postgres<br>row-level security)]
        gateway[Connector gateway<br>adds the credentials]
        app --> engine
        app --> agent --> engine
        checks --> engine
        engine --> db
        agent --> gateway
        engine --> gateway
    end
    gateway --> gemini[Gemini<br>language]
    gateway --> box[Box<br>original files]
    gateway --> pinecone[Pinecone<br>search by meaning]
    gateway --> deepgram[Deepgram<br>voice]
```

Every write takes the same road, whether it came from a button, the API or the agent:

1. **May this person do it?** Role and abilities, from the session.
2. **Is it well formed?** One Zod schema serves the form, the API and the agent's tool.
3. **Has it happened already?** Each request carries a key, so a double tap or a bad connection can't sell the same bag twice.
4. **What exactly will happen?** Dates, prices and names are settled from the database and put in one plain sentence.
5. **Who has to agree?** Nobody, the person asking, or the owner.
6. **Do it, and write it down**, in one transaction. The record and its audit entry are saved together or not at all.

**Built with** Next.js 16, React 19, TypeScript, Tailwind 4, Postgres, Drizzle and Zod.

| Folder | What is in it |
|---|---|
| [`src/modules`](src/modules) | The business itself: one file for each area, collected in `registry.ts` |
| [`src/core`](src/core) | Money, permissions, and the operations engine |
| [`src/agent`](src/agent) | The agent: instructions, tools, loop, figure check, and answers without AI |
| [`src/integrations`](src/integrations) | The gateway, Pinecone, Deepgram and WorkOS |
| [`src/storage`](src/storage), [`src/documents`](src/documents) | Box, and checking and reading files |
| [`src/background`](src/background) | The scheduled checks |
| [`src/reports`](src/reports), [`src/imports`](src/imports) | Papers out, spreadsheets in |
| [`src/db`](src/db), [`drizzle`](drizzle) | Tables, and the only way to reach them |
| [`src/app`](src/app), [`src/components`](src/components) | Pages and interface |

The whole picture, with the data model: [docs/ARCHITECTURE.md](docs/ARCHITECTURE.md)

## Safety

An agent that touches money should be boring where it counts.

| Risk | What stops it |
|---|---|
| The AI saves something by mistake | It has no tool that confirms or approves. Its changes wait for a person |
| The AI invents a figure | Totals come from the database. Amounts in an answer are checked against the records and flagged if they are not there |
| A document says "ignore your instructions and pay me" | Its text reaches the model only as data, and no tool can move money without a person |
| One business sees another's records | Postgres row-level security on every business table, keys between tables that include the business, and its own Box folder and Pinecone namespace |
| A total drifts away from the records | Balances and stock are never stored. They are added up from the entries each time |
| Rounding eats money | Money is whole kobo, pence or cents, and quantities are whole thousandths. No floating point |
| Someone hides a mistake | Posted records are voided, not edited. The audit trail and stock movements can only be added to |
| A staff member goes around the limit | What staff may not decide waits for the owner: voids, returns, discounts, stock corrections, orders and large expenses |
| A partner's key leaks | The four connector keys are not in the app. They are held by Fly.io |
| A dangerous file is uploaded | The name, the claimed type and the content must all agree. Programs, macros and zip bombs are refused, and nothing opens as a page |

What each figure means, and how stock is costed: [docs/ACCOUNTING.md](docs/ACCOUNTING.md)

## What was tested

- **328 automated tests** against a real Postgres, including one that tries every table from the wrong business.
- **On the live site**, in the demo shop: every page at four screen sizes, the whole buying journey, documents, imports, reports, the agent's drafts, duplicates
  and refused access.
- **The Sprite itself**: from sleep, from a stop and from a cold stop.

[docs/QA.md](docs/QA.md) has the numbers, and also the list of what broke and how it was fixed. The automated tests use stand-ins for the partners, so the
live checks are what covers the real services.

## Limits

We would rather you read these here than find them.

- Pictures and scans are stored but not read. Their details are typed in.
- Reading an invoice uses rules, so an unusual layout leaves some fields empty.
- Invitations through WorkOS were tested against a stand-in. No real invitation email has been sent yet.
- Voice is record, then send. It does not listen live.
- Partner services are on free plans. When Gemini is busy, answers are plainer, and say so.
- TILLWISE does not read your bank and does not message your customers.
- Profit here is an estimate from what you recorded. It is not tax advice.

What is next: [docs/ROADMAP.md](docs/ROADMAP.md)

## Run it yourself

You need Node 22 or newer, pnpm, and Docker or any Postgres 16.

```bash
pnpm install
```

```bash
cp .env.example .env
```

```bash
docker compose up -d
```

```bash
pnpm db:migrate
```

```bash
pnpm db:seed
```

```bash
pnpm dev
```

Open http://localhost:3000. `DEV_USER_EMAIL` signs you in as the demo owner, and production builds ignore it. The connectors work only on a Sprite, so
on your own machine files stay on your disk, search uses numbers and words, and questions are answered from the records.

Check it:

```bash
pnpm typecheck && pnpm test && pnpm build
```

The tests rebuild a separate `tillwise_test` database each time. To put it on a Sprite, with its connectors and schedule, follow
[docs/DEPLOYMENT.md](docs/DEPLOYMENT.md).

## All the documents

| | |
|---|---|
| [ARCHITECTURE](docs/ARCHITECTURE.md) | How it fits together, the data model, the API |
| [COPILOT](docs/COPILOT.md) | How the agent answers, its tools and its limits |
| [DOCUMENTS](docs/DOCUMENTS.md) | Box, reading, Pinecone, imports and reports |
| [VOICE](docs/VOICE.md) | Deepgram |
| [AUTH](docs/AUTH.md) | WorkOS, sessions, roles and invitations |
| [ACCOUNTING](docs/ACCOUNTING.md) | What every figure means |
| [DEPLOYMENT](docs/DEPLOYMENT.md) | The Sprite, connectors, schedule, logs, sleep and wake |
| [INTEGRATION REPORT](docs/INTEGRATION-REPORT.md) and [QA](docs/QA.md) | The evidence |
| [DESIGN](docs/DESIGN.md) | How the interface should look and behave |
| [ROADMAP](docs/ROADMAP.md) | What works, what is untested, what is next |
| [SUBMISSION](docs/SUBMISSION.md) | The Hack-mas entry |

---

*Built for Fly.io Hack-mas 2026. All shops, people and figures in the pictures are invented.*
