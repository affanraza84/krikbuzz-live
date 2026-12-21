import { Router, type Response } from "express";
import {
  loginSchema,
  signupSchema,
  type AuthResponse,
  type LoginInput,
  type SignupInput,
} from "@krikbuzz/shared";
import {
  hashPassword,
  signAccessToken,
  verifyPassword,
} from "../lib/auth.js";
import { AppError } from "../lib/errors.js";
import { validateBody } from "../middleware/validate.js";
import type { UserRepository } from "../repositories/types.js";

export interface AuthRouterOptions {
  users: UserRepository;
  jwtSecret: string;
  jwtExpiresIn: string;
}

export function createAuthRouter(options: AuthRouterOptions): Router {
  const router = Router();

  router.post(
    "/signup",
    validateBody(signupSchema),
    async (req, res: Response<AuthResponse>, next) => {
      try {
        const input = req.body as SignupInput;
        const normalizedEmail = input.email.toLowerCase();

        const existing = await options.users.findByEmail(normalizedEmail);
        if (existing) {
          throw new AppError(
            409,
            "EMAIL_ALREADY_EXISTS",
            "An account with this email already exists"
          );
        }

        const passwordHash = await hashPassword(input.password);
        // Security invariant: public registration ALWAYS creates FAN accounts.
        const user = await options.users.create({
          email: normalizedEmail,
          passwordHash,
          displayName: input.displayName,
          role: "FAN",
        });

        const token = signAccessToken(
          {
            sub: user.id,
            email: user.email,
            role: user.role,
            displayName: user.displayName,
          },
          options.jwtSecret,
          options.jwtExpiresIn
        );

        res.status(201).json({ token, user });
      } catch (error) {
        next(error);
      }
    }
  );

  router.post(
    "/login",
    validateBody(loginSchema),
    async (req, res: Response<AuthResponse>, next) => {
      try {
        const input = req.body as LoginInput;
        const normalizedEmail = input.email.toLowerCase();

        const storedUser = await options.users.findByEmail(normalizedEmail);
        if (!storedUser) {
          throw new AppError(
            401,
            "INVALID_CREDENTIALS",
            "Invalid email or password"
          );
        }

        const passwordOk = await verifyPassword(
          input.password,
          storedUser.passwordHash
        );
        if (!passwordOk) {
          throw new AppError(
            401,
            "INVALID_CREDENTIALS",
            "Invalid email or password"
          );
        }

        const user = {
          id: storedUser.id,
          email: storedUser.email,
          displayName: storedUser.displayName,
          role: storedUser.role,
          createdAt: storedUser.createdAt,
        };

        const token = signAccessToken(
          {
            sub: user.id,
            email: user.email,
            role: user.role,
            displayName: user.displayName,
          },
          options.jwtSecret,
          options.jwtExpiresIn
        );

        res.status(200).json({ token, user });
      } catch (error) {
        next(error);
      }
    }
  );

  return router;
}
