import type { PrismaClient } from "@prisma/client";
import type { AuthUser, MatchSummary } from "@krikbuzz/shared";
import { toMatchSummary } from "../lib/format.js";
import type {
  CreateUserData,
  HealthProbe,
  MatchRepository,
  StoredUser,
  UserRepository,
} from "./types.js";

export class PrismaUserRepository implements UserRepository {
  constructor(private readonly prisma: PrismaClient) {}

  async findByEmail(email: string): Promise<StoredUser | null> {
    const user = await this.prisma.user.findUnique({
      where: { email },
      select: {
        id: true,
        email: true,
        passwordHash: true,
        displayName: true,
        role: true,
        createdAt: true,
      },
    });
    if (!user) return null;

    return {
      id: user.id,
      email: user.email,
      passwordHash: user.passwordHash,
      displayName: user.displayName,
      role: user.role,
      createdAt: user.createdAt.toISOString(),
    };
  }

  async create(data: CreateUserData): Promise<AuthUser> {
    const user = await this.prisma.user.create({
      data: {
        email: data.email,
        passwordHash: data.passwordHash,
        displayName: data.displayName,
        role: data.role,
      },
      select: {
        id: true,
        email: true,
        displayName: true,
        role: true,
        createdAt: true,
      },
    });

    return {
      id: user.id,
      email: user.email,
      displayName: user.displayName,
      role: user.role,
      createdAt: user.createdAt.toISOString(),
    };
  }
}

export class PrismaMatchRepository implements MatchRepository {
  constructor(private readonly prisma: PrismaClient) {}

  async listMatches(): Promise<MatchSummary[]> {
    const rows = await this.prisma.match.findMany({
      orderBy: [{ status: "asc" }, { updatedAt: "desc" }],
      select: {
        id: true,
        title: true,
        teamA: true,
        teamB: true,
        venue: true,
        oversLimit: true,
        status: true,
        currentInnings: true,
        battingTeam: true,
        bowlingTeam: true,
        runs: true,
        wickets: true,
        ballsBowled: true,
        targetRuns: true,
        lastSeq: true,
        updatedAt: true,
      },
    });
    return rows.map(toMatchSummary);
  }
}

export class PrismaHealthProbe implements HealthProbe {
  constructor(private readonly prisma: PrismaClient | null) {}

  async checkDatabase(): Promise<"up" | "down" | "unconfigured"> {
    if (!this.prisma) {
      return "unconfigured";
    }
    try {
      await this.prisma.$queryRaw`SELECT 1`;
      return "up";
    } catch {
      return "down";
    }
  }
}
