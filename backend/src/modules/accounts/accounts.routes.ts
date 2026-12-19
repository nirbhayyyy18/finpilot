
import { Router } from "express";

import { authenticate } from "../auth/auth.middleware.js";

import {
  createAccount,
  getAccounts,
  getAccountById,
  getCardSummary,
  updateAccount,
  archiveAccount,
  restoreAccount,
} from "./accounts.controller.js";

const accountsRouter = Router();

accountsRouter.use(authenticate);

accountsRouter.post("/", createAccount);
accountsRouter.get("/", getAccounts);
accountsRouter.get("/:id/card-summary", getCardSummary);
accountsRouter.get("/:id", getAccountById);
accountsRouter.patch("/:id", updateAccount);
accountsRouter.patch("/:id/archive", archiveAccount);
accountsRouter.patch("/:id/restore", restoreAccount);

export default accountsRouter;
