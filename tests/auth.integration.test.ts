import request from "supertest";
import { describe, expect, it } from "vitest";
import { createApp } from "../src/app";
import type { EmailSender } from "../src/services/email.service";

function createTestEmailService() {
  const sent: Array<{ to: string; otp: string }> = [];
  const emailService: EmailSender = {
    async sendPasswordResetOtp(to: string, otp: string) {
      sent.push({ to, otp });
      return { messageId: `mock-${sent.length}` };
    }
  };
  return { emailService, sent };
}

describe("Authentication, Sessions, Logout & Email OTP Reset", () => {
  it("registers a new student, persists session cookie, accesses protected routes, and logs out cleanly", async () => {
    const { emailService } = createTestEmailService();
    const { app } = createApp({ emailService });
    const agent = request.agent(app);

    // Unauthenticated access should be blocked
    const unauthMe = await agent.get("/api/auth/me");
    expect(unauthMe.status).toBe(401);

    const unauthDashboard = await agent.get("/dashboard");
    expect(unauthDashboard.status).toBe(302);
    expect(unauthDashboard.headers.location).toBe("/login");

    // Register
    const regRes = await agent.post("/api/auth/register").send({
      name: "Alice Student",
      email: "alice@iit.du.ac.bd",
      password: "Password123!",
      rollNumber: "1610"
    });
    expect(regRes.status).toBe(201);
    expect(regRes.body.user.email).toBe("alice@iit.du.ac.bd");
    expect(regRes.body.user.role).toBe("STUDENT");

    // Session cookie grants access to /api/auth/me, /api/orders, and /dashboard
    const meRes = await agent.get("/api/auth/me");
    expect(meRes.status).toBe(200);
    expect(meRes.body.user.email).toBe("alice@iit.du.ac.bd");

    const ordersRes = await agent.get("/api/orders");
    expect(ordersRes.status).toBe(200);

    const dashRes = await agent.get("/dashboard");
    expect(dashRes.status).toBe(200);
    expect(dashRes.text).toContain("Alice Student");

    // Logout via GET /auth/logout redirects to /login and clears session
    const logoutRes = await agent.get("/auth/logout");
    expect(logoutRes.status).toBe(302);
    expect(logoutRes.headers.location).toBe("/login?loggedOut=1");

    const afterLogout = await agent.get("/api/auth/me");
    expect(afterLogout.status).toBe(401);
  });

  it("logs in with seeded user credentials and rejects wrong passwords", async () => {
    const { emailService } = createTestEmailService();
    const { app } = createApp({ emailService });
    const agent = request.agent(app);

    const badLogin = await agent.post("/api/auth/login").send({
      email: "bsse1609@iit.du.ac.bd",
      password: "wrong-password"
    });
    expect(badLogin.status).toBe(401);

    const goodLogin = await agent.post("/api/auth/login").send({
      email: "bsse1609@iit.du.ac.bd",
      password: "campusprint123"
    });
    expect(goodLogin.status).toBe(200);
    expect(goodLogin.body.user.id).toBe("student-1609");

    const apiLogout = await agent.post("/api/auth/logout");
    expect(apiLogout.status).toBe(200);

    const afterLogout = await agent.get("/api/auth/me");
    expect(afterLogout.status).toBe(401);
  });

  it("sends a 6-digit OTP, resets password, invalidates used OTP, and rejects expired OTPs", async () => {
    const { emailService, sent } = createTestEmailService();
    const { app, store } = createApp({ emailService });

    // Unknown email still returns 200 to prevent enumeration, without sending email
    const unknownRes = await request(app).post("/api/auth/forgot-password").send({
      email: "nobody@iit.du.ac.bd"
    });
    expect(unknownRes.status).toBe(200);
    expect(sent).toHaveLength(0);

    // Known email receives 6-digit OTP
    const forgotRes = await request(app).post("/api/auth/forgot-password").send({
      email: "bsse1609@iit.du.ac.bd"
    });
    expect(forgotRes.status).toBe(200);
    expect(sent).toHaveLength(1);
    expect(sent[0].otp).toMatch(/^\d{6}$/);

    // Wrong OTP fails
    const badOtpRes = await request(app).post("/api/auth/reset-password").send({
      email: "bsse1609@iit.du.ac.bd",
      otp: "000000",
      newPassword: "NewStrongPassword123!"
    });
    expect(badOtpRes.status).toBe(400);

    // Correct OTP succeeds
    const resetRes = await request(app).post("/api/auth/reset-password").send({
      email: "bsse1609@iit.du.ac.bd",
      otp: sent[0].otp,
      newPassword: "NewStrongPassword123!"
    });
    expect(resetRes.status).toBe(200);

    // Reusing the same OTP fails (invalidated)
    const reuseRes = await request(app).post("/api/auth/reset-password").send({
      email: "bsse1609@iit.du.ac.bd",
      otp: sent[0].otp,
      newPassword: "AnotherPassword123!"
    });
    expect(reuseRes.status).toBe(400);

    // New password works for login
    const loginRes = await request(app).post("/api/auth/login").send({
      email: "bsse1609@iit.du.ac.bd",
      password: "NewStrongPassword123!"
    });
    expect(loginRes.status).toBe(200);

    // Expired OTP is rejected
    await request(app).post("/api/auth/forgot-password").send({
      email: "bsse1609@iit.du.ac.bd"
    });
    const user = store.findUserByEmail("bsse1609@iit.du.ac.bd")!;
    store.updateUser(user.id, { resetOtpExpiry: Date.now() - 1000 });

    const expiredRes = await request(app).post("/api/auth/reset-password").send({
      email: "bsse1609@iit.du.ac.bd",
      otp: sent[1].otp,
      newPassword: "YetAnotherPassword123!"
    });
    expect(expiredRes.status).toBe(400);
    expect(expiredRes.body.error.code).toBe("OTP_EXPIRED");
  });

  it("renders login, register, forgot-password, and reset-password HTML pages", async () => {
    const { emailService } = createTestEmailService();
    const { app } = createApp({ emailService });

    for (const path of ["/login", "/register", "/forgot-password", "/reset-password"]) {
      const res = await request(app).get(path);
      expect(res.status).toBe(200);
      expect(res.headers["content-type"]).toContain("text/html");
    }
  });

  it("issues OAuth 2.0 Bearer tokens on manual login and supports /oauth/token, refresh, and revoke", async () => {
    const { emailService } = createTestEmailService();
    const { app } = createApp({ emailService });

    // Manual login issues both session cookie and OAuth tokens
    const loginRes = await request(app).post("/api/auth/login").send({
      email: "bsse1609@iit.du.ac.bd",
      password: "campusprint123"
    });
    expect(loginRes.status).toBe(200);
    expect(loginRes.body.oauth.token_type).toBe("Bearer");
    expect(loginRes.body.oauth.access_token).toBeTypeOf("string");
    expect(loginRes.body.oauth.refresh_token).toBeTypeOf("string");

    // Access protected route using Bearer token (no cookies)
    const meWithBearer = await request(app)
      .get("/api/auth/me")
      .set("Authorization", `Bearer ${loginRes.body.oauth.access_token}`);
    expect(meWithBearer.status).toBe(200);
    expect(meWithBearer.body.user.id).toBe("student-1609");

    // Standard OAuth 2.0 password grant at /oauth/token
    const tokenRes = await request(app).post("/oauth/token").send({
      grant_type: "password",
      username: "bsse1609@iit.du.ac.bd",
      password: "campusprint123",
      scope: "orders:read orders:write"
    });
    expect(tokenRes.status).toBe(200);
    expect(tokenRes.body.token_type).toBe("Bearer");
    expect(tokenRes.body.scope).toBe("orders:read orders:write");

    // Refresh token grant rotates tokens
    const refreshRes = await request(app).post("/oauth/token").send({
      grant_type: "refresh_token",
      refresh_token: tokenRes.body.refresh_token
    });
    expect(refreshRes.status).toBe(200);
    expect(refreshRes.body.access_token).not.toBe(tokenRes.body.access_token);

    // Old access token is revoked after refresh
    const oldTokenCheck = await request(app)
      .get("/api/orders")
      .set("Authorization", `Bearer ${tokenRes.body.access_token}`);
    expect(oldTokenCheck.status).toBe(401);

    // New access token works on protected routes
    const ordersWithBearer = await request(app)
      .get("/api/orders")
      .set("Authorization", `Bearer ${refreshRes.body.access_token}`);
    expect(ordersWithBearer.status).toBe(200);

    // Revoke token via /oauth/revoke
    const revokeRes = await request(app).post("/oauth/revoke").send({
      token: refreshRes.body.access_token
    });
    expect(revokeRes.status).toBe(200);
    expect(revokeRes.body.revoked).toBe(true);

    const afterRevoke = await request(app)
      .get("/api/orders")
      .set("Authorization", `Bearer ${refreshRes.body.access_token}`);
    expect(afterRevoke.status).toBe(401);
  });
});
