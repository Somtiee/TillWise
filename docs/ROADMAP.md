# Roadmap

Hack-mas runs 26 December 2026 to 1 January 2027. Submission needs a source link, a demo link and a short description.

## Integration status

"Working" means a real call to the real service has succeeded.

| Integration | Status |
|---|---|
| Postgres: schema, isolation, approvals, audit | Working, covered by tests |
| Copilot loop, tools, streaming | Tested against a stand-in server only. No real Claude call yet |
| Sprites connector gateway | Written from Fly's docs, tested against a stand-in only |
| Fly.io Sprite deployment | Not started |
| WorkOS sign-in | Not started. Production refuses all sign-ins until it exists |
| Box, Pinecone, Deepgram | Not started |

## Next: prove the Sprite (biggest risk, do this first)

1. Create the Sprite and set up the Claude connector, with access limited to that Sprite's name or label.
2. Install Postgres and the app on it, then run `pnpm connectors:check`. It lists the connectors the Sprite can use and makes a
   free call to Claude. This also settles whether Box and Pinecone have catalogue connectors.
3. Have one real copilot conversation.

## Then, in order

| Step | Outcome | Prize |
|---|---|---|
| 02 WorkOS and deployment | Google sign-in, create a business, invite the team, public URL | WorkOS |
| 03 Copilot screen | Chat with approval cards and unverified-amount warnings, business memory | Main prize |
| 04 Document vault | Upload to Box, extract text, index in Pinecone, cited answers | Box, Pinecone |
| 05 Voice | Record a voice note, transcribe with Deepgram, send to the copilot | Deepgram |
| 06 Entry screens | Sales, expenses, stock and customers without the copilot | |
| 07 Suppliers | Purchases, receiving stock, quotation comparison | |
| 08 Reports and briefings | Monthly report filed to Box, scheduled morning briefing | Box |
| 09 Submission | Demo data, video, description, final security review | |

If time runs short, cut from 07 and 08 first. Steps 02 to 05 are the demo.
