import {
  pgTable,
  text,
  timestamp,
  boolean,
  serial,
  integer,
  numeric,
  jsonb,
} from "drizzle-orm/pg-core"

// Better Auth tables
export const user = pgTable("user", {
  id: text("id").primaryKey(),
  name: text("name").notNull(),
  email: text("email").notNull().unique(),
  emailVerified: boolean("emailVerified").notNull().default(false),
  image: text("image"),
  createdAt: timestamp("createdAt", { withTimezone: true }).notNull().defaultNow(),
  updatedAt: timestamp("updatedAt", { withTimezone: true }).notNull().defaultNow(),
})

export const session = pgTable("session", {
  id: text("id").primaryKey(),
  expiresAt: timestamp("expiresAt", { withTimezone: true }).notNull(),
  token: text("token").notNull().unique(),
  createdAt: timestamp("createdAt", { withTimezone: true }).notNull().defaultNow(),
  updatedAt: timestamp("updatedAt", { withTimezone: true }).notNull().defaultNow(),
  ipAddress: text("ipAddress"),
  userAgent: text("userAgent"),
  userId: text("userId")
    .notNull()
    .references(() => user.id, { onDelete: "cascade" }),
})

export const account = pgTable("account", {
  id: text("id").primaryKey(),
  accountId: text("accountId").notNull(),
  providerId: text("providerId").notNull(),
  userId: text("userId")
    .notNull()
    .references(() => user.id, { onDelete: "cascade" }),
  accessToken: text("accessToken"),
  refreshToken: text("refreshToken"),
  idToken: text("idToken"),
  accessTokenExpiresAt: timestamp("accessTokenExpiresAt", { withTimezone: true }),
  refreshTokenExpiresAt: timestamp("refreshTokenExpiresAt", { withTimezone: true }),
  scope: text("scope"),
  password: text("password"),
  createdAt: timestamp("createdAt", { withTimezone: true }).notNull().defaultNow(),
  updatedAt: timestamp("updatedAt", { withTimezone: true }).notNull().defaultNow(),
})

export const verification = pgTable("verification", {
  id: text("id").primaryKey(),
  identifier: text("identifier").notNull(),
  value: text("value").notNull(),
  expiresAt: timestamp("expiresAt", { withTimezone: true }).notNull(),
  createdAt: timestamp("createdAt", { withTimezone: true }).defaultNow(),
  updatedAt: timestamp("updatedAt", { withTimezone: true }).defaultNow(),
})

// Application tables
export const rules = pgTable("rules", {
  id: serial("id").primaryKey(),
  name: text("name").notNull(),
  priority: integer("priority").notNull().default(0),
  isActive: boolean("is_active").notNull().default(true),
  conditionType: text("condition_type").notNull(), // 'gross_percent', 'net_percent', 'gross_floor', 'net_floor'
  conditionOperator: text("condition_operator").notNull(), // 'gte', 'lte', 'gt', 'lt', 'eq'
  conditionValue: numeric("condition_value", { precision: 10, scale: 4 }).notNull(),
  actionType: text("action_type").notNull(), // 'accept', 'decline', 'counter'
  counterFormula: text("counter_formula"), // 'gross_percent', 'net_target'
  counterValue: numeric("counter_value", { precision: 10, scale: 4 }),
  createdAt: timestamp("created_at", { withTimezone: true }).defaultNow(),
  updatedAt: timestamp("updated_at", { withTimezone: true }).defaultNow(),
  userId: text("userId").notNull(),
})

export const feeProfiles = pgTable("fee_profiles", {
  id: serial("id").primaryKey(),
  name: text("name").notNull(),
  isActive: boolean("is_active").notNull().default(false),
  fixedPerTransaction: numeric("fixed_per_transaction", { precision: 10, scale: 4 }).notNull().default("0.40"),
  tier1Rate: numeric("tier1_rate", { precision: 10, scale: 6 }).notNull().default("0.1235"),
  tier1Cap: numeric("tier1_cap", { precision: 12, scale: 2 }).notNull().default("2500.00"),
  tier2Rate: numeric("tier2_rate", { precision: 10, scale: 6 }).notNull().default("0.0235"),
  trsFvfDiscount: numeric("trs_fvf_discount", { precision: 10, scale: 4 }).notNull().default("0.10"),
  createdAt: timestamp("created_at", { withTimezone: true }).defaultNow(),
  updatedAt: timestamp("updated_at", { withTimezone: true }).defaultNow(),
  userId: text("userId").notNull(),
})

export const auditLog = pgTable("audit_log", {
  id: serial("id").primaryKey(),
  bestOfferId: text("best_offer_id").notNull(),
  itemId: text("item_id").notNull(),
  buyerHandle: text("buyer_handle"),
  quantity: integer("quantity").notNull().default(1),
  offerGross: numeric("offer_gross", { precision: 12, scale: 2 }).notNull(),
  binGross: numeric("bin_gross", { precision: 12, scale: 2 }),
  counterGross: numeric("counter_gross", { precision: 12, scale: 2 }),
  feeProfileSnapshot: jsonb("fee_profile_snapshot").notNull(),
  fvfRaw: numeric("fvf_raw", { precision: 12, scale: 4 }),
  fvfAfterTrs: numeric("fvf_after_trs", { precision: 12, scale: 4 }),
  fixedFee: numeric("fixed_fee", { precision: 12, scale: 4 }),
  feesTotal: numeric("fees_total", { precision: 12, scale: 4 }),
  estimatedNet: numeric("estimated_net", { precision: 12, scale: 4 }),
  ruleId: integer("rule_id"),
  ruleName: text("rule_name"),
  configVersion: integer("config_version").notNull(),
  decision: text("decision").notNull(),
  counterPrice: numeric("counter_price", { precision: 12, scale: 2 }),
  // Free-text messages exchanged on the offer: the buyer's message attached to
  // their offer, and the seller's reply sent with a counter.
  buyerMessage: text("buyer_message"),
  sellerMessage: text("seller_message"),
  // eBay's web-layer offer-conversation id (threadId). Not exposed by the
  // Trading API today, so this is captured opportunistically when present and
  // left null otherwise. Useful as a stable per-negotiation key / deep link.
  threadId: text("thread_id"),
  apiResponse: jsonb("api_response"),
  apiError: text("api_error"),
  correlationId: text("correlation_id"),
  isDryRun: boolean("is_dry_run").notNull().default(false),
  createdAt: timestamp("created_at", { withTimezone: true }).defaultNow(),
  userId: text("userId").notNull(),
})

// Persisted eBay sales. eBay's API only returns the trailing 30 days, so we
// upsert every sale we observe here (keyed by the unique eBay transaction id)
// to build up a complete history over time, even though the UI shows only the
// 10 most recent.
export const sales = pgTable("sales", {
  id: serial("id").primaryKey(),
  transactionId: text("transaction_id").notNull().unique(),
  itemId: text("item_id").notNull(),
  title: text("title").notNull(),
  sku: text("sku"),
  salePrice: numeric("sale_price", { precision: 12, scale: 2 }).notNull(),
  quantity: integer("quantity").notNull().default(1),
  buyerUserId: text("buyer_user_id"),
  saleTime: timestamp("sale_time", { withTimezone: true }),
  orderStatus: text("order_status"),
  pictureUrl: text("picture_url"),
  createdAt: timestamp("created_at", { withTimezone: true }).defaultNow(),
  userId: text("userId").notNull(),
})

export const rulesetVersions = pgTable("ruleset_versions", {
  id: serial("id").primaryKey(),
  version: integer("version").notNull(),
  rulesSnapshot: jsonb("rules_snapshot").notNull(),
  feeProfileSnapshot: jsonb("fee_profile_snapshot").notNull(),
  isPublished: boolean("is_published").notNull().default(false),
  publishedAt: timestamp("published_at", { withTimezone: true }),
  createdAt: timestamp("created_at", { withTimezone: true }).defaultNow(),
  userId: text("userId").notNull(),
})

// Invite/allowlist: only emails present here may create an account
export const allowedEmail = pgTable("allowed_email", {
  id: text("id").primaryKey().default("gen_random_uuid()"),
  email: text("email").notNull().unique(),
  invitedBy: text("invitedBy"),
  usedAt: timestamp("usedAt", { withTimezone: true }),
  createdAt: timestamp("createdAt", { withTimezone: true }).notNull().defaultNow(),
})

// Backup/alternate rule admins. Emails listed here may edit the single shared
// ruleset in addition to Sam (the primary owner). Only Sam can manage this list.
export const ruleAdmins = pgTable("rule_admins", {
  id: text("id").primaryKey().default("gen_random_uuid()"),
  email: text("email").notNull().unique(),
  addedBy: text("addedBy"),
  createdAt: timestamp("createdAt", { withTimezone: true }).notNull().defaultNow(),
})

// Type exports
export type User = typeof user.$inferSelect
export type RuleAdmin = typeof ruleAdmins.$inferSelect
export type AllowedEmail = typeof allowedEmail.$inferSelect
export type Rule = typeof rules.$inferSelect
export type NewRule = typeof rules.$inferInsert
export type FeeProfile = typeof feeProfiles.$inferSelect
export type NewFeeProfile = typeof feeProfiles.$inferInsert
export type AuditLogEntry = typeof auditLog.$inferSelect
export type NewAuditLogEntry = typeof auditLog.$inferInsert
export type Sale = typeof sales.$inferSelect
export type NewSale = typeof sales.$inferInsert
export type RulesetVersion = typeof rulesetVersions.$inferSelect
