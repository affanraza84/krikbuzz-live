import type { NextFunction, Request, Response } from "express";
import type { UserRole } from "@krikbuzz/shared";
import { verifyAccessToken, type JwtClaims } from "../lib/auth.js";
import { AppError } from "../lib/errors.js";

export interface AuthenticatedRequest extends Request {
  user?: JwtClaims;
}

export function createAuthenticateMiddleware(jwtSecret: string) {
  return (
    req: AuthenticatedRequest,
    _res: Response,
    next: NextFunction
  ) => {
    const authHeader = req.headers.authorization;
    if (!authHeader || !authHeader.startsWith("Bearer ")) {
      next(
        new AppError(
          401,
          "UNAUTHORIZED",
          "Missing or malformed Authorization header"
        )
      );
      return;
    }

    const token = authHeader.slice("Bearer ".length).trim();
    if (!token) {
      next(new AppError(401, "UNAUTHORIZED", "Missing bearer token"));
      return;
    }

    try {
      req.user = verifyAccessToken(token, jwtSecret);
      next();
    } catch (error) {
      next(error);
    }
  };
}

export function requireRole(...allowedRoles: UserRole[]) {
  return (
    req: AuthenticatedRequest,
    _res: Response,
    next: NextFunction
  ) => {
    if (!req.user) {
      next(new AppError(401, "UNAUTHORIZED", "Authentication required"));
      return;
    }

    if (!allowedRoles.includes(req.user.role)) {
      next(
        new AppError(
          403,
          "FORBIDDEN",
          "You do not have permission to perform this action"
        )
      );
      return;
    }

    next();
  };
}
