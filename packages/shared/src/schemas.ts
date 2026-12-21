import { z } from "zod";
import { PREDICTION_OPTIONS } from "./constants.js";

export const signupSchema = z.object({
  email: z.string().trim().email().max(255),
  password: z.string().min(8).max(128),
  displayName: z.string().trim().min(2).max(50),
});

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

export const createPredictionSchema = z.object({
  innings: z.number().int().min(1).max(2).default(1),
  overNumber: z.number().int().min(1).max(50),
  option: z.enum(PREDICTION_OPTIONS),
});

export const createChatMessageSchema = z.object({
  content: z.string().trim().min(1).max(500),
});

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
