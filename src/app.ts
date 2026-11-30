import cors from "cors";
import express, { type Express } from "express";
import { JsonServerClient } from "./db/jsonServerClient";
import { errorHandler, notFoundHandler } from "./middleware/errorHandler";
import { createAuthRouter } from "./routes/auth.routes";
import { createOrdersRouter } from "./routes/orders.routes";
import { createPrintOptionsRouter } from "./routes/printOptions.routes";

export interface CreateAppOptions {
  dbUrl?: string;
}

export interface AppInstance {
  app: Express;
  db: JsonServerClient;
}

export function createApp(options: CreateAppOptions = {}): AppInstance {
  const db = new JsonServerClient(options.dbUrl);
  const app = express();

  app.use(cors());
  app.use(express.json());

  app.get("/api/health", (_req, res) => {
    res.status(200).json({
      status: "ok",
      service: "campusprint-backend",
      dbUrl: db.baseUrl,
      timestamp: new Date().toISOString()
    });
  });

  app.use("/api/auth", createAuthRouter(db));
  app.use("/api/print-options", createPrintOptionsRouter(db));
  app.use("/api/orders", createOrdersRouter(db));

  app.use(notFoundHandler);
  app.use(errorHandler);

  return { app, db };
}
