# Krikbuzz Live

A production-grade real-time cricket match centre built for **India AI Open · Round 2**.

Krikbuzz Live pairs a deterministic cricket scoring engine and horizontally scalable native WebSocket hub with AI-generated ball commentary, grounded match Q&A, over-based predictions, and moderated stadium chat — designed around strict persistence-before-broadcast ordering and zero LLM-hallucinated statistics.

---

## Key Features

- **Live Broadcast Scoreboard & Ball-by-Ball Timeline** — Animated score focal point, CRR/RRR, target tracking, over-by-over recent delivery strip (`DOT`, `1`–`6`, `W`, `WD`, `NB`, `B`, `LB`), and deterministic batting/bowling scorecard.
- **Native WebSocket Streaming & Replay (`ws`)** — Authenticated `WS /ws?matchId=:id&since=:seq` hub with Redis Pub/Sub fan-out, temporary replay buffering, sequence deduplication, serialized per-client writes, heartbeat cleanup, backpressure handling, and `Origin` validation.
- **Deterministic Cricket Engine & Autonomous Simulator** — Stateless seeded delivery generator supporting dots, singles, doubles, triples, boundaries, wides, no-balls, byes, leg-byes, wickets, innings breaks, target chases, and indefinite looping with monotonically increasing `seq`. Admin-only control protected by distributed locking.
- **Over Predictions & Live Leaderboard** — Predict `0–5`, `6–10`, or `11+` runs for upcoming overs (`10 pts` exact, `3 pts` adjacent, `0` otherwise). Database unique constraints prevent duplicates, overs lock immediately on start, and idempotent transactional settlement broadcasts live rankings.
- **Moderated Stadium Fan Chat** — Real-time chat backed by a 5-message / 10-second rate limit (`HTTP 429`) and Gemini AI moderation (`HTTP 422` for abusive messages, never persisted or broadcast).
- **Non-Blocking AI Commentary & Grounded Ask the Match** — Post-ball commentary runs asynchronously after commit and broadcast (never blocking delivery). `POST /api/matches/:id/ask` computes verified statistics strictly from PostgreSQL, refuses speculative/prediction questions, and falls back deterministically during Gemini outages.
- **Dark-First Responsive UI** — Deep midnight-navy (`#07111F`) and electric-lime (`#B7F34A`) sports broadcast aesthetic with mobile bottom navigation, `tabular-nums`, keyboard-accessible tabs, `aria-live` updates, and `prefers-reduced-motion` support.

---

## Tech Stack

| Layer | Technologies |
| :--- | :--- |
| **Frontend (`apps/web`)** | Next.js 15 App Router, React 19, TypeScript, Tailwind CSS v4, Zustand, Framer Motion |
| **Backend (`apps/server`)** | Node.js, Express 5, TypeScript, native `ws`, Prisma ORM, PostgreSQL, Redis (`ioredis`), JWT, `bcryptjs`, Zod, Gemini API |
| **Shared (`packages/shared`)** | Shared TypeScript domain types, Zod validation schemas, and constants |

---

## Monorepo Layout

```text
krikbuzz-live/
├── apps/
│   ├── web/                # Next.js frontend (Vercel)
│   └── server/             # Express + native ws backend (Railway)
├── packages/
│   └── shared/             # Shared types, schemas & constants
├── docs/                   # Architecture, AI, deployment & QA reports
├── railway.json            # Railway build & healthcheck configuration
└── pnpm-workspace.yaml
```

---

## API Contract

| Protocol / Method | Endpoint | Auth | Description |
| :--- | :--- | :--- | :--- |
| `GET` | `/api/health` | Public | Database & Redis readiness probe (`503` if degraded) |
| `POST` | `/api/auth/signup` | Public | Register fan account (`role: "FAN"`, bcrypt, JWT) |
| `POST` | `/api/auth/login` | Public | Authenticate user and return JWT |
| `GET` | `/api/matches` | Public | List matches with deterministic score summaries |
| `GET` | `/api/matches/:id/balls?since=:seq` | Public | Replay persisted ball events strictly after `since` |
| `WS` | `/ws?matchId=:id&since=:seq` | JWT | Live event stream (`type: "ball"`, increasing `seq`) |
| `POST` | `/api/matches/:id/predictions` | Authenticated | Submit upcoming over prediction (`409` dup/locked) |
| `GET` | `/api/matches/:id/leaderboard` | Public | Ranked prediction leaderboard |
| `POST` | `/api/matches/:id/chat` | Authenticated | Send chat message (`429` rate limit, `422` moderation) |
| `POST` | `/api/matches/:id/ask` | Public | Grounded AI match Q&A backed by PostgreSQL stats |
| `POST` | `/api/matches/:id/simulate` | **Admin only** | Start, stop, or step autonomous ball simulator |

---

## Local Development

### Prerequisites
- Node.js `>= 20`
- `pnpm` `10.x`
- PostgreSQL (required)
- Redis (optional locally; falls back automatically to in-memory adapters when `REDIS_URL` is unset)

### Setup

```bash
pnpm install

# Configure environment files (never commit real secrets)
cp apps/server/.env.example apps/server/.env
cp apps/web/.env.example apps/web/.env.local

# Apply migrations and seed admin + demo match
pnpm --filter @krikbuzz/server prisma:migrate
pnpm --filter @krikbuzz/server prisma:seed
```

### Run

```bash
# Terminal 1 — Backend (http://localhost:4000)
pnpm dev:server

# Terminal 2 — Frontend (http://localhost:3000)
pnpm dev:web
```

---

## Quality Checks & Tests

```bash
pnpm build                              # Build shared, server (+ prisma generate), web
pnpm typecheck                          # TypeScript checks across all packages
pnpm lint                               # ESLint across monorepo
pnpm --filter @krikbuzz/shared test     # Shared schema tests (5/5)
pnpm --filter @krikbuzz/server test     # Server unit & integration tests (47/47)
pnpm --filter @krikbuzz/server test:ws-load  # 50-client WS load test (1,000 deliveries)
```

---

## Deployment

- **Backend (Railway):** Root directory `/`, reads [railway.json](railway.json), automatically runs `prisma migrate deploy` before `node dist/server.js`. Run `prisma:seed` once to initialize the `"demo"` match and admin account.
- **Frontend (Vercel):** Root directory `apps/web`, reads [apps/web/vercel.json](apps/web/vercel.json), configure `NEXT_PUBLIC_API_URL` and `NEXT_PUBLIC_WS_URL`.

---

## Documentation

- [Architecture & Engineering Rules](docs/architecture.md)
- [AI Prompts, Data Flow & Fallbacks](docs/ai.md)
- [Production Deployment Guide](docs/deployment.md)
- [Vercel Deployment Guide](docs/vercel-deployment.md)
- [UI/UX Transformation Report](docs/ui-ux-improvement-report.md)
- [Railway Deployment Fix Report](docs/railway-deployment-fix-report.md)
- [Production Authentication Debugging Report](docs/production-authentication-debugging-report.md)
- [Production Match Initialization Report](docs/production-match-initialization-report.md)
