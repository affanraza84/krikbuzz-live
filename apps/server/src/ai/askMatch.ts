import type { AskResponse, BallEvent, MatchSummary } from "@krikbuzz/shared";

export type QuestionIntent =
  | "TOP_SCORER"
  | "TOP_WICKET_TAKER"
  | "SCORE_SUMMARY"
  | "RUN_RATE"
  | "RECENT_BALLS"
  | "UNSUPPORTED";

export interface BatterStats {
  name: string;
  runs: number;
  ballsFaced: number;
  fours: number;
  sixes: number;
}

export interface BowlerStats {
  name: string;
  wickets: number;
  runsConceded: number;
  legalBalls: number;
}

export interface VerifiedMatchStats {
  matchId: string;
  title: string;
  status: string;
  innings: number;
  battingTeam: string;
  bowlingTeam: string;
  runs: number;
  wickets: number;
  overs: string;
  runRate: number;
  targetRuns: number | null;
  lastSeq: number;
  totalBallsPersisted: number;
  topScorer: BatterStats | null;
  topWicketTaker: BowlerStats | null;
  recentBalls: Array<{
    seq: number;
    over: string;
    eventType: string;
    runs: number;
    extras: number;
    isWicket: boolean;
    batsmanName: string;
    bowlerName: string;
  }>;
}

/**
 * Deterministic question classifier for supported match statistics.
 * Refuses predictions, speculative opinions, and off-topic questions.
 */
export function classifyQuestion(question: string): QuestionIntent {
  const q = question.toLowerCase();

  // Never treat prediction / speculative questions as verified match facts.
  if (
    /\b(will win|who wins|predict|prediction|forecast|bet|odds|next year|world cup|weather|pitch tomorrow|salary|net worth)\b/.test(
      q
    )
  ) {
    return "UNSUPPORTED";
  }

  if (/\b(top scorer|highest scorer|most runs|leading run)\b/.test(q)) {
    return "TOP_SCORER";
  }

  if (
    /\b(top wicket|most wickets|leading wicket|best bowler|highest wicket)\b/.test(
      q
    )
  ) {
    return "TOP_WICKET_TAKER";
  }

  if (/\b(run rate|crr|scoring rate)\b/.test(q)) {
    return "RUN_RATE";
  }

  if (/\b(last ball|recent ball|last over|latest delivery|what happened)\b/.test(q)) {
    return "RECENT_BALLS";
  }

  if (/\b(score|wickets|overs|how many runs|target|status|summary)\b/.test(q)) {
    return "SCORE_SUMMARY";
  }

  return "UNSUPPORTED";
}

/**
 * Aggregates verified cricket statistics deterministically from persisted ball rows.
 * Never delegates calculations to an LLM.
 */
export function computeVerifiedStats(
  match: MatchSummary,
  balls: readonly BallEvent[]
): VerifiedMatchStats {
  const batters = new Map<string, BatterStats>();
  const bowlers = new Map<string, BowlerStats>();

  for (const ball of balls) {
    const batter = batters.get(ball.batsmanName) ?? {
      name: ball.batsmanName,
      runs: 0,
      ballsFaced: 0,
      fours: 0,
      sixes: 0,
    };
    batter.runs += ball.runs;
    if (ball.isLegalDelivery) {
      batter.ballsFaced += 1;
    }
    if (ball.eventType === "FOUR") batter.fours += 1;
    if (ball.eventType === "SIX") batter.sixes += 1;
    batters.set(ball.batsmanName, batter);

    const bowler = bowlers.get(ball.bowlerName) ?? {
      name: ball.bowlerName,
      wickets: 0,
      runsConceded: 0,
      legalBalls: 0,
    };
    bowler.runsConceded += ball.runs + ball.extras;
    if (ball.isWicket) bowler.wickets += 1;
    if (ball.isLegalDelivery) bowler.legalBalls += 1;
    bowlers.set(ball.bowlerName, bowler);
  }

  const topScorer =
    [...batters.values()].sort(
      (a, b) => b.runs - a.runs || a.ballsFaced - b.ballsFaced
    )[0] ?? null;

  const topWicketTaker =
    [...bowlers.values()].sort(
      (a, b) => b.wickets - a.wickets || a.runsConceded - b.runsConceded
    )[0] ?? null;

  const recentBalls = [...balls]
    .sort((a, b) => b.seq - a.seq)
    .slice(0, 6)
    .reverse()
    .map((b) => ({
      seq: b.seq,
      over: `${Math.max(0, b.overNumber - 1)}.${b.ballInOver}`,
      eventType: b.eventType,
      runs: b.runs,
      extras: b.extras,
      isWicket: b.isWicket,
      batsmanName: b.batsmanName,
      bowlerName: b.bowlerName,
    }));

  return {
    matchId: match.id,
    title: match.title,
    status: match.status,
    innings: match.currentInnings,
    battingTeam: match.battingTeam,
    bowlingTeam: match.bowlingTeam,
    runs: match.runs,
    wickets: match.wickets,
    overs: match.overs,
    runRate: match.runRate,
    targetRuns: match.targetRuns,
    lastSeq: match.lastSeq,
    totalBallsPersisted: balls.length,
    topScorer,
    topWicketTaker,
    recentBalls,
  };
}

export function buildDeterministicAnswer(
  intent: QuestionIntent,
  stats: VerifiedMatchStats
): { answer: string; sources: string[] } | null {
  switch (intent) {
    case "TOP_SCORER": {
      if (!stats.topScorer) {
        return {
          answer:
            "Insufficient data: no deliveries have been recorded yet to determine a top scorer.",
          sources: [`match:${stats.matchId}:balls`],
        };
      }
      const b = stats.topScorer;
      return {
        answer: `${b.name} is the top scorer with ${b.runs} run${b.runs === 1 ? "" : "s"} off ${b.ballsFaced} legal ball${b.ballsFaced === 1 ? "" : "s"} (${b.fours} fours, ${b.sixes} sixes).`,
        sources: [`match:${stats.matchId}:balls`, `seq:1..${stats.lastSeq}`],
      };
    }

    case "TOP_WICKET_TAKER": {
      if (!stats.topWicketTaker || stats.topWicketTaker.wickets === 0) {
        return {
          answer: "No wickets have fallen yet in the persisted match record.",
          sources: [`match:${stats.matchId}:balls`],
        };
      }
      const bw = stats.topWicketTaker;
      return {
        answer: `${bw.name} leads with ${bw.wickets} wicket${bw.wickets === 1 ? "" : "s"} conceding ${bw.runsConceded} runs.`,
        sources: [`match:${stats.matchId}:balls`, `seq:1..${stats.lastSeq}`],
      };
    }

    case "RUN_RATE":
      return {
        answer: `${stats.battingTeam}'s current run rate is ${stats.runRate} (${stats.runs}/${stats.wickets} in ${stats.overs} overs).`,
        sources: [`match:${stats.matchId}:summary`],
      };

    case "RECENT_BALLS": {
      if (stats.recentBalls.length === 0) {
        return {
          answer: "No deliveries have been bowled yet.",
          sources: [`match:${stats.matchId}:balls`],
        };
      }
      const summary = stats.recentBalls
        .map((b) => `#${b.seq} (${b.eventType})`)
        .join(", ");
      return {
        answer: `Recent deliveries: ${summary}.`,
        sources: [
          `match:${stats.matchId}:balls`,
          `seq:${stats.recentBalls[0]!.seq}..${stats.lastSeq}`,
        ],
      };
    }

    case "SCORE_SUMMARY": {
      const targetPart =
        stats.targetRuns !== null ? ` Target: ${stats.targetRuns}.` : "";
      return {
        answer: `${stats.battingTeam} are ${stats.runs}/${stats.wickets} in ${stats.overs} overs (CRR ${stats.runRate}).${targetPart}`,
        sources: [`match:${stats.matchId}:summary`],
      };
    }

    case "UNSUPPORTED":
    default:
      return null;
  }
}

export interface AskMatchServiceOptions {
  apiKey?: string;
  model?: string;
  timeoutMs?: number;
}

/**
 * Grounded AI match assistant.
 * Supplies Gemini strictly with backend-computed match statistics and refuses
 * unsupported or speculative/prediction questions.
 */
export class AskMatchService {
  private readonly model: string;
  private readonly timeoutMs: number;

  constructor(private readonly options: AskMatchServiceOptions = {}) {
    this.model = options.model ?? "gemini-2.0-flash";
    this.timeoutMs = options.timeoutMs ?? 4500;
  }

  async answerQuestion(
    match: MatchSummary,
    balls: readonly BallEvent[],
    question: string
  ): Promise<AskResponse> {
    const intent = classifyQuestion(question);
    const stats = computeVerifiedStats(match, balls);

    if (intent === "UNSUPPORTED") {
      return {
        answer:
          "I can only answer questions about verified statistics from this match (score, run rate, top scorer, top wicket-taker, and recent deliveries). I cannot answer speculative or unsupported questions or present predictions as facts.",
        groundedOnSeq: stats.lastSeq,
        sources: [`match:${match.id}:policy`],
      };
    }

    const deterministic = buildDeterministicAnswer(intent, stats)!;
    if (!this.options.apiKey) {
      return {
        answer: deterministic.answer,
        groundedOnSeq: stats.lastSeq,
        sources: deterministic.sources,
      };
    }

    const controller = new AbortController();
    const timer = setTimeout(() => controller.abort(), this.timeoutMs);

    try {
      const endpoint = `https://generativelanguage.googleapis.com/v1beta/models/${encodeURIComponent(
        this.model
      )}:generateContent?key=${encodeURIComponent(this.options.apiKey)}`;

      const prompt = [
        "You are a grounded cricket match assistant.",
        "Answer the question strictly using ONLY the verified facts JSON below.",
        "Never invent, estimate, or extrapolate scores, wickets, or player stats.",
        "Never present predictions as verified match facts.",
        "If the JSON does not contain enough data, state that clearly.",
        `Question: ${JSON.stringify(question)}`,
        `VerifiedFacts: ${JSON.stringify(stats)}`,
      ].join("\n");

      const response = await fetch(endpoint, {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        signal: controller.signal,
        body: JSON.stringify({
          contents: [{ role: "user", parts: [{ text: prompt }] }],
          generationConfig: {
            temperature: 0,
            maxOutputTokens: 160,
          },
        }),
      });

      if (!response.ok) {
        return {
          answer: deterministic.answer,
          groundedOnSeq: stats.lastSeq,
          sources: deterministic.sources,
        };
      }

      const data = (await response.json()) as {
        candidates?: Array<{
          content?: { parts?: Array<{ text?: string }> };
        }>;
      };
      const text = data.candidates?.[0]?.content?.parts?.[0]?.text?.trim();
      if (!text) {
        return {
          answer: deterministic.answer,
          groundedOnSeq: stats.lastSeq,
          sources: deterministic.sources,
        };
      }

      return {
        answer: text,
        groundedOnSeq: stats.lastSeq,
        sources: deterministic.sources,
      };
    } catch {
      return {
        answer: deterministic.answer,
        groundedOnSeq: stats.lastSeq,
        sources: deterministic.sources,
      };
    } finally {
      clearTimeout(timer);
    }
  }
}
