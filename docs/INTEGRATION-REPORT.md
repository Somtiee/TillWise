# Integration test report: Box through the Sprites connector

Made on the production Sprite on 31 December 2026 with `pnpm connectors:evidence`. File names, contents, Box ids, account names
and keys are left out.

| | |
|---|---|
| Connector | Box |
| Sprite | `tillwise`, reference `default/tillwise` |
| Result | Passed |

| Step | Result | Time (UTC) | Took |
|---|---|---|---|
| Discovery, `sprite-env connectors find box` | `connected` to api.box.com, scope `root_readwrite`, allowed Sprites `{"name_prefix":"tillwise"}`. The gateway's instructions say to send no authorization header, because it attaches the credential | 2026-12-31T15:09:18.846Z | 93 ms |
| This Sprite may use it, `GET /v1/gateway/list` | Listed under `connections`, not under `restricted` | 2026-12-31T15:09:18.939Z | 138 ms |
| Upload a file | Box stored 62 bytes | 2026-12-31T15:09:19.078Z | 2095 ms |
| Ask Box what it holds | Box reports the fingerprint of the file that was sent (SHA-1 538f78b417a5…) | 2026-12-31T15:09:21.173Z | 247 ms |
| Download it again | Byte for byte the same | 2026-12-31T15:09:21.420Z | 587 ms |
| Upload a newer version | The newer version is served | 2026-12-31T15:09:22.007Z | 1668 ms |
| Find the document uploaded in TILLWISE | Box holds a file with the same fingerprint as the one uploaded in the app (SHA-1 926bddb86d13…) | 2026-12-31T15:09:23.675Z | 1902 ms |
| Look for a Box credential on the Sprite | None among the 61 setting names the app can see. The app calls `sprite.internal` and sends no authorization header | 2026-12-31T15:09:25.577Z | 0 ms |

Errors: none.

## The same document, seen from both sides

1. At 15:09:06 UTC a sample quotation (1,684 bytes) was uploaded on https://tillwise-caph4.sprites.app, in the demo shop, by its
   signed-in owner. TILLWISE answered `stored`.
2. TILLWISE asked Box about it (`GET /api/documents/<id>/original`): store `box`, folder `TILLWISE / Businesses / <reference> / Other`,
   1,684 bytes.
3. At 15:09:23 UTC the script above, which knew only the file's SHA-1 from the computer it was uploaded from, found a file with
   that fingerprint in Box.
4. The document was open in TILLWISE, with its supplier, number, dates and total read from page 1 and waiting for a check.

## What the Sprite knows

The app sends no authorization header to Box and has no setting for a Box key. The gateway's own instructions say why: "Do not add an
authorization header: the gateway attaches the credential." The connector is allowed for Sprites whose name starts with
`tillwise`.

## Other connectors, on the live site

| Connector | Last real use that was checked | What was seen |
|---|---|---|
| Gemini | 31 December, in the demo shop | Answered from `business_summary` with the recorded total and no unverified amount. Drafted a credit sale that waited for a person |
| Pinecone | 31 December, in the demo shop | "who pays for transport of the goods" found the agreement whose word is "haulage" |
| Deepgram | 31 December | Speech to text and read aloud, both tried by the owner and confirmed in the log |

WorkOS is used for sign-in through its own SDK, not through a connector. No connector for it is claimed.

## Do it again

On the Sprite, in `~/TillWise`:

```bash
pnpm connectors:evidence
```

Add `--find <sha1>` to look for a document uploaded in TILLWISE.
