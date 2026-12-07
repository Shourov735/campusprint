import cors from "cors";
import express, { type Express } from "express";
import session from "express-session";
import { configurePassport } from "./config/passport";
import { attachBearerAuth } from "./middleware/auth";
import { errorHandler, notFoundHandler } from "./middleware/errorHandler";
import { createAuthRouter } from "./routes/auth.routes";
import { createOrdersRouter } from "./routes/orders.routes";
import { createPagesRouter } from "./routes/pages.routes";
import { createPrintOptionsRouter } from "./routes/printOptions.routes";
import { createEmailService, type EmailSender } from "./services/email.service";
import { MemoryStore } from "./store/memoryStore";

export interface AppInstance {
  app: Express;
  store: MemoryStore;
}

export interface CreateAppOptions {
  store?: MemoryStore;
  emailService?: EmailSender;
}

export function createApp(storeOrOptions?: MemoryStore | CreateAppOptions): AppInstance {
  const options: CreateAppOptions =
    storeOrOptions instanceof MemoryStore ? { store: storeOrOptions } : (storeOrOptions ?? {});

  const store = options.store ?? new MemoryStore();
  const emailService = options.emailService ?? createEmailService();
  const passportInstance = configurePassport(store);
  const app = express();

  app.use(cors({ origin: true, credentials: true }));
  app.use(express.json());
  app.use(express.urlencoded({ extended: false }));

  app.use(
    session({
      secret: process.env.SESSION_SECRET ?? "campusprint-dev-session-secret",
      resave: false,
      saveUninitialized: false,
      cookie: {
        httpOnly: true,
        sameSite: "lax",
        secure: process.env.NODE_ENV === "production",
        maxAge: 24 * 60 * 60 * 1000 // 24 hours
      }
    })
  );

  app.use(passportInstance.initialize());
  app.use(passportInstance.session());
  app.use(attachBearerAuth(store));

  app.get("/api/health", (_req, res) => {
    res.status(200).json({
      status: "ok",
      service: "campusprint-backend",
      timestamp: new Date().toISOString()
    });
  });

  app.use(createPagesRouter());
  app.use(createAuthRouter(store, passportInstance, emailService));
  app.use("/api/print-options", createPrintOptionsRouter(store));
  app.use("/api/orders", createOrdersRouter(store));

  app.use(notFoundHandler);
  app.use(errorHandler);

  return { app, store };
}
