"use client";

import type { BallEvent } from "@krikbuzz/shared";

interface ScorecardProps {
  balls: BallEvent[];
}

export function Scorecard({ balls }: ScorecardProps) {
  if (balls.length === 0) {
    return (
      <div className="rounded-xl border border-dashed border-slate-800 p-8 text-center text-xs text-slate-400">
        No deliveries recorded yet. Batting and bowling tables populate automatically from persisted balls.
      </div>
    );
  }

  const batters = new Map<
    string,
    { name: string; runs: number; balls: number; fours: number; sixes: number; out: boolean }
  >();
  const bowlers = new Map<
    string,
    { name: string; legalBalls: number; runs: number; wickets: number }
  >();

  for (const ball of balls) {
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
    <div className="space-y-6">
      <section aria-label="Batting Scorecard" className="overflow-x-auto">
        <h3 className="mb-3 text-xs font-semibold uppercase tracking-wider text-emerald-400">
          Batting
        </h3>
        <table className="w-full text-left text-xs">
          <thead className="border-b border-slate-800 text-slate-400">
            <tr>
              <th className="py-2 pr-4 font-medium">Batter</th>
              <th className="px-2 py-2 text-right font-medium">R</th>
              <th className="px-2 py-2 text-right font-medium">B</th>
              <th className="px-2 py-2 text-right font-medium">4s</th>
              <th className="px-2 py-2 text-right font-medium">6s</th>
              <th className="pl-2 py-2 text-right font-medium">SR</th>
            </tr>
          </thead>
          <tbody className="divide-y divide-slate-800/60 text-slate-200">
            {[...batters.values()].map((b) => {
              const sr = b.balls > 0 ? ((b.runs / b.balls) * 100).toFixed(1) : "0.0";
              return (
                <tr key={b.name}>
                  <td className="py-2.5 pr-4 font-medium">
                    {b.name}{" "}
                    <span className="text-[10px] text-slate-500">
                      {b.out ? "out" : "not out"}
                    </span>
                  </td>
                  <td className="px-2 py-2.5 text-right font-bold tabular-nums">{b.runs}</td>
                  <td className="px-2 py-2.5 text-right tabular-nums text-slate-400">{b.balls}</td>
                  <td className="px-2 py-2.5 text-right tabular-nums text-slate-400">{b.fours}</td>
                  <td className="px-2 py-2.5 text-right tabular-nums text-slate-400">{b.sixes}</td>
                  <td className="pl-2 py-2.5 text-right tabular-nums text-emerald-400">{sr}</td>
                </tr>
              );
            })}
          </tbody>
        </table>
      </section>

      <section aria-label="Bowling Scorecard" className="overflow-x-auto">
        <h3 className="mb-3 text-xs font-semibold uppercase tracking-wider text-emerald-400">
          Bowling
        </h3>
        <table className="w-full text-left text-xs">
          <thead className="border-b border-slate-800 text-slate-400">
            <tr>
              <th className="py-2 pr-4 font-medium">Bowler</th>
              <th className="px-2 py-2 text-right font-medium">O</th>
              <th className="px-2 py-2 text-right font-medium">R</th>
              <th className="px-2 py-2 text-right font-medium">W</th>
              <th className="pl-2 py-2 text-right font-medium">Econ</th>
            </tr>
          </thead>
          <tbody className="divide-y divide-slate-800/60 text-slate-200">
            {[...bowlers.values()].map((bw) => {
              const overs = `${Math.floor(bw.legalBalls / 6)}.${bw.legalBalls % 6}`;
              const econ =
                bw.legalBalls > 0
                  ? ((bw.runs / bw.legalBalls) * 6).toFixed(2)
                  : "0.00";
              return (
                <tr key={bw.name}>
                  <td className="py-2.5 pr-4 font-medium">{bw.name}</td>
                  <td className="px-2 py-2.5 text-right tabular-nums text-slate-400">{overs}</td>
                  <td className="px-2 py-2.5 text-right tabular-nums">{bw.runs}</td>
                  <td className="px-2 py-2.5 text-right font-bold tabular-nums text-rose-300">{bw.wickets}</td>
                  <td className="pl-2 py-2.5 text-right tabular-nums text-emerald-400">{econ}</td>
                </tr>
              );
            })}
          </tbody>
        </table>
      </section>
    </div>
  );
}
