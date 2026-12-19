import { Router } from "express";
import { authenticate } from "../auth/auth.middleware.js";

import {
  completeOnboarding,
  deleteMyAccount,
  exportMyData,
  getMyPreferences,
  getMyProfile,
  listMySessions,
  loadSampleData,
  revokeMySession,
  updateMyPreferences,
  updateMyProfile,
} from "./users.controller.js";

const usersRouter = Router();

usersRouter.use(authenticate);

usersRouter.get("/me", getMyProfile);
usersRouter.patch("/me", updateMyProfile);
usersRouter.get("/me/export", exportMyData);
usersRouter.delete("/me", deleteMyAccount);
usersRouter.get("/me/sessions", listMySessions);
usersRouter.delete("/me/sessions/:id", revokeMySession);
usersRouter.post("/me/onboarding", completeOnboarding);
usersRouter.post("/me/sample-data", loadSampleData);

usersRouter.get("/me/preferences", getMyPreferences);
usersRouter.patch("/me/preferences", updateMyPreferences);

export default usersRouter;
