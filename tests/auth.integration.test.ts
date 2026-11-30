import request from "supertest";
import { afterEach, beforeEach, describe, expect, it } from "vitest";
import type { UserRecord } from "../src/types/domain";
import { verifyAccessToken } from "../src/utils/jwt";
import { registerUserAndGetAuthHeader, setupTestContext, type TestContext } from "./helpers";

describe("Authentication & Role-Based JWT Access (/api/auth)", () => {
  let ctx: TestContext;

  beforeEach(async () => {
    ctx = await setupTestContext();
  });

  afterEach(async () => {
    await ctx.close();
  });

  it("registers a user with hashed password in JSON Server and returns a signed JWT with role", async () => {
    const res = await request(ctx.app).post("/api/auth/register").send({
      id: "1609",
      password: "securePassword123",
      role: "USER",
      name: "Md Shourov"
    });

    expect(res.status).toBe(201);
    expect(typeof res.body.token).toBe("string");
    expect(res.body.user).toMatchObject({
      id: "1609",
      name: "Md Shourov",
      role: "USER"
    });
    expect(res.body.user.passwordHash).toBeUndefined();

    // Verify JWT payload contains id and role
    const decoded = verifyAccessToken(res.body.token);
    expect(decoded).toEqual({ id: "1609", role: "USER" });

    // Verify password is stored hashed (never plaintext) in JSON Server
    const storedUser = await ctx.db.getById<UserRecord>("users", "1609");
    expect(storedUser).not.toBeNull();
    expect(storedUser!.passwordHash).not.toBe("securePassword123");
    expect(storedUser!.passwordHash).toMatch(/^\$2[ab]\$/);
  });

  it("rejects duplicate user IDs on register with 409 Conflict", async () => {
    await request(ctx.app)
      .post("/api/auth/register")
      .send({ id: "1609", password: "password123", role: "USER" });

    const duplicateRes = await request(ctx.app)
      .post("/api/auth/register")
      .send({ id: "1609", password: "anotherPassword", role: "ADMIN" });

    expect(duplicateRes.status).toBe(409);
    expect(duplicateRes.body.error.code).toBe("USER_ALREADY_EXISTS");
  });

  it("logs in an existing user with valid id/password and rejects invalid credentials", async () => {
    await request(ctx.app)
      .post("/api/auth/register")
      .send({ id: "admin01", password: "adminSecret99", role: "ADMIN" });

    const loginRes = await request(ctx.app)
      .post("/api/auth/login")
      .send({ id: "admin01", password: "adminSecret99" });

    expect(loginRes.status).toBe(200);
    expect(loginRes.body.user.role).toBe("ADMIN");
    expect(verifyAccessToken(loginRes.body.token)).toEqual({ id: "admin01", role: "ADMIN" });

    const wrongPassRes = await request(ctx.app)
      .post("/api/auth/login")
      .send({ id: "admin01", password: "wrongPassword" });
    expect(wrongPassRes.status).toBe(401);
    expect(wrongPassRes.body.error.code).toBe("INVALID_CREDENTIALS");

    const unknownUserRes = await request(ctx.app)
      .post("/api/auth/login")
      .send({ id: "nobody", password: "password123" });
    expect(unknownUserRes.status).toBe(401);
  });

  it("allows all logged-in users on GET /api/auth/me and restricts GET /api/auth/users to ADMIN", async () => {
    const userAuth = await registerUserAndGetAuthHeader(ctx.app, "1609", "password123", "USER");
    const adminAuth = await registerUserAndGetAuthHeader(ctx.app, "admin01", "adminPass123", "ADMIN");

    // Unauthenticated / invalid token -> 401
    expect((await request(ctx.app).get("/api/auth/me")).status).toBe(401);
    expect(
      (await request(ctx.app).get("/api/auth/me").set({ Authorization: "Bearer invalid.jwt.token" }))
        .status
    ).toBe(401);

    // Both USER and ADMIN can access /api/auth/me
    const userMe = await request(ctx.app).get("/api/auth/me").set(userAuth);
    expect(userMe.status).toBe(200);
    expect(userMe.body.data.id).toBe("1609");
    expect(userMe.body.data.role).toBe("USER");

    const adminMe = await request(ctx.app).get("/api/auth/me").set(adminAuth);
    expect(adminMe.status).toBe(200);
    expect(adminMe.body.data.role).toBe("ADMIN");

    // Only ADMIN can access /api/auth/users
    const userListForbidden = await request(ctx.app).get("/api/auth/users").set(userAuth);
    expect(userListForbidden.status).toBe(403);

    const adminListOk = await request(ctx.app).get("/api/auth/users").set(adminAuth);
    expect(adminListOk.status).toBe(200);
    expect(adminListOk.body.data).toHaveLength(2);
    expect(adminListOk.body.data[0].passwordHash).toBeUndefined();
  });
});
