"use server"

import { auth } from "@/lib/auth"
import { db } from "@/lib/db"
import { rules, feeProfiles, auditLog, rulesetVersions } from "@/lib/db/schema"
import { and, desc, eq, gte, lte, sql } from "drizzle-orm"
import { headers } from "next/headers"
import { revalidatePath } from "next/cache"
import type { NewRule, NewFeeProfile, Rule, FeeProfile } from "@/lib/db/schema"

async function getUserId() {
  const session = await auth.api.getSession({ headers: await headers() })
  if (!session?.user) throw new Error("Unauthorized")
  return session.user.id
}

// Rules actions
export async function getRules() {
  const userId = await getUserId()
  return db
    .select()
    .from(rules)
    .where(eq(rules.userId, userId))
    .orderBy(rules.priority)
}

export async function createRule(data: Omit<NewRule, "userId">) {
  const userId = await getUserId()
  const result = await db
    .insert(rules)
    .values({ ...data, userId })
    .returning()
  revalidatePath("/")
  return result[0]
}

export async function updateRule(id: number, data: Partial<Omit<NewRule, "userId">>) {
  const userId = await getUserId()
  const result = await db
    .update(rules)
    .set({ ...data, updatedAt: new Date() })
    .where(and(eq(rules.id, id), eq(rules.userId, userId)))
    .returning()
  revalidatePath("/")
  return result[0]
}

export async function deleteRule(id: number) {
  const userId = await getUserId()
  await db.delete(rules).where(and(eq(rules.id, id), eq(rules.userId, userId)))
  revalidatePath("/")
}

export async function reorderRules(ruleIds: number[]) {
  const userId = await getUserId()
  for (let i = 0; i < ruleIds.length; i++) {
    await db
      .update(rules)
      .set({ priority: i, updatedAt: new Date() })
      .where(and(eq(rules.id, ruleIds[i]), eq(rules.userId, userId)))
  }
  revalidatePath("/")
}

// Fee profiles actions
export async function getFeeProfiles() {
  const userId = await getUserId()
  return db
    .select()
    .from(feeProfiles)
    .where(eq(feeProfiles.userId, userId))
    .orderBy(desc(feeProfiles.isActive), feeProfiles.name)
}

export async function getActiveFeeProfile() {
  const userId = await getUserId()
  const result = await db
    .select()
    .from(feeProfiles)
    .where(and(eq(feeProfiles.userId, userId), eq(feeProfiles.isActive, true)))
    .limit(1)
  return result[0] || null
}

export async function createFeeProfile(data: Omit<NewFeeProfile, "userId">) {
  const userId = await getUserId()
  // If this is active, deactivate others
  if (data.isActive) {
    await db
      .update(feeProfiles)
      .set({ isActive: false })
      .where(eq(feeProfiles.userId, userId))
  }
  const result = await db
    .insert(feeProfiles)
    .values({ ...data, userId })
    .returning()
  revalidatePath("/")
  return result[0]
}

export async function updateFeeProfile(id: number, data: Partial<Omit<NewFeeProfile, "userId">>) {
  const userId = await getUserId()
  // If setting this to active, deactivate others
  if (data.isActive) {
    await db
      .update(feeProfiles)
      .set({ isActive: false })
      .where(eq(feeProfiles.userId, userId))
  }
  const result = await db
    .update(feeProfiles)
    .set({ ...data, updatedAt: new Date() })
    .where(and(eq(feeProfiles.id, id), eq(feeProfiles.userId, userId)))
    .returning()
  revalidatePath("/")
  return result[0]
}

export async function deleteFeeProfile(id: number) {
  const userId = await getUserId()
  await db.delete(feeProfiles).where(and(eq(feeProfiles.id, id), eq(feeProfiles.userId, userId)))
  revalidatePath("/")
}

// Audit log actions
export async function getAuditLog(filters?: {
  startDate?: Date
  endDate?: Date
  decision?: string
  itemId?: string
  limit?: number
  offset?: number
}) {
  const userId = await getUserId()
  const conditions = [eq(auditLog.userId, userId)]

  if (filters?.startDate) {
    conditions.push(gte(auditLog.createdAt, filters.startDate))
  }
  if (filters?.endDate) {
    conditions.push(lte(auditLog.createdAt, filters.endDate))
  }
  if (filters?.decision) {
    conditions.push(eq(auditLog.decision, filters.decision))
  }
  if (filters?.itemId) {
    conditions.push(eq(auditLog.itemId, filters.itemId))
  }

  const result = await db
    .select()
    .from(auditLog)
    .where(and(...conditions))
    .orderBy(desc(auditLog.createdAt))
    .limit(filters?.limit || 100)
    .offset(filters?.offset || 0)

  return result
}

export async function getAuditStats() {
  const userId = await getUserId()
  const result = await db
    .select({
      decision: auditLog.decision,
      count: sql<number>`count(*)::int`,
    })
    .from(auditLog)
    .where(eq(auditLog.userId, userId))
    .groupBy(auditLog.decision)

  return result
}

// Ruleset version actions
export async function publishRuleset() {
  const userId = await getUserId()
  
  // Get current rules and active fee profile
  const currentRules = await db
    .select()
    .from(rules)
    .where(and(eq(rules.userId, userId), eq(rules.isActive, true)))
    .orderBy(rules.priority)
  
  const activeFeeProfile = await getActiveFeeProfile()
  
  if (!activeFeeProfile) {
    throw new Error("No active fee profile found")
  }
  
  // Get next version number
  const lastVersion = await db
    .select({ version: rulesetVersions.version })
    .from(rulesetVersions)
    .where(eq(rulesetVersions.userId, userId))
    .orderBy(desc(rulesetVersions.version))
    .limit(1)
  
  const nextVersion = (lastVersion[0]?.version || 0) + 1
  
  // Create new version
  const result = await db
    .insert(rulesetVersions)
    .values({
      version: nextVersion,
      rulesSnapshot: currentRules,
      feeProfileSnapshot: activeFeeProfile,
      isPublished: true,
      publishedAt: new Date(),
      userId,
    })
    .returning()
  
  revalidatePath("/")
  return result[0]
}

export async function getPublishedRuleset() {
  const userId = await getUserId()
  const result = await db
    .select()
    .from(rulesetVersions)
    .where(and(eq(rulesetVersions.userId, userId), eq(rulesetVersions.isPublished, true)))
    .orderBy(desc(rulesetVersions.version))
    .limit(1)
  
  return result[0] || null
}

// Fee calculation helpers
export function calculateFees(price: number, feeProfile: FeeProfile) {
  const priceNum = Number(price)
  const tier1Cap = Number(feeProfile.tier1Cap)
  const tier1Rate = Number(feeProfile.tier1Rate)
  const tier2Rate = Number(feeProfile.tier2Rate)
  const trsDiscount = Number(feeProfile.trsFvfDiscount)
  const fixedFee = Number(feeProfile.fixedPerTransaction)

  // Calculate tiered FVF
  let fvfRaw = 0
  if (priceNum <= tier1Cap) {
    fvfRaw = priceNum * tier1Rate
  } else {
    fvfRaw = tier1Cap * tier1Rate + (priceNum - tier1Cap) * tier2Rate
  }

  // Apply TRS discount
  const fvfAfterTrs = fvfRaw * (1 - trsDiscount)
  const feesTotal = fvfAfterTrs + fixedFee
  const estimatedNet = priceNum - feesTotal

  return {
    fvfRaw: Number(fvfRaw.toFixed(4)),
    fvfAfterTrs: Number(fvfAfterTrs.toFixed(4)),
    fixedFee,
    feesTotal: Number(feesTotal.toFixed(4)),
    estimatedNet: Number(estimatedNet.toFixed(4)),
  }
}

export function evaluateRules(
  offerGross: number,
  binGross: number,
  orderedRules: Rule[],
  feeProfile: FeeProfile
): { matchedRule: Rule | null; decision: string; counterPrice?: number } {
  const offerFees = calculateFees(offerGross, feeProfile)
  const binFees = calculateFees(binGross, feeProfile)

  for (const rule of orderedRules) {
    if (!rule.isActive) continue

    let conditionMet = false
    const conditionValue = Number(rule.conditionValue)

    switch (rule.conditionType) {
      case "gross_percent": {
        const percent = (offerGross / binGross) * 100
        conditionMet = evaluateCondition(percent, rule.conditionOperator, conditionValue)
        break
      }
      case "net_percent": {
        const netPercent = (offerFees.estimatedNet / binFees.estimatedNet) * 100
        conditionMet = evaluateCondition(netPercent, rule.conditionOperator, conditionValue)
        break
      }
      case "gross_floor": {
        conditionMet = evaluateCondition(offerGross, rule.conditionOperator, conditionValue)
        break
      }
      case "net_floor": {
        conditionMet = evaluateCondition(offerFees.estimatedNet, rule.conditionOperator, conditionValue)
        break
      }
    }

    if (conditionMet) {
      let counterPrice: number | undefined

      if (rule.actionType === "counter" && rule.counterFormula && rule.counterValue) {
        const counterVal = Number(rule.counterValue)
        switch (rule.counterFormula) {
          case "gross_percent":
            counterPrice = binGross * (counterVal / 100)
            break
          case "net_target":
            // Work backwards from target net to gross
            counterPrice = calculateGrossFromNet(counterVal, feeProfile)
            break
        }
      }

      return {
        matchedRule: rule,
        decision: rule.actionType,
        counterPrice: counterPrice ? Number(counterPrice.toFixed(2)) : undefined,
      }
    }
  }

  return { matchedRule: null, decision: "no_match" }
}

function evaluateCondition(value: number, operator: string, threshold: number): boolean {
  switch (operator) {
    case "gte":
      return value >= threshold
    case "lte":
      return value <= threshold
    case "gt":
      return value > threshold
    case "lt":
      return value < threshold
    case "eq":
      return value === threshold
    default:
      return false
  }
}

function calculateGrossFromNet(targetNet: number, feeProfile: FeeProfile): number {
  // Binary search to find gross that produces target net
  let low = targetNet
  let high = targetNet * 2
  const tolerance = 0.01

  while (high - low > tolerance) {
    const mid = (low + high) / 2
    const fees = calculateFees(mid, feeProfile)
    if (fees.estimatedNet < targetNet) {
      low = mid
    } else {
      high = mid
    }
  }

  return (low + high) / 2
}
