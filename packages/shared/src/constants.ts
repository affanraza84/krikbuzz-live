export const CHAT_RATE_LIMIT = {
  MAX_MESSAGES: 5,
  WINDOW_SECONDS: 10,
} as const;

export const WS_MESSAGE_TYPES = {
  BALL: "ball",
  COMMENTARY: "commentary",
  CHAT: "chat",
  LEADERBOARD: "leaderboard",
  MATCH_STATUS: "match_status",
  ERROR: "error",
  PING: "ping",
  PONG: "pong",
} as const;

export const BALL_EVENT_TYPES = [
  "DOT",
  "SINGLE",
  "DOUBLE",
  "TRIPLE",
  "FOUR",
  "SIX",
  "WIDE",
  "NO_BALL",
  "BYE",
  "LEG_BYE",
  "WICKET",
] as const;

export const PREDICTION_OPTIONS = [
  "RUNS_0_5",
  "RUNS_6_10",
  "RUNS_11_PLUS",
] as const;

export const PREDICTION_BUCKET_LABELS = {
  RUNS_0_5: "0-5 runs",
  RUNS_6_10: "6-10 runs",
  RUNS_11_PLUS: "11+ runs",
} as const;

export const USER_ROLES = ["FAN", "ADMIN"] as const;

export const MATCH_STATUSES = [
  "SCHEDULED",
  "LIVE",
  "INNINGS_BREAK",
  "COMPLETED",
] as const;
