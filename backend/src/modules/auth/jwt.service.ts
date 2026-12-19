import { SignJWT, jwtVerify } from "jose";
import { z } from "zod";

import { env } from "../../config/env.js";

const JWT_ALGORITHM = "HS256";
const JWT_ISSUER = "finpilot-api";
const JWT_AUDIENCE = "finpilot-client";

const secret = new TextEncoder().encode(env.JWT_SECRET);

if (secret.byteLength < 32) {
  throw new Error("JWT_SECRET must contain at least 32 bytes.");
}

const accessTokenPayloadSchema = z.object({
  sub: z.string().uuid(),
  role: z.string().min(1),
  tokenType: z.literal("access"),
});

export interface AccessTokenUser {
  id: string;
  role: string;
}

export interface VerifiedAccessToken {
  userId: string;
  role: string;
}

export async function generateAccessToken(
  user: AccessTokenUser,
): Promise<string> {
  return new SignJWT({
    role: user.role,
    tokenType: "access",
  })
    .setProtectedHeader({
      alg: JWT_ALGORITHM,
      typ: "JWT",
    })
    .setSubject(user.id)
    .setIssuer(JWT_ISSUER)
    .setAudience(JWT_AUDIENCE)
    .setIssuedAt()
    .setExpirationTime(env.JWT_ACCESS_EXPIRES_IN)
    .sign(secret);
}

export async function verifyAccessToken(
  token: string,
): Promise<VerifiedAccessToken> {
  const { payload } = await jwtVerify(token, secret, {
    algorithms: [JWT_ALGORITHM],
    issuer: JWT_ISSUER,
    audience: JWT_AUDIENCE,
  });

  const parsedPayload = accessTokenPayloadSchema.safeParse({
    sub: payload.sub,
    role: payload.role,
    tokenType: payload.tokenType,
  });

  if (!parsedPayload.success) {
    throw new Error("Invalid access token payload.");
  }

  return {
    userId: parsedPayload.data.sub,
    role: parsedPayload.data.role,
  };
}
