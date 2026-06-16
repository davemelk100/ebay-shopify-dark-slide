/**
 * Shared ruleset owner.
 *
 * Every account uses ONE shared set of rules and fee profiles instead of
 * per-user rules. That single source of truth lives under this user's id
 * (sam@legacycardz.net). All rule + fee-profile reads and writes, the published
 * ruleset version, and the automated webhook evaluation are scoped to this id,
 * so editing rules from any account updates the shared ruleset for everyone.
 *
 * Note: audit logs / offer history remain scoped to each individual user — only
 * the rules and fee profiles are shared.
 */
export const SHARED_RULES_OWNER_ID = 'svlfNF7yf1oj3cS3ZQFdsVchFJKqNEmf'
