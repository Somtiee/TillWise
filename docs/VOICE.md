# Voice

TILLWISE uses Deepgram for two things: turning a spoken recording into text, and reading the daily briefing aloud. The connector is set up on Fly.io as a Sprites connector, so the key never lives on the app.

## Flow

1. The owner switches voice on in Settings → Connections and agrees to the terms that name Deepgram, what is sent, and what is kept (`src/agent/voice-terms.ts`).
2. In the copilot, the mic button records in the browser with `MediaRecorder`. The recording goes to `POST /api/voice/transcribe` with its own audio content-type and an `x-audio: 1` header. The body is held in memory, never on disk.
3. `src/integrations/deepgram.ts` calls `/v1/listen` on nova-3 with `mip_opt_out=true` (so Deepgram does not keep or train on the audio) and the product, customer, expense and supplier names this person may see as `keyterm` parameters (`src/modules/voice-vocabulary.ts`).
4. The transcript lands in the copilot box. The person edits it, sends it, and the copilot drafts an entry. Nothing is recorded until they confirm the preview .
5. For listening, the overview page's player hits `GET /api/voice/briefing`. It calls `daily_briefing` (`src/modules/briefing.ts`) for the text, then `/v1/speak` with aura-2-thalia-en, and caches the mp3 bytes for one minute per business so a browser retry does not spend credit twice.

## Guardrails

- A per-server **daily cap** (`VOICE_DAILY_MINUTES`, default 30) stops voice for the day when the free credit is at risk. It counts uses, not seconds: each recording and each reading takes a fixed share, however short it was. The count is kept server-side in `voice_use` behind an RLS-locked `app_count_voice()` function.
- Voice is **off** for a real business until the owner says yes. The demo shop is on by default because everything in it is invented.
- Recordings are **5 MB maximum** and read into memory. They never reach disk.
- Payments are not assumed. A price is not a payment, "she will pay tomorrow" drafts a sale on credit, "paid half" asks how much, and a sale that says nothing about money asks how it was paid. The built-in answers do this in `src/agent/records.ts`, with tests in `tests/voice.test.ts`. A model is told the same in its instructions (`src/agent/prompt.ts`), which is guidance and not a guarantee: the preview the person confirms always shows what is taken as paid.
- Approval still runs: a draft from voice goes through `prepare` and the usual preview, like a typed one.
- A number that could mean two things ("two three thousand") is not guessed. TILLWISE asks.

## Setup on Fly.io

1. Make a Deepgram account. Starter credit is given on sign-up; no card needed.
2. Create an API key for TILLWISE.
3. In TILLWISE, open Settings → Connections → Deepgram. Follow the panel to the Fly connector page, paste the key there, allow only this server to use it, and save.
4. Switch voice on in Settings → Connections for each business that wants it.

## Numbers in words

`src/agent/understand.ts` reads "twelve thousand", "two million three hundred thousand" and the like, so a sentence spoken into the mic gives the same draft a typed one would. Numbers in words are turned into digits first, and only in sentences that report something, so "the best one" stays as it is.
