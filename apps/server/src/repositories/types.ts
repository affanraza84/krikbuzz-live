import type {
  AuthUser,
  BallEvent,
  BallEventType,
  BallsSinceResponse,
  ChatMessage,
  LeaderboardEntry,
  MatchSummary,
  PredictionOption,
  PredictionRecord,
  UserRole,
} from "@krikbuzz/shared";

export interface StoredUser extends AuthUser {
  passwordHash: string;
}

export interface CreateUserData {
  email: string;
  passwordHash: string;
  displayName: string;
  role: UserRole;
}

export interface UserRepository {
  findByEmail(email: string): Promise<StoredUser | null>;
  create(data: CreateUserData): Promise<AuthUser>;
}

export interface PersistDeliveryOptions {
  eventTypeOverride?: BallEventType;
  loopOnComplete?: boolean;
  now?: Date;
}

export interface PersistDeliveryResult {
  match: MatchSummary;
  ball: BallEvent;
  outboxId: string;
}

export interface MatchRepository {
  listMatches(): Promise<MatchSummary[]>;
  findById(matchId: string): Promise<MatchSummary | null>;
  hasAnyBallInOver?(
    matchId: string,
    innings: number,
    overNumber: number
  ): Promise<boolean>;
  getBallsSince(
    matchId: string,
    since: number
  ): Promise<BallsSinceResponse | null>;
  persistNextDelivery(
    matchId: string,
    options?: PersistDeliveryOptions
  ): Promise<PersistDeliveryResult>;
  markOutboxPublished(outboxId: string): Promise<void>;
}

export interface CreatePredictionData {
  matchId: string;
  userId: string;
  innings: number;
  overNumber: number;
  option: PredictionOption;
}

export interface SettleOverResult {
  settledCount: number;
  actualRuns: number;
  actualWickets: number;
  leaderboard: LeaderboardEntry[];
}

export interface PredictionRepository {
  createPrediction(data: CreatePredictionData): Promise<PredictionRecord>;
  settleOver(
    matchId: string,
    innings: number,
    overNumber: number
  ): Promise<SettleOverResult>;
  getLeaderboard(matchId: string): Promise<LeaderboardEntry[]>;
}

export interface CreateChatMessageData {
  matchId: string;
  userId: string;
  content: string;
}

export interface ChatRepository {
  createApprovedMessage(data: CreateChatMessageData): Promise<ChatMessage>;
}

export interface CreateCommentaryData {
  matchId: string;
  ballId: string;
  seq: number;
  text: string;
  source: "AI" | "FALLBACK";
  model: string | null;
}

export interface CommentaryRecord {
  id: string;
  matchId: string;
  ballId: string;
  seq: number;
  text: string;
  source: "AI" | "FALLBACK";
  model: string | null;
  createdAt: string;
}

export interface CommentaryRepository {
  findByBallId(ballId: string): Promise<CommentaryRecord | null>;
  saveIfAbsent(data: CreateCommentaryData): Promise<{
    record: CommentaryRecord;
    created: boolean;
  }>;
}

export interface HealthProbe {
  checkDatabase(): Promise<"up" | "down" | "unconfigured">;
  checkRedis?(): Promise<"up" | "down" | "unconfigured">;
}
