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
  "WICKET",
] as const;

export const PREDICTION_OPTIONS = [
  "0-4_RUNS",
  "5-8_RUNS",
  "9-12_RUNS",
  "13+_RUNS",
  "WICKET_IN_OVER",
] as const;

export const USER_ROLES = ["USER", "ADMIN"] as const;

export const MATCH_STATUSES = [
  "SCHEDULED",
  "LIVE",
  "INNINGS_BREAK",
  "COMPLETED",
] as const;
