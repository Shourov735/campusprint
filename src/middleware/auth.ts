import type { NextFunction, Request, Response } from "express";
import type { AuthUser, Role } from "../types/domain";
import { verifyAccessToken } from "../utils/jwt";
import { AppError } from "./errorHandler";

declare global {
  namespace Express {
    interface Request {
      user?: AuthUser;
    }
  }
}

/**
 * Verifies a Bearer JWT token from the Authorization header
 * and attaches `{ id, role }` to `req.user`.
 */
export function authenticate(req: Request, _res: Response, next: NextFunction): void {
  const authHeader = req.header("authorization");
  if (!authHeader || !authHeader.startsWith("Bearer ")) {
    next(
      new AppError(
        401,
        "UNAUTHORIZED",
        "Authentication required. Provide an Authorization: Bearer <token> header."
      )
    );
    return;
  }

  const token = authHeader.slice("Bearer ".length).trim();
  if (!token) {
    next(new AppError(401, "UNAUTHORIZED", "Bearer token is missing."));
    return;
  }

  try {
    req.user = verifyAccessToken(token);
    next();
  } catch {
    next(new AppError(401, "INVALID_TOKEN", "Invalid or expired JWT token."));
  }
}

/**
 * Restricts route access to specific JWT roles (`USER` or `ADMIN`).
 */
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
