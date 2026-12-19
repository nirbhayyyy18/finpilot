import "dotenv/config";
import { z } from "zod";

const envSchema = z.object({
  APP_NAME: z.string().default("FinPilot"),
  
  NODE_ENV: z
    .enum(["development", "test", "production"])
    .default("development"),

  PORT: z.coerce.number().int().positive().default(5000),

  DATABASE_URL: z.string().min(1, "DATABASE_URL is required"),

  JWT_SECRET: z
    .string()
    .min(32, "JWT_SECRET must contain at least 32 characters"),

  JWT_ACCESS_EXPIRES_IN: z.string().default("30m"),

  JWT_REFRESH_EXPIRES_IN: z.string().default("7d"),

  FRONTEND_URL: z.string().default("http://localhost:3000"),
  FRONTEND_HOST: z.preprocess((value) => value === "" ? undefined : value, z.string().min(1).optional()),
  COOKIE_SAME_SITE: z.enum(["lax", "strict", "none"]).default("lax"),
  DB_SSL: z.enum(["auto", "true", "false"]).default("auto"),

  // Optional Gemini AI provider configuration. Chat uses the OpenAI-compatible endpoint; embeddings use Gemini native REST.
  AI_API_KEY: z.preprocess((value) => value === "" ? undefined : value, z.string().min(1).optional()),
  AI_BASE_URL: z.string().url().default("https://generativelanguage.googleapis.com/v1beta/openai"),
  AI_PROVIDER: z.string().default("gemini"),
  AI_MODEL: z.string().default("gemini-3.8-flash"),
  AI_EMBEDDING_MODEL: z.preprocess((value) => value === "" ? undefined : value, z.string().min(1).default("gemini-embedding-001")),
  AI_TIMEOUT_MS: z.coerce.number().int().positive().max(120000).default(30000),
  AI_MAX_RETRIES: z.coerce.number().int().min(0).max(3).default(2),
  AI_FALLBACK_MODEL: z.preprocess((value) => value === "" ? undefined : value, z.string().min(1).optional()),
  LLM_DAILY_USER_CAP: z.coerce.number().int().positive().default(100),
  LLM_DEMO_DAILY_CAP: z.coerce.number().int().positive().default(15),
});

const parsedEnv = envSchema.safeParse(process.env);

if (!parsedEnv.success) {
  console.error("❌ Invalid environment configuration:");
  console.error(parsedEnv.error.flatten().fieldErrors);
  throw new Error("Invalid environment configuration.");
}

export const env = parsedEnv.data;
