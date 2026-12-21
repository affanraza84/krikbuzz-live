import type { AuthUser, MatchSummary, UserRole } from "@krikbuzz/shared";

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

export interface MatchRepository {
  listMatches(): Promise<MatchSummary[]>;
}

export interface HealthProbe {
  checkDatabase(): Promise<"up" | "down" | "unconfigured">;
}
