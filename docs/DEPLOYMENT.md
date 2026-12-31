# Deployment

One Sprite runs everything: the web app, the agent, the scheduled work and Postgres. There is no second host.

## What runs on the Sprite

| Part | Where in the code | Runs as |
|---|---|---|
| Web app | `src/app` pages and components | The `http` service: `next start` on port 3000 |
| Business API | `/api/commands`, `/api/queries`, both generated from `src/modules/registry.ts` | Same process |
| Agent | `src/agent`: the loop, the tools, the check of every figure | Same process, so its connector calls leave from the Sprite |
| Scheduled work | `src/background`, started by `pnpm background:run` | A process of its own, started by a Sprite automation |
| Connectors | `src/integrations`, `src/storage/box.ts` | Calls to `http://sprite.internal/v1/gateway`, which adds the credential |
| Records | Postgres 18 | systemd service on the same disk |
| Files | Box, in `TILLWISE / Businesses / <reference>` | Through the Box connector |

The web app and the agent share a process because they share the rules: both reach the records only through the operations in
`registry.ts`, where role, approval, idempotency and audit are applied. Splitting them would add a network hop to guard and
no safety.

## Set up a Sprite

1. Install the Fly CLI, sign in, and create a Sprite. Node 26 is on it already.
2. On the Sprite: `sudo apt-get install -y postgresql`, create a database, and clone the repository into `~/TillWise`.
3. Write `~/TillWise/.env` from [`.env.example`](../.env.example), then `chmod 600 .env`. A production server needs `DATABASE_URL`,
   `MIGRATION_DATABASE_URL`, `APP_URL`, `STORAGE_PROVIDER` and the four WorkOS settings. The server names whatever is
   missing in its first log lines.
4. `pnpm install --frozen-lockfile && pnpm db:migrate && pnpm build`
5. From your own computer: `scripts/sprite-service.sh <sprite name>`. Use this script and not `sprite-env services create`: a
   service made on the Sprite did not survive a full stop.
6. Add the connectors in the Fly dashboard, each limited to this Sprite's name: Box, and as you like Gemini, Pinecone and
   Deepgram. To open the right form for Box, run `sprite-env connectors find box` on the Sprite and follow the `setup_url`.
7. On the Sprite, `pnpm connectors:check` lists what the app can reach, and `pnpm connectors:evidence` proves Box end to end.
8. WorkOS: follow [AUTH.md](AUTH.md).
9. Schedule the checks:

```bash
fly sprites automations create tillwise-checks -s tillwise --cron '12 6,18 * * *' --timezone Africa/Lagos \
  --exec --after sleep_if_woken --timeout 10m -- /bin/bash -lc 'cd /home/sprite/TillWise && pnpm -s background:run'
```

## Release a change

```bash
fly sprites exec -s tillwise -- bash -lc 'umask 077; sudo -u postgres pg_dump tillwise > ~/backups/before-$(date +%s).sql'
fly sprites exec -s tillwise -- bash -lc 'cd ~/TillWise && git pull --rebase && pnpm install --frozen-lockfile && pnpm db:migrate && pnpm build'
fly sprites services restart http -s tillwise
curl https://tillwise-caph4.sprites.app/api/health
```

The last answer names the commit that is running. To go back, check out the earlier commit, build and restart; migrations only
add, so older code runs on a newer database.

## Health, logs, stopping

- `GET /api/health` is public. It says whether the database answers, whether file storage and sign-in are set up, the commit
  and the uptime. It answers 503 if any of them is not ready. It does not call the connectors, which would cost quota:
  Settings → Connections shows those.
- Logs are one line of JSON each: `fly sprites services logs http -s tillwise`. Every request gets an id, which is in the
  `x-request-id` header, in an unexpected error on screen, and on each log line it caused. A copilot turn logs the tools used,
  drafts made and how it ended. What someone typed, what a document says and the values in a query are never logged.
- On start the server checks its settings and waits up to half a minute for Postgres.
- On `SIGTERM` it finishes open requests and what they left running, for up to 20 seconds. Work cut off after that is picked
  up by the next scheduled round.
- A command carries an idempotency key, so a repeated request records once.

## Sleep and wake

A Sprite sleeps after about 30 seconds without a request, and wakes for the next one. Measured on 31 December 2026:

| State | First answer |
|---|---|
| Asleep (memory kept) | 2.9 s |
| Stopped (processes gone) | 5.2 s |
| Cold (only the disk kept) | 7.2 s |

A timer inside the app would stop whenever the Sprite sleeps. That is why scheduled work is a **Sprite automation**, which wakes
the Sprite, runs, and lets it sleep again. It was started against a cold Sprite and finished.

## Scheduled checks

Twice a day, at 6:12 and 18:12 Lagos time, for every business that has not switched them off:

| Check | What it does |
|---|---|
| Daily summary | Yesterday's sales, and what needs the owner today |
| Low stock | Products at or under the reorder level |
| Overdue customers | Who is past their terms, and by how long |
| Supplier bills | Late, or due within seven days |
| Documents | Reads files whose reading was cut off, indexes what waits, counts what needs a person |
| Monthly report | Makes last month's business summary and files the PDF in Box. Once a month, and not if nothing was recorded |

- **Once each.** One row for each business, check and day. The evening round only does what the morning missed or failed, up to
  five tries.
- **Observable.** Settings → Scheduled checks shows each result, when it ran and any failure. The round ends with exit code 1 if
  anything failed, which the automation shows.
- **Limited.** The checks see what the owner sees, and `operations.ts` refuses any change to the business records. Staff and
  managers see only the results their role allows.
- **Quiet.** Nothing is emailed or messaged to anybody. That would need the owner to set it up and agree, and is not built.

Limits: the times are the same for every business, whatever its time zone; and checks do not run while the Fly account is out of
credit.

## Cost

The Sprite is on Fly's free plan. Without a payment card, that plan is a one-time credit which runs out or expires; see
[Fly's pricing](https://fly.io/docs/about/pricing/). Gemini, Box, Pinecone and Deepgram are on their free plans.
