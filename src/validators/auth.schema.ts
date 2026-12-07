import { z } from "zod";

export const registerSchema = z.object({
  name: z.string().trim().min(2, "Name must be at least 2 characters").max(100),
  email: z.string().trim().email("Valid email is required").toLowerCase(),
  password: z.string().min(8, "Password must be at least 8 characters").max(128),
  rollNumber: z.string().trim().min(1).max(32).optional()
});

export const loginSchema = z.object({
  email: z.string().trim().email("Valid email is required").toLowerCase(),
  password: z.string().min(1, "Password is required")
});

export const forgotPasswordSchema = z.object({
  email: z.string().trim().email("Valid email is required").toLowerCase()
});

export const resetPasswordSchema = z.object({
  email: z.string().trim().email("Valid email is required").toLowerCase(),
  otp: z
    .string()
    .trim()
    .regex(/^\d{6}$/, "OTP must be a 6-digit code"),
  newPassword: z.string().min(8, "New password must be at least 8 characters").max(128)
});

export const oauthTokenSchema = z.discriminatedUnion("grant_type", [
  z.object({
    grant_type: z.literal("password"),
    username: z.string().trim().email("Valid email is required").toLowerCase().optional(),
    email: z.string().trim().email("Valid email is required").toLowerCase().optional(),
    password: z.string().min(1, "Password is required"),
    scope: z.string().trim().optional()
  }),
  z.object({
    grant_type: z.literal("refresh_token"),
    refresh_token: z.string().min(1, "refresh_token is required")
  })
]);

export const oauthRevokeSchema = z.object({
  token: z.string().min(1, "token is required")
});
