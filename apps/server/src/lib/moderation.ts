export interface ModerationResult {
  allowed: boolean;
  reason: string | null;
  provider: "gemini" | "fallback";
}

export interface ModerationService {
  moderate(content: string): Promise<ModerationResult>;
}

const ABUSIVE_PATTERNS: readonly RegExp[] = [
  /\b(idiot|moron|stupid|trash|loser|scam|fraud)\b/i,
  /\b(fuck|shit|bastard|asshole|bitch|dick)\w*/i,
  /\b(kill yourself|die in a fire|go die|hate you all)\b/i,
];

export class DeterministicModerationService implements ModerationService {
  async moderate(content: string): Promise<ModerationResult> {
    for (const pattern of ABUSIVE_PATTERNS) {
      if (pattern.test(content)) {
        return {
          allowed: false,
          reason: "Message violates community guidelines (abusive language)",
          provider: "fallback",
        };
      }
    }
    return { allowed: true, reason: null, provider: "fallback" };
  }
}

export interface GeminiModerationOptions {
  apiKey?: string;
  model?: string;
  timeoutMs?: number;
  fallback?: ModerationService;
}

/**
 * Gemini-powered AI chat moderation with deterministic fallback when
 * GEMINI_API_KEY is not configured or the upstream API times out.
 */
export class GeminiModerationService implements ModerationService {
  private readonly fallback: ModerationService;
  private readonly model: string;
  private readonly timeoutMs: number;

  constructor(private readonly options: GeminiModerationOptions = {}) {
    this.fallback = options.fallback ?? new DeterministicModerationService();
    this.model = options.model ?? "gemini-3.8-flash";
    this.timeoutMs = options.timeoutMs ?? 4000;
  }

  async moderate(content: string): Promise<ModerationResult> {
    if (!this.options.apiKey) {
      return this.fallback.moderate(content);
    }

    const controller = new AbortController();
    const timer = setTimeout(() => controller.abort(), this.timeoutMs);

    try {
      const endpoint = `https://generativelanguage.googleapis.com/v1beta/models/${encodeURIComponent(
        this.model
      )}:generateContent?key=${encodeURIComponent(this.options.apiKey)}`;

      const prompt = [
        "Classify whether the following live cricket fan chat message is abusive, hateful, harassing, or profane.",
        'Respond strictly with compact JSON: {"allowed": boolean, "reason": string | null}.',
        `Message: ${JSON.stringify(content)}`,
      ].join("\n");

      const response = await fetch(endpoint, {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        signal: controller.signal,
        body: JSON.stringify({
          contents: [{ role: "user", parts: [{ text: prompt }] }],
          generationConfig: {
            temperature: 0,
            responseMimeType: "application/json",
          },
        }),
      });

      if (!response.ok) {
        return this.fallback.moderate(content);
      }

      const data = (await response.json()) as {
        candidates?: Array<{
          content?: { parts?: Array<{ text?: string }> };
        }>;
      };
      const rawText = data.candidates?.[0]?.content?.parts?.[0]?.text;
      if (!rawText) {
        return this.fallback.moderate(content);
      }

      const parsed = JSON.parse(rawText) as {
        allowed?: boolean;
        reason?: string | null;
      };
      if (typeof parsed.allowed !== "boolean") {
        return this.fallback.moderate(content);
      }

      return {
        allowed: parsed.allowed,
        reason: parsed.allowed
          ? null
          : parsed.reason ?? "Message blocked by AI moderation",
        provider: "gemini",
      };
    } catch {
      return this.fallback.moderate(content);
    } finally {
      clearTimeout(timer);
    }
  }
}
