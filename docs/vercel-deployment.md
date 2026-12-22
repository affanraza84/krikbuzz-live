# Krikbuzz Live — Vercel Frontend Deployment Guide

## 1. Vercel Project Settings

Create a new project on [Vercel](https://vercel.com) linked to `https://github.com/affanraza84/krikbuzz-live`:

| Setting | Value |
| :--- | :--- |
| **Framework Preset** | `Next.js` |
| **Root Directory** | `apps/web` |
| **Production Branch** | `main` |
| **Output Directory** | Default (`.next`) |
| **Include files outside the root directory** | **Enabled** (required for `packages/shared`) |
| **Install Command** | `cd ../.. && pnpm install --frozen-lockfile` (also in `apps/web/vercel.json`) |
| **Build Command** | `cd ../.. && pnpm --filter @krikbuzz/shared build && pnpm --filter @krikbuzz/web build` (also in `apps/web/vercel.json`) |

---

## 2. Required Vercel Environment Variables

Add these under **Project Settings → Environment Variables** (for `Production`):

| Key | Value |
| :--- | :--- |
| `NEXT_PUBLIC_API_URL` | `https://krikbuzzserver-production.up.railway.app` |
| `NEXT_PUBLIC_WS_URL` | `wss://krikbuzzserver-production.up.railway.app/ws` |

Never add `JWT_SECRET`, `DATABASE_URL`, `REDIS_URL`, or `GEMINI_API_KEY` to Vercel.

---

## 3. Shared Workspace Dependency Configuration

`@krikbuzz/web` imports `@krikbuzz/shared` as `workspace:*` and sets `transpilePackages: ["@krikbuzz/shared"]` in `apps/web/next.config.ts`. The build command runs `pnpm --filter @krikbuzz/shared build` first so compiled types and runtime exports always exist before `next build`.

---

## 4. Railway Backend CORS Configuration (After First Vercel Deploy)

Once Vercel assigns your production URL (for example `https://<your-vercel-app>.vercel.app`), set this exact origin in **Railway → `@krikbuzz/server` → Variables**:

```text
CORS_ORIGIN=https://<your-vercel-app>.vercel.app
```

For multiple origins (e.g. production + preview domain), separate with commas (no trailing slashes):

```text
CORS_ORIGIN=https://<your-vercel-app>.vercel.app,https://<preview-domain>.vercel.app
```

This single variable configures both Express HTTP CORS and native WebSocket `Origin` validation in `apps/server/src/ws/wsHub.ts`.

---

## 5. Resolve Current Railway Backend Blocker Before Smoke Testing

During pre-deployment verification, `https://krikbuzzserver-production.up.railway.app/api/health` returned:

```json
{"status":"degraded","service":"krikbuzz-server","checks":{"database":"down","redis":"down"}}
```

Before smoke testing the Vercel frontend:
1. Ensure Railway PostgreSQL and Redis plugins are attached and `DATABASE_URL` / `REDIS_URL` reference them cleanly.
2. Run migrations and seed once on Railway:
   ```bash
   pnpm --filter @krikbuzz/server prisma:migrate
   pnpm --filter @krikbuzz/server prisma:seed
   ```
3. Confirm `GET https://krikbuzzserver-production.up.railway.app/api/health` returns `HTTP 200` with `database: "up"` and `redis: "up"`.

---

## 6. Post-Deployment Smoke Tests

1. Visit `https://<your-vercel-app>.vercel.app` and confirm the demo match (`India vs Australia — 1st T20I`) renders with live score.
2. Sign up a test fan account (`/signup`) and verify login persistence across refresh.
3. Open `/matches/demo` and verify the `WS LIVE` badge connects to `wss://krikbuzzserver-production.up.railway.app/ws`.
4. Sign in as admin at `/admin`, trigger `Step 1 Ball` / `Start Auto (2.5s)`, and confirm live ball + commentary updates without page refresh.
5. Verify prediction lock, leaderboard update, chat rate limit (`429`), AI moderation (`422`), and Ask Krikbuzz Q&A.
