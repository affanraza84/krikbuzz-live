import type { MatchSummary } from "@krikbuzz/shared";
import { FanEngagementPanel } from "@/components/FanEngagementPanel";

const PHASES = [
  "Live scoreboard & deterministic ball-by-ball feed",
  "Native WebSocket streaming with sequence replay",
  "Over-based predictions & live leaderboard",
  "Rate-limited fan chat with AI moderation (HTTP 422)",
  "Non-blocking AI commentary & grounded match assistant",
];

function EmptyMatchState() {
  return (
    <div className="rounded-2xl border border-slate-800 bg-slate-900/60 p-8 text-center">
      <p className="text-sm font-medium uppercase tracking-widest text-emerald-400">
        Foundation Ready
      </p>
      <h2 className="mt-2 text-xl font-semibold text-slate-100">
        No live matches loaded yet
      </h2>
      <p className="mt-2 text-sm text-slate-400">
        Match data and live WebSocket replay will connect in Phase 2 and Phase 3.
      </p>
    </div>
  );
}

export default function HomePage() {
  const matches: MatchSummary[] = [];

  return (
    <main className="mx-auto flex min-h-screen max-w-6xl flex-col gap-8 px-4 py-10 sm:px-6 lg:px-8">
      <header className="flex flex-col gap-4 border-b border-slate-800 pb-6 sm:flex-row sm:items-center sm:justify-between">
        <div>
          <span className="inline-flex items-center rounded-full border border-emerald-500/30 bg-emerald-500/10 px-3 py-1 text-xs font-medium text-emerald-300">
            India AI Open · Round 2
          </span>
          <h1 className="mt-3 text-3xl font-bold tracking-tight text-white sm:text-4xl">
            Krikbuzz Live
          </h1>
          <p className="mt-1 text-sm text-slate-400">
            Production-grade real-time cricket match centre.
          </p>
        </div>
        <div className="rounded-xl border border-slate-800 bg-slate-900/80 px-4 py-3 text-xs text-slate-300">
          Phase 1: Monorepo &amp; Architecture Skeleton
        </div>
      </header>

      <section aria-label="Match Centre" className="grid gap-6 lg:grid-cols-3">
        <div className="lg:col-span-2">
          {matches.length === 0 ? <EmptyMatchState /> : null}
        </div>
        <aside className="rounded-2xl border border-slate-800 bg-slate-900/60 p-6">
          <h2 className="text-sm font-semibold uppercase tracking-wider text-slate-300">
            Planned Capabilities
          </h2>
          <ul className="mt-4 space-y-2.5 text-sm text-slate-400">
            {PHASES.map((item) => (
              <li key={item} className="flex items-start gap-2">
                <span className="mt-1.5 h-1.5 w-1.5 shrink-0 rounded-full bg-emerald-400" />
                <span>{item}</span>
              </li>
            ))}
          </ul>
        </aside>
      </section>

      <FanEngagementPanel
        matchId="demo"
        apiBaseUrl={
          process.env.NEXT_PUBLIC_API_URL ?? "http://localhost:4000"
        }
      />
    </main>
  );
}
