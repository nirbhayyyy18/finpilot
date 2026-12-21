import express from "express";
import cors from "cors";
import helmet from "helmet";
import cookieParser from "cookie-parser";
import authRouter from "../modules/auth/auth.routes.js";

import { env } from "../config/env.js";

import usersRouter from "../modules/users/users.routes.js";
import accountsRouter from "../modules/accounts/accounts.routes.js";
import transactionsRouter from "../modules/transactions/transactions.routes.js";
import categoriesRouter from "../modules/categories/categories.routes.js";
import budgetsRouter from "../modules/budgets/budgets.routes.js";
import aiRouter from "../modules/ai/ai.routes.js";
import planningRouter from "../modules/planning/planning.routes.js";
import insightsRouter from "../modules/insights/insights.routes.js";
import ingestionRouter from "../modules/ingestion/ingestion.routes.js";
import notificationsRouter from "../modules/notifications/notifications.routes.js";
import groupsRouter from "../modules/groups/groups.routes.js";
import merchantsRouter from "../modules/merchants/merchants.routes.js";

const app = express();

// Trust the first reverse proxy hop (Render / Caddy / Nginx) so req.ip & rate limiters work accurately.
app.set("trust proxy", 1);

app.use(helmet());

const allowedOrigins = new Set([
  "https://localhost",
  "http://localhost",
  "capacitor://localhost",
  ...env.FRONTEND_URL.split(",")
    .map((origin) => origin.trim().replace(/\/$/, ""))
    .filter(Boolean),
]);
if (env.FRONTEND_HOST) {
  const host = env.FRONTEND_HOST.replace(/^https?:\/\//i, "").replace(/\/$/, "");
  allowedOrigins.add(`https://${host}`);
  allowedOrigins.add(`http://${host}`);
}
if (process.env.RENDER_EXTERNAL_URL) {
  allowedOrigins.add(process.env.RENDER_EXTERNAL_URL.replace(/\/$/, ""));
}

app.use(
  cors({
    origin(origin, callback) {
      if (!origin) return callback(null, true);
      const normalized = origin.replace(/\/$/, "");
      if (allowedOrigins.has("*") || allowedOrigins.has(normalized)) {
        return callback(null, true);
      }
      return callback(null, false);
    },
    credentials: true,
  }),
);

app.use(express.json({ limit: "3mb" }));
app.use(express.urlencoded({ extended: true }));
app.use(cookieParser());

app.use("/api/auth", authRouter);

app.use("/api/users",usersRouter);
app.use("/api/accounts", accountsRouter);
app.use("/api/transactions",transactionsRouter);
app.use("/api/categories",categoriesRouter);
app.use("/api/budgets", budgetsRouter);
app.use("/api/ai", aiRouter);
app.use("/api/planning", planningRouter);
app.use("/api/insights", insightsRouter);
app.use("/api/ingestions", ingestionRouter);
app.use("/api/notifications", notificationsRouter);
app.use("/api/groups", groupsRouter);
app.use("/api/merchants", merchantsRouter);

app.get("/health", (_req, res) => {
  res.status(200).json({
    success: true,
    message: "FinPilot API is running",
    environment: env.NODE_ENV,
    timestamp: new Date().toISOString(),
  });
});

// Explicit API 404 keeps unknown endpoints predictable for the frontend.
app.use((req, res) => {
  res.status(404).json({
    success: false,
    code: "ROUTE_NOT_FOUND",
    message: `Route ${req.method} ${req.path} was not found.`,
  });
});

// Last-resort error boundary for synchronous and forwarded async errors.
app.use((error: unknown, _req: express.Request, res: express.Response, _next: express.NextFunction) => {
  console.error("Unhandled API error:", error);
  if (res.headersSent) return;
  res.status(500).json({ success: false, code: "INTERNAL_SERVER_ERROR", message: "An unexpected server error occurred." });
});

export default app;
