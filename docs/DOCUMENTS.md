# Documents, imports and reports

## Where files live

Everything known about a document is in Postgres (`documents`, `document_extractions`, `document_chunks`, `document_links`). Only the
bytes live in a store, behind `FileStore` in `src/storage/types.ts`: `put(file) → id` and `get(id) → bytes`. A document
remembers which store it is in, so new files can start going somewhere else while old ones stay readable.

| Setting | Meaning |
|---|---|
| `STORAGE_PROVIDER` | `local` or `box`. Required in production. Without it nothing can be uploaded, and the screens say so |
| `STORAGE_DIR` | Folder for `local`. Put it **outside** the app folder in production, so a deploy never touches it |
| `BOX_FOLDER_ID` | Folder in Box for new files. `0` is the top folder |
| `MAX_UPLOAD_MB` | Largest file, 20 by default, never above 50 |

### Local disk

Files are named by random ids inside a folder per business, written to a temporary name first and then moved into place, so
a cut-off upload never looks like a stored file. It is **only as safe as one disk**. The documents page tells managers this.
While production uses it:

- back up `STORAGE_DIR` together with the database (`pg_dump` alone does not contain the files);
- never delete the folder to free space.

### Box: ready to connect, not yet proven

`src/storage/box.ts` follows Box's documented upload (`POST /files/content`, multipart, `attributes` before `file`) and download
(`GET /files/:id/content`). It has run against a stand-in server in the tests and **never against real Box**. No Box
credential is ever in the app: the Sprites connector adds it. Before switching:

1. Attach the Box connector to the Sprite and confirm it is listed: `pnpm connectors:check`.
2. Make a folder for TILLWISE in Box and put its id in `BOX_FOLDER_ID`.
3. Confirm the connector forwards multipart uploads to `/files/content`. Box normally serves uploads from
   `upload.box.com`, and Fly's documentation does not say how the connector maps that. This is the main unknown.
4. Confirm a download comes back whole. Box answers with a redirect to a short-lived address on another host, which the Sprite's network
   must allow.
5. Set `STORAGE_PROVIDER=box`, upload one PDF in the demo shop, open it again and compare its fingerprint.
6. Files already on disk stay there and keep working. Moving them is a separate job that does not exist yet.

The connector takes at most 50 MiB up and 64 MiB down, and it cannot delete. It is not limited to a folder, so a Box id proves nothing about
who owns a file: `locateFile` always finds the document under the business's own scope first.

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
