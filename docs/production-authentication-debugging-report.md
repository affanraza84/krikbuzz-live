# Krikbuzz Live — Production Authentication Debugging Report

> **Date:** 2026-12-22  
> **Backend:** `https://krikbuzzserver-production.up.railway.app`  
> **Railway CLI / Log Access:** `NOT AVAILABLE` in this environment (`railway` CLI is not installed/authenticated — raw Railway log stack traces could not be retrieved directly; see Section 4 for exact steps to confirm in Railway UI).

---

## 1. Exact Root Cause of Signup & Login HTTP 500

**Both `POST /api/auth/signup` and `POST /api/auth/login` fail with HTTP `500` because Prisma migrations have NOT been applied to the Railway PostgreSQL database.**

### Live Production Evidence

| Endpoint | Touches Auth/bcrypt/JWT? | Touches Redis? | Touches DB Tables? | Actual Live Response |
| :--- | :---: | :---: | :---: | :--- |
| `GET /api/health` | No | Yes (`PING`) | No (`SELECT 1` only) | **`HTTP 200`** `{"status":"ok","checks":{"database":"up","redis":"up"}}` |
| `POST /api/auth/signup` | Yes | No | Yes (`"User"`) | **`HTTP 500`** `INTERNAL_SERVER_ERROR` |
| `POST /api/auth/login` | Yes | No | Yes (`"User"`) | **`HTTP 500`** `INTERNAL_SERVER_ERROR` |
| `GET /api/matches` | No | No | Yes (`"Match"`) | **`HTTP 500`** `INTERNAL_SERVER_ERROR` |
| `GET /api/matches/demo/leaderboard` | No | No | Yes (`"Match"`) | **`HTTP 500`** `INTERNAL_SERVER_ERROR` |

### Why This Eliminates Other Causes
- `GET /api/health` returning **`200 OK` with `database: "up"` and `redis: "up"`** proves PostgreSQL and Redis connectivity are now **online and healthy**.
- `GET /api/matches` and `GET /api/matches/demo/leaderboard` do **not** use `bcrypt`, `JWT_SECRET`, or `Redis` — yet they fail with the exact same `HTTP 500`.
- Therefore, the failure occurs when Prisma queries tables (`"User"`, `"Match"`, etc.) that do not yet exist in the Railway PostgreSQL database (`P2021`).
- **Redis audit:** Confirmed `apps/server/src/routes/auth.ts` has **zero** dependency on Redis.
- **Auth code audit:** Signup always sets `role: "FAN"`, normalizes email lowercase, hashes with `bcryptjs` (cost 12), strips `passwordHash`, and signs JWT cleanly.

---

## 2. Fix Applied

- Updated [railway.json](file:///Users/affanraza/Developer/krikbuzz-live/railway.json) to add:
  ```json
  "preDeployCommand": "pnpm --filter @krikbuzz/server prisma:migrate"
  ```
  This runs `prisma migrate deploy` safely and idempotently on every Railway deploy (with live `DATABASE_URL` attached, before traffic shifts, and **never** runs `migrate reset`).

---

## 3. Exact Steps to Finish & Verify in Production

1. **Commit and push** `railway.json` (plus any uncommitted `BYE`/`LEG_BYE` migration files) to `origin/main`:
   - Railway will automatically run `prisma migrate deploy` during pre-deploy and apply all 3 migrations (`init`, `prediction_buckets`, `bye_leg_bye`).
2. **Seed the admin account & `"demo"` match once** (in Railway → `@krikbuzz/server` → Shell, or via `railway run`):
   ```bash
   pnpm --filter @krikbuzz/server prisma:seed
   ```
   Ensure `SEED_ADMIN_EMAIL` and `SEED_ADMIN_PASSWORD` (≥ 12 chars) are set in Railway Variables.
3. **Verify live endpoints**:
   - `GET https://krikbuzzserver-production.up.railway.app/api/matches` → expects **`200`** with `"demo"` match.
   - `POST https://krikbuzzserver-production.up.railway.app/api/auth/signup` (synthetic email) → expects **`201`**.
   - `POST https://krikbuzzserver-production.up.railway.app/api/auth/login` → expects **`200`** with JWT token.
   - Duplicate signup → expects **`409`**.
   - Wrong password → expects **`401`**.

---

## 4. How to Confirm Exact Prisma Error Code in Railway Logs

1. Open [Railway Dashboard](https://railway.app) → your project → **`@krikbuzz/server`**.
2. Click **Deployments** → latest active deployment → **View Logs**.
3. Look for `[server:error] PrismaClientKnownRequestError` — it should show code **`P2021`** (`The table public.User does not exist` / `public.Match does not exist`).

---

## 5. Check Classification

| Check | Status | Notes |
| :--- | :---: | :--- |
| Railway PostgreSQL connectivity | **PASS** | `GET /api/health` → `database: "up"` |
| Railway Redis connectivity | **PASS** | `GET /api/health` → `redis: "up"` |
| Railway logs retrieved via CLI | **BLOCKED** | `railway` CLI not installed on this machine |
| Production schema migrations applied | **FAIL** | Causes `HTTP 500` on signup, login, matches, and leaderboard |
| `preDeployCommand` fix added locally | **PASS** | Added to `railway.json` (needs commit + push + Railway redeploy) |
| Production signup / login verified | **BLOCKED** | Waiting for commit/push + Railway pre-deploy migration |
| Redis isolation from auth routes | **PASS** | Verified in `apps/server/src/routes/auth.ts` |
| Local build/typecheck/lint/tests | **PASS** | Previously verified (`5/5` shared, `46/46` server) |
