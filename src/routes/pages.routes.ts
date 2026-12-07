import { Router, type Request, type Response } from "express";
import { requirePageAuth } from "../middleware/auth";

function escapeHtml(value: string): string {
  return value
    .replace(/&/g, "&amp;")
    .replace(/</g, "&lt;")
    .replace(/>/g, "&gt;")
    .replace(/"/g, "&quot;")
    .replace(/'/g, "&#39;");
}

function renderLayout(title: string, body: string): string {
  return `<!DOCTYPE html>
<html lang="en">
<head>
  <meta charset="UTF-8" />
  <meta name="viewport" content="width=device-width, initial-scale=1.0" />
  <title>${escapeHtml(title)} — CampusPrint</title>
  <style>
    *, *::before, *::after { box-sizing: border-box; }
    body {
      margin: 0;
      min-height: 100vh;
      font-family: system-ui, -apple-system, BlinkMacSystemFont, "Segoe UI", Roboto, sans-serif;
      background: #f3f4f6;
      color: #111827;
      display: flex;
      align-items: center;
      justify-content: center;
      padding: 24px;
    }
    .card {
      width: 100%;
      max-width: 420px;
      background: #ffffff;
      border-radius: 12px;
      box-shadow: 0 10px 25px rgba(17, 24, 39, 0.08);
      padding: 28px;
    }
    h1 { margin: 0 0 6px; font-size: 1.5rem; }
    p.sub { margin: 0 0 20px; color: #6b7280; font-size: 0.92rem; }
    label { display: block; margin-bottom: 6px; font-size: 0.875rem; font-weight: 600; color: #374151; }
    input {
      width: 100%;
      padding: 10px 12px;
      border: 1px solid #d1d5db;
      border-radius: 8px;
      font-size: 0.95rem;
      margin-bottom: 14px;
    }
    input:focus { outline: none; border-color: #2563eb; box-shadow: 0 0 0 3px rgba(37, 99, 235, 0.15); }
    button, .btn {
      display: inline-flex;
      align-items: center;
      justify-content: center;
      width: 100%;
      padding: 10px 14px;
      border-radius: 8px;
      font-size: 0.95rem;
      font-weight: 600;
      cursor: pointer;
      text-decoration: none;
      border: 1px solid transparent;
    }
    .btn-primary { background: #2563eb; color: #ffffff; }
    .btn-primary:hover { background: #1d4ed8; }
    .btn-google { background: #ffffff; color: #111827; border-color: #d1d5db; margin-top: 10px; }
    .btn-google:hover { background: #f9fafb; }
    .btn-danger { background: #dc2626; color: #ffffff; margin-top: 16px; }
    .btn-danger:hover { background: #b91c1c; }
    .divider {
      display: flex;
      align-items: center;
      text-align: center;
      color: #9ca3af;
      font-size: 0.8rem;
      margin: 16px 0;
    }
    .divider::before, .divider::after { content: ""; flex: 1; border-bottom: 1px solid #e5e7eb; }
    .divider span { padding: 0 10px; }
    .links { margin-top: 16px; display: flex; justify-content: space-between; font-size: 0.875rem; }
    .links a { color: #2563eb; text-decoration: none; }
    .links a:hover { text-decoration: underline; }
    .alert { padding: 10px 12px; border-radius: 8px; font-size: 0.875rem; margin-bottom: 14px; display: none; }
    .alert.show { display: block; }
    .alert-error { background: #fef2f2; color: #991b1b; border: 1px solid #fecaca; }
    .alert-success { background: #ecfdf5; color: #065f46; border: 1px solid #a7f3d0; }
    .badge {
      display: inline-block;
      padding: 2px 8px;
      border-radius: 9999px;
      background: #dbeafe;
      color: #1e40af;
      font-size: 0.75rem;
      font-weight: 700;
    }
    .meta { background: #f9fafb; border: 1px solid #e5e7eb; border-radius: 8px; padding: 12px; font-size: 0.9rem; line-height: 1.6; }
  </style>
</head>
<body>
  <main class="card">
    ${body}
  </main>
</body>
</html>`;
}

export function createPagesRouter(): Router {
  const router = Router();

  router.get("/", (req: Request, res: Response) => {
    res.redirect(req.user ? "/dashboard" : "/login");
  });

  router.get("/login", (req: Request, res: Response) => {
    if (req.user) {
      res.redirect("/dashboard");
      return;
    }

    const errorParam = typeof req.query.error === "string" ? req.query.error : "";
    const loggedOut = req.query.loggedOut === "1";

    let banner = "";
    if (loggedOut) {
      banner = `<div class="alert alert-success show">You have been logged out.</div>`;
    } else if (errorParam === "google_not_configured") {
      banner = `<div class="alert alert-error show">Google OAuth is not configured yet. Set GOOGLE_CLIENT_ID and GOOGLE_CLIENT_SECRET in .env.</div>`;
    } else if (errorParam) {
      banner = `<div class="alert alert-error show">Authentication failed (${escapeHtml(errorParam)}). Please try again.</div>`;
    }

    res.type("html").send(
      renderLayout(
        "Sign In",
        `<h1>CampusPrint</h1>
        <p class="sub">Sign in to manage your campus printing &amp; binding orders.</p>
        ${banner}
        <div id="msg" class="alert"></div>
        <form id="login-form">
          <label for="email">Email</label>
          <input id="email" name="email" type="email" required placeholder="student@campusprint.local" />
          <label for="password">Password</label>
          <input id="password" name="password" type="password" required placeholder="••••••••" />
          <button type="submit" class="btn-primary">Sign In</button>
        </form>
        <div class="links">
          <a href="/register">Create account</a>
          <a href="/forgot-password">Forgot password?</a>
        </div>
        <script>
          document.getElementById("login-form").addEventListener("submit", async (e) => {
            e.preventDefault();
            const msg = document.getElementById("msg");
            msg.className = "alert";
            const res = await fetch("/api/auth/login", {
              method: "POST",
              headers: { "Content-Type": "application/json" },
              body: JSON.stringify({
                email: document.getElementById("email").value,
                password: document.getElementById("password").value
              })
            });
            const data = await res.json();
            if (!res.ok) {
              msg.textContent = data.error?.message || "Login failed.";
              msg.className = "alert alert-error show";
              return;
            }
            window.location.href = "/dashboard";
          });
        </script>`
      )
    );
  });

  router.get("/register", (req: Request, res: Response) => {
    if (req.user) {
      res.redirect("/dashboard");
      return;
    }

    res.type("html").send(
      renderLayout(
        "Create Account",
        `<h1>Create Account</h1>
        <p class="sub">Register a student account for CampusPrint.</p>
        <div id="msg" class="alert"></div>
        <form id="register-form">
          <label for="name">Full Name</label>
          <input id="name" name="name" type="text" required placeholder="Md Shourov" />
          <label for="email">Email</label>
          <input id="email" name="email" type="email" required placeholder="you@iit.du.ac.bd" />
          <label for="rollNumber">Roll Number (optional)</label>
          <input id="rollNumber" name="rollNumber" type="text" placeholder="1609" />
          <label for="password">Password (min 8 chars)</label>
          <input id="password" name="password" type="password" required minlength="8" />
          <button type="submit" class="btn-primary">Register</button>
        </form>
        <div class="links">
          <a href="/login">Already have an account? Sign in</a>
        </div>
        <script>
          document.getElementById("register-form").addEventListener("submit", async (e) => {
            e.preventDefault();
            const msg = document.getElementById("msg");
            msg.className = "alert";
            const roll = document.getElementById("rollNumber").value.trim();
            const res = await fetch("/api/auth/register", {
              method: "POST",
              headers: { "Content-Type": "application/json" },
              body: JSON.stringify({
                name: document.getElementById("name").value,
                email: document.getElementById("email").value,
                password: document.getElementById("password").value,
                ...(roll ? { rollNumber: roll } : {})
              })
            });
            const data = await res.json();
            if (!res.ok) {
              msg.textContent = data.error?.message || "Registration failed.";
              msg.className = "alert alert-error show";
              return;
            }
            window.location.href = "/dashboard";
          });
        </script>`
      )
    );
  });

  router.get("/forgot-password", (_req: Request, res: Response) => {
    res.type("html").send(
      renderLayout(
        "Forgot Password",
        `<h1>Forgot Password</h1>
        <p class="sub">Enter your registered email to receive a 6-digit reset OTP.</p>
        <div id="msg" class="alert"></div>
        <form id="forgot-form">
          <label for="email">Registered Email</label>
          <input id="email" name="email" type="email" required placeholder="you@iit.du.ac.bd" />
          <button type="submit" class="btn-primary">Send 6-Digit OTP</button>
        </form>
        <div class="links">
          <a href="/login">Back to Sign In</a>
          <a href="/reset-password">Already have an OTP?</a>
        </div>
        <script>
          document.getElementById("forgot-form").addEventListener("submit", async (e) => {
            e.preventDefault();
            const email = document.getElementById("email").value;
            const msg = document.getElementById("msg");
            msg.className = "alert";
            const res = await fetch("/api/auth/forgot-password", {
              method: "POST",
              headers: { "Content-Type": "application/json" },
              body: JSON.stringify({ email })
            });
            const data = await res.json();
            if (!res.ok) {
              msg.textContent = data.error?.message || "Request failed.";
              msg.className = "alert alert-error show";
              return;
            }
            msg.innerHTML = data.message + ' <a href="/reset-password?email=' + encodeURIComponent(email) + '">Enter OTP &rarr;</a>';
            msg.className = "alert alert-success show";
          });
        </script>`
      )
    );
  });

  router.get("/reset-password", (req: Request, res: Response) => {
    const prefillEmail = typeof req.query.email === "string" ? escapeHtml(req.query.email) : "";
    res.type("html").send(
      renderLayout(
        "Reset Password",
        `<h1>Reset Password</h1>
        <p class="sub">Enter the 6-digit OTP sent to your email and choose a new password.</p>
        <div id="msg" class="alert"></div>
        <form id="reset-form">
          <label for="email">Email</label>
          <input id="email" name="email" type="email" required value="${prefillEmail}" placeholder="you@iit.du.ac.bd" />
          <label for="otp">6-Digit OTP</label>
          <input id="otp" name="otp" type="text" required pattern="\\d{6}" maxlength="6" placeholder="123456" />
          <label for="newPassword">New Password (min 8 chars)</label>
          <input id="newPassword" name="newPassword" type="password" required minlength="8" />
          <button type="submit" class="btn-primary">Reset Password</button>
        </form>
        <div class="links">
          <a href="/login">Back to Sign In</a>
          <a href="/forgot-password">Resend OTP</a>
        </div>
        <script>
          document.getElementById("reset-form").addEventListener("submit", async (e) => {
            e.preventDefault();
            const msg = document.getElementById("msg");
            msg.className = "alert";
            const res = await fetch("/api/auth/reset-password", {
              method: "POST",
              headers: { "Content-Type": "application/json" },
              body: JSON.stringify({
                email: document.getElementById("email").value,
                otp: document.getElementById("otp").value,
                newPassword: document.getElementById("newPassword").value
              })
            });
            const data = await res.json();
            if (!res.ok) {
              msg.textContent = data.error?.message || "Password reset failed.";
              msg.className = "alert alert-error show";
              return;
            }
            msg.innerHTML = data.message + ' <a href="/login">Sign in now &rarr;</a>';
            msg.className = "alert alert-success show";
          });
        </script>`
      )
    );
  });

  router.get("/dashboard", requirePageAuth, (req: Request, res: Response) => {
    const user = req.user!;
    res.type("html").send(
      renderLayout(
        "Dashboard",
        `<h1>CampusPrint Dashboard</h1>
        <p class="sub">You are signed in.</p>
        <div class="meta">
          <div><strong>Name:</strong> ${escapeHtml(user.name)}</div>
          <div><strong>Email:</strong> ${escapeHtml(user.email)}</div>
          <div><strong>Role:</strong> <span class="badge">${escapeHtml(user.role)}</span></div>
          ${user.googleId ? `<div><strong>Auth:</strong> Google OAuth 2.0</div>` : `<div><strong>Auth:</strong> Email &amp; Password</div>`}
        </div>
        <div class="links" style="margin-top: 16px;">
          <a href="/api/print-options">Print Options API</a>
          <a href="/api/orders">My Orders API</a>
        </div>
        <a href="/auth/logout" class="btn btn-danger">Logout</a>`
      )
    );
  });

  return router;
}
