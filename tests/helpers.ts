import type { Server } from "node:http";
import type { AddressInfo } from "node:net";
import type { Express } from "express";
import jsonServer from "json-server";
import request from "supertest";
import { createApp } from "../src/app";
import { createSeedDb, type JsonServerClient } from "../src/db/jsonServerClient";
import type { Role } from "../src/types/domain";

export interface TestContext {
  app: Express;
  db: JsonServerClient;
  dbUrl: string;
  close: () => Promise<void>;
}

/**
 * Starts an isolated in-memory JSON Server HTTP instance on an ephemeral port
 * and wires the Express app to it so integration tests run end-to-end
 * without modifying db.json on disk.
 */
export async function setupTestContext(): Promise<TestContext> {
  const serverApp = jsonServer.create();
  serverApp.use(jsonServer.defaults({ logger: false }));
  serverApp.use(jsonServer.router(createSeedDb() as unknown as Record<string, unknown>));

  const httpServer = await new Promise<Server>((resolve) => {
    const srv = serverApp.listen(0, "127.0.0.1", () => resolve(srv));
  });

  const address = httpServer.address() as AddressInfo;
  const dbUrl = `http://127.0.0.1:${address.port}`;
  const { app, db } = createApp({ dbUrl });

  return {
    app,
    db,
    dbUrl,
    close: async () => {
      await new Promise<void>((resolve, reject) => {
        httpServer.close((err) => (err ? reject(err) : resolve()));
      });
    }
  };
}

export async function registerUserAndGetAuthHeader(
  app: Express,
  id: string,
  password: string,
  role: Role = "USER",
  name?: string
): Promise<{ Authorization: string }> {
  const res = await request(app)
    .post("/api/auth/register")
    .send({ id, password, role, ...(name ? { name } : {}) });

  if (res.status !== 201 || typeof res.body.token !== "string") {
    throw new Error(`Failed to register test user '${id}': ${res.status} ${JSON.stringify(res.body)}`);
  }

  return { Authorization: `Bearer ${res.body.token}` };
}

export function buildSampleOrderPayload(overrides: Record<string, unknown> = {}) {
  return {
    document: {
      fileName: "thesis-draft.pdf",
      mimeType: "application/pdf",
      pageCount: 20,
      sizeBytes: 1_240_000
    },
    copies: 2,
    optionIds: ["opt-a4-bw", "opt-spiral-bind"],
    notes: "Please use blue back cover if available",
    ...overrides
  };
}
