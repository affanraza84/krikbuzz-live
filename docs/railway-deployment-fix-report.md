# Krikbuzz Live — Railway Deployment Build Fix Report

> **Date:** 2026-12-22  
> **Repository:** `https://github.com/affanraza84/krikbuzz-live`  
> **Status:** Locally reproduced, fixed, and regression-verified (**actual Railway cloud re-deploy: `NOT TESTED` — Railway CLI/account not authenticated here**)

---

## 1. Original Failure & Root Causes

Railway auto-detected both `@krikbuzz/server` and `@krikbuzz/web` and warned about 4 critical security advisories during Build Image.

Three root causes were identified:
1. **Critical Next.js Security Advisories (`next@15.2.3`)**: `pnpm audit` reported **50 total advisories** including **4 CRITICAL** RCE advisories in `next@15.2.3` (plus `postcss` and `sharp` transitive advisories).
2. **Missing `prisma generate` & workspace build ordering for `@krikbuzz/server`**: `apps/server/package.json` previously ran only `tsc -p tsconfig.json`, which fails on a clean container when `@prisma/client` has not been generated or when `packages/shared/dist` has not been built first.
3. **Server bind address**: `apps/server/src/server.ts` called `server.listen(env.PORT)` without explicitly binding `"0.0.0.0"`, which is required for Railway container healthchecks and ingress routing.

---

## 2. Files Modified / Added

- [railway.json](file:///Users/affanraza/Developer/krikbuzz-live/railway.json) — added explicit Railpack build (`pnpm install --frozen-lockfile && pnpm --filter @krikbuzz/shared build && pnpm --filter @krikbuzz/server build`), start (`pnpm --filter @krikbuzz/server start`), and `/api/health` check configuration.
- [package.json](file:///Users/affanraza/Developer/krikbuzz-live/package.json) — added dependency-aware `build:server`, `build:web`, `start:server`, and `start:web` scripts.
- [apps/server/package.json](file:///Users/affanraza/Developer/krikbuzz-live/apps/server/package.json) — updated `"build"` to `prisma generate && tsc -p tsconfig.json` (migrations remain a separate deploy/pre-deploy command).
- [apps/server/src/server.ts](file:///Users/affanraza/Developer/krikbuzz-live/apps/server/src/server.ts) — bound HTTP/WS server explicitly to `"0.0.0.0"` on `env.PORT`.
- [apps/web/package.json](file:///Users/affanraza/Developer/krikbuzz-live/apps/web/package.json) & `pnpm-lock.yaml` — patched `next` from `15.2.3` → `15.5.31` (same major `15.x` line).

---

## 3. Security Advisories & Remediation (`pnpm audit`)

| Package | Before | After | Type | Notes |
| :--- | :--- | :--- | :--- | :--- |
| `next` | 40 advisories (`4 critical`, high, moderate, low) | **0** | Direct (`apps/web`) | Fixed via `15.2.3` → `15.5.31` |
| `sharp` | 3 advisories (`high`) | **0** | Transitive (`next`) | Resolved automatically by `next@15.5.31` |
| `postcss` | 4 advisories (`moderate`, `high`) | 4 (build-time transitive) | Transitive (`next`) | Not exposed to runtime traffic |
| `deepmerge-ts` | 1 advisory (`high`) | 1 (dev-only) | Transitive (`prisma` CLI) | Dev/build CLI only, not in runtime |
| `effect` | 1 advisory (`high`) | 1 (dev-only) | Transitive (`prisma` CLI) | Dev/build CLI only, not in runtime |
| `zod` | 1 advisory (`high`) | 1 (`3.24.2`) | Direct (`server`/`shared`) | Patched only in breaking major `zod@4`; deferred intentionally |

**Totals:** `critical: 4 → 0`, `high: 21 → 5`, `moderate: 22 → 2`, `low: 3 → 0`.

---

## 4. Recommended Hosting Configuration

### Backend on Railway (`@krikbuzz/server`)
- **Root Directory:** `/` (repository root, so `packages/shared` is in the build context)
- **Builder:** `RAILPACK` (configured in `railway.json`)
- **Build Command:** `pnpm install --frozen-lockfile && pnpm --filter @krikbuzz/shared build && pnpm --filter @krikbuzz/server build`
- **Start Command:** `pnpm --filter @krikbuzz/server start`
- **Healthcheck Path:** `/api/health`
- **Separate Pre-Deploy / Migration Command:** `pnpm --filter @krikbuzz/server prisma:migrate`
- **Required Runtime Env Vars:** `NODE_ENV=production`, `DATABASE_URL`, `REDIS_URL`, `JWT_SECRET`, `CORS_ORIGIN`, `GEMINI_API_KEY`, `GEMINI_MODEL=gemini-3.8-flash` (plus `SEED_ADMIN_EMAIL` / `SEED_ADMIN_PASSWORD` when running `prisma:seed`).

### Frontend on Vercel (`@krikbuzz/web`)
Vercel is the intended production host for Next.js App Router (edge/static optimization, zero Railway duplicate service needed):
- **Root Directory:** `apps/web`
- **Install Command:** `pnpm install --frozen-lockfile` (from repo root)
- **Build Command:** `pnpm --filter @krikbuzz/shared build && pnpm --filter @krikbuzz/web build`
- **Public Env Vars:** `NEXT_PUBLIC_API_URL=https://<railway-backend>`, `NEXT_PUBLIC_WS_URL=wss://<railway-backend>/ws`
- Disable/remove the auto-detected `@krikbuzz/web` service on Railway once deployed on Vercel.

---

## 5. Verification Results

| Check | Status | Result |
| :--- | :---: | :--- |
| `pnpm install --frozen-lockfile` | **PASS** | Lockfile up to date (228 ms) |
| `pnpm build` (`shared`, `server` + `prisma generate`, `web` Next 15.5.31) | **PASS** | All 3 packages built cleanly (7/7 pages) |
| `pnpm typecheck` | **PASS** | 0 errors across all 3 packages |
| `pnpm lint` | **PASS** | 0 errors, 0 warnings |
| `pnpm --filter @krikbuzz/shared test` | **PASS** | 5/5 passed |
| `pnpm --filter @krikbuzz/server test` | **PASS** | 46/46 passed (11 suites) |
| `pnpm --filter @krikbuzz/server test:ws-load` | **PASS** | 1,000/1,000 deliveries, 0 missed/dup, p50 `1.25 ms`, p95 `2.64 ms`, max `3.31 ms` |
| Actual Railway cloud deploy | **NOT TESTED** | Commit & push required; Railway CLI not authenticated in this session |

---

## 6. Exact Deployment Steps

1. Commit and push all modified files (including `railway.json`, `pnpm-lock.yaml`, `BYE`/`LEG_BYE` migration, and `next@15.5.31`) to `origin/main`.
2. On Railway, keep the `@krikbuzz/server` service with root directory `/` (it will read `railway.json` automatically) and remove/pause the unused `@krikbuzz/web` service.
3. Attach Railway PostgreSQL + Redis plugins, set `DATABASE_URL`, `REDIS_URL`, `JWT_SECRET`, `CORS_ORIGIN`, `GEMINI_API_KEY`, and `GEMINI_MODEL=gemini-3.8-flash`.
4. Run `pnpm --filter @krikbuzz/server prisma:migrate` and `pnpm --filter @krikbuzz/server prisma:seed` once after deployment.
5. Verify `GET https://<railway-url>/api/health` returns `200 OK` with `database: "up"` and `redis: "up"`.
6. Deploy `apps/web` to Vercel with `NEXT_PUBLIC_API_URL` and `NEXT_PUBLIC_WS_URL`.
