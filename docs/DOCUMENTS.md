# Documents, imports and reports

## Where files live

Everything known about a document is in Postgres (`documents`, `document_extractions`, `document_chunks`, `document_links`). Only the
bytes live in a store, behind `FileStore` in `src/storage/types.ts`: `put(file) → id` and `get(id) → bytes`. A document
remembers which store it is in, so new files can start going somewhere else while old ones stay readable.

| Setting | Meaning |
|---|---|
| `STORAGE_PROVIDER` | `local` or `box`. Required in production. Without it nothing can be uploaded, and the screens say so |
| `STORAGE_DIR` | Folder for `local`. Put it **outside** the app folder in production, so a deploy never touches it |
| `BOX_FOLDER_ID` | Folder in Box that holds the `TILLWISE` folder. `0`, the top folder, by default |
| `MAX_UPLOAD_MB` | Largest file, 20 by default, never above 49 |

### Local disk

Files are named by random ids inside a folder per business, written to a temporary name first and then moved into place, so
a cut-off upload never looks like a stored file. It is **only as safe as one disk**. The documents page tells managers this.
While production uses it:

- back up `STORAGE_DIR` together with the database (`pg_dump` alone does not contain the files);
- never delete the folder to free space.

### Box

`src/storage/box.ts` keeps the original files in Box through the Sprites connector. The gateway adds the Box credential, so none is ever in the app, and
the connection's address is looked up from the gateway each time, so no connector id is written down.

**Status: working.** On 29 December 2026, on the live site and in the demo shop: four files were uploaded through TILLWISE and found in Box with the same
SHA-1 as the originals, one was downloaded again unchanged, and five files were moved from the server's disk. A newer version of a test file was added and the earlier one could
still be read. Tried only against a stand-in: a file deleted in Box, a revoked connection and a refused permission.

Files go to `TILLWISE/Businesses/TW-<12 letters and digits>/` and then `Invoices`, `Receipts`, `Supplier-Quotations`, `Purchase-Orders`,
`Delivery-Notes`, `Financial-Reports` or `Other`. The reference comes from the business's id and says nothing about who it is. A file is named
after the original, with the end of the document's id in brackets.

- **Postgres decides what a file is and whose it is.** A Box id is only where the bytes are. Nobody can browse Box from TILLWISE, and a file is only
  fetched for a document already found under the business's own scope.
- Every upload is compared with Box's own SHA-1, and every download with the SHA-256 taken when the file arrived.
- A new revision of a report goes up as a new version of the same file.
- A file that was deleted in Box, or that Box no longer lets TILLWISE see, is reported as such. Its details, text and history stay readable.
- Settings, "Connections" shows the state, the permission, the last upload, the last file opened and the last problem, without any credential. From there
  a manager can check that every file is still in its folder, and the owner can copy files kept on the disk into Box. The disk copies are kept.

**Permission.** The connector asks Box for `root_readwrite`: read and write everything in the account, even for a download. It cannot be limited to a
folder. Use a Box account made only for TILLWISE, never one with private files in it. The connector does not pass on deleting, sharing or account settings.
It takes at most 50 MiB up, form included, so TILLWISE stops at 49 MB, and 64 MiB down.

To connect another account:

1. Make a free Box account for TILLWISE alone.
2. Follow the link under Settings, "Connections", sign in to that account, and allow only this Sprite.
3. On the Sprite run `pnpm connectors:check --try-box`. It sends a tiny file, reads it back, adds a newer version and says whether the earlier one can
   still be read. Stored copies of earlier report revisions rely on that. The connector cannot delete, so the test file stays in a folder of its own, `TW-000000000000`.
4. Set `STORAGE_PROVIDER=box`, restart, and upload one file in the demo shop.

Box ends a connection that has not been used for 60 days. Connect it again with the same account.

## What is accepted

PDF, DOCX, XLSX, CSV, TXT, JPG, PNG and WebP. `src/documents/inspect.ts` checks the extension, the type the browser claims and the actual
contents, and all three must agree. Programs, macros, archives that unpack to something huge, and empty files are refused. The original name is
kept as a label only; it never becomes a path. Downloads are always sent as attachments with `nosniff`, so nothing inside a file can run as a page, and
previews are drawn from the bytes.

The same file twice is caught by its SHA-256. The person is shown the first copy and can keep both.

## Status

`uploading → uploaded → queued → processing → awaiting review → approved → linked`, or `failed`, which can be read again. A link
settles the status, and removing the last one returns it to approved.

## Reading

Text comes from PDFs with real text (`pdfjs-dist`), DOCX (`mammoth`), XLSX (`read-excel-file`) and CSV (`csv-parse`).
`src/documents/find.ts` then looks for the supplier, number, dates, lines and totals by the labels beside them. These are rules, not AI, so an unusual
layout will leave fields empty. Every value keeps the page and the words it came from.

**Pictures and scans are not read.** They wait in the queue, say so, and can be typed in by hand. A vision service plugs in by
implementing `DocumentReader` in `src/documents/read.ts`.

What was read is a proposal. A person checks it (`review_document`), and even then nothing reaches the books: "Record this invoice"
opens the normal invoice form with the values filled in.

## Searching inside documents

`search_documents` puts three ways of looking together, and says for every result which of them found it:

1. **Exact number**: an invoice number, reference or barcode in the question.
2. **Same words**: Postgres full-text search over the text, the names and the details.
3. **Similar meaning**: Pinecone, when it is connected and allowed for this business.

The first two always work. A result carries the passage, its page or sheet and a link to the document. Prices are never taken from a passage that looks similar:
`find_supplier_invoice`, `find_customer_receipt` and `compare_uploaded_quotations` read the figures taken from each file, and say when no person has
checked them.

### Pinecone

**Status: working.** On 29 December 2026, on the live site and in the demo shop, nine documents were indexed and found by meaning: "transport charge" finds a
contract that says "delivery fee", and "holiday policy", which no document mentions, finds nothing. Asked from another business, the same documents were refused.

Pinecone always returns the nearest passages, however far away they are. `NEAR_ENOUGH` and `SHARE_OF_BEST` in `src/modules/document-search.ts` leave out the far ones. They were set
from 15 questions about nine documents, so look at them again when there are more.

`src/integrations/pinecone.ts` makes one index (`PINECONE_INDEX`, `tillwise-documents` by default) in which Pinecone itself turns text into vectors. The free
Starter plan allows 100 namespaces in an index, so 100 businesses.

- **One namespace per business** (`biz-<id>`), and a search names exactly one. A match is only an id: the text is then read from Postgres under
  the signed-in person's scope and role. A passage of another business is therefore stopped twice, and the tests plant one to prove it.
- TILLWISE asks Pinecone not to keep the words, only the vectors with the kind and date of the document.
- A real business's documents are sent only after its owner agrees under Settings, "Connections" (`src/documents/search-terms.ts`). Switching it off
  tells Pinecone to delete that namespace. The demo shop, which is invented, needs no yes.
- What a file says is data. It reaches a model only inside a tool result, which the prompt says never to obey, and no tool can confirm a change.

| Status | Meaning |
|---|---|
| Not indexed yet | Stored, and waiting |
| Indexing | Being sent now |
| Indexed | Can be found by meaning |
| Needs indexing again | Its details or text changed since |
| Indexing failed | The document's page says why, and "Try again" repeats it |

Indexing starts by itself after a file is read or its details change. It never holds up an upload, and a failure never harms the document.

## Imports

Upload → choose the sheet and heading row → match columns → check every row → confirm. `src/imports/fields.ts` holds what each kind
takes, and `src/imports/check.ts` decides what each row becomes. One import is one transaction: all of it is saved or none of it.

- Rows are checked again at the moment of saving, and the save is refused if anything changed since the preview.
- A row is compared with existing records and with every row ever imported, so the same file twice adds nothing unless someone says so row by row.
- Rows with problems stay out and can be corrected on screen or downloaded as a CSV.
- Past sales and expenses count in reports and balances but move no stock and no account. See [ACCOUNTING.md](ACCOUNTING.md).
- At most 2,000 rows a time.

## Reports and papers

`src/reports/build.ts` turns records into one plain document, and the screen, the PDF, the spreadsheet and the CSV are all drawn from
it, so they cannot disagree. Totals come from the same functions as `business_summary`.

- **Making one freezes it.** The figures are stored with a number (`INV-000077`, `RPT-000012`). Making the same thing again gives the next
  revision and keeps the earlier one. Stock and balances are a moment in time, so each of those gets its own number.
- The report's page compares it with the records now, and says when they have moved on.
- CSV cells that a spreadsheet would run as a formula are written as text.
- "Save to documents" files the PDF in the vault.
