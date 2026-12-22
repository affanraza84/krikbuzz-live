# Krikbuzz Live — Production Match Initialization Report

> **Date:** 2026-12-22  
> **Production Backend:** `https://krikbuzzserver-production.up.railway.app`  
> **Status:** Exact root cause confirmed live; idempotent seed verified locally; awaiting one-time execution of `prisma:seed` on Railway PostgreSQL.

---

## 1. Exact Root Cause

The Railway PostgreSQL database is **online and migrated**, **but completely unseeded** (`Match` table has `0` rows).

### Live Production Evidence

| Endpoint | Response | Meaning |
| :--- | :--- | :--- |
| `GET /api/health` | **`HTTP 200`** `{"status":"ok","checks":{"database":"up","redis":"up"}}` | PostgreSQL and Redis are healthy |
| `GET /api/matches` | **`HTTP 200`** `[]` | Schema exists; zero matches seeded |
| `GET /api/matches/demo/balls?since=0` | **`HTTP 404`** `{"error":{"code":"MATCH_NOT_FOUND","message":"Match \"demo\" not found"}}` | Correct 404 because row `id="demo"` does not exist |
| `GET /api/matches/demo/leaderboard` | **`HTTP 404`** `{"error":{"code":"MATCH_NOT_FOUND","message":"Match \"demo\" not found"}}` | Correct 404 because row `id="demo"` does not exist |

---

## 2. Local vs. Production Database

- **Local PostgreSQL 18 (`krikbuzz_live`):** Contains `Match` `id="demo"` (`runs=9, wickets=1, ballsBowled=4, lastSeq=4`) and `14` players.
- **Railway PostgreSQL:** `0` matches (`GET /api/matches` returned `[]`).

---

## 3. Idempotent Seed Verification

Verified [seed.ts](file:///Users/affanraza/Developer/krikbuzz-live/apps/server/prisma/seed.ts) by running `pnpm --filter @krikbuzz/server prisma:seed` **twice** against local PostgreSQL 18:
- Uses `upsert` with `update: {}` on `id: "demo"` — **never overwrites** live match state.
- Uses `@@unique([matchId, team, name])` upsert for all **14 players** — **zero duplicates**.
- Before twice running seed: `demo | runs=9 | wickets=1 | ballsBowled=4 | lastSeq=4`, `players=14`.
- After twice running seed: `demo | runs=9 | wickets=1 | ballsBowled=4 | lastSeq=4`, `players=14`.

---

## 4. Exact Production Fix (Run Once in Railway)

Open **Railway → `@krikbuzz/server` → Console** and run:

```bash
pnpm --filter @krikbuzz/server prisma:seed
```

Ensure `SEED_ADMIN_EMAIL` and `SEED_ADMIN_PASSWORD` (≥ 12 chars) are set in Railway **Variables** if you also want the admin account created.

After running, verify:
- `GET https://krikbuzzserver-production.up.railway.app/api/matches` → **`HTTP 200`** containing `"demo"`
- `GET https://krikbuzzserver-production.up.railway.app/api/matches/demo/balls?since=0` → **`HTTP 200`** `{"matchId":"demo","since":0,"lastSeq":0,"balls":[]}`
- `GET https://krikbuzzserver-production.up.railway.app/api/matches/demo/leaderboard` → **`HTTP 200`** `[]`

---

## 5. Check Classification

| Check | Status | Notes |
| :--- | :---: | :--- |
| Railway health (`database: "up"`, `redis: "up"`) | **PASS** | `HTTP 200` confirmed live |
| Railway migrations applied | **PASS** | `GET /api/matches` returned `200 []` (no `500`) |
| Production `"demo"` match present | **FAIL** | Missing until `prisma:seed` runs on Railway |
| Seed idempotency (local PG 18, 2× run) | **PASS** | Preserved live score (`9/1`, `lastSeq=4`), `14` players |
| Empty match returns `200 []` (not `404`) | **PASS** | Verified by regression test in `app.test.ts` |
| Unknown match returns `404` | **PASS** | Verified locally & live on Railway |
| Execute `prisma:seed` on Railway | **BLOCKED** | `railway` CLI not installed on this machine; run via Railway Console tab |
