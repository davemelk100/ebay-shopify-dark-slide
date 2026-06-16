'use server'

import { auth } from '@/lib/auth'
import { db } from '@/lib/db'
import { rules, feeProfiles, auditLog, rulesetVersions, ruleAdmins } from '@/lib/db/schema'
import { and, desc, eq, gte, lte, sql } from 'drizzle-orm'
import { headers } from 'next/headers'
import { revalidatePath } from 'next/cache'
import type { Rule, FeeProfile, AuditLogEntry, RuleAdmin } from '@/lib/db/schema'
import type { AuditFilters } from '@/components/audit-history'
import { evaluateOffer, type EvaluationResult } from '@/lib/fee-calculator'
import { SHARED_RULES_OWNER_ID } from '@/lib/shared-rules'

async function getUserId() {
  const session = await auth.api.getSession({ headers: await headers() })
  if (!session?.user) throw new Error('Unauthorized')
  return session.user.id
}

// Returns the current session's { id, email }, requiring authentication.
async function getSessionUser() {
  const session = await auth.api.getSession({ headers: await headers() })
  if (!session?.user) throw new Error('Unauthorized')
  return { id: session.user.id, email: session.user.email }
}

// Rules and fee profiles are a single shared set across all accounts. Any
// logged-in user READS the same ruleset (owned by SHARED_RULES_OWNER_ID).
// We still require a valid session, then scope rule/fee-profile rows to the
// shared owner. Audit logs stay per-user (use getUserId for those).
async function getRulesOwnerId() {
  await getUserId() // require authentication
  return SHARED_RULES_OWNER_ID
}

// Whether the given session user may edit the shared ruleset: true for the
// primary owner (Sam) or any email Sam has designated as a backup admin.
async function isRulesEditor(sessionUser: { id: string; email: string }): Promise<boolean> {
  if (sessionUser.id === SHARED_RULES_OWNER_ID) return true
  if (!sessionUser.email) return false
  const [admin] = await db
    .select()
    .from(ruleAdmins)
    .where(eq(ruleAdmins.email, sessionUser.email.trim().toLowerCase()))
    .limit(1)
  return !!admin
}

// Only Sam or a designated backup admin may MODIFY rules or fee profiles. All
// other accounts can read the shared ruleset but cannot change it. Writes still
// scope to the canonical shared-owner rows, so there remains ONE ruleset.
async function requireRulesEditor() {
  const sessionUser = await getSessionUser()
  if (!(await isRulesEditor(sessionUser))) {
    throw new Error('Only the ruleset owner or a designated admin can modify rules.')
  }
  return SHARED_RULES_OWNER_ID
}

// Managing the backup-admin list is restricted to the primary owner (Sam).
async function requirePrimaryOwner() {
  const userId = await getUserId()
  if (userId !== SHARED_RULES_OWNER_ID) {
    throw new Error('Only the ruleset owner can manage admins.')
  }
}

// Rules actions
export async function getRules(): Promise<Rule[]> {
  const userId = await getRulesOwnerId()
  return db
    .select()
    .from(rules)
    .where(eq(rules.userId, userId))
    .orderBy(rules.priority)
}

export async function createRule(
  formData: FormData
  ): Promise<{ success: boolean; rule?: Rule; error?: string }> {
  try {
    const userId = await requireRulesEditor()

    const [result] = await db
      .insert(rules)
      .values({
        name: formData.get('name') as string,
        priority: parseInt(formData.get('priority') as string, 10),
        isActive: formData.get('isActive') === 'true',
        conditionType: formData.get('conditionType') as string,
        conditionOperator: formData.get('conditionOperator') as string,
        conditionValue: formData.get('conditionValue') as string,
        actionType: formData.get('actionType') as string,
        counterFormula: formData.get('counterFormula') as string || null,
        counterValue: formData.get('counterValue') as string || null,
        userId,
      })
      .returning()

    revalidatePath('/')
    return { success: true, rule: result }
  } catch (error) {
    return { success: false, error: error instanceof Error ? error.message : 'Unknown error' }
  }
}

export async function updateRule(
  formData: FormData
  ): Promise<{ success: boolean; rule?: Rule; error?: string }> {
  try {
    const userId = await requireRulesEditor()
    const id = parseInt(formData.get('id') as string, 10)

    const [result] = await db
      .update(rules)
      .set({
        name: formData.get('name') as string,
        priority: parseInt(formData.get('priority') as string, 10),
        isActive: formData.get('isActive') === 'true',
        conditionType: formData.get('conditionType') as string,
        conditionOperator: formData.get('conditionOperator') as string,
        conditionValue: formData.get('conditionValue') as string,
        actionType: formData.get('actionType') as string,
        counterFormula: formData.get('counterFormula') as string || null,
        counterValue: formData.get('counterValue') as string || null,
        updatedAt: new Date(),
      })
      .where(and(eq(rules.id, id), eq(rules.userId, userId)))
      .returning()

    revalidatePath('/')
    return { success: true, rule: result }
  } catch (error) {
    return { success: false, error: error instanceof Error ? error.message : 'Unknown error' }
  }
}

  export async function deleteRule(id: number): Promise<{ success: boolean; error?: string }> {
  try {
    const userId = await requireRulesEditor()
    await db.delete(rules).where(and(eq(rules.id, id), eq(rules.userId, userId)))
    revalidatePath('/')
    return { success: true }
  } catch (error) {
    return { success: false, error: error instanceof Error ? error.message : 'Unknown error' }
  }
}

  export async function reorderRules(ruleIds: number[]): Promise<{ success: boolean; error?: string }> {
  try {
    const userId = await requireRulesEditor()
    for (let i = 0; i < ruleIds.length; i++) {
      await db
        .update(rules)
        .set({ priority: i, updatedAt: new Date() })
        .where(and(eq(rules.id, ruleIds[i]), eq(rules.userId, userId)))
    }
    revalidatePath('/')
    return { success: true }
  } catch (error) {
    return { success: false, error: error instanceof Error ? error.message : 'Unknown error' }
  }
}

// Fee profiles actions
export async function getFeeProfiles(): Promise<FeeProfile[]> {
  const userId = await getRulesOwnerId()
  return db
    .select()
    .from(feeProfiles)
    .where(eq(feeProfiles.userId, userId))
    .orderBy(desc(feeProfiles.isActive), feeProfiles.name)
}

export async function createFeeProfile(
  formData: FormData
  ): Promise<{ success: boolean; profile?: FeeProfile; error?: string }> {
  try {
    const userId = await requireRulesEditor()

    const [result] = await db
      .insert(feeProfiles)
      .values({
        name: formData.get('name') as string,
        isActive: false,
        fixedPerTransaction: formData.get('fixedPerTransaction') as string,
        tier1Rate: formData.get('tier1Rate') as string,
        tier1Cap: formData.get('tier1Cap') as string,
        tier2Rate: formData.get('tier2Rate') as string,
        trsFvfDiscount: formData.get('trsFvfDiscount') as string,
        userId,
      })
      .returning()

    revalidatePath('/')
    return { success: true, profile: result }
  } catch (error) {
    return { success: false, error: error instanceof Error ? error.message : 'Unknown error' }
  }
}

export async function updateFeeProfile(
  formData: FormData
  ): Promise<{ success: boolean; profile?: FeeProfile; error?: string }> {
  try {
    const userId = await requireRulesEditor()
    const id = parseInt(formData.get('id') as string, 10)

    const [result] = await db
      .update(feeProfiles)
      .set({
        name: formData.get('name') as string,
        fixedPerTransaction: formData.get('fixedPerTransaction') as string,
        tier1Rate: formData.get('tier1Rate') as string,
        tier1Cap: formData.get('tier1Cap') as string,
        tier2Rate: formData.get('tier2Rate') as string,
        trsFvfDiscount: formData.get('trsFvfDiscount') as string,
        updatedAt: new Date(),
      })
      .where(and(eq(feeProfiles.id, id), eq(feeProfiles.userId, userId)))
      .returning()

    revalidatePath('/')
    return { success: true, profile: result }
  } catch (error) {
    return { success: false, error: error instanceof Error ? error.message : 'Unknown error' }
  }
}

  export async function deleteFeeProfile(id: number): Promise<{ success: boolean; error?: string }> {
  try {
    const userId = await requireRulesEditor()
    await db.delete(feeProfiles).where(and(eq(feeProfiles.id, id), eq(feeProfiles.userId, userId)))
    revalidatePath('/')
    return { success: true }
  } catch (error) {
    return { success: false, error: error instanceof Error ? error.message : 'Unknown error' }
  }
}

  export async function setActiveFeeProfile(id: number): Promise<{ success: boolean; error?: string }> {
  try {
    const userId = await requireRulesEditor()
    
    // Deactivate all profiles
    await db
      .update(feeProfiles)
      .set({ isActive: false })
      .where(eq(feeProfiles.userId, userId))
    
    // Activate the selected one
    await db
      .update(feeProfiles)
      .set({ isActive: true, updatedAt: new Date() })
      .where(and(eq(feeProfiles.id, id), eq(feeProfiles.userId, userId)))

    revalidatePath('/')
    return { success: true }
  } catch (error) {
    return { success: false, error: error instanceof Error ? error.message : 'Unknown error' }
  }
}

  export async function deactivateFeeProfile(id: number): Promise<{ success: boolean; error?: string }> {
  try {
    const userId = await requireRulesEditor()

    await db
      .update(feeProfiles)
      .set({ isActive: false, updatedAt: new Date() })
      .where(and(eq(feeProfiles.id, id), eq(feeProfiles.userId, userId)))

    revalidatePath('/')
    return { success: true }
  } catch (error) {
    return { success: false, error: error instanceof Error ? error.message : 'Unknown error' }
  }
}

// Audit log actions
export async function getAuditLogs(): Promise<AuditLogEntry[]> {
  const userId = await getUserId()
  return db
    .select()
    .from(auditLog)
    .where(eq(auditLog.userId, userId))
    .orderBy(desc(auditLog.createdAt))
    .limit(100)
}

export async function exportAuditLogs(filters: AuditFilters): Promise<string> {
  const userId = await getUserId()
  const conditions = [eq(auditLog.userId, userId)]

  if (filters.decision) {
    conditions.push(eq(auditLog.decision, filters.decision))
  }
  if (filters.itemId) {
    conditions.push(eq(auditLog.itemId, filters.itemId))
  }
  if (filters.isDryRun !== undefined) {
    conditions.push(eq(auditLog.isDryRun, filters.isDryRun))
  }

  const logs = await db
    .select()
    .from(auditLog)
    .where(and(...conditions))
    .orderBy(desc(auditLog.createdAt))

  // Generate CSV
  const headers = [
    'Date',
    'Best Offer ID',
    'Item ID',
    'Buyer',
    'Quantity',
    'Offer Gross',
    'BIN Gross',
    'Est. Net',
    'Decision',
    'Rule',
    'Counter Price',
    'Dry Run',
    'API Error',
  ]

  const rows = logs.map((log) => [
    log.createdAt?.toISOString() || '',
    log.bestOfferId,
    log.itemId,
    log.buyerHandle || '',
    log.quantity.toString(),
    log.offerGross,
    log.binGross || '',
    log.estimatedNet || '',
    log.decision,
    log.ruleName || '',
    log.counterPrice || '',
    log.isDryRun ? 'Yes' : 'No',
    log.apiError || '',
  ])

  return [headers.join(','), ...rows.map((row) => row.join(','))].join('\n')
}

// Publish actions
  export async function publishRuleset(): Promise<{ success: boolean; version?: number; error?: string }> {
  try {
    const userId = await requireRulesEditor()

    // Get current rules and active fee profile
    const currentRules = await db
      .select()
      .from(rules)
      .where(and(eq(rules.userId, userId), eq(rules.isActive, true)))
      .orderBy(rules.priority)

    const [activeFeeProfile] = await db
      .select()
      .from(feeProfiles)
      .where(and(eq(feeProfiles.userId, userId), eq(feeProfiles.isActive, true)))
      .limit(1)

    if (!activeFeeProfile) {
      return { success: false, error: 'No active fee profile found. Please set an active fee profile first.' }
    }

    // Get next version number
    const [lastVersion] = await db
      .select({ version: rulesetVersions.version })
      .from(rulesetVersions)
      .where(eq(rulesetVersions.userId, userId))
      .orderBy(desc(rulesetVersions.version))
      .limit(1)

    const nextVersion = (lastVersion?.version || 0) + 1

    // Create new version
    await db.insert(rulesetVersions).values({
      version: nextVersion,
      rulesSnapshot: currentRules,
      feeProfileSnapshot: activeFeeProfile,
      isPublished: true,
      publishedAt: new Date(),
      userId,
    })

    revalidatePath('/')
    return { success: true, version: nextVersion }
  } catch (error) {
    return { success: false, error: error instanceof Error ? error.message : 'Unknown error' }
  }
}

export async function toggleDryRun(enable: boolean): Promise<{ success: boolean; error?: string }> {
  // In a real app, this would be stored in a user settings table
  // For now, we'll just return success
  return { success: true }
}

// Simulate an offer to see which rule would apply
export async function simulateOffer(
  offerPrice: number,
  binPrice: number,
  shopifyCost: number | null,
  shopifyPrice?: number | null,
  ruleIds?: number[]
): Promise<{
  success: boolean
  result?: {
    decision: string
    ruleName: string | null
    counterPrice?: number
    feeBreakdown: {
      grossPrice: number
      fvfRaw: number
      fvfAfterTrs: number
      fixedFee: number
      totalFees: number
      estimatedNet: number
      netPercent: number
    }
    marginInfo?: {
      cost: number
      profit: number
      marginPercent: number
    }
    noMatchReasons?: string[]
    evaluations: {
      ruleId: number
      ruleName: string
      priority: number
      conditionType: string
      conditionOperator: string
      conditionValue: string
      actionType: string
      matched: boolean
      description: string
    }[]
    recommendOffEbay?: boolean
  }
  error?: string
}> {
  try {
    const userId = await getRulesOwnerId()
    
    // Get active rules
    const activeRules = await db
      .select()
      .from(rules)
      .where(and(eq(rules.userId, userId), eq(rules.isActive, true)))
      .orderBy(rules.priority)

    // If specific rule IDs were requested, scope the evaluation to just those
    // (still honoring priority order). This powers testing one or multiple
    // selected rules from the Test Rules dialog.
    const rulesToEvaluate =
      ruleIds && ruleIds.length > 0
        ? activeRules.filter((r) => ruleIds.includes(r.id))
        : activeRules
    
    // Get active fee profile
    const [activeFeeProfile] = await db
      .select()
      .from(feeProfiles)
      .where(and(eq(feeProfiles.userId, userId), eq(feeProfiles.isActive, true)))
      .limit(1)
    
    if (!activeFeeProfile) {
      return { success: false, error: 'No active fee profile. Please set one up first.' }
    }
    
    // Evaluate the offer
    const evaluation = evaluateOffer(
      offerPrice,
      binPrice,
      rulesToEvaluate,
      activeFeeProfile,
      shopifyCost,
      shopifyPrice
    )
    
    return {
      success: true,
      result: {
        decision: evaluation.decision,
        ruleName: evaluation.matchedRule?.name || null,
        counterPrice: evaluation.counterPrice,
        feeBreakdown: evaluation.feeBreakdown,
        marginInfo: evaluation.marginInfo,
        noMatchReasons: evaluation.noMatchReasons,
        evaluations: evaluation.evaluations,
        recommendOffEbay: evaluation.recommendOffEbay,
      },
    }
  } catch (error) {
    return { success: false, error: error instanceof Error ? error.message : 'Unknown error' }
  }
}

// Get all item IDs that have received offers
export async function getItemIdsWithOffers(): Promise<{
  success: boolean
  itemIds?: string[]
  error?: string
}> {
  try {
    const userId = await getUserId()
    
    const results = await db
      .selectDistinct({ itemId: auditLog.itemId })
      .from(auditLog)
      .where(eq(auditLog.userId, userId))
    
    return {
      success: true,
      itemIds: results.map(r => r.itemId),
    }
  } catch (error) {
    return { success: false, error: error instanceof Error ? error.message : 'Unknown error' }
  }
}

// Get audit log entries for specific items
export async function getAuditLogsForItems(itemIds: string[]): Promise<{
  success: boolean
  logs?: AuditLogEntry[]
  error?: string
}> {
  try {
    if (itemIds.length === 0) {
      return { success: true, logs: [] }
    }
    
    const userId = await getUserId()
    
    const results = await db
      .select()
      .from(auditLog)
      .where(
        and(
          eq(auditLog.userId, userId),
          sql`${auditLog.itemId} = ANY(ARRAY[${sql.join(itemIds.map(id => sql`${id}`), sql`, `)}]::text[])`
        )
      )
      .orderBy(desc(auditLog.createdAt))
    
    return {
      success: true,
      logs: results,
    }
  } catch (error) {
    return { success: false, error: error instanceof Error ? error.message : 'Unknown error' }
  }
}

// Type re-export for components
export type { AuditLogEntry as AuditLog } from '@/lib/db/schema'

// ---------------------------------------------------------------------------
// Backup / alternate rule admins
// ---------------------------------------------------------------------------

// Permissions for the current session, used by the UI to decide what to render.
export async function getRulePermissions(): Promise<{
  canEdit: boolean
  isPrimaryOwner: boolean
}> {
  try {
    const sessionUser = await getSessionUser()
    return {
      canEdit: await isRulesEditor(sessionUser),
      isPrimaryOwner: sessionUser.id === SHARED_RULES_OWNER_ID,
    }
  } catch {
    return { canEdit: false, isPrimaryOwner: false }
  }
}

// List designated backup admins (visible to the primary owner only).
export async function getRuleAdmins(): Promise<RuleAdmin[]> {
  await requirePrimaryOwner()
  return db.select().from(ruleAdmins).orderBy(desc(ruleAdmins.createdAt))
}

// Designate a backup admin by email. Only the primary owner (Sam) may do this.
export async function addRuleAdmin(
  email: string,
): Promise<{ success: boolean; admin?: RuleAdmin; error?: string }> {
  try {
    await requirePrimaryOwner()
    const normalized = email.trim().toLowerCase()
    if (!normalized || !/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(normalized)) {
      return { success: false, error: 'Please enter a valid email address.' }
    }

    const session = await auth.api.getSession({ headers: await headers() })
    const [admin] = await db
      .insert(ruleAdmins)
      .values({ email: normalized, addedBy: session?.user?.email ?? null })
      .onConflictDoNothing({ target: ruleAdmins.email })
      .returning()

    if (!admin) {
      return { success: false, error: 'That email is already an admin.' }
    }

    revalidatePath('/')
    return { success: true, admin }
  } catch (error) {
    return { success: false, error: error instanceof Error ? error.message : 'Unknown error' }
  }
}

// Remove a designated backup admin. Only the primary owner (Sam) may do this.
export async function removeRuleAdmin(id: string): Promise<{ success: boolean; error?: string }> {
  try {
    await requirePrimaryOwner()
    await db.delete(ruleAdmins).where(eq(ruleAdmins.id, id))
    revalidatePath('/')
    return { success: true }
  } catch (error) {
    return { success: false, error: error instanceof Error ? error.message : 'Unknown error' }
  }
}
