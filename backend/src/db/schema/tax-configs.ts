import { sql } from "drizzle-orm";
import { date, jsonb, pgPolicy, pgTable, text, uniqueIndex, uuid } from "drizzle-orm/pg-core";

export interface TaxConfigPayload {
  standardDeductionMinor: string;
  slabs: Array<{ upToMinor: string | null; rateBps: number }>;
  rebate?: { taxableIncomeLimitMinor: string; maximumMinor: string };
  surchargeTiers?: Array<{ aboveMinor: string; rateBps: number }>;
  cessBps: number;
  deductionCaps: {
    sec80CMinor: string;
    sec80DMinor: string;
    sec80CCD1BMinor: string;
    homeLoanInterestMinor: string;
    hraAllowed: boolean;
  };
}

const isAdmin = sql`
  public.is_finpilot_admin(NULLIF(current_setting('app.current_user_id', true), '')::uuid)
`;

export const taxConfigs = pgTable(
  "tax_configs",
  {
    id: uuid("id").primaryKey().defaultRandom(),
    fy: text("fy").notNull(),
    regime: text("regime").notNull(),
    config: jsonb("config").$type<TaxConfigPayload>().notNull(),
    sourceUrl: text("source_url"),
    effectiveFrom: date("effective_from", { mode: "string" }),
    verifiedAt: date("verified_at", { mode: "string" }),
  },
  (table) => [
    uniqueIndex("uq_tax_configs_fy_regime").on(table.fy, table.regime),
    pgPolicy("tax_configs_select_all", {
      for: "select",
      to: "finpilot_app",
      using: sql`true`,
    }),
    pgPolicy("tax_configs_insert_admin", {
      for: "insert",
      to: "finpilot_app",
      withCheck: isAdmin,
    }),
    pgPolicy("tax_configs_update_admin", {
      for: "update",
      to: "finpilot_app",
      using: isAdmin,
      withCheck: isAdmin,
    }),
    pgPolicy("tax_configs_delete_admin", {
      for: "delete",
      to: "finpilot_app",
      using: isAdmin,
    }),
  ],
).enableRLS();
