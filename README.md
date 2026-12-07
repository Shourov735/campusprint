# CampusPrint Backend

Backend implementation and automated integration test suite for **CampusPrint — A Campus Printing and Binding Service** (IIT, University of Dhaka — Web Technology Project, 2026).

Built with the stack defined in the project proposal: **Node.js, Express, TypeScript, Zod, Vitest, and Supertest**, with a GitHub Actions CI pipeline and a PostgreSQL Prisma schema covering all 7 core entities.

## Implemented Features (Full CRUD Lifecycle)

### 1. Print Options & Pricing Catalogue (`/api/print-options`)
- `GET /api/print-options` — List options with server-side filtering (`category`, `available`), sorting (`unitPrice`, `name`, `createdAt`), and pagination (`page`, `limit`).
- `GET /api/print-options/:id` — Fetch a single print/binding option.
- `POST /api/print-options` — Create a new print/binding option (**Admin only**).
- `PUT /api/print-options/:id` — Full replacement update (**Admin only**).
- `PATCH /api/print-options/:id` — Partial update such as rate or availability changes (**Admin only**).
- `DELETE /api/print-options/:id` — Delete an option (**Admin only**, protected against deleting options referenced by active orders).

### 2. Print Orders, Quote Engine & Status Workflow (`/api/orders`)
- `POST /api/orders` — Create a draft order with PDF metadata and selected options (**Student only**); calculates an immutable quote snapshot (`PER_PAGE` and `FLAT` rates).
- `GET /api/orders` — List orders with filtering (`status`, `search`), sorting (`createdAt`, `totalPrice`), and pagination (`page`, `limit`). Students see only their own orders (*My Orders*); Staff and Admin see all shop orders (*Staff Orders*).
- `GET /api/orders/:id` — Fetch order details and quote (enforces student ownership boundary).
- `PUT /api/orders/:id` — Full replacement of a `DRAFT` order (**Owner Student only**).
- `PATCH /api/orders/:id` — Partial edit of a `DRAFT` order with automatic quote recalculation (**Owner Student only**).
- `PATCH /api/orders/:id/status` — Role-authorized status transitions (`DRAFT → SUBMITTED → AWAITING_PAYMENT → [PAID] → PRINTING → READY → COLLECTED`, plus `REJECTED` with mandatory reason and `CANCELLED` before payment).
- `POST /api/orders/:id/pay` — Idempotent sandbox payment verification (`AWAITING_PAYMENT → PAID`) using `Idempotency-Key` / `transactionId`.
- `DELETE /api/orders/:id` — Delete a `DRAFT` order (**Owner Student only**).

### 3. Authentication, OAuth 2.0 Tokens, Sessions & Email OTP Reset
- **Manual Login & Registration (`/api/auth/register`, `/api/auth/login`)**: Establishes an `express-session` cookie (`connect.sid`) **and** issues OAuth 2.0 tokens (`access_token`, `refresh_token`, `token_type: "Bearer"`, `expires_in`, `scope`).
- **OAuth 2.0 Token & Revocation Endpoints**:
  - `POST /oauth/token` — Supports `grant_type=password` (manual email/username + password) and `grant_type=refresh_token` (token rotation).
  - `POST /oauth/revoke` — Revokes active access or refresh tokens.
  - Protected routes accept either an active session cookie or `Authorization: Bearer <access_token>`.
- **Logout (`POST /api/auth/logout`, `GET /auth/logout`)**: Revokes active OAuth tokens, destroys the session, clears `connect.sid`, and redirects browser users to `/login?loggedOut=1`.
- **Forgot & Reset Password (`POST /api/auth/forgot-password`, `POST /api/auth/reset-password`)**: Sends a 6-digit time-limited OTP (10-minute expiry, SHA-256 hashed) via Nodemailer SMTP (with Ethereal / console fallback in dev), verifies the OTP, updates the `bcryptjs`-hashed password, and invalidates the used OTP.
- **Minimal Auth UI Pages**: `GET /login`, `GET /register`, `GET /forgot-password`, `GET /reset-password`, and protected `GET /dashboard`.

## Authentication (Sessions, OAuth 2.0 Bearer & Test Headers)

In production/dev, authenticate via `/login`, `/api/auth/login`, or `/oauth/token` (`Authorization: Bearer <access_token>`). In `NODE_ENV=test`, `x-user-id` headers are also supported for integration tests:

| Header | Role | Seeded User | Email (default pass: `campusprint123`) |
| :--- | :--- | :--- | :--- |
| `x-user-id: student-1609` | `STUDENT` | Md Shourov (Roll 1609) | `bsse1609@iit.du.ac.bd` |
| `x-user-id: student-1605` | `STUDENT` | Rokib Ikbal (Roll 1605) | `bsse1605@iit.du.ac.bd` |
| `x-user-id: staff-01` | `STAFF` | Campus Print Operator | `staff@campusprint.iit.du.ac.bd` |
| `x-user-id: admin-01` | `ADMIN` | CampusPrint Admin | `admin@campusprint.iit.du.ac.bd` |

## Quick Start

```bash
npm install
cp .env.example .env
npm run typecheck
npm test
```

To send real OTP emails via Gmail SMTP, set `SMTP_USER`, `SMTP_PASS` (a 16-character Gmail **App Password**), and `SMTP_FROM` in `.env`.

Start the development server:

```bash
npm run dev
# Server runs at http://localhost:4000 (Auth UI at http://localhost:4000/login)
```

## Automated Integration Tests (Replacing Manual Postman Testing)

All CRUD endpoints, query filters, Zod validations, role boundaries, ownership checks, status transitions, and idempotent payment callbacks are verified automatically using **Vitest + Supertest**:

- `tests/auth.integration.test.ts` — Registration, session persistence, logout, 6-digit Email OTP forgot/reset password flow, HTML UI pages, and OAuth 2.0 `Bearer` token issuance, refresh rotation, and revocation.
- `tests/print-options.integration.test.ts` — Full CRUD lifecycle, filtering/sorting/pagination, RBAC, duplicate code conflict, and in-use deletion guard.
- `tests/orders.crud.integration.test.ts` — Full draft CRUD lifecycle, automatic quote math, student ownership isolation, list filtering/sorting/pagination, and PDF/option validation.
- `tests/orders.workflow.integration.test.ts` — End-to-end happy path, duplicate payment idempotency, staff rejection reason enforcement, pre-payment cancellation vs. post-payment block, and invalid transition guards.
