# QA report, 31 December 2026

Live means https://tillwise-caph4.sprites.app, signed in with Google, in the demo shop. Local means the same code on a test machine
with the development sign-in.

| What | Where | Run | Passed |
|---|---|---|---|
| Automated tests, against a real Postgres | Local | 328 | 328 |
| Every page at 1440, 1024, 768 and 390 pixels: loads, no error, no sideways scroll | Live | 108 | 108 |
| Buying: quotations, comparison, order, approval, part delivery, invoice, payment | Live | 26 | 26 |
| Spreadsheet import | Live | 9 | 9 |
| Reports and papers as PDF, Excel, CSV and ZIP | Live | 8 | 8 |
| Copilot, drafts and approval, duplicates, access, refused uploads, signed-out requests | Live | 29 | 29, one after a second look (below) |
| Documents: upload, fake PDF refused, copy caught, reading, review, linking, bill, download | Live | 14 | 14, one after a second look (below) |
| Onboarding, then products, part-paid sale, balance, expense, ledger, export, return | Local, desktop and phone | 24 | 24 |
| Restart: after sleep, stop and cold stop | Live | 3 | 3, after the fix below |

Two checks failed at first through the test itself, not the app. The duplicate check counted an expense left by an earlier run: each
run had recorded one, as it should. The download was cancelled by the test browser; fetched directly, the file came back
byte for byte the same. When the desktop and phone journeys ran at the same moment in one business, one opened the other's sale;
run one after the other, both pass. One automated test passed its five-second limit while the machine was busy, so the suite was
made faster. No test was removed or loosened.

## The owner's journey, step by step

| | Step | Result |
|---|---|---|
| 1–2 | Landing page, Google sign-in | Passed live on 28 December. Signed-out visitors are sent to sign-in |
| 3 | Onboarding | Passed locally today; live on 28 December by the owner |
| 4–9 | Products, opening stock, part-paid sale, stock, balance, expense | Passed |
| 10–14 | Supplier, quotation, comparison, purchase order, goods received | Passed live |
| 15–17 | Upload, Box, indexing | Passed live. See [INTEGRATION-REPORT.md](INTEGRATION-REPORT.md) |
| 18–19 | Copilot question; an action drafted, then approved by a person | Passed live with Gemini |
| 20–22 | Financial report, PDF and Excel, invoice | Passed live |
| 23 | Audit trail | Passed live |

## Defects found and fixed today

**Critical**

1. After a full stop of the Sprite the site answered 502 and stayed down: the service had been registered in a way that does not
   survive. Registered through Fly instead, and tried from a warm and a cold stop. The site was down for about a minute.
2. The built-in answers could draft a wrong payment from everyday wording: "sold 2 bags … paid 50000 by
   transfer" became a payment of ₦2.00, and "will pay by transfer tomorrow" became a payment received. A person still had to confirm
   each. A payment is now taken only from words that say it was received, and unclear amounts are asked about.

**Not critical**

3. The team page listed a person once for each of their businesses. They saw only their own entries.
4. The daily briefing counted unpaid sales and called them customers, and called every unpaid supplier bill nearly due.
5. The first scheduled round failed on its documents check, which was not allowed to refresh the search index.
6. The agreement to use voice did not say that supplier names are sent. It does now, and each owner is asked again.
7. Failed database queries wrote their values to the server log. They are cut off now.

8. Asked who owes money, Gemini added up one customer's late bills by itself. The figure check flagged the sum on screen, as it
   should. The lookup now gives each customer's and supplier's own totals; the same question then came back with no flag.
9. The recorder's bars hardly moved for a normal voice.
10. A new visitor could open the demo shop only after setting up a business. Onboarding now offers it first, and someone who
    took the demo can still set up their own business afterwards.
11. Opening a fresh demo shop could leave papers out. It stores three files at once, all three tried to make the same new Box folder, and Box
    said the name was taken before its list showed the folder. Seen on the live site: two of four papers were missing, so a search
    found nothing. Files that arrive together now share one request, and an unclear answer is asked about again. Two fresh shops
    opened on the live site afterwards had every paper stored and indexed, and opened in about six seconds.
12. One short failure of the Pinecone gateway (502) left a document out of the search by meaning until the next round. It is now tried a
    second time.
13. The boxes beside a person's abilities had different sizes.

## Known and open

- Demo first, then a business of one's own, was tried in a browser locally. On the live site it needs a Google account that has never
  signed in.
- Team invitations are tested against a stand-in. No real invitation email has been sent, because nobody asked for one.
- Pictures and scans are stored but not read. Their details are typed in.
- A model on a free plan is sometimes busy. TILLWISE then answers from the records by itself and says so.
- The automated tests use stand-ins for the partners. The live checks above are what covers the real services.
