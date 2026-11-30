import bcrypt from "bcryptjs";
import { Router } from "express";
import type { JsonServerClient } from "../db/jsonServerClient";
import { authenticate, requireRoles } from "../middleware/auth";
import { AppError } from "../middleware/errorHandler";
import type { PublicUser, UserRecord } from "../types/domain";
import { signAccessToken } from "../utils/jwt";
import { loginSchema, registerSchema } from "../validators/auth.schema";

const SALT_ROUNDS = 10;

function toPublicUser(user: UserRecord): PublicUser {
  return {
    id: user.id,
    ...(user.name !== undefined ? { name: user.name } : {}),
    role: user.role,
    createdAt: user.createdAt
  };
}

export function createAuthRouter(db: JsonServerClient): Router {
  const router = Router();

  // POST /api/auth/register — Register with id, password (hashed), and role (USER | ADMIN)
  router.post("/register", async (req, res, next) => {
    try {
      const input = registerSchema.parse(req.body);

      const existing = await db.getById<UserRecord>("users", input.id);
      if (existing) {
        throw new AppError(409, "USER_ALREADY_EXISTS", `User with ID '${input.id}' already exists.`);
      }

      const passwordHash = await bcrypt.hash(input.password, SALT_ROUNDS);
      const userRecord: UserRecord = {
        id: input.id,
        ...(input.name !== undefined ? { name: input.name } : {}),
        role: input.role,
        passwordHash,
        createdAt: new Date().toISOString()
      };

      const created = await db.create<UserRecord>("users", userRecord);
      const token = signAccessToken({ id: created.id, role: created.role });

      res.status(201).json({
        token,
        user: toPublicUser(created)
      });
    } catch (err) {
      next(err);
    }
  });

  // POST /api/auth/login — Login with id & password, returns JWT token with role
  router.post("/login", async (req, res, next) => {
    try {
      const input = loginSchema.parse(req.body);

      const user = await db.getById<UserRecord>("users", input.id);
      if (!user) {
        throw new AppError(401, "INVALID_CREDENTIALS", "Invalid user ID or password.");
      }

      const validPassword = await bcrypt.compare(input.password, user.passwordHash);
      if (!validPassword) {
        throw new AppError(401, "INVALID_CREDENTIALS", "Invalid user ID or password.");
      }

      const token = signAccessToken({ id: user.id, role: user.role });

      res.status(200).json({
        token,
        user: toPublicUser(user)
      });
    } catch (err) {
      next(err);
    }
  });

  // GET /api/auth/me — Available to all logged-in users (USER & ADMIN)
  router.get("/me", authenticate, async (req, res, next) => {
    try {
      const user = await db.getById<UserRecord>("users", req.user!.id);
      if (!user) {
        throw new AppError(404, "USER_NOT_FOUND", "Authenticated user not found.");
      }
      res.status(200).json({ data: toPublicUser(user) });
    } catch (err) {
      next(err);
    }
  });

  // GET /api/auth/users — Admin-only endpoint listing all registered users (no password hashes)
  router.get("/users", authenticate, requireRoles("ADMIN"), async (_req, res, next) => {
    try {
      const users = await db.getAll<UserRecord>("users");
      res.status(200).json({ data: users.map(toPublicUser) });
    } catch (err) {
      next(err);
    }
  });

  return router;
}
