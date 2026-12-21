import type {
  AuthUser,
  BallEvent,
  BallEventType,
  BallsSinceResponse,
  MatchSummary,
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

export interface HealthProbe {
  checkDatabase(): Promise<"up" | "down" | "unconfigured">;
}
