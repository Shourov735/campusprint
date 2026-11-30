import request from "supertest";
import { afterEach, beforeEach, describe, expect, it } from "vitest";
import {
  buildSampleOrderPayload,
  registerUserAndGetAuthHeader,
  setupTestContext,
  type TestContext
} from "./helpers";

describe("Feature 2: Print Orders Full CRUD Lifecycle & Query API (/api/orders)", () => {
  let ctx: TestContext;
  let user1Auth: { Authorization: string };
  let user2Auth: { Authorization: string };
  let adminAuth: { Authorization: string };

  beforeEach(async () => {
    ctx = await setupTestContext();
    user1Auth = await registerUserAndGetAuthHeader(ctx.app, "1609", "pass1609", "USER", "Md Shourov");
    user2Auth = await registerUserAndGetAuthHeader(ctx.app, "1605", "pass1605", "USER", "Rokib Ikbal");
    adminAuth = await registerUserAndGetAuthHeader(ctx.app, "admin01", "adminPass123", "ADMIN");
  });

  afterEach(async () => {
    await ctx.close();
  });

  it("completes full draft order CRUD lifecycle (POST -> GET -> PUT -> PATCH -> DELETE -> 404)", async () => {
    // 1. CREATE DRAFT (POST)
    // Quote: (20 pages * 2 BDT * 2 copies = 80) + (35 BDT flat * 2 copies = 70) = 150 BDT
    const createRes = await request(ctx.app)
      .post("/api/orders")
      .set(user1Auth)
      .send(buildSampleOrderPayload());

    expect(createRes.status).toBe(201);
    const orderId: string = createRes.body.data.id;
    expect(orderId).toMatch(/^ord-/);
    expect(createRes.body.data.status).toBe("DRAFT");
    expect(createRes.body.data.totalPrice).toBe(150);

    // 2. READ SINGLE (GET /:id)
    const getRes = await request(ctx.app).get(`/api/orders/${orderId}`).set(user1Auth);
    expect(getRes.status).toBe(200);
    expect(getRes.body.data.document.fileName).toBe("thesis-draft.pdf");

    // 3. REPLACE DRAFT (PUT /:id)
    // Quote: 10 pages * 8 BDT (color) * 1 copy = 80 BDT
    const putRes = await request(ctx.app)
      .put(`/api/orders/${orderId}`)
      .set(user1Auth)
      .send({
        document: {
          fileName: "poster-final.pdf",
          mimeType: "application/pdf",
          pageCount: 10,
          sizeBytes: 2_500_000
        },
        copies: 1,
        optionIds: ["opt-a4-color"],
        notes: "Urgent color print"
      });

    expect(putRes.status).toBe(200);
    expect(putRes.body.data.document.fileName).toBe("poster-final.pdf");
    expect(putRes.body.data.totalPrice).toBe(80);

    // 4. PARTIAL EDIT (PATCH /:id)
    // Quote: 10 pages * 8 BDT * 3 copies = 240 BDT
    const patchRes = await request(ctx.app)
      .patch(`/api/orders/${orderId}`)
      .set(user1Auth)
      .send({ copies: 3, notes: "Updated to 3 copies" });

    expect(patchRes.status).toBe(200);
    expect(patchRes.body.data.copies).toBe(3);
    expect(patchRes.body.data.totalPrice).toBe(240);

    // 5. DELETE DRAFT (DELETE /:id)
    const deleteRes = await request(ctx.app).delete(`/api/orders/${orderId}`).set(user1Auth);
    expect(deleteRes.status).toBe(204);

    // 6. VERIFY DELETION (GET -> 404)
    const afterDeleteRes = await request(ctx.app).get(`/api/orders/${orderId}`).set(user1Auth);
    expect(afterDeleteRes.status).toBe(404);
  });

  it("isolates regular users to their own orders while ADMIN can view all orders", async () => {
    const u1Order = await request(ctx.app)
      .post("/api/orders")
      .set(user1Auth)
      .send(
        buildSampleOrderPayload({
          document: { fileName: "u1.pdf", mimeType: "application/pdf", pageCount: 5, sizeBytes: 1000 }
        })
      );

    const u2Order = await request(ctx.app)
      .post("/api/orders")
      .set(user2Auth)
      .send(
        buildSampleOrderPayload({
          document: { fileName: "u2.pdf", mimeType: "application/pdf", pageCount: 10, sizeBytes: 2000 }
        })
      );

    expect(u1Order.status).toBe(201);
    expect(u2Order.status).toBe(201);

    // User 1 only sees their own order
    const u1List = await request(ctx.app).get("/api/orders").set(user1Auth);
    expect(u1List.status).toBe(200);
    expect(u1List.body.data).toHaveLength(1);
    expect(u1List.body.data[0].studentId).toBe("1609");

    // User 1 cannot access or mutate User 2's order (403)
    const u2OrderId: string = u2Order.body.data.id;
    expect((await request(ctx.app).get(`/api/orders/${u2OrderId}`).set(user1Auth)).status).toBe(403);
    expect(
      (await request(ctx.app).patch(`/api/orders/${u2OrderId}`).set(user1Auth).send({ copies: 5 }))
        .status
    ).toBe(403);
    expect((await request(ctx.app).delete(`/api/orders/${u2OrderId}`).set(user1Auth)).status).toBe(
      403
    );

    // Admin sees all orders
    const adminList = await request(ctx.app).get("/api/orders").set(adminAuth);
    expect(adminList.status).toBe(200);
    expect(adminList.body.data).toHaveLength(2);
  });

  it("supports status filtering, search, sorting by totalPrice, and pagination", async () => {
    const o1 = await request(ctx.app)
      .post("/api/orders")
      .set(user1Auth)
      .send({
        document: { fileName: "lab-01.pdf", mimeType: "application/pdf", pageCount: 10, sizeBytes: 5000 },
        copies: 1,
        optionIds: ["opt-a4-bw"]
      });
    const o2 = await request(ctx.app)
      .post("/api/orders")
      .set(user1Auth)
      .send({
        document: { fileName: "lab-02.pdf", mimeType: "application/pdf", pageCount: 50, sizeBytes: 15000 },
        copies: 1,
        optionIds: ["opt-a4-bw"]
      });
    const o3 = await request(ctx.app)
      .post("/api/orders")
      .set(user1Auth)
      .send({
        document: { fileName: "report-final.pdf", mimeType: "application/pdf", pageCount: 25, sizeBytes: 25000 },
        copies: 1,
        optionIds: ["opt-a4-color"]
      });

    await request(ctx.app)
      .patch(`/api/orders/${o2.body.data.id}/status`)
      .set(user1Auth)
      .send({ status: "SUBMITTED" });

    expect(o1.body.data.totalPrice).toBe(20);
    expect(o2.body.data.totalPrice).toBe(100);
    expect(o3.body.data.totalPrice).toBe(200);

    const sortedRes = await request(ctx.app)
      .get("/api/orders")
      .set(user1Auth)
      .query({ sortBy: "totalPrice", order: "desc", page: 1, limit: 2 });

    expect(sortedRes.status).toBe(200);
    expect(sortedRes.body.data.map((o: { totalPrice: number }) => o.totalPrice)).toEqual([200, 100]);
    expect(sortedRes.body.pagination).toEqual({
      page: 1,
      limit: 2,
      total: 3,
      totalPages: 2
    });

    const statusRes = await request(ctx.app)
      .get("/api/orders")
      .set(adminAuth)
      .query({ status: "SUBMITTED" });
    expect(statusRes.status).toBe(200);
    expect(statusRes.body.data).toHaveLength(1);
    expect(statusRes.body.data[0].id).toBe(o2.body.data.id);

    const searchRes = await request(ctx.app)
      .get("/api/orders")
      .set(user1Auth)
      .query({ search: "report" });
    expect(searchRes.status).toBe(200);
    expect(searchRes.body.data).toHaveLength(1);
    expect(searchRes.body.data[0].document.fileName).toBe("report-final.pdf");
  });

  it("rejects non-PDF files, unknown options, and unavailable options", async () => {
    const nonPdfRes = await request(ctx.app)
      .post("/api/orders")
      .set(user1Auth)
      .send(
        buildSampleOrderPayload({
          document: {
            fileName: "slides.pptx",
            mimeType: "application/pdf",
            pageCount: 10,
            sizeBytes: 10000
          }
        })
      );
    expect(nonPdfRes.status).toBe(400);

    const unknownOptRes = await request(ctx.app)
      .post("/api/orders")
      .set(user1Auth)
      .send(buildSampleOrderPayload({ optionIds: ["opt-nonexistent"] }));
    expect(unknownOptRes.status).toBe(400);

    await request(ctx.app)
      .patch("/api/print-options/opt-a4-color")
      .set(adminAuth)
      .send({ available: false });

    const unavailableRes = await request(ctx.app)
      .post("/api/orders")
      .set(user1Auth)
      .send(buildSampleOrderPayload({ optionIds: ["opt-a4-color"] }));
    expect(unavailableRes.status).toBe(409);
  });
});
