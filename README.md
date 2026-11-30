# CampusPrint Backend (JWT Auth + JSON Server DB)

Backend implementation and automated integration test suite for **CampusPrint — A Campus Printing and Binding Service** (IIT, University of Dhaka — Web Technology Project, 2026).

Built with **Node.js, Express, TypeScript, Zod, bcryptjs, jsonwebtoken, JSON Server (`db.json`), Vitest, and Supertest**.

## Role-Based Access Overview

- **Public**: `GET /api/health`, `POST /api/auth/register`, `POST /api/auth/login`
- **All Logged-In Users (`USER` & `ADMIN`)**:
  - `GET /api/auth/me`
  - `GET /api/print-options`, `GET /api/print-options/:id`
  - `POST /api/orders`, `GET /api/orders`, `GET /api/orders/:id`, `PUT /api/orders/:id`, `PATCH /api/orders/:id`, `DELETE /api/orders/:id`
  - `PATCH /api/orders/:id/status` (USER: submit/cancel own order; ADMIN: approve/reject/print/ready/collect)
  - `POST /api/orders/:id/pay` (idempotent payment confirmation)
- **Admin Only (`ADMIN`)**:
  - `GET /api/auth/users`
  - `POST /api/print-options`, `PUT /api/print-options/:id`, `PATCH /api/print-options/:id`, `DELETE /api/print-options/:id`

## Quick Start

Install dependencies:

```bash
npm install
```

Run the JSON Server database (port `3001`) and Express API (port `4000`) in two terminals:

```bash
# Terminal 1 — JSON Server DB (watches db.json)
npm run db

# Terminal 2 — Express backend API
npm run dev
```

## Example Auth Flow

Register a user (`USER` or `ADMIN`) — password is hashed with `bcryptjs` and a signed JWT containing `{ id, role }` is returned:

```bash
curl -X POST http://localhost:4000/api/auth/register \
  -H "Content-Type: application/json" \
  -d '{"id":"1609","password":"password123","role":"USER","name":"Md Shourov"}'
```

Login to receive a JWT token:

```bash
curl -X POST http://localhost:4000/api/auth/login \
  -H "Content-Type: application/json" \
  -d '{"id":"1609","password":"password123"}'
```

Use the token on protected endpoints:

```bash
curl http://localhost:4000/api/print-options \
  -H "Authorization: Bearer <YOUR_JWT_TOKEN>"
```

## Automated Integration Tests (Vitest + Supertest)

Run typechecking and all integration tests with one command (Vitest automatically spins up an isolated in-memory JSON Server instance per test, so `npm run db` does not need to be running during tests):

```bash
npm run typecheck
npm test
```

Test suites included:
- `tests/auth.integration.test.ts` — Register with bcrypt password hashing, duplicate ID check, login, JWT verification, `/me`, and admin-only `/users`.
- `tests/print-options.integration.test.ts` — Full CRUD lifecycle, filtering/sorting/pagination, JWT auth, admin-only write enforcement, and in-use deletion guard.
- `tests/orders.crud.integration.test.ts` — Full draft CRUD lifecycle, automatic quote calculation, per-user order isolation vs. admin visibility, and query filters.
- `tests/orders.workflow.integration.test.ts` — Full status lifecycle, rejection reason enforcement, role-restricted transitions, and idempotent payment verification.
