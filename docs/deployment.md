# Krikbuzz Live — Production Deployment Guide

## 1. Required Environment Variables

### Backend (`apps/server`)

| Variable | Required | Description |
| :--- | :---: | :--- |
| `NODE_ENV` | Yes | `production` |
| `PORT` | Yes | HTTP & WebSocket port (default `4000`) |
| `CORS_ORIGIN` | Yes | Comma-separated allowed frontend origins (also enforces WS `Origin` validation) |
| `DATABASE_URL` | Yes | PostgreSQL connection string |
| `REDIS_URL` | Recommended / Multi-node | Enables `RedisEventBus`, `RedisSimulatorLock`, and `RedisRateLimiter`. When unset, falls back to single-node in-memory adapters. |
| `JWT_SECRET` | Yes | Random secret (minimum 32 chars in production) |
| `JWT_EXPIRES_IN` | Optional | Token lifetime (default `7d`) |
| `SEED_ADMIN_EMAIL` | Seed only | Admin email created exclusively by `prisma:seed` |
| `SEED_ADMIN_PASSWORD` | Seed only | Strong password (minimum 12 chars) |
| `GEMINI_API_KEY` | Optional | Enables live Gemini commentary, moderation, and Q&A. Server-only — **never** expose to `apps/web`. |
| `GEMINI_MODEL` | Optional | Default `gemini-2.0-flash` |

### Frontend (`apps/web`)

| Variable | Required | Description |
| :--- | :---: | :--- |
| `NEXT_PUBLIC_API_URL` | Yes | Public HTTPS backend URL (e.g. `https://api.krikbuzz.example.com`) |
| `NEXT_PUBLIC_WS_URL` | Yes | Public WSS endpoint (e.g. `wss://api.krikbuzz.example.com/ws`) |

---

## 2. Database Migration & Admin Seeding

```bash
pnpm --filter @krikbuzz/server prisma:generate
pnpm --filter @krikbuzz/server prisma:migrate
pnpm --filter @krikbuzz/server prisma:seed
```

Public signup always forces `role: "FAN"`. Admin accounts can only be provisioned via the protected seed script.

---

## 3. Production Build & Start Commands

```bash
# Build all workspaces
pnpm build

# Start backend (independently deployable)
pnpm --filter @krikbuzz/server start

# Start frontend (independently deployable)
pnpm --filter @krikbuzz/web start
```

---

## 4. Reverse Proxy Configuration (Redacting WS `?token=`)

Because browser WebSocket clients pass the JWT via `?token=<jwt>`, reverse-proxy access logs **must** redact query parameters on `/ws` so bearer tokens are never written to disk.

### Nginx Example

```nginx
map $request_uri $loggable_uri {
    ~^(/ws\?.*)  "/ws?[REDACTED]";
    default      $request_uri;
}

log_format redacted '$remote_addr - $remote_user [$time_local] '
                    '"$request_method $loggable_uri $server_protocol" '
                    '$status $body_bytes_sent';

server {
    listen 443 ssl http2;
    server_name api.krikbuzz.example.com;
    access_log /var/log/nginx/krikbuzz.access.log redacted;

    location /ws {
        proxy_pass http://127.0.0.1:4000;
        proxy_http_version 1.1;
        proxy_set_header Upgrade $http_upgrade;
        proxy_set_header Connection "upgrade";
        proxy_set_header Host $host;
        proxy_set_header Origin $http_origin;
        proxy_read_timeout 75s;
    }

    location / {
        proxy_pass http://127.0.0.1:4000;
        proxy_set_header Host $host;
        proxy_set_header X-Forwarded-For $proxy_add_x_forwarded_for;
        proxy_set_header X-Forwarded-Proto $scheme;
    }
}
```

---

## 5. Multi-Instance Scaling & Simulator Reliability

- When `REDIS_URL` is configured, `apps/server/src/server.ts` automatically activates:
  - `RedisEventBus` (`match:<id>:events` pub/sub fan-out across all WS server nodes)
  - `RedisSimulatorLock` (`SET NX PX` + Lua compare-and-delete/pexpire ensuring only **one** simulator loop ticks per match)
  - `RedisRateLimiter` (distributed 5-messages / 10-seconds enforcement across all backend replicas)
- Always run `GET /api/health` as your platform readiness probe; it checks both PostgreSQL and Redis and returns HTTP `503` when either configured dependency is down.
- Because `Match.lastSeq` is incremented atomically inside PostgreSQL transactions, container restarts never reset or duplicate sequence numbers.
