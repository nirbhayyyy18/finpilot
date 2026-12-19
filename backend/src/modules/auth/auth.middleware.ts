import type { Request, Response, NextFunction } from "express";
import type {} from "./auth.types.js";

import { verifyAccessToken } from "./jwt.service.js";
import type { AuthenticatedUser } from "./auth.types.js";
import { withUserContext } from "../../db/with-user-context.js";
import { auditLogs } from "../../db/schema/index.js";

export async function authenticate(
  req: Request,
  res: Response,
  next: NextFunction,
): Promise<void> {
  const authorization = req.get("authorization");

  if (!authorization) {
    res.status(401).json({
      success: false,
      message: "Authentication required.",
    });
    return;
  }

  const match = authorization.match(/^Bearer\s+(\S+)$/i);

  if (!match?.[1]) {
    res.status(401).json({
      success: false,
      message: "Invalid authorization header.",
    });
    return;
  }

  try {
    const payload = await verifyAccessToken(match[1]);

    const authenticatedUser: AuthenticatedUser = {
      id: payload.userId,
      role: payload.role,
    };

    req.auth = authenticatedUser;

    // Record successful authenticated mutations without capturing request bodies
    // (which may contain financial or personal data).
    if (["POST", "PUT", "PATCH", "DELETE"].includes(req.method.toUpperCase())) {
      res.once("finish", () => {
        if (res.statusCode < 400) {
          const candidateId = typeof req.params.id === "string" && /^[0-9a-f]{8}-[0-9a-f]{4}-[1-8][0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/i.test(req.params.id)
            ? req.params.id
            : null;
          void withUserContext(authenticatedUser.id, (tx) => tx.insert(auditLogs).values({
            userId: authenticatedUser.id,
            action: req.method.toUpperCase(),
            entity: `${req.baseUrl}${req.path}`.slice(0, 200),
            entityId: candidateId,
            ip: req.ip ?? null,
            meta: { statusCode: res.statusCode },
          })).catch((auditError: unknown) => {
            console.error("Audit log write failed:", auditError);
          });
        }
      });
    }

    next();
  } catch {
    res.status(401).json({
      success: false,
      message: "Invalid or expired access token.",
    });
  }
}
