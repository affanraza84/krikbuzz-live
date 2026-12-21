# Krikbuzz Live

Production-quality real-time cricket match centre built for **India AI Open Round 2**.

## Status

**Phase 1 — Foundation** (monorepo, architecture docs, shared types/schemas, backend & frontend skeletons).

See [docs/architecture.md](docs/architecture.md) for the complete system design, API contract, engineering rules, and phased roadmap.

## Workspace Layout

- `apps/web` — Next.js App Router frontend (TypeScript, Tailwind CSS, Zustand, Framer Motion)
- `apps/server` — Express.js + native `ws` backend (TypeScript, Prisma, PostgreSQL, Redis, JWT, Zod, Gemini API)
- `packages/shared` — Shared TypeScript domain types, Zod validation schemas, and constants
- `docs` — Architecture and engineering documentation

## Quick Start

```bash
pnpm install
pnpm typecheck
pnpm lint
pnpm test
pnpm build
```

Copy `.env.example` values into `apps/server/.env` and `apps/web/.env.local` before running services locally.
