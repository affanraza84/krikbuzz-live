import type { MatchSummary, PredictionOption } from "@krikbuzz/shared";

const BUCKET_ORDER: readonly PredictionOption[] = [
  "RUNS_0_5",
  "RUNS_6_10",
  "RUNS_11_PLUS",
];

export const EXACT_PREDICTION_POINTS = 10;
export const ADJACENT_PREDICTION_POINTS = 3;
export const MISS_PREDICTION_POINTS = 0;

export function bucketForRuns(runs: number): PredictionOption {
  if (runs <= 5) return "RUNS_0_5";
  if (runs <= 10) return "RUNS_6_10";
  return "RUNS_11_PLUS";
}

export interface PredictionScoreResult {
  actualBucket: PredictionOption;
  isCorrect: boolean;
  pointsAwarded: number;
}

export function scorePrediction(
  predicted: PredictionOption,
  actualRuns: number
): PredictionScoreResult {
  const actualBucket = bucketForRuns(actualRuns);
  const predictedIdx = BUCKET_ORDER.indexOf(predicted);
  const actualIdx = BUCKET_ORDER.indexOf(actualBucket);
  const distance = Math.abs(predictedIdx - actualIdx);

  if (distance === 0) {
    return {
      actualBucket,
      isCorrect: true,
      pointsAwarded: EXACT_PREDICTION_POINTS,
    };
  }

  if (distance === 1) {
    return {
      actualBucket,
      isCorrect: false,
      pointsAwarded: ADJACENT_PREDICTION_POINTS,
    };
  }

  return {
    actualBucket,
    isCorrect: false,
    pointsAwarded: MISS_PREDICTION_POINTS,
  };
}

/**
 * Determines whether a target (innings, overNumber) is already locked for predictions.
 * Predictions lock immediately when the over starts (even on ball 1 or an illegal delivery).
 */
export function isOverLocked(
  match: Pick<
    MatchSummary,
    "status" | "currentInnings" | "ballsBowled" | "oversLimit"
  >,
  innings: number,
  overNumber: number,
  hasAnyBallInOver = false
): boolean {
  if (match.status === "COMPLETED") {
    return true;
  }

  if (overNumber < 1 || overNumber > match.oversLimit) {
    return true;
  }

  // Cannot predict a past innings.
  if (innings < match.currentInnings) {
    return true;
  }

  // Future innings overs are still open.
  if (innings > match.currentInnings) {
    return false;
  }

  if (match.status === "INNINGS_BREAK") {
    return true;
  }

  const currentOver = Math.floor(match.ballsBowled / 6) + 1;
  if (overNumber < currentOver) {
    return true;
  }

  if (overNumber === currentOver) {
    const ballsInCurrentOver = match.ballsBowled % 6;
    if (ballsInCurrentOver > 0 || hasAnyBallInOver) {
      return true;
    }
  }

  return false;
}
