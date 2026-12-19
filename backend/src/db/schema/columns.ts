import {
  timestamp,
  uuid,
} from "drizzle-orm/pg-core";

// UUID primary key
export const idColumn = () =>
  uuid("id").primaryKey().defaultRandom();

// Creation timestamp
export const createdAtColumn = () =>
  timestamp("created_at", {
    withTimezone: true,
    mode: "date",
  })
    .notNull()
    .defaultNow();

// Update timestamp
export const updatedAtColumn = () =>
  timestamp("updated_at", {
    withTimezone: true,
    mode: "date",
  })
    .notNull()
    .defaultNow();

// Soft deletion timestamp
export const deletedAtColumn = () =>
  timestamp("deleted_at", {
    withTimezone: true,
    mode: "date",
  });
