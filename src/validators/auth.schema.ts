import { z } from "zod";

const roleSchema = z
  .string()
  .trim()
  .toUpperCase()
  .pipe(z.enum(["USER", "ADMIN"]));

export const registerSchema = z.object({
  id: z
    .string()
    .trim()
    .min(2, "ID must be at least 2 characters.")
    .max(50, "ID must be at most 50 characters.")
    .regex(/^[a-zA-Z0-9_-]+$/, "ID may only contain letters, numbers, underscores, and hyphens."),
  password: z
    .string()
    .min(6, "Password must be at least 6 characters.")
    .max(100, "Password must be at most 100 characters."),
  role: roleSchema.default("USER"),
  name: z.string().trim().min(1).max(100).optional()
});

export const loginSchema = z.object({
  id: z.string().trim().min(1, "ID is required."),
  password: z.string().min(1, "Password is required.")
});

export type RegisterInput = z.infer<typeof registerSchema>;
export type LoginInput = z.infer<typeof loginSchema>;
