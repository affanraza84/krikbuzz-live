# Krikbuzz Live — System Architecture

> Real-time cricket match centre engineered for **India AI Open · Round 2**.

## 1. High-Level System Architecture

```mermaid
flowchart LR
  subgraph Client["Client (apps/web · Vercel)"]
    UI["Next.js 15 App Router + Tailwind v4 + Zustand + Framer Motion"]
    WSClient["Native WebSocket Client (lastSeq tracking & replay)"]
  end

  subgraph Backend["Backend Cluster (apps/server · Railway)"]
    API["Express 5 REST API + Zod + JWT + RBAC"]
    WSHub["Native ws Hub (/ws)"]
    Sim["Autonomous Ball Simulator (Admin only, distributed lock)"]
    AI["Gemini AI Services (async commentary, moderation, grounded Q&A)"]
  end

  subgraph Data["Data & Coordination Layer (Railway Managed)"]
    PG[("PostgreSQL (Prisma ORM)\nSource of Truth")]
    Redis[("Redis (ioredis)\nPub/Sub, Locks & Rate Limits")]
  end

  UI -->|HTTPS REST| API
  WSClient <-->|"WSS /ws?matchId=:id&since=:seq"| WSHub
  API --> PG
  API --> Redis
  Sim -->|1. Atomic txn: Ball + Outbox + Match| PG
  Sim -->|2. Publish after commit| Redis
  Redis -->|3. Fan-out to all nodes| WSHub
  WSHub -->|Historical replay seq > since| PG
  Sim -.->|4. Non-blocking fire-and-forget| AI
  API -->|Moderation / Q&A| AI
  AI -.->|Persist commentary| PG
  AI -.->|Broadcast commentary event| Redis
```

---

## 2. Database Entity Relationship Diagram

```mermaid
erDiagram
  User ||--o{ Prediction : submits
  User ||--o{ PredictionResult : earns
  User ||--o{ ChatMessage : posts
  Match ||--o{ Player : fields
  Match ||--o{ Ball : records
  Match ||--o{ Prediction : accepts
  Match ||--o{ PredictionResult : settles
  Match ||--o{ ChatMessage : hosts
  Match ||--o{ Commentary : generates
  Match ||--o{ EventOutbox : publishes
  Ball ||--o| Commentary : describes
  Prediction ||--o| PredictionResult : resolves
```

### Key Integrity Constraints
- `Ball`: `@@unique([matchId, seq])` guarantees strict monotonic ordering and idempotent replay.
- `Prediction`: `@@unique([matchId, innings, overNumber, userId])` prevents duplicate predictions even under concurrent requests.
- `PredictionResult`: `predictionId @unique` guarantees idempotent settlement with zero double-scoring.
- `Commentary`: `ballId @unique` and `@@unique([matchId, seq])` prevent duplicate AI commentary on retries.

---

## 3. WebSocket Reconnection & Replay Algorithm

1. Client connects to `WSS /ws?matchId=:id&since=:lastSeq&token=:jwt`.
2. Server validates `Origin` (against `CORS_ORIGIN`), verifies JWT, and subscribes to Redis Pub/Sub channel `match:<id>:events` **before** querying PostgreSQL.
3. Any live event arriving while the DB query is in flight is buffered in `client.replayBuffer`.
4. Server queries `Ball WHERE matchId = :id AND seq > :since ORDER BY seq ASC`.
5. Historical balls are written sequentially through the client's serialized `writeQueue`.
6. Buffered live events are sorted by `seq ASC`, deduplicated against `client.lastSentSeq`, and flushed after replay.
7. Slow consumers (`bufferedAmount > 1 MiB` or replay buffer overflow) are closed with code `1013`.
8. Periodic `ping`/`pong` heartbeat terminates stale sockets and cleans up Redis subscriptions.

---

## 4. Core Architectural Trade-Offs & Design Decisions

- **Why PostgreSQL is the source of truth:** All scores, overs, wickets, sequence numbers, predictions, and chat rows are durably committed in PostgreSQL transactions. Restarts never lose deliveries or reset `seq`.
- **Why Redis is used for cross-instance coordination:** Separate `command`, `publisher`, and `subscriber` connections power `RedisEventBus` fan-out, `RedisSimulatorLock` (single simulator owner per match), and `RedisRateLimiter` (5 messages / 10s across replicas).
- **Why AI commentary is asynchronous:** Ball persistence and WebSocket broadcast never wait on external LLM latency or outages. Deterministic fallback commentary runs cleanly if Gemini is unavailable or times out.
- **Why statistics are computed in backend TypeScript (not by an LLM):** Every score, run rate, top scorer, and bowling figure is aggregated strictly from persisted PostgreSQL rows. Gemini only formats verified JSON facts and refuses speculative/prediction questions.
- **Why chat moderation runs before persist/broadcast:** Abusive messages return HTTP `422` and never enter PostgreSQL or the WebSocket stream.
- **Why the simulator loops indefinitely with atomic `seq`:** `Match.lastSeq` increments monotonically inside `prisma.$transaction` across overs, innings breaks, and demo match resets.

---

## 5. Scaling to 100,000 Concurrent Fans

**Primary bottlenecks at 100k concurrent WebSocket connections:**
1. Single Node.js process file descriptors & memory per socket.
2. PostgreSQL connection pool contention if 100k reconnecting clients hit `getBallsSince` simultaneously.
3. Fan-out CPU serialization cost (`JSON.stringify` per client).

**Evolution path:**
1. Horizontally scale stateless WS gateway nodes behind a Layer 4/7 load balancer using Redis Pub/Sub (or Kafka/NATS JetStream for higher throughput).
2. Pre-serialize each ball JSON string once per node instead of per client.
3. Serve recent replay windows (`last 200 balls`) from a Redis sorted set (`ZRANGEBYSCORE`), falling back to PostgreSQL read replicas only for deep history.
4. Put jittered exponential backoff on client reconnects to avoid thundering-herd replay spikes.

---

## 6. AI Usage Log

- **Runtime AI features (Gemini `gemini-3.8-flash`):**
  1. Async single-line ball commentary (`apps/server/src/ai/commentary.ts`) with strict output validation and deterministic fallback.
  2. Fan chat moderation (`apps/server/src/lib/moderation.ts`) with 4s timeout, JSON schema parsing, and deterministic regex fallback.
  3. Grounded Ask the Match Q&A (`apps/server/src/ai/askMatch.ts`) receiving only backend-calculated `VerifiedMatchStats`.
- **AI-assisted engineering:** Development, architectural scaffolding, test generation, debugging, and documentation were produced iteratively with AI assistance and verified through automated tests (`pnpm build`, `typecheck`, `lint`, `shared` & `server` test suites, and live HTTP/WS/PostgreSQL checks).
