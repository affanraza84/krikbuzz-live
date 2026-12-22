# Krikbuzz Live — Production Debugging Report

> **Date:** 2026-12-22  
> **Production Backend:** `https://krikbuzzserver-production.up.railway.app`  
> **Production WebSocket:** `wss://krikbuzzserver-production.up.railway.app/ws`  
> **Repository:** `https://github.com/affanraza84/krikbuzz-live`  
> **Railway CLI in this environment:** Not installed (`NO_RAILWAY_CLI`) — Railway logs and dashboard env vars cannot be modified from here.

---

## 1. Exact Root Cause of `POST /api/auth/login` HTTP 500

**Root Cause:** **PostgreSQL is unreachable (`database: "down"`) from the deployed Railway `@krikbuzz/server` container.** Redis is also unreachable (`redis: "down"`).

### Live Production Proof

| Endpoint | Payload / Auth | Actual Response | Meaning |
| :--- | :--- | :--- | :--- |
| `GET /api/health` | Public | **`HTTP 503`** `{"status":"degraded","checks":{"database":"down","redis":"down"}}` | `SELECT 1` fails against PostgreSQL and Redis is not `ready` |
| `POST /api/auth/login` | `{}` | **`HTTP 400`** `VALIDATION_ERROR` | Express, JSON parser, Zod validation, and error handler **all work** |
| `POST /api/auth/login` | `{"email":"probe@example.com","password":"wrongpassword"}` | **`HTTP 500`** `INTERNAL_SERVER_ERROR` | Fails when Prisma tries to query `User` in unreachable PostgreSQL |
| `GET /api/matches` | Public | **`HTTP 500`** `INTERNAL_SERVER_ERROR` | Same unreachable PostgreSQL failure |
| `POST /api/auth/signup` | `{}` | **`HTTP 400`** `VALIDATION_ERROR` | Validation layer healthy |
| `POST /api/matches/demo/ask` | `{}` | **`HTTP 400`** `VALIDATION_ERROR` | Validation layer healthy |
| `POST /api/matches/demo/simulate` | Unauthenticated | **`HTTP 401`** `UNAUTHORIZED` | RBAC middleware healthy |
| `GET /api/nonexistent` | Public | **`HTTP 404`** `NOT_FOUND` | 404 handler healthy |
| `wss://.../ws?matchId=demo&since=0` | No token | **`Close 1008 Unauthorized`** | Railway **supports WSS upgrades** and auth guard works |

Because `GET /api/health` runs `SELECT 1` (which does not depend on any table), `database: "down"` proves this is a **connection / `DATABASE_URL` / credentials issue** rather than missing migrations alone — and it is **not** a frontend bug.

No application code was modified unnecessarily, because the deployed code paths themselves are healthy.

---

## 2. Exact Fix Required in Railway Dashboard

1. Open **Railway → Project → `@krikbuzz/server` → Variables** and verify/set service references (do **not** use `localhost` inside Railway):
   ```text
   DATABASE_URL=${{Postgres.DATABASE_URL}}
   REDIS_URL=${{Redis.REDIS_URL}}
   ```
   *(If your Railway PostgreSQL / Redis services have different names, use their exact service reference names from Railway's variable autocomplete.)*
2. Verify `JWT_SECRET` (≥ 32 chars), `NODE_ENV=production`, `GEMINI_API_KEY`, `GEMINI_MODEL=gemini-3.8-flash`, and `CORS_ORIGIN=https://<your-vercel-app>.vercel.app` (no trailing slash).
3. Ensure both the **Postgres** and **Redis** services are **Online** in the same Railway project/environment.
4. Redeploy `@krikbuzz/server` so it picks up the updated environment variables.
5. Run pending migrations & seed once (via Railway CLI or Railway service shell — **never** `prisma migrate reset`):
   ```bash
   pnpm --filter @krikbuzz/server exec prisma migrate status
   pnpm --filter @krikbuzz/server exec prisma migrate deploy
   pnpm --filter @krikbuzz/server prisma:seed
   ```
6. Re-check health:
   ```bash
   curl https://krikbuzzserver-production.up.railway.app/api/health
   ```
   Expected:
   ```json
   {"status":"ok","service":"krikbuzz-server","checks":{"database":"up","redis":"up"}}
   ```

---

## 3. Production Check Classification

| Check | Status | Notes |
| :--- | :---: | :--- |
| Railway backend HTTP reachability | **PASS** | `uptimeSeconds: 262`, Express healthy |
| Railway WSS upgrade & auth (`1008`) | **PASS** | Live `wss://krikbuzzserver-production.up.railway.app/ws` closed `1008 Unauthorized` |
| Validation (`400`), RBAC (`401`), `404` | **PASS** | Confirmed live on Railway |
| Error response hygiene (no stack traces/secrets) | **PASS** | Generic `INTERNAL_SERVER_ERROR` message only |
| Production PostgreSQL connectivity | **FAIL** | `checks.database === "down"` → causes `500` on login/matches |
| Production Redis connectivity | **FAIL** | `checks.redis === "down"` |
| `POST /api/auth/login` (real user) | **FAIL** | `HTTP 500` due to `database: "down"` |
| `GET /api/matches` | **FAIL** | `HTTP 500` due to `database: "down"` |
| Migrations & seed on Railway DB | **BLOCKED** | Requires valid `DATABASE_URL` & Railway access |
| Full live E2E (predictions, chat, AI, replay) | **BLOCKED** | Blocked on Railway PostgreSQL/Redis coming online |
| Railway deployment logs inspection | **BLOCKED** | `railway` CLI not installed/authenticated in this environment |
| Local code & regression suite | **PASS** | Previously verified: `pnpm build`, `typecheck`, `lint`, `5/5` shared, `46/46` server |
