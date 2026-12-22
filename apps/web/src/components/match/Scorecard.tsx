"use client";

import type { BallEvent } from "@krikbuzz/shared";

interface ScorecardProps {
  balls: BallEvent[];
}

export function Scorecard({ balls }: ScorecardProps) {
  if (balls.length === 0) {
    return (
      <div className="rounded-2xl border border-dashed border-slate-700 bg-[#07111F]/50 p-10 text-center text-xs text-slate-400">
        No deliveries recorded yet. Batting and bowling statistics calculate deterministically from persisted ball records.
      </div>
    );
  }

  const batters = new Map<
    string,
    {
      name: string;
      runs: number;
      balls: number;
      fours: number;
      sixes: number;
      out: boolean;
    }
  >();
  const bowlers = new Map<
    string,
    { name: string; legalBalls: number; runs: number; wickets: number }
  >();

  let totalExtras = 0;

  for (const ball of balls) {
    totalExtras += ball.extras;

    const b = batters.get(ball.batsmanName) ?? {
      name: ball.batsmanName,
      runs: 0,
      balls: 0,
      fours: 0,
      sixes: 0,
      out: false,
    };
    b.runs += ball.runs;
    if (ball.isLegalDelivery) b.balls += 1;
    if (ball.eventType === "FOUR") b.fours += 1;
    if (ball.eventType === "SIX") b.sixes += 1;
    if (ball.isWicket) b.out = true;
    batters.set(ball.batsmanName, b);

    const bw = bowlers.get(ball.bowlerName) ?? {
      name: ball.bowlerName,
      legalBalls: 0,
      runs: 0,
      wickets: 0,
    };
    bw.runs += ball.runs + ball.extras;
    if (ball.isLegalDelivery) bw.legalBalls += 1;
    if (ball.isWicket) bw.wickets += 1;
    bowlers.set(ball.bowlerName, bw);
  }

  return (
    <div className="space-y-8">
      <section aria-label="Batting Scorecard" className="overflow-x-auto">
        <div className="mb-3 flex items-center justify-between">
          <h3 className="text-[11px] font-bold uppercase tracking-[0.16em] text-[#B7F34A]">
            Batting
          </h3>
          <span className="text-xs text-slate-400 tabular-nums">
            Extras: <strong className="text-white">{totalExtras}</strong>
          </span>
        </div>
        <table className="w-full min-w-[380px] text-left text-xs">
          <thead className="border-b border-slate-400/15 text-[10px] uppercase tracking-wider text-slate-400">
            <tr>
              <th className="py-2.5 pr-4 font-bold">Batter</th>
              <th className="px-2 py-2.5 text-right font-bold">R</th>
              <th className="px-2 py-2.5 text-right font-bold">B</th>
              <th className="px-2 py-2.5 text-right font-bold">4s</th>
              <th className="px-2 py-2.5 text-right font-bold">6s</th>
              <th className="pl-2 py-2.5 text-right font-bold">SR</th>
            </tr>
          </thead>
          <tbody className="divide-y divide-slate-400/10 text-slate-200">
            {[...batters.values()].map((b) => {
              const sr =
                b.balls > 0 ? ((b.runs / b.balls) * 100).toFixed(1) : "0.0";
              return (
                <tr key={b.name} className="hover:bg-[#17263A]/60">
                  <td className="py-3 pr-4">
                    <span className="font-semibold text-white">{b.name}</span>
                    <span
                      className={`ml-2 text-[10px] font-bold uppercase ${
                        b.out ? "text-[#F05252]" : "text-emerald-400"
                      }`}
                    >
                      {b.out ? "out" : "not out"}
                    </span>
                  </td>
                  <td className="px-2 py-3 text-right font-extrabold tabular-nums text-white">
                    {b.runs}
                  </td>
                  <td className="px-2 py-3 text-right tabular-nums text-slate-400">
                    {b.balls}
                  </td>
                  <td className="px-2 py-3 text-right tabular-nums text-slate-400">
                    {b.fours}
                  </td>
                  <td className="px-2 py-3 text-right tabular-nums text-slate-400">
                    {b.sixes}
                  </td>
                  <td className="pl-2 py-3 text-right font-semibold tabular-nums text-[#B7F34A]">
                    {sr}
                  </td>
                </tr>
              );
            })}
          </tbody>
        </table>
      </section>

      <section aria-label="Bowling Scorecard" className="overflow-x-auto">
        <h3 className="mb-3 text-[11px] font-bold uppercase tracking-[0.16em] text-[#B7F34A]">
          Bowling
        </h3>
        <table className="w-full min-w-[340px] text-left text-xs">
          <thead className="border-b border-slate-400/15 text-[10px] uppercase tracking-wider text-slate-400">
            <tr>
              <th className="py-2.5 pr-4 font-bold">Bowler</th>
              <th className="px-2 py-2.5 text-right font-bold">O</th>
              <th className="px-2 py-2.5 text-right font-bold">R</th>
              <th className="px-2 py-2.5 text-right font-bold">W</th>
              <th className="pl-2 py-2.5 text-right font-bold">Econ</th>
            </tr>
          </thead>
          <tbody className="divide-y divide-slate-400/10 text-slate-200">
            {[...bowlers.values()].map((bw) => {
              const overs = `${Math.floor(bw.legalBalls / 6)}.${bw.legalBalls % 6}`;
              const econ =
                bw.legalBalls > 0
                  ? ((bw.runs / bw.legalBalls) * 6).toFixed(2)
                  : "0.00";
              return (
                <tr key={bw.name} className="hover:bg-[#17263A]/60">
                  <td className="py-3 pr-4 font-semibold text-white">
                    {bw.name}
                  </td>
                  <td className="px-2 py-3 text-right tabular-nums text-slate-400">
                    {overs}
                  </td>
                  <td className="px-2 py-3 text-right tabular-nums text-slate-200">
                    {bw.runs}
                  </td>
                  <td className="px-2 py-3 text-right font-extrabold tabular-nums text-[#F05252]">
                    {bw.wickets}
                  </td>
                  <td className="pl-2 py-3 text-right font-semibold tabular-nums text-[#B7F34A]">
                    {econ}
                  </td>
                </tr>
              );
            })}
          </tbody>
        </table>
      </section>
    </div>
  );
}
