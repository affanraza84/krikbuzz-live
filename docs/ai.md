# Krikbuzz Live — AI Architecture & Prompts

## Configuration

| Environment Variable | Default | Purpose |
| :--- | :--- | :--- |
| `GEMINI_API_KEY` | *(empty — fallback mode)* | Google Gemini API key |
| `GEMINI_MODEL` | `gemini-2.0-flash` | Gemini model used for commentary, moderation, and Q&A |

No production keys are hardcoded. When `GEMINI_API_KEY` is unset, times out, or returns an invalid payload, all three AI features degrade safely to deterministic fallbacks.

---

## Feature A — Asynchronous Ball Commentary

- **File**: `apps/server/src/ai/commentary.ts`
- **Data flow**:
  1. `MatchSimulator.step()` persists `Ball` + `EventOutbox` in PostgreSQL inside a transaction.
  2. Ball event is published immediately to `EventBus` → `MatchWsHub` (`type: "ball"`).
  3. Only **after** persistence and broadcast does `commentaryService.enqueue(match, ball)` dispatch asynchronously (fire-and-forget). AI latency **never** blocks ball delivery.
  4. Duplicate prevention uses both an in-memory `inFlight` map and the database `Commentary.ballId @unique` / `@@unique([matchId, seq])` constraints (`saveIfAbsent`).
  5. Output is validated by `validateCommentaryOutput` (single line, no control chars, quotes trimmed, max 200 chars).
  6. Persisted commentary is broadcast as `{ "type": "commentary", "seq", "matchId", "data": { ballId, seq, commentary } }`.
- **Prompt policy**: Only verified ball and match JSON context is sent. The prompt forbids inventing records, injuries, or statistics not present in the JSON.
- **Fallback**: `buildFallbackCommentary(ball, match)` produces a deterministic single-line cricket commentary string per event type (`DOT`, `SINGLE`, `DOUBLE`, `TRIPLE`, `FOUR`, `SIX`, `WIDE`, `NO_BALL`, `WICKET`).

---

## Feature B — Grounded Ask the Match (`POST /api/matches/:id/ask`)

- **File**: `apps/server/src/ai/askMatch.ts`
- **Data flow**:
  1. Request validated by `askQuestionSchema` (`question` 2–400 chars).
  2. `classifyQuestion(question)` classifies intent deterministically (`TOP_SCORER`, `TOP_WICKET_TAKER`, `SCORE_SUMMARY`, `RUN_RATE`, `RECENT_BALLS`, or `UNSUPPORTED`).
  3. Speculative/prediction/off-topic questions are immediately refused with a policy message — **never** sent to Gemini and **never** presented as verified facts.
  4. `computeVerifiedStats(match, balls)` aggregates all batting, bowling, and recent-ball statistics strictly in backend TypeScript from PostgreSQL rows.
  5. Only the question and `VerifiedMatchStats` JSON are passed to Gemini (`temperature: 0`).
  6. Response returns `{ answer, groundedOnSeq, sources }`.
- **Fallback**: `buildDeterministicAnswer(intent, stats)` returns exact backend-computed facts whenever Gemini is unconfigured, times out (4.5s), or fails.

---

## Feature C — Chat Moderation

- **File**: `apps/server/src/lib/moderation.ts`
- **Data flow**:
  1. `POST /api/matches/:id/chat` checks the 5-messages/10-seconds rate limiter first (`429`).
  2. `GeminiModerationService.moderate(content)` sends the message with a 4s abort timeout and `responseMimeType: "application/json"`, expecting `{"allowed": boolean, "reason": string | null}`.
  3. Abusive messages return HTTP **`422 MODERATION_BLOCKED`** and are **never persisted or broadcast**.
- **Fallback**: `DeterministicModerationService` regex filter handles unconfigured keys, timeouts, HTTP errors, and malformed JSON.
