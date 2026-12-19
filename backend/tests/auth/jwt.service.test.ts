import assert from "node:assert/strict";
import { describe, it } from "node:test";

import {
  generateAccessToken,
  verifyAccessToken,
} from "../../src/modules/auth/jwt.service.js";

describe("JWT Service", () => {
  const user = {
    id: "2047eec1-7116-41a0-a887-31d9f4d743e0",
    role: "user",
  };

  it("should generate a valid access token", async () => {
    const token = await generateAccessToken(user);

    assert.equal(typeof token, "string");
    assert.ok(token.length > 0);
  });

  it("should verify a valid access token", async () => {
    const token = await generateAccessToken(user);

    const payload = await verifyAccessToken(token);

    assert.equal(payload.userId, user.id);
    assert.equal(payload.role, user.role);
  });

  it("should reject an invalid token", async () => {
    await assert.rejects(
      verifyAccessToken("invalid.jwt.token"),
    );
  });

  it("should reject an expired token", async () => {
    const { SignJWT } = await import("jose");

    const secret = new TextEncoder().encode(
      process.env.JWT_SECRET,
    );

    const expiredToken = await new SignJWT({
      role: "user",
      tokenType: "access",
    })
      .setProtectedHeader({ alg: "HS256", typ: "JWT" })
      .setSubject(user.id)
      .setIssuer("finpilot-api")
      .setAudience("finpilot-client")
      .setIssuedAt(Math.floor(Date.now() / 1000) - 120)
      .setExpirationTime(Math.floor(Date.now() / 1000) - 60)
      .sign(secret);

    await assert.rejects(
      verifyAccessToken(expiredToken),
    );
  });
});
