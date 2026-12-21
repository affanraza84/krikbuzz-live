import type { MatchStatus, MatchSummary } from "@krikbuzz/shared";

export interface MatchRow {
  id: string;
  title: string;
  teamA: string;
  teamB: string;
  venue: string;
  oversLimit: number;
  status: MatchStatus;
  currentInnings: number;
  battingTeam: string;
  bowlingTeam: string;
  runs: number;
  wickets: number;
  ballsBowled: number;
  targetRuns: number | null;
  lastSeq: number;
  updatedAt: Date;
}

export function formatOvers(ballsBowled: number): string {
  const safeBalls = Math.max(0, Math.trunc(ballsBowled));
  const completedOvers = Math.floor(safeBalls / 6);
  const remainingBalls = safeBalls % 6;
  return `${completedOvers}.${remainingBalls}`;
}

export function toMatchSummary(row: MatchRow): MatchSummary {
  return {
    id: row.id,
    title: row.title,
    teamA: row.teamA,
    teamB: row.teamB,
    venue: row.venue,
    oversLimit: row.oversLimit,
    status: row.status,
    currentInnings: row.currentInnings,
    battingTeam: row.battingTeam,
    bowlingTeam: row.bowlingTeam,
    runs: row.runs,
    wickets: row.wickets,
    overs: formatOvers(row.ballsBowled),
    ballsBowled: row.ballsBowled,
    targetRuns: row.targetRuns,
    lastSeq: row.lastSeq,
    updatedAt: row.updatedAt.toISOString(),
  };
}
