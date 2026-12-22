import type { BallEvent, MatchSummary } from "@krikbuzz/shared";
import type { MatchEventPublisher } from "../lib/publisher.js";
import type {
  CommentaryRecord,
  CommentaryRepository,
} from "../repositories/types.js";

export const MAX_COMMENTARY_LENGTH = 200;

/**
 * Validates and sanitizes AI-generated commentary before persisting.
 * Returns null if the output is empty, contains control chars, or is invalid.
 */
function hasControlChar(value: string): boolean {
  for (let i = 0; i < value.length; i += 1) {
    const code = value.charCodeAt(i);
    if (
      (code >= 0 && code <= 8) ||
      code === 11 ||
      code === 12 ||
      (code >= 14 && code <= 31) ||
      code === 127
    ) {
      return true;
    }
  }
  return false;
}

export function validateCommentaryOutput(raw: string): string | null {
  if (!raw || typeof raw !== "string") return null;

  if (hasControlChar(raw)) {
    return null;
  }

  const singleLine = raw
    .replace(/\s+/g, " ")
    .trim()
    .replace(/^["']|["']$/g, "")
    .trim();

  if (singleLine.length < 4) return null;
  if (singleLine.length > MAX_COMMENTARY_LENGTH) {
    return `${singleLine.slice(0, MAX_COMMENTARY_LENGTH - 1).trimEnd()}…`;
  }
  return singleLine;
}

export function buildFallbackCommentary(
  ball: BallEvent,
  match: MatchSummary
): string {
  const overLabel = `${Math.max(0, ball.overNumber - 1)}.${ball.ballInOver}`;
  const score = `${match.battingTeam} ${match.runs}/${match.wickets}`;

  switch (ball.eventType) {
    case "SIX":
      return `SIX! ${ball.batsmanName} launches ${ball.bowlerName} into the stands (${overLabel}). ${score}.`;
    case "FOUR":
      return `FOUR! Crisp boundary from ${ball.batsmanName} off ${ball.bowlerName} (${overLabel}). ${score}.`;
    case "WICKET":
      return `WICKET! ${ball.bowlerName} strikes to dismiss ${ball.batsmanName} (${overLabel}). ${score}.`;
    case "WIDE":
      return `Wide ball from ${ball.bowlerName}; 1 extra added (${overLabel}). ${score}.`;
    case "NO_BALL":
      return `No-ball called against ${ball.bowlerName}; 1 extra added (${overLabel}). ${score}.`;
    case "BYE":
      return `Bye taken off ${ball.bowlerName}; 1 extra added to the team total (${overLabel}). ${score}.`;
    case "LEG_BYE":
      return `Leg bye off ${ball.batsmanName} from ${ball.bowlerName}; 1 extra added (${overLabel}). ${score}.`;
    case "DOUBLE":
      return `Two runs taken by ${ball.batsmanName} off ${ball.bowlerName} (${overLabel}). ${score}.`;
    case "TRIPLE":
      return `Three well-run by ${ball.batsmanName} off ${ball.bowlerName} (${overLabel}). ${score}.`;
    case "SINGLE":
      return `${ball.batsmanName} rotates strike with a single off ${ball.bowlerName} (${overLabel}). ${score}.`;
    case "DOT":
    default:
      return `Dot ball — disciplined delivery from ${ball.bowlerName} to ${ball.batsmanName} (${overLabel}). ${score}.`;
  }
}

export interface CommentaryGenerator {
  generateLine(
    ball: BallEvent,
    match: MatchSummary
  ): Promise<{ text: string; source: "AI" | "FALLBACK"; model: string | null }>;
}

export interface GeminiCommentaryOptions {
  apiKey?: string;
  model?: string;
  timeoutMs?: number;
}

export class GeminiCommentaryGenerator implements CommentaryGenerator {
  private readonly model: string;
  private readonly timeoutMs: number;

  constructor(private readonly options: GeminiCommentaryOptions = {}) {
    this.model = options.model ?? "gemini-3.8-flash";
    this.timeoutMs = options.timeoutMs ?? 4000;
  }

  async generateLine(
    ball: BallEvent,
    match: MatchSummary
  ): Promise<{ text: string; source: "AI" | "FALLBACK"; model: string | null }> {
    const fallbackText = buildFallbackCommentary(ball, match);
    if (!this.options.apiKey) {
      return { text: fallbackText, source: "FALLBACK", model: null };
    }

    const controller = new AbortController();
    const timer = setTimeout(() => controller.abort(), this.timeoutMs);

    try {
      const endpoint = `https://generativelanguage.googleapis.com/v1beta/models/${encodeURIComponent(
        this.model
      )}:generateContent?key=${encodeURIComponent(this.options.apiKey)}`;

      const verifiedContext = {
        matchTitle: match.title,
        battingTeam: match.battingTeam,
        bowlingTeam: match.bowlingTeam,
        score: `${match.runs}/${match.wickets}`,
        overs: match.overs,
        ball: {
          seq: ball.seq,
          over: `${Math.max(0, ball.overNumber - 1)}.${ball.ballInOver}`,
          eventType: ball.eventType,
          runs: ball.runs,
          extras: ball.extras,
          isWicket: ball.isWicket,
          isLegalDelivery: ball.isLegalDelivery,
          batsmanName: ball.batsmanName,
          bowlerName: ball.bowlerName,
        },
      };

      const prompt = [
        "Write exactly ONE short, vivid cricket broadcast commentary sentence (max 160 chars) for the verified ball below.",
        "Do NOT invent any stats, injuries, records, or events not present in the JSON.",
        "Return plain text only — no quotes, markdown, or emojis.",
        JSON.stringify(verifiedContext),
      ].join("\n");

      const response = await fetch(endpoint, {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        signal: controller.signal,
        body: JSON.stringify({
          contents: [{ role: "user", parts: [{ text: prompt }] }],
          generationConfig: {
            temperature: 0.4,
            maxOutputTokens: 80,
          },
        }),
      });

      if (!response.ok) {
        return { text: fallbackText, source: "FALLBACK", model: null };
      }

      const data = (await response.json()) as {
        candidates?: Array<{
          content?: { parts?: Array<{ text?: string }> };
        }>;
      };
      const raw = data.candidates?.[0]?.content?.parts?.[0]?.text ?? "";
      const validated = validateCommentaryOutput(raw);
      if (!validated) {
        return { text: fallbackText, source: "FALLBACK", model: null };
      }

      return { text: validated, source: "AI", model: this.model };
    } catch {
      return { text: fallbackText, source: "FALLBACK", model: null };
    } finally {
      clearTimeout(timer);
    }
  }
}

export interface BallCommentaryServiceOptions {
  repository: CommentaryRepository;
  generator: CommentaryGenerator;
  publisher: MatchEventPublisher;
}

/**
 * Coordinates asynchronous, idempotent ball commentary generation and broadcasting.
 * Guarantees AI latency NEVER blocks ball persistence or WebSocket delivery.
 */
export class BallCommentaryService {
  private readonly inFlight = new Map<string, Promise<CommentaryRecord>>();

  constructor(private readonly options: BallCommentaryServiceOptions) {}

  /**
   * Fire-and-forget dispatch called strictly AFTER ball persistence & broadcast.
   */
  enqueue(match: MatchSummary, ball: BallEvent): void {
    void this.generateForBall(match, ball).catch((error) => {
      console.error(`[commentary:${ball.matchId}#${ball.seq}] failed:`, error);
    });
  }

  async generateForBall(
    match: MatchSummary,
    ball: BallEvent
  ): Promise<CommentaryRecord> {
    const existing = await this.options.repository.findByBallId(ball.id);
    if (existing) {
      return existing;
    }

    const pending = this.inFlight.get(ball.id);
    if (pending) {
      return pending;
    }

    const work = (async () => {
      const generated = await this.options.generator.generateLine(ball, match);
      const validated =
        validateCommentaryOutput(generated.text) ??
        buildFallbackCommentary(ball, match);

      const { record, created } = await this.options.repository.saveIfAbsent({
        matchId: ball.matchId,
        ballId: ball.id,
        seq: ball.seq,
        text: validated,
        source:
          validated === generated.text ? generated.source : "FALLBACK",
        model: validated === generated.text ? generated.model : null,
      });

      if (created && this.options.publisher.publishEvent) {
        await this.options.publisher.publishEvent({
          type: "commentary",
          seq: record.seq,
          matchId: record.matchId,
          data: {
            ballId: record.ballId,
            seq: record.seq,
            commentary: record.text,
          },
        });
      }

      return record;
    })();

    this.inFlight.set(ball.id, work);
    try {
      return await work;
    } finally {
      this.inFlight.delete(ball.id);
    }
  }
}
