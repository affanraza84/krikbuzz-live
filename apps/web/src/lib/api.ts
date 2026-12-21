import type {
  ApiErrorBody,
  AskResponse,
  AuthResponse,
  BallsSinceResponse,
  ChatMessage,
  LeaderboardEntry,
  MatchSummary,
  PredictionOption,
  PredictionRecord,
  SimulateResponse,
} from "@krikbuzz/shared";
import { API_BASE_URL } from "./config";

export class ApiError extends Error {
  constructor(
    public readonly status: number,
    public readonly code: string,
    message: string
  ) {
    super(message);
    this.name = "ApiError";
  }
}

async function request<T>(
  path: string,
  init: RequestInit = {},
  token?: string | null
): Promise<T> {
  const headers = new Headers(init.headers);
  if (init.body && !headers.has("Content-Type")) {
    headers.set("Content-Type", "application/json");
  }
  if (token) {
    headers.set("Authorization", `Bearer ${token}`);
  }

  const response = await fetch(`${API_BASE_URL}${path}`, {
    ...init,
    headers,
    cache: "no-store",
  });

  if (!response.ok) {
    const errBody = (await response.json().catch(() => null)) as ApiErrorBody | null;
    throw new ApiError(
      response.status,
      errBody?.error.code ?? "REQUEST_FAILED",
      errBody?.error.message ?? `Request failed with status ${response.status}`
    );
  }

  return (await response.json()) as T;
}

export const api = {
  getMatches(): Promise<MatchSummary[]> {
    return request<MatchSummary[]>("/api/matches");
  },

  getBallsSince(matchId: string, since = 0): Promise<BallsSinceResponse> {
    return request<BallsSinceResponse>(
      `/api/matches/${encodeURIComponent(matchId)}/balls?since=${since}`
    );
  },

  getLeaderboard(matchId: string): Promise<LeaderboardEntry[]> {
    return request<LeaderboardEntry[]>(
      `/api/matches/${encodeURIComponent(matchId)}/leaderboard`
    );
  },

  signup(input: {
    email: string;
    password: string;
    displayName: string;
  }): Promise<AuthResponse> {
    return request<AuthResponse>("/api/auth/signup", {
      method: "POST",
      body: JSON.stringify(input),
    });
  },

  login(input: { email: string; password: string }): Promise<AuthResponse> {
    return request<AuthResponse>("/api/auth/login", {
      method: "POST",
      body: JSON.stringify(input),
    });
  },

  submitPrediction(
    matchId: string,
    input: { innings: number; overNumber: number; option: PredictionOption },
    token: string
  ): Promise<PredictionRecord> {
    return request<PredictionRecord>(
      `/api/matches/${encodeURIComponent(matchId)}/predictions`,
      {
        method: "POST",
        body: JSON.stringify(input),
      },
      token
    );
  },

  sendChat(
    matchId: string,
    content: string,
    token: string
  ): Promise<ChatMessage> {
    return request<ChatMessage>(
      `/api/matches/${encodeURIComponent(matchId)}/chat`,
      {
        method: "POST",
        body: JSON.stringify({ content }),
      },
      token
    );
  },

  askMatch(matchId: string, question: string): Promise<AskResponse> {
    return request<AskResponse>(
      `/api/matches/${encodeURIComponent(matchId)}/ask`,
      {
        method: "POST",
        body: JSON.stringify({ question }),
      }
    );
  },

  simulate(
    matchId: string,
    input: { action: "start" | "stop" | "step"; intervalMs?: number },
    token: string
  ): Promise<SimulateResponse> {
    return request<SimulateResponse>(
      `/api/matches/${encodeURIComponent(matchId)}/simulate`,
      {
        method: "POST",
        body: JSON.stringify(input),
      },
      token
    );
  },
};
