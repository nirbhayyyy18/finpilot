import { sql } from "drizzle-orm";

import {
  pgTable,
  uuid,
  text,
  integer,
  bigint,
  timestamp,
  pgPolicy,
} from "drizzle-orm/pg-core";

import { users } from "./users.js";

const currentUserId = sql`
  NULLIF(current_setting('app.current_user_id', true), '')::uuid
`;

export const llmCalls = pgTable("llm_calls", {
  id: uuid("id").primaryKey().defaultRandom(),

  userId: uuid("user_id").references(
    () => users.id,
    { onDelete: "set null" },
  ),

  feature: text("feature").notNull(),

  provider: text("provider").notNull(),

  model: text("model").notNull(),

  promptVersion: text("prompt_version"),

  inputTokens: integer("input_tokens"),

  outputTokens: integer("output_tokens"),

  costMicros: bigint("cost_micros", {
    mode: "bigint",
  }),

  latencyMs: integer("latency_ms"),

  status: text("status").notNull(),

  traceId: text("trace_id"),

  createdAt: timestamp("created_at", {
    withTimezone: true,
    mode: "date",
  }).notNull().defaultNow(),
},
(table) => [
  pgPolicy("llm_calls_insert_own", {
    for: "insert",
    to: "finpilot_app",
    withCheck: sql`${table.userId} = ${currentUserId}`,
  }),
],
).enableRLS();