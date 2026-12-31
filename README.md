# TILLWISE

Your AI business operations manager: sales, expenses, stock, customers, suppliers and paperwork in one
workspace, with a copilot that works from the same records you do. Built for Fly.io Hack-mas 2026.

**Try it:** https://tillwise-caph4.sprites.app. Sign in with Google and choose "Try a demo shop" for ten weeks of invented trading.

It runs on one Fly Sprite: the app, the agent, scheduled checks and Postgres. Box, Pinecone, Deepgram and Gemini are reached through
Sprites connectors, so the app holds none of their keys. WorkOS AuthKit handles sign-in.

- [Architecture](docs/ARCHITECTURE.md): how it fits together, data model, tools, security rules
- [Operations manager](docs/COPILOT.md): how it answers, test mode, switching a model on
- [Accounting](docs/ACCOUNTING.md): what every figure means and how stock is costed
- [Deployment](docs/DEPLOYMENT.md): the Sprite, connectors, schedule, logs, sleep and wake
- [Box connector evidence](docs/INTEGRATION-REPORT.md) and [QA report](docs/QA.md)
- [Submission](docs/SUBMISSION.md): description, partners, features, limits
- [Roadmap and integration status](docs/ROADMAP.md): what works, what is untested, what is next

## Run it locally

Needs Node 22+, pnpm and Docker (or any Postgres 16).

```bash
pnpm install
cp .env.example .env
docker compose up -d
pnpm db:migrate
pnpm db:seed
pnpm dev
```

Open http://localhost:3000. `DEV_USER_EMAIL` signs you in as the demo owner; production builds ignore it.

## Check it

```bash
pnpm typecheck
pnpm test
pnpm build
```

Tests run against real Postgres and rebuild a separate `tillwise_test` database each time.
