import type {
  BALL_EVENT_TYPES,
  MATCH_STATUSES,
  PREDICTION_OPTIONS,
  USER_ROLES,
  WS_MESSAGE_TYPES,
} from "./constants.js";

export type UserRole = (typeof USER_ROLES)[number];
export type MatchStatus = (typeof MATCH_STATUSES)[number];
export type BallEventType = (typeof BALL_EVENT_TYPES)[number];
export type PredictionOption = (typeof PREDICTION_OPTIONS)[number];
export type WsMessageType =
  (typeof WS_MESSAGE_TYPES)[keyof typeof WS_MESSAGE_TYPES];

export interface AuthUser {
  id: string;
  email: string;
  displayName: string;
  role: UserRole;
  createdAt: string;
}

export interface AuthResponse {
  token: string;
  user: AuthUser;
}

export interface HealthResponse {
  status: "ok" | "degraded";
  service: string;
  timestamp: string;
  uptimeSeconds: number;
  checks?: {
    database?: "up" | "down" | "unconfigured";
    redis?: "up" | "down" | "unconfigured";
  };
}

export interface MatchSummary {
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
  overs: string;
  ballsBowled: number;
  runRate: number;
  targetRuns: number | null;
  lastSeq: number;
  updatedAt: string;
}

export interface BallEvent {
  id: string;
  matchId: string;
  seq: number;
  innings: number;
  overNumber: number;
  ballInOver: number;
  runs: number;
  extras: number;
  isWicket: boolean;
  isLegalDelivery: boolean;
  eventType: BallEventType;
  batsmanName: string;
  bowlerName: string;
  commentary: string | null;
  createdAt: string;
}

export interface BallsSinceResponse {
  matchId: string;
  since: number;
  lastSeq: number;
  balls: BallEvent[];
}

export interface SimulateResponse {
  matchId: string;
  action: "start" | "stop" | "step";
  running: boolean;
  intervalMs: number | null;
  lastSeq: number;
  ball?: BallEvent;
  match?: MatchSummary;
}

export interface PredictionRecord {
  id: string;
  matchId: string;
  userId: string;
  innings: number;
  overNumber: number;
  option: PredictionOption;
  isCorrect: boolean | null;
  pointsAwarded: number;
  createdAt: string;
}

export interface LeaderboardEntry {
  rank: number;
  userId: string;
  displayName: string;
  totalPoints: number;
  correctPredictions: number;
  totalPredictions: number;
}

export interface ChatMessage {
  id: string;
  matchId: string;
  userId: string;
  displayName: string;
  content: string;
  createdAt: string;
}

export interface AskResponse {
  answer: string;
  groundedOnSeq: number;
  sources: string[];
}

export interface WsBallMessage {
  type: "ball";
  seq: number;
  matchId: string;
  data: BallEvent;
}

export interface WsCommentaryMessage {
  type: "commentary";
  seq: number;
  matchId: string;
  data: {
    ballId: string;
    seq: number;
    commentary: string;
  };
}

export interface WsChatMessage {
  type: "chat";
  matchId: string;
  data: ChatMessage;
}

export interface WsLeaderboardMessage {
  type: "leaderboard";
  matchId: string;
  data: LeaderboardEntry[];
}

export interface WsMatchStatusMessage {
  type: "match_status";
  matchId: string;
  data: MatchSummary;
}

export interface WsErrorMessage {
  type: "error";
  code: string;
  message: string;
}

export interface WsPongMessage {
  type: "pong";
  timestamp: string;
}

export type WsServerMessage =
  | WsBallMessage
  | WsCommentaryMessage
  | WsChatMessage
  | WsLeaderboardMessage
  | WsMatchStatusMessage
  | WsErrorMessage
  | WsPongMessage;

export interface ApiErrorBody {
  error: {
    code: string;
    message: string;
    details?: unknown;
  };
}
