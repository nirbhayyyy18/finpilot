
import { sql } from "drizzle-orm";
import {
  pgTable,
  uuid,
  text,
  jsonb,
  customType,
  index,
  pgPolicy,
} from "drizzle-orm/pg-core";


const currentUserId = sql`NULLIF(current_setting('app.current_user_id', true), '')::uuid`;

// PostgreSQL pgvector type.
// PRD specifies VECTOR(384).
const vector384 = customType<{ data: number[]; driverData: string }>({
  dataType() {
    return "vector(384)";
  },
  toDriver(value) {
    return `[${value.join(",")}]`;
  },
  fromDriver(value) {
    const normalized = value.replace(/^\[/, "").replace(/\]$/, "");
    return normalized ? normalized.split(",").map(Number) : [];
  },
});

export const knowledgeChunks = pgTable(
  "knowledge_chunks",
  {
    id: uuid("id").primaryKey().defaultRandom(),

    source: text("source").notNull(),

    title: text("title").notNull(),

    content: text("content").notNull(),

    embedding: vector384("embedding"),

    metadata: jsonb("metadata").$type<Record<string, unknown>>(),
  },
  (table) => [
    index("idx_chunks_vec").using(
      "hnsw",
      table.embedding.op("vector_cosine_ops"),
    ),
    pgPolicy("knowledge_chunks_select_all", { for: "select", to: "finpilot_app", using: sql`true` }),
    pgPolicy("knowledge_chunks_insert_admin", { for: "insert", to: "finpilot_app", withCheck: sql`public.is_finpilot_admin(${currentUserId})` }),
    pgPolicy("knowledge_chunks_update_admin", { for: "update", to: "finpilot_app", using: sql`public.is_finpilot_admin(${currentUserId})`, withCheck: sql`public.is_finpilot_admin(${currentUserId})` }),
    pgPolicy("knowledge_chunks_delete_admin", { for: "delete", to: "finpilot_app", using: sql`public.is_finpilot_admin(${currentUserId})` }),
  ],
).enableRLS();
