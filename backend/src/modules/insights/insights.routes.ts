import { Router } from "express";
import { authenticate } from "../auth/auth.middleware.js";
import {
  detectSpendingAnomalies,
  exportAnalyticsCsv,
  generateInsights,
  generateMonthlyForecast,
  getCategoryBreakdown,
  getCurrentMonthProjection,
  getDailySpendHeatmap,
  getFinancialHealthScore,
  getFinancialOverview,
  getNetWorthSummary,
  getSpendingTrends,
  getTopMerchantsAndPatterns,
  globalSearch,
  listAnomalies,
  listForecasts,
  listInsights,
  markInsightSeen,
  updateAnomalyFeedback,
} from "./insights.controller.js";
const router = Router();
router.use(authenticate);
router.get("/overview", getFinancialOverview);
router.get("/category-breakdown", getCategoryBreakdown);
router.get("/trends", getSpendingTrends);
router.get("/heatmap", getDailySpendHeatmap);
router.get("/top-merchants", getTopMerchantsAndPatterns);
router.get("/health-score", getFinancialHealthScore);
router.get("/net-worth", getNetWorthSummary);
router.get("/search", globalSearch);
router.get("/export/csv", exportAnalyticsCsv);
router.get("/", listInsights);
router.post("/generate", generateInsights);
router.patch("/:id/seen", markInsightSeen);
router.get("/forecasts", listForecasts);
router.get("/forecasts/projection", getCurrentMonthProjection);
router.post("/forecasts/generate", generateMonthlyForecast);
router.get("/anomalies", listAnomalies);
router.post("/anomalies/detect", detectSpendingAnomalies);
router.patch("/anomalies/:id", updateAnomalyFeedback);
export default router;
