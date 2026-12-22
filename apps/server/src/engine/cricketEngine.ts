import type { BallEventType, MatchStatus } from "@krikbuzz/shared";

export const MAX_WICKETS_PER_INNINGS = 10;
export const BALLS_PER_OVER = 6;

export interface EnginePlayer {
  id: string;
  name: string;
  team: string;
  role: "BATTER" | "BOWLER" | "ALL_ROUNDER" | "WICKET_KEEPER";
  battingOrder: number;
}

export interface EngineMatchState {
  id: string;
  teamA: string;
  teamB: string;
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
}

export interface GeneratedDelivery {
  innings: number;
  overNumber: number;
  ballInOver: number;
  runs: number;
  extras: number;
  isWicket: boolean;
  isLegalDelivery: boolean;
  eventType: BallEventType;
  batsmanId: string | null;
  bowlerId: string | null;
  batsmanName: string;
  bowlerName: string;
}

export interface MatchStateUpdate {
  status: MatchStatus;
  currentInnings: number;
  battingTeam: string;
  bowlingTeam: string;
  runs: number;
  wickets: number;
  ballsBowled: number;
  targetRuns: number | null;
  startedAt?: Date | null;
  completedAt?: Date | null;
}

export interface DeliveryTransitionResult {
  delivery: GeneratedDelivery;
  nextMatch: MatchStateUpdate;
}

interface OutcomeRule {
  eventType: BallEventType;
  batRuns: number;
  extras: number;
  isWicket: boolean;
  isLegalDelivery: boolean;
  weight: number;
}

const OUTCOME_RULES: readonly OutcomeRule[] = [
  { eventType: "DOT", batRuns: 0, extras: 0, isWicket: false, isLegalDelivery: true, weight: 28 },
  { eventType: "SINGLE", batRuns: 1, extras: 0, isWicket: false, isLegalDelivery: true, weight: 30 },
  { eventType: "DOUBLE", batRuns: 2, extras: 0, isWicket: false, isLegalDelivery: true, weight: 10 },
  { eventType: "TRIPLE", batRuns: 3, extras: 0, isWicket: false, isLegalDelivery: true, weight: 2 },
  { eventType: "FOUR", batRuns: 4, extras: 0, isWicket: false, isLegalDelivery: true, weight: 11 },
  { eventType: "SIX", batRuns: 6, extras: 0, isWicket: false, isLegalDelivery: true, weight: 6 },
  { eventType: "WIDE", batRuns: 0, extras: 1, isWicket: false, isLegalDelivery: false, weight: 4 },
  { eventType: "NO_BALL", batRuns: 0, extras: 1, isWicket: false, isLegalDelivery: false, weight: 3 },
  { eventType: "BYE", batRuns: 0, extras: 1, isWicket: false, isLegalDelivery: true, weight: 2 },
  { eventType: "LEG_BYE", batRuns: 0, extras: 1, isWicket: false, isLegalDelivery: true, weight: 2 },
  { eventType: "WICKET", batRuns: 0, extras: 0, isWicket: true, isLegalDelivery: true, weight: 6 },
];

const TOTAL_WEIGHT = OUTCOME_RULES.reduce((sum, rule) => sum + rule.weight, 0);

/**
 * Deterministic stateless hash in [0, 1) keyed by (matchId, seq).
 * Produces reproducible deliveries across restarts without in-memory RNG state.
 */
export function deterministicUnitFloat(seedInput: string): number {
  let hash = 2166136261;
  for (let i = 0; i < seedInput.length; i += 1) {
    hash ^= seedInput.charCodeAt(i);
    hash = Math.imul(hash, 16777619);
  }
  return ((hash >>> 0) % 1_000_000) / 1_000_000;
}

export function pickOutcomeBySeq(
  matchId: string,
  seq: number
): BallEventType {
  const roll = deterministicUnitFloat(`${matchId}:${seq}`) * TOTAL_WEIGHT;
  let cumulative = 0;
  for (const rule of OUTCOME_RULES) {
    cumulative += rule.weight;
    if (roll < cumulative) {
      return rule.eventType;
    }
  }
  return "DOT";
}

export function getOutcomeRule(eventType: BallEventType): OutcomeRule {
  const rule = OUTCOME_RULES.find((item) => item.eventType === eventType);
  if (!rule) {
    throw new Error(`Unsupported ball event type: ${eventType}`);
  }
  return rule;
}

export function selectActivePlayers(
  state: EngineMatchState,
  players: readonly EnginePlayer[]
): { batsman: EnginePlayer | null; bowler: EnginePlayer | null } {
  const battingSquad = players
    .filter((p) => p.team === state.battingTeam)
    .sort((a, b) => a.battingOrder - b.battingOrder);

  const bowlingSquad = players
    .filter((p) => p.team === state.bowlingTeam)
    .sort((a, b) => {
      const aRank = a.role === "BOWLER" ? 0 : a.role === "ALL_ROUNDER" ? 1 : 2;
      const bRank = b.role === "BOWLER" ? 0 : b.role === "ALL_ROUNDER" ? 1 : 2;
      return aRank - bRank || b.battingOrder - a.battingOrder;
    });

  const batsman =
    battingSquad.length > 0
      ? (battingSquad[state.wickets % battingSquad.length] ?? null)
      : null;

  const currentOverIndex = Math.floor(state.ballsBowled / BALLS_PER_OVER);
  const bowler =
    bowlingSquad.length > 0
      ? (bowlingSquad[currentOverIndex % bowlingSquad.length] ?? null)
      : null;

  return { batsman, bowler };
}

/**
 * Computes the next match state when a match is between innings or completed
 * (for autonomous looping demo simulation). NEVER modifies lastSeq.
 */
export function prepareMatchForNextDelivery(
  state: EngineMatchState,
  options: { loopOnComplete: boolean; now?: Date }
): MatchStateUpdate | null {
  const now = options.now ?? new Date();

  if (state.status === "SCHEDULED") {
    return {
      status: "LIVE",
      currentInnings: 1,
      battingTeam: state.teamA,
      bowlingTeam: state.teamB,
      runs: 0,
      wickets: 0,
      ballsBowled: 0,
      targetRuns: null,
      startedAt: now,
      completedAt: null,
    };
  }

  if (state.status === "INNINGS_BREAK") {
    return {
      status: "LIVE",
      currentInnings: 2,
      battingTeam: state.teamB,
      bowlingTeam: state.teamA,
      runs: 0,
      wickets: 0,
      ballsBowled: 0,
      targetRuns: state.targetRuns,
      completedAt: null,
    };
  }

  if (state.status === "COMPLETED" && options.loopOnComplete) {
    return {
      status: "LIVE",
      currentInnings: 1,
      battingTeam: state.teamA,
      bowlingTeam: state.teamB,
      runs: 0,
      wickets: 0,
      ballsBowled: 0,
      targetRuns: null,
      startedAt: now,
      completedAt: null,
    };
  }

  return null;
}

/**
 * Pure deterministic cricket delivery engine.
 * Applies a single ball outcome (either explicit for tests or deterministically chosen by seq)
 * and computes updated runs, wickets, legal balls, over transitions, and innings transitions.
 */
export function applyBallDelivery(
  state: EngineMatchState,
  players: readonly EnginePlayer[],
  eventType: BallEventType,
  now: Date = new Date()
): DeliveryTransitionResult {
  const rule = getOutcomeRule(eventType);
  const { batsman, bowler } = selectActivePlayers(state, players);

  const nextLegalBalls = rule.isLegalDelivery
    ? state.ballsBowled + 1
    : state.ballsBowled;

  // 1-indexed overNumber and ballInOver
  const overNumber = Math.floor(state.ballsBowled / BALLS_PER_OVER) + 1;
  const ballInOver = rule.isLegalDelivery
    ? (state.ballsBowled % BALLS_PER_OVER) + 1
    : state.ballsBowled % BALLS_PER_OVER;

  const nextRuns = state.runs + rule.batRuns + rule.extras;
  const nextWickets = rule.isWicket
    ? Math.min(MAX_WICKETS_PER_INNINGS, state.wickets + 1)
    : state.wickets;

  const maxBalls = state.oversLimit * BALLS_PER_OVER;
  const inningsExhausted =
    nextWickets >= MAX_WICKETS_PER_INNINGS || nextLegalBalls >= maxBalls;

  let nextStatus: MatchStatus = "LIVE";
  let nextTargetRuns = state.targetRuns;
  let completedAt: Date | null = null;

  if (state.currentInnings === 1 && inningsExhausted) {
    nextStatus = "INNINGS_BREAK";
    nextTargetRuns = nextRuns + 1;
  } else if (state.currentInnings === 2) {
    const targetChased =
      state.targetRuns !== null && nextRuns >= state.targetRuns;
    if (targetChased || inningsExhausted) {
      nextStatus = "COMPLETED";
      completedAt = now;
    }
  }

  return {
    delivery: {
      innings: state.currentInnings,
      overNumber,
      ballInOver,
      runs: rule.batRuns,
      extras: rule.extras,
      isWicket: rule.isWicket,
      isLegalDelivery: rule.isLegalDelivery,
      eventType: rule.eventType,
      batsmanId: batsman?.id ?? null,
      bowlerId: bowler?.id ?? null,
      batsmanName: batsman?.name ?? `${state.battingTeam} Batter`,
      bowlerName: bowler?.name ?? `${state.bowlingTeam} Bowler`,
    },
    nextMatch: {
      status: nextStatus,
      currentInnings: state.currentInnings,
      battingTeam: state.battingTeam,
      bowlingTeam: state.bowlingTeam,
      runs: nextRuns,
      wickets: nextWickets,
      ballsBowled: nextLegalBalls,
      targetRuns: nextTargetRuns,
      ...(completedAt ? { completedAt } : {}),
    },
  };
}
