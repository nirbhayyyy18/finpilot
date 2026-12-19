
import { sql } from "drizzle-orm";

import {
  pgTable,
  uuid,
  primaryKey,
  index,
  pgPolicy,
} from "drizzle-orm/pg-core";

import { transactions } from "./transactions.js";
import { tags } from "./tags.js";

const currentUserId = sql`
  NULLIF(current_setting('app.current_user_id', true), '')::uuid
`;

const ownTransactionAndTag = sql`
  EXISTS (
    SELECT 1
    FROM public.transactions AS t
    WHERE t.id = "transaction_tags"."transaction_id"
      AND t.user_id = ${currentUserId}
  )
  AND EXISTS (
    SELECT 1
    FROM public.tags AS tg
    WHERE tg.id = "transaction_tags"."tag_id"
      AND tg.user_id = ${currentUserId}
  )
`;

export const transactionTags = pgTable(
  "transaction_tags",
  {
    transactionId: uuid("transaction_id")
      .notNull()
      .references(() => transactions.id, { onDelete: "cascade" }),

    tagId: uuid("tag_id")
      .notNull()
      .references(() => tags.id, { onDelete: "cascade" }),
  },
  (table) => [
    primaryKey({ columns: [table.transactionId, table.tagId] }),

    index("idx_transaction_tags_tag").on(table.tagId),

    pgPolicy("transaction_tags_select_own", {
      for: "select",
      to: "finpilot_app",
      using: ownTransactionAndTag,
    }),

    pgPolicy("transaction_tags_insert_own", {
      for: "insert",
      to: "finpilot_app",
      withCheck: ownTransactionAndTag,
    }),

    pgPolicy("transaction_tags_update_own", {
      for: "update",
      to: "finpilot_app",
      using: ownTransactionAndTag,
      withCheck: ownTransactionAndTag,
    }),

    pgPolicy("transaction_tags_delete_own", {
      for: "delete",
      to: "finpilot_app",
      using: ownTransactionAndTag,
    }),
  ],
).enableRLS();
