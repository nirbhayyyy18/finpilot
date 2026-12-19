import express, { Router } from "express";
import { authenticate } from "../auth/auth.middleware.js";
import {
  commitIngestion,
  createCsvIngestionPreview,
  createIngestionPreview,
  createPdfIngestionPreview,
  createSmsIngestionPreview,
  createUpiIngestionPreview,
  getIngestion,
  listIngestions,
  updateIngestionRows,
} from "./ingestion.controller.js";

const router = Router();
router.use(authenticate);
router.get("/", listIngestions);
router.post("/preview", createIngestionPreview);
router.post("/preview-csv", createCsvIngestionPreview);
router.post("/preview-upi", createUpiIngestionPreview);
router.post("/preview-sms", createSmsIngestionPreview);
router.post("/preview-pdf", express.raw({ type: "application/pdf", limit: "12mb" }), createPdfIngestionPreview);
router.get("/:id", getIngestion);
router.patch("/:id/rows", updateIngestionRows);
router.post("/:id/commit", commitIngestion);
export default router;
