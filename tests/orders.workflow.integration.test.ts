import request from "supertest";
import { afterEach, beforeEach, describe, expect, it } from "vitest";
import {
  buildSampleOrderPayload,
  registerUserAndGetAuthHeader,
  setupTestContext,
  type TestContext
} from "./helpers";

describe("Feature 2: PrintOrder Status Workflow & Idempotent Payment (/api/orders/:id/status & /pay)", () => {
  let ctx: TestContext;
  let userAuth: { Authorization: string };
  let adminAuth: { Authorization: string };

  beforeEach(async () => {
    ctx = await setupTestContext();
    userAuth = await registerUserAndGetAuthHeader(ctx.app, "1609", "pass1609", "USER");
    adminAuth = await registerUserAndGetAuthHeader(ctx.app, "admin01", "adminPass123", "ADMIN");
  });

  afterEach(async () => {
    await ctx.close();
  });

  it("executes the full lifecycle (DRAFT -> SUBMITTED -> AWAITING_PAYMENT -> PAID -> PRINTING -> READY -> COLLECTED)", async () => {
    // 1. User creates draft
    const created = await request(ctx.app)
      .post("/api/orders")
      .set(userAuth)
      .send(buildSampleOrderPayload());
    expect(created.status).toBe(201);
    const orderId: string = created.body.data.id;
    const quoteTotal: number = created.body.data.totalPrice;

    // 2. User submits order
    const submitted = await request(ctx.app)
      .patch(`/api/orders/${orderId}/status`)
      .set(userAuth)
      .send({ status: "SUBMITTED" });
    expect(submitted.status).toBe(200);
    expect(submitted.body.data.status).toBe("SUBMITTED");

    // Once submitted, draft edit/delete are blocked
    expect(
      (await request(ctx.app).patch(`/api/orders/${orderId}`).set(userAuth).send({ copies: 5 }))
        .status
    ).toBe(409);
    expect((await request(ctx.app).delete(`/api/orders/${orderId}`).set(userAuth)).status).toBe(409);

    // 3. Admin approves -> AWAITING_PAYMENT
    const approved = await request(ctx.app)
      .patch(`/api/orders/${orderId}/status`)
      .set(adminAuth)
      .send({ status: "AWAITING_PAYMENT" });
    expect(approved.status).toBe(200);
    expect(approved.body.data.status).toBe("AWAITING_PAYMENT");

    // 4. User pays -> PAID
    const paid = await request(ctx.app)
      .post(`/api/orders/${orderId}/pay`)
      .set(userAuth)
      .set("Idempotency-Key", "idem-tx-1001")
      .send({
        transactionId: "SSLCZ-SANDBOX-1001",
        provider: "SSLCOMMERZ_SANDBOX",
        amount: quoteTotal
      });
    expect(paid.status).toBe(200);
    expect(paid.body.idempotent).toBe(false);
    expect(paid.body.data.status).toBe("PAID");

    // 5. Duplicate payment callback returns 200 idempotently
    const duplicatePaid = await request(ctx.app)
      .post(`/api/orders/${orderId}/pay`)
      .set(userAuth)
      .set("Idempotency-Key", "idem-tx-1001")
      .send({
        transactionId: "SSLCZ-SANDBOX-1001",
        provider: "SSLCOMMERZ_SANDBOX",
        amount: quoteTotal
      });
    expect(duplicatePaid.status).toBe(200);
    expect(duplicatePaid.body.idempotent).toBe(true);
    expect(duplicatePaid.body.payment.id).toBe(paid.body.payment.id);

    // 6. Admin marks PRINTING -> READY -> COLLECTED
    const printing = await request(ctx.app)
      .patch(`/api/orders/${orderId}/status`)
      .set(adminAuth)
      .send({ status: "PRINTING" });
    expect(printing.status).toBe(200);
    expect(printing.body.data.status).toBe("PRINTING");

    const ready = await request(ctx.app)
      .patch(`/api/orders/${orderId}/status`)
      .set(adminAuth)
      .send({ status: "READY" });
    expect(ready.status).toBe(200);
    expect(ready.body.data.status).toBe("READY");
    expect(ready.body.data.collectionCode).toMatch(/^CP-\d{6}$/);

    const collected = await request(ctx.app)
      .patch(`/api/orders/${orderId}/status`)
      .set(adminAuth)
      .send({ status: "COLLECTED" });
    expect(collected.status).toBe(200);
    expect(collected.body.data.status).toBe("COLLECTED");
  });

  it("allows ADMIN to reject SUBMITTED orders only with a rejectionReason", async () => {
    const created = await request(ctx.app)
      .post("/api/orders")
      .set(userAuth)
      .send(buildSampleOrderPayload());
    const orderId: string = created.body.data.id;

    await request(ctx.app)
      .patch(`/api/orders/${orderId}/status`)
      .set(userAuth)
      .send({ status: "SUBMITTED" });

    const missingReason = await request(ctx.app)
      .patch(`/api/orders/${orderId}/status`)
      .set(adminAuth)
      .send({ status: "REJECTED" });
    expect(missingReason.status).toBe(400);

    const rejected = await request(ctx.app)
      .patch(`/api/orders/${orderId}/status`)
      .set(adminAuth)
      .send({ status: "REJECTED", rejectionReason: "Corrupted PDF pages 4-6" });
    expect(rejected.status).toBe(200);
    expect(rejected.body.data.status).toBe("REJECTED");
  });

  it("blocks regular USER from approving orders and blocks direct PAID override", async () => {
    const created = await request(ctx.app)
      .post("/api/orders")
      .set(userAuth)
      .send(buildSampleOrderPayload());
    const orderId: string = created.body.data.id;

    await request(ctx.app)
      .patch(`/api/orders/${orderId}/status`)
      .set(userAuth)
      .send({ status: "SUBMITTED" });

    // USER cannot approve their own order -> 403
    const userApprove = await request(ctx.app)
      .patch(`/api/orders/${orderId}/status`)
      .set(userAuth)
      .send({ status: "AWAITING_PAYMENT" });
    expect(userApprove.status).toBe(403);

    await request(ctx.app)
      .patch(`/api/orders/${orderId}/status`)
      .set(adminAuth)
      .send({ status: "AWAITING_PAYMENT" });

    // Even ADMIN cannot bypass /pay endpoint via PATCH /status -> PAID
    const bypassPaid = await request(ctx.app)
      .patch(`/api/orders/${orderId}/status`)
      .set(adminAuth)
      .send({ status: "PAID" });
    expect(bypassPaid.status).toBe(409);
  });
});
