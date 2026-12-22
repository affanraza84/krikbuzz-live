import { z } from "zod";
import { PREDICTION_OPTIONS } from "./constants.js";

const BUCKET_ALIAS_MAP = {
  "0-5": "RUNS_0_5",
  "6-10": "RUNS_6_10",
  "11+": "RUNS_11_PLUS",
  RUNS_0_5: "RUNS_0_5",
  RUNS_6_10: "RUNS_6_10",
  RUNS_11_PLUS: "RUNS_11_PLUS",
} as const;

/**
 * Accepts both the official contract `{ email, password, name }`
 * and the existing frontend shape `{ email, password, displayName }`.
 */
export const signupSchema = z
  .object({
    email: z.string().trim().email().max(255),
    password: z.string().min(8).max(128),
    displayName: z.string().trim().min(2).max(50).optional(),
    name: z.string().trim().min(2).max(50).optional(),
  })
  .refine((data) => Boolean(data.displayName || data.name), {
    message: "Name or displayName is required",
    path: ["name"],
  })
  .transform((data) => ({
    email: data.email,
    password: data.password,
    displayName: (data.displayName ?? data.name)!.trim(),
  }));

export const loginSchema = z.object({
  email: z.string().trim().email().max(255),
  password: z.string().min(1).max(128),
});

export const sinceQuerySchema = z.object({
  since: z.coerce.number().int().min(0).default(0),
});

export const wsQuerySchema = z.object({
  matchId: z.string().trim().min(1).max(128),
  since: z.coerce.number().int().min(0).default(0),
});

/**
 * Accepts both the official contract `{ innings, over, bucket: "0-5" | "6-10" | "11+" }`
 * and the existing frontend shape `{ innings, overNumber, option: "RUNS_*" }`.
 */
export const createPredictionSchema = z
  .object({
    innings: z.number().int().min(1).max(2).default(1),
    overNumber: z.number().int().min(1).max(50).optional(),
    over: z.number().int().min(1).max(50).optional(),
    option: z.enum(PREDICTION_OPTIONS).optional(),
    bucket: z.enum(["0-5", "6-10", "11+"]).optional(),
  })
  .refine((data) => data.overNumber !== undefined || data.over !== undefined, {
    message: "over or overNumber is required",
    path: ["over"],
  })
  .refine((data) => data.option !== undefined || data.bucket !== undefined, {
    message: "bucket or option is required",
    path: ["bucket"],
  })
  .transform((data) => ({
    innings: data.innings,
    overNumber: (data.overNumber ?? data.over)!,
    option: BUCKET_ALIAS_MAP[(data.option ?? data.bucket)!],
  }));

/**
 * Accepts both the official contract `{ text }`
 * and the existing frontend shape `{ content }`.
 */
export const createChatMessageSchema = z
  .object({
    content: z.string().trim().min(1).max(500).optional(),
    text: z.string().trim().min(1).max(500).optional(),
  })
  .refine((data) => Boolean(data.content || data.text), {
    message: "text or content is required",
    path: ["text"],
  })
  .transform((data) => ({
    content: (data.content ?? data.text)!.trim(),
  }));

export const askQuestionSchema = z.object({
  question: z.string().trim().min(2).max(400),
});

export const simulateRequestSchema = z.object({
  action: z.enum(["start", "stop", "step"]).default("step"),
  intervalMs: z.number().int().min(500).max(30000).optional(),
});

export type SignupInput = z.infer<typeof signupSchema>;
export type LoginInput = z.infer<typeof loginSchema>;
export type SinceQuery = z.infer<typeof sinceQuerySchema>;
export type WsQuery = z.infer<typeof wsQuerySchema>;
export type CreatePredictionInput = z.infer<typeof createPredictionSchema>;
export type CreateChatMessageInput = z.infer<typeof createChatMessageSchema>;
export type AskQuestionInput = z.infer<typeof askQuestionSchema>;
export type SimulateRequestInput = z.infer<typeof simulateRequestSchema>;
