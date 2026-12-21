import bcrypt from "bcryptjs";
import jwt, { type SignOptions } from "jsonwebtoken";
import type { UserRole } from "@krikbuzz/shared";
import { AppError } from "./errors.js";

const BCRYPT_ROUNDS = 12;

export interface JwtClaims {
  sub: string;
  email: string;
  role: UserRole;
  displayName: string;
}

export async function hashPassword(password: string): Promise<string> {
  return bcrypt.hash(password, BCRYPT_ROUNDS);
}

export async function verifyPassword(
  password: string,
  passwordHash: string
): Promise<boolean> {
  return bcrypt.compare(password, passwordHash);
}

export function signAccessToken(
  claims: JwtClaims,
  secret: string,
  expiresIn: string
): string {
  if (!secret || secret.length < 16) {
    throw new AppError(
      500,
      "AUTH_CONFIG_ERROR",
      "JWT secret is not properly configured"
    );
  }
  const options: SignOptions = {
    expiresIn: expiresIn as SignOptions["expiresIn"],
  };
  return jwt.sign(claims, secret, options);
}

export function verifyAccessToken(token: string, secret: string): JwtClaims {
  try {
    const decoded = jwt.verify(token, secret);
    if (
      typeof decoded !== "object" ||
      decoded === null ||
      typeof decoded.sub !== "string" ||
      typeof decoded.email !== "string" ||
      (decoded.role !== "FAN" && decoded.role !== "ADMIN") ||
      typeof decoded.displayName !== "string"
    ) {
      throw new AppError(401, "INVALID_TOKEN", "Invalid authentication token");
    }

    return {
      sub: decoded.sub,
      email: decoded.email,
      role: decoded.role,
      displayName: decoded.displayName,
    };
  } catch (error) {
    if (error instanceof AppError) {
      throw error;
    }
    throw new AppError(401, "INVALID_TOKEN", "Invalid or expired token");
  }
}
