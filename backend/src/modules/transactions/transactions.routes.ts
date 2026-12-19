import { Router } from "express";

import { authenticate } from "../auth/auth.middleware.js";

import {
  autoCategorizeTransactions,
  bulkTransactions,
  createTransaction,
  deleteTransaction,
  detectOwnTransfers,
  getTransactionById,
  getTransactions,
  quickAddTransactionPreview,
  restoreTransaction,
  updateTransaction,
} from "./transactions.controller.js";

const transactionsRouter = Router();

transactionsRouter.use(authenticate);

transactionsRouter.post("/", createTransaction);
transactionsRouter.post("/quick-add", quickAddTransactionPreview);
transactionsRouter.post("/bulk", bulkTransactions);
transactionsRouter.post("/detect-transfers", detectOwnTransfers);
transactionsRouter.post("/auto-categorize", autoCategorizeTransactions);
transactionsRouter.get("/", getTransactions);
transactionsRouter.get("/:id", getTransactionById);
transactionsRouter.patch("/:id", updateTransaction);
transactionsRouter.post("/:id/restore", restoreTransaction);
transactionsRouter.delete("/:id", deleteTransaction);

export default transactionsRouter;
