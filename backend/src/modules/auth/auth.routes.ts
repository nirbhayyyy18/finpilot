
import { Router } from "express";
import rateLimit from "express-rate-limit";

import { authenticate } from "./auth.middleware.js";
import {
  register,
  login,
  demoLogin,
  refresh,
  logout,
} from "./auth.controller.js";
import {
  forgotPassword,
  resetPassword,
} from "./password-reset.controller.js";

const authRouter = Router();

const authRateLimiter = rateLimit({
  windowMs: 15 * 60 * 1000,
  limit: 10,
  standardHeaders: true,
  legacyHeaders: false,
  message: {
    success: false,
    message: "Too many attempts. Please try again later.",
  },
});

// Public authentication routes
authRouter.post("/register", authRateLimiter, register);
authRouter.post("/login", authRateLimiter, login);
authRouter.post("/demo", authRateLimiter, demoLogin);
authRouter.post("/forgot-password", authRateLimiter, forgotPassword);
authRouter.post("/reset-password", authRateLimiter, resetPassword);

// Refresh and logout routes
authRouter.post("/refresh", refresh);
authRouter.post("/logout", logout);

// Protected route
authRouter.get("/protected", authenticate, (req, res) => {
  res.status(200).json({
    success: true,
    message: "You have accessed a protected route.",
    user: req.auth,
  });
});

export default authRouter;
