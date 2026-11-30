import request from "supertest";
import { afterEach, beforeEach, describe, expect, it } from "vitest";
import {
  buildSampleOrderPayload,
  registerUserAndGetAuthHeader,
  setupTestContext,
  type TestContext
} from "./helpers";

describe("Feature 1: Print Options & Pricing Catalogue CRUD (/api/print-options)", () => {
  let ctx: TestContext;
  let adminAuth: { Authorization: string };
  let userAuth: { Authorization: string };

  beforeEach(async () => {
    ctx = await setupTestContext();
    adminAuth = await registerUserAndGetAuthHeader(ctx.app, "admin01", "adminPass123", "ADMIN");
    userAuth = await registerUserAndGetAuthHeader(ctx.app, "1609", "userPass123", "USER");
  });

  afterEach(async () => {
    await ctx.close();
  });

  it("GET /api/health returns service status publicly", async () => {
    const res = await request(ctx.app).get("/api/health");
    expect(res.status).toBe(200);
    expect(res.body.status).toBe("ok");
    expect(res.body.service).toBe("campusprint-backend");
  });

  it("completes full CRUD lifecycle (POST -> GET -> PUT -> PATCH -> DELETE -> 404)", async () => {
    // 1. CREATE (POST) as ADMIN
    const createRes = await request(ctx.app)
      .post("/api/print-options")
      .set(adminAuth)
      .send({
        code: "HARD_BIND",
        name: "Hardcover Binding",
        category: "BINDING",
        pricingUnit: "FLAT",
        unitPrice: 180,
        available: true,
        description: "Thesis-grade hardcover binding"
      });

    expect(createRes.status).toBe(201);
    const createdId: string = createRes.body.data.id;
    expect(createdId).toMatch(/^opt-/);
    expect(createRes.body.data.code).toBe("HARD_BIND");
    expect(createRes.body.data.unitPrice).toBe(180);

    // 2. READ SINGLE (GET /:id) as logged-in USER
    const getRes = await request(ctx.app).get(`/api/print-options/${createdId}`).set(userAuth);
    expect(getRes.status).toBe(200);
    expect(getRes.body.data.name).toBe("Hardcover Binding");

    // 3. REPLACE (PUT /:id) as ADMIN
    const putRes = await request(ctx.app)
      .put(`/api/print-options/${createdId}`)
      .set(adminAuth)
      .send({
        code: "HARD_BIND_GOLD",
        name: "Hardcover Binding (Gold Foil)",
        category: "BINDING",
        pricingUnit: "FLAT",
        unitPrice: 250,
        available: true,
        description: "Thesis hardcover with gold lettering"
      });

    expect(putRes.status).toBe(200);
    expect(putRes.body.data.code).toBe("HARD_BIND_GOLD");
    expect(putRes.body.data.unitPrice).toBe(250);

    // 4. PARTIAL UPDATE (PATCH /:id) as ADMIN
    const patchRes = await request(ctx.app)
      .patch(`/api/print-options/${createdId}`)
      .set(adminAuth)
      .send({ unitPrice: 220, available: false });

    expect(patchRes.status).toBe(200);
    expect(patchRes.body.data.unitPrice).toBe(220);
    expect(patchRes.body.data.available).toBe(false);
    expect(patchRes.body.data.name).toBe("Hardcover Binding (Gold Foil)");

    // 5. DELETE (DELETE /:id) as ADMIN
    const deleteRes = await request(ctx.app)
      .delete(`/api/print-options/${createdId}`)
      .set(adminAuth);
    expect(deleteRes.status).toBe(204);

    // 6. VERIFY DELETION (GET -> 404)
    const afterDeleteRes = await request(ctx.app)
      .get(`/api/print-options/${createdId}`)
      .set(userAuth);
    expect(afterDeleteRes.status).toBe(404);
    expect(afterDeleteRes.body.error.code).toBe("PRINT_OPTION_NOT_FOUND");
  });

  it("supports filtering, sorting, and pagination on GET /api/print-options for logged-in users", async () => {
    const filteredRes = await request(ctx.app)
      .get("/api/print-options")
      .set(userAuth)
      .query({ category: "COLOR", sortBy: "unitPrice", order: "desc", page: 1, limit: 1 });

    expect(filteredRes.status).toBe(200);
    expect(filteredRes.body.data).toHaveLength(1);
    expect(filteredRes.body.data[0].code).toBe("A4_COLOR");
    expect(filteredRes.body.pagination).toEqual({
      page: 1,
      limit: 1,
      total: 2,
      totalPages: 2
    });
  });

  it("enforces JWT auth and ADMIN-only write access on /api/print-options", async () => {
    const payload = {
      code: "GLOSSY_A4",
      name: "A4 Glossy Paper",
      category: "PAPER",
      pricingUnit: "PER_PAGE",
      unitPrice: 12
    };

    // Unauthenticated blocked with 401
    expect((await request(ctx.app).get("/api/print-options")).status).toBe(401);
    expect((await request(ctx.app).post("/api/print-options").send(payload)).status).toBe(401);

    // Regular USER cannot create, update, or delete (403)
    expect((await request(ctx.app).post("/api/print-options").set(userAuth).send(payload)).status).toBe(403);
    expect(
      (
        await request(ctx.app)
          .patch("/api/print-options/opt-a4-bw")
          .set(userAuth)
          .send({ unitPrice: 3 })
      ).status
    ).toBe(403);
    expect(
      (await request(ctx.app).delete("/api/print-options/opt-a4-bw").set(userAuth)).status
    ).toBe(403);
  });

  it("validates payloads with Zod and rejects duplicate codes with 409", async () => {
    const invalidRes = await request(ctx.app)
      .post("/api/print-options")
      .set(adminAuth)
      .send({
        code: "bad code!",
        name: "X",
        category: "INVALID_CAT",
        pricingUnit: "PER_PAGE",
        unitPrice: -5
      });
    expect(invalidRes.status).toBe(400);
    expect(invalidRes.body.error.code).toBe("VALIDATION_ERROR");

    const dupRes = await request(ctx.app)
      .post("/api/print-options")
      .set(adminAuth)
      .send({
        code: "A4_BW",
        name: "Duplicate BW",
        category: "COLOR",
        pricingUnit: "PER_PAGE",
        unitPrice: 2
      });
    expect(dupRes.status).toBe(409);
    expect(dupRes.body.error.code).toBe("DUPLICATE_OPTION_CODE");
  });

  it("prevents deleting a print option currently referenced by an active order", async () => {
    const orderRes = await request(ctx.app)
      .post("/api/orders")
      .set(userAuth)
      .send(buildSampleOrderPayload());
    expect(orderRes.status).toBe(201);

    const deleteRes = await request(ctx.app)
      .delete("/api/print-options/opt-spiral-bind")
      .set(adminAuth);

    expect(deleteRes.status).toBe(409);
    expect(deleteRes.body.error.code).toBe("OPTION_IN_USE");
  });
});
