import type { NextFunction, Request, Response } from "express";
import { SEED_USERS, toAuthUser, type MemoryStore } from "../store/memoryStore";
import type { AuthUser, Role } from "../types/domain";
import { AppError } from "./errorHandler";

declare global {
  namespace Express {
    interface User extends AuthUser {}
    interface Request {
      oauthAccessToken?: string;
      oauthScope?: string;
    }
  }
}

/**
 * Resolves OAuth 2.0 Bearer access tokens from the Authorization header.
 * If an invalid, expired, or revoked Bearer token is sent, rejects immediately with 401.
 */
export function attachBearerAuth(store: MemoryStore) {
  return (req: Request, _res: Response, next: NextFunction): void => {
    const authHeader = req.header("authorization");
    if (!authHeader) {
      next();
      return;
    }

    const [scheme, token] = authHeader.split(/\s+/);
    if (scheme?.toLowerCase() !== "bearer" || !token) {
      next(new AppError(401, "INVALID_TOKEN", "Invalid Authorization header. Expected Bearer token."));
      return;
    }

    const record = store.findOAuthTokenByAccess(token);
    if (!record || record.revokedAt) {
      next(new AppError(401, "INVALID_TOKEN", "OAuth access token is invalid or revoked."));
      return;
    }

    if (Date.now() > record.expiresAt) {
      next(new AppError(401, "TOKEN_EXPIRED", "OAuth access token has expired."));
      return;
    }

    const user = store.findUserById(record.userId);
    if (!user) {
      next(new AppError(401, "INVALID_TOKEN", "Token user no longer exists."));
      return;
    }

    req.user = toAuthUser(user);
    req.oauthAccessToken = record.accessToken;
    req.oauthScope = record.scope;
    next();
  };
}

const VALID_ROLES: ReadonlySet<string> = new Set(["STUDENT", "STAFF", "ADMIN"]);

/**
 * Session-first authentication middleware.
 * 1. Uses Passport session (`req.user`) when authenticated via OAuth or email/password login.
 * 2. In `NODE_ENV === "test"`, falls back to `x-user-id` / `x-user-role` headers for existing integration tests.
 */
export function authenticate(req: Request, _res: Response, next: NextFunction): void {
  if (req.user) {
    next();
    return;
  }

  if (process.env.NODE_ENV === "test") {
    const userIdHeader = req.header("x-user-id")?.trim();
    const roleHeader = req.header("x-user-role")?.trim().toUpperCase();

    if (userIdHeader) {
      const seeded = SEED_USERS[userIdHeader];
      if (seeded) {
        if (roleHeader && roleHeader !== seeded.role) {
          next(new AppError(403, "ROLE_MISMATCH", "Provided role does not match user account."));
          return;
        }
        req.user = seeded;
        next();
        return;
      }

      if (!roleHeader || !VALID_ROLES.has(roleHeader)) {
        next(
          new AppError(
            401,
            "UNAUTHORIZED",
            "Unknown user. Provide a valid x-user-role (STUDENT, STAFF, ADMIN) alongside x-user-id."
          )
        );
        return;
      }

      req.user = {
        id: userIdHeader,
        name: userIdHeader,
        email: `${userIdHeader}@campusprint.local`,
        role: roleHeader as Role
      };
      next();
      return;
    }
  }

  next(new AppError(401, "UNAUTHORIZED", "Authentication required. Please log in."));
}

export function requireRoles(...allowedRoles: Role[]) {
  return (req: Request, _res: Response, next: NextFunction): void => {
    if (!req.user) {
      next(new AppError(401, "UNAUTHORIZED", "Authentication required."));
      return;
    }
    if (!allowedRoles.includes(req.user.role)) {
      next(
        new AppError(
          403,
          "FORBIDDEN",
          `Role '${req.user.role}' is not permitted to perform this action.`
        )
      );
      return;
    }
    next();
  };
}

export function requirePageAuth(req: Request, res: Response, next: NextFunction): void {
  if (req.user) {
    next();
    return;
  }
  res.redirect("/login");
}
