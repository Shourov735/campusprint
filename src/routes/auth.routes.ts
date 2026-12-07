import { createHash, randomInt } from "node:crypto";
import bcrypt from "bcryptjs";
import { Router, type NextFunction, type Request, type Response } from "express";
import type { configurePassport } from "../config/passport";
import { isGoogleOAuthConfigured } from "../config/passport";
import { authenticate } from "../middleware/auth";
import { AppError } from "../middleware/errorHandler";
import type { EmailSender } from "../services/email.service";
import { toAuthUser, type MemoryStore } from "../store/memoryStore";
import {
  forgotPasswordSchema,
  loginSchema,
  oauthRevokeSchema,
  oauthTokenSchema,
  registerSchema,
  resetPasswordSchema
} from "../validators/auth.schema";

const OTP_TTL_MS = 10 * 60 * 1000; // 10 minutes
const BCRYPT_ROUNDS = 10;

function hashOtp(otp: string): string {
  return createHash("sha256").update(otp).digest("hex");
}

function establishSession(req: Request, user: Express.User): Promise<void> {
  return new Promise((resolve, reject) => {
    req.login(user, (err) => {
      if (err) {
        reject(err);
        return;
      }
      resolve();
    });
  });
}

function destroySession(req: Request, res: Response): Promise<void> {
  return new Promise((resolve, reject) => {
    req.logout((logoutErr) => {
      if (logoutErr) {
        reject(logoutErr);
        return;
      }
      if (!req.session) {
        res.clearCookie("connect.sid");
        resolve();
        return;
      }
      req.session.destroy((destroyErr) => {
        res.clearCookie("connect.sid");
        if (destroyErr) {
          reject(destroyErr);
          return;
        }
        resolve();
      });
    });
  });
}

export function createAuthRouter(
  store: MemoryStore,
  passportInstance: ReturnType<typeof configurePassport>,
  emailService: EmailSender
): Router {
  const router = Router();

  // Register with email & password
  router.post("/api/auth/register", async (req: Request, res: Response, next: NextFunction) => {
    try {
      const parsed = registerSchema.parse(req.body);
      if (store.findUserByEmail(parsed.email)) {
        throw new AppError(409, "EMAIL_EXISTS", "An account with this email already exists.");
      }

      const passwordHash = await bcrypt.hash(parsed.password, BCRYPT_ROUNDS);
      const created = store.createUser({
        id: store.generateId("usr"),
        name: parsed.name,
        email: parsed.email,
        passwordHash,
        rollNumber: parsed.rollNumber,
        role: "STUDENT",
        createdAt: new Date().toISOString()
      });

      const authUser = toAuthUser(created);
      await establishSession(req, authUser);
      const tokens = store.issueOAuthTokens(created.id);

      res.status(201).json({
        message: "Registration successful.",
        user: authUser,
        oauth: {
          access_token: tokens.accessToken,
          refresh_token: tokens.refreshToken,
          token_type: "Bearer",
          expires_in: Math.floor((tokens.expiresAt - Date.now()) / 1000),
          scope: tokens.scope
        }
      });
    } catch (err) {
      next(err);
    }
  });

  // Login with email & password
  router.post("/api/auth/login", async (req: Request, res: Response, next: NextFunction) => {
    try {
      const parsed = loginSchema.parse(req.body);
      const user = store.findUserByEmail(parsed.email);

      if (!user || !user.passwordHash) {
        throw new AppError(401, "INVALID_CREDENTIALS", "Invalid email or password.");
      }

      const valid = await bcrypt.compare(parsed.password, user.passwordHash);
      if (!valid) {
        throw new AppError(401, "INVALID_CREDENTIALS", "Invalid email or password.");
      }

      const authUser = toAuthUser(user);
      await establishSession(req, authUser);
      const tokens = store.issueOAuthTokens(user.id);

      res.status(200).json({
        message: "Login successful.",
        user: authUser,
        oauth: {
          access_token: tokens.accessToken,
          refresh_token: tokens.refreshToken,
          token_type: "Bearer",
          expires_in: Math.floor((tokens.expiresAt - Date.now()) / 1000),
          scope: tokens.scope
        }
      });
    } catch (err) {
      next(err);
    }
  });

  // Current authenticated user
  router.get("/api/auth/me", authenticate, (req: Request, res: Response) => {
    res.status(200).json({ user: req.user });
  });

  // Logout (JSON API)
  router.post("/api/auth/logout", async (req: Request, res: Response, next: NextFunction) => {
    try {
      if (req.oauthAccessToken) {
        store.revokeOAuthToken(req.oauthAccessToken);
      } else if (req.user) {
        store.revokeAllUserTokens(req.user.id);
      }
      await destroySession(req, res);
      res.status(200).json({ message: "Logged out successfully." });
    } catch (err) {
      next(err);
    }
  });

  // Logout (Browser redirect)
  router.get("/auth/logout", async (req: Request, res: Response, next: NextFunction) => {
    try {
      if (req.user) {
        store.revokeAllUserTokens(req.user.id);
      }
      await destroySession(req, res);
      res.redirect("/login?loggedOut=1");
    } catch (err) {
      next(err);
    }
  });

  // OAuth 2.0 Token Endpoint (grant_type=password | refresh_token)
  router.post("/oauth/token", async (req: Request, res: Response, next: NextFunction) => {
    try {
      const parsed = oauthTokenSchema.parse(req.body);

      if (parsed.grant_type === "password") {
        const email = parsed.email ?? parsed.username;
        if (!email) {
          throw new AppError(400, "INVALID_REQUEST", "Email or username is required.");
        }

        const user = store.findUserByEmail(email);
        if (!user || !user.passwordHash) {
          throw new AppError(401, "INVALID_GRANT", "Invalid email or password.");
        }

        const valid = await bcrypt.compare(parsed.password, user.passwordHash);
        if (!valid) {
          throw new AppError(401, "INVALID_GRANT", "Invalid email or password.");
        }

        const tokens = store.issueOAuthTokens(user.id, parsed.scope);
        res.status(200).json({
          access_token: tokens.accessToken,
          refresh_token: tokens.refreshToken,
          token_type: "Bearer",
          expires_in: Math.floor((tokens.expiresAt - Date.now()) / 1000),
          scope: tokens.scope
        });
        return;
      }

      // grant_type === "refresh_token"
      const existing = store.findOAuthTokenByRefresh(parsed.refresh_token);
      if (!existing || existing.revokedAt || Date.now() > existing.refreshExpiresAt) {
        throw new AppError(401, "INVALID_GRANT", "Refresh token is invalid or expired.");
      }

      store.revokeOAuthToken(existing.accessToken);
      const rotated = store.issueOAuthTokens(existing.userId, existing.scope);
      res.status(200).json({
        access_token: rotated.accessToken,
        refresh_token: rotated.refreshToken,
        token_type: "Bearer",
        expires_in: Math.floor((rotated.expiresAt - Date.now()) / 1000),
        scope: rotated.scope
      });
    } catch (err) {
      next(err);
    }
  });

  // OAuth 2.0 Token Revocation Endpoint (RFC 7009)
  router.post("/oauth/revoke", (req: Request, res: Response, next: NextFunction) => {
    try {
      const parsed = oauthRevokeSchema.parse(req.body);
      store.revokeOAuthToken(parsed.token);
      res.status(200).json({ revoked: true });
    } catch (err) {
      next(err);
    }
  });

  // Google OAuth 2.0 entry point
  router.get("/auth/google", (req: Request, res: Response, next: NextFunction) => {
    if (!isGoogleOAuthConfigured()) {
      res.redirect("/login?error=google_not_configured");
      return;
    }
    passportInstance.authenticate("google", { scope: ["profile", "email"] })(req, res, next);
  });

  // Google OAuth 2.0 callback
  router.get("/auth/google/callback", (req: Request, res: Response, next: NextFunction) => {
    if (!isGoogleOAuthConfigured()) {
      res.redirect("/login?error=google_not_configured");
      return;
    }
    passportInstance.authenticate("google", {
      failureRedirect: "/login?error=google_auth_failed",
      successRedirect: "/dashboard"
    })(req, res, next);
  });

  // Request 6-digit password reset OTP
  router.post("/api/auth/forgot-password", async (req: Request, res: Response, next: NextFunction) => {
    try {
      const parsed = forgotPasswordSchema.parse(req.body);
      const user = store.findUserByEmail(parsed.email);

      if (user) {
        const otp = randomInt(100000, 1000000).toString();
        store.updateUser(user.id, {
          resetOtpHash: hashOtp(otp),
          resetOtpExpiry: Date.now() + OTP_TTL_MS
        });
        await emailService.sendPasswordResetOtp(user.email, otp, 10);
      }

      // Generic response prevents email enumeration
      res.status(200).json({
        message: "If an account with that email exists, a 6-digit OTP has been sent."
      });
    } catch (err) {
      next(err);
    }
  });

  // Verify 6-digit OTP and reset password
  router.post("/api/auth/reset-password", async (req: Request, res: Response, next: NextFunction) => {
    try {
      const parsed = resetPasswordSchema.parse(req.body);
      const user = store.findUserByEmail(parsed.email);

      if (!user || !user.resetOtpHash || !user.resetOtpExpiry) {
        throw new AppError(400, "INVALID_OTP", "Invalid or expired OTP.");
      }

      if (Date.now() > user.resetOtpExpiry) {
        store.updateUser(user.id, { resetOtpHash: undefined, resetOtpExpiry: undefined });
        throw new AppError(400, "OTP_EXPIRED", "OTP has expired. Please request a new one.");
      }

      if (hashOtp(parsed.otp) !== user.resetOtpHash) {
        throw new AppError(400, "INVALID_OTP", "Invalid or expired OTP.");
      }

      const passwordHash = await bcrypt.hash(parsed.newPassword, BCRYPT_ROUNDS);
      store.updateUser(user.id, {
        passwordHash,
        resetOtpHash: undefined,
        resetOtpExpiry: undefined
      });

      res.status(200).json({
        message: "Password reset successful. You can now log in with your new password."
      });
    } catch (err) {
      next(err);
    }
  });

  return router;
}
