
import { Router } from "express";
import { authenticate } from "../auth/auth.middleware.js";

import {
  createBudget,
  getBudgets,
  getBudgetById,
  updateBudget,
  deleteBudget,
  getBudgetProgress,
  getBudgetHistory,
  suggestBudgets,
  copyPreviousBudgets,
} from "./budgets.controller.js";

const budgetsRouter = Router();

budgetsRouter.use(authenticate);

budgetsRouter.post("/", createBudget);
budgetsRouter.post("/suggest", suggestBudgets);
budgetsRouter.post("/copy-previous", copyPreviousBudgets);
budgetsRouter.get("/", getBudgets);
budgetsRouter.get("/history", getBudgetHistory);
budgetsRouter.get("/:id/progress", getBudgetProgress);
budgetsRouter.get("/:id", getBudgetById);
budgetsRouter.patch("/:id", updateBudget);
budgetsRouter.delete("/:id", deleteBudget);

export default budgetsRouter;
