import jwt from "jsonwebtoken";
import type { AuthUser, Role } from "../types/domain";

const DEFAULT_JWT_SECRET = "campusprint-dev-jwt-secret-change-in-production";

export function getJwtSecret(): string {
  return process.env.JWT_SECRET ?? DEFAULT_JWT_SECRET;
}

export interface JwtTokenPayload {
  sub: string;
  id: string;
  role: Role;
}

export function signAccessToken(user: AuthUser): string {
  const payload: JwtTokenPayload = {
    sub: user.id,
    id: user.id,
    role: user.role
  };
  return jwt.sign(payload, getJwtSecret(), { expiresIn: "2h" });
}

export function verifyAccessToken(token: string): AuthUser {
  const decoded = jwt.verify(token, getJwtSecret()) as jwt.JwtPayload & Partial<JwtTokenPayload>;
  if (!decoded || typeof decoded.id !== "string" || (decoded.role !== "USER" && decoded.role !== "ADMIN")) {
    throw new Error("Invalid token payload");
  }
  return {
    id: decoded.id,
    role: decoded.role
  };
}
