// Fee calculation utilities - pure functions, no server actions

export interface FeeProfile {
  id: number
  name: string
  isActive: boolean
  fixedPerTransaction: string
  tier1Rate: string
  tier1Cap: string
  tier2Rate: string
  trsFvfDiscount: string
}

export interface FeeBreakdown {
  grossPrice: number
  fvfRaw: number
  fvfAfterTrs: number
  fixedFee: number
  totalFees: number
  estimatedNet: number
  netPercent: number
}

export function calculateFees(
  grossPrice: number,
  feeProfile: FeeProfile
): FeeBreakdown {
  const tier1Rate = parseFloat(feeProfile.tier1Rate)
  const tier1Cap = parseFloat(feeProfile.tier1Cap)
  const tier2Rate = parseFloat(feeProfile.tier2Rate)
  const trsDiscount = parseFloat(feeProfile.trsFvfDiscount)
  const fixedFee = parseFloat(feeProfile.fixedPerTransaction)

  // Calculate FVF with tiered rates
  let fvfRaw = 0
  if (grossPrice <= tier1Cap) {
    fvfRaw = grossPrice * tier1Rate
  } else {
    fvfRaw = tier1Cap * tier1Rate + (grossPrice - tier1Cap) * tier2Rate
  }

  // Apply TRS discount
  const fvfAfterTrs = fvfRaw * (1 - trsDiscount)

  // Total fees
  const totalFees = fvfAfterTrs + fixedFee

  // Estimated net
  const estimatedNet = grossPrice - totalFees

  // Net as percent of gross
  const netPercent = grossPrice > 0 ? (estimatedNet / grossPrice) * 100 : 0

  return {
    grossPrice,
    fvfRaw: Math.round(fvfRaw * 100) / 100,
    fvfAfterTrs: Math.round(fvfAfterTrs * 100) / 100,
    fixedFee,
    totalFees: Math.round(totalFees * 100) / 100,
    estimatedNet: Math.round(estimatedNet * 100) / 100,
    netPercent: Math.round(netPercent * 100) / 100,
  }
}

export interface Rule {
  id: number
  name: string
  priority: number
  isActive: boolean
  conditionType: string
  conditionOperator: string
  conditionValue: string
  actionType: string
  counterFormula: string | null
  counterValue: string | null
}

// A per-rule record of how each active rule was evaluated, so the UI can show
// every rule that was considered — not just the final/winning one.
export interface RuleEvaluation {
  ruleId: number
  ruleName: string
  priority: number
  conditionType: string
  conditionOperator: string
  conditionValue: string
  actionType: string
  matched: boolean
  // Human-readable description of the criterion and its outcome.
  description: string
}

export interface EvaluationResult {
  matchedRule: Rule | null
  decision: 'accept' | 'decline' | 'counter' | 'no_match'
  counterPrice?: number
  feeBreakdown: FeeBreakdown
  marginInfo?: {
    cost: number
    profit: number
    marginPercent: number
  }
  // When decision is 'no_match', explains why each active rule failed to apply.
  noMatchReasons?: string[]
  // Trace of every active rule that was evaluated, in priority order.
  evaluations: RuleEvaluation[]
}

// Human-readable labels for rule condition types and operators.
const CONDITION_TYPE_LABELS: Record<string, string> = {
  gross_percent: 'offer as % of BIN price',
  net_percent: 'net as % of Shopify sticker',
  gross_floor: 'offer price',
  net_floor: 'estimated net',
  margin_percent: 'margin %',
  min_profit: 'profit',
}

const OPERATOR_LABELS: Record<string, string> = {
  gte: '≥',
  lte: '≤',
  gt: '>',
  lt: '<',
  eq: '=',
}

function formatTestValue(conditionType: string, value: number): string {
  if (conditionType === 'gross_percent' || conditionType === 'net_percent' || conditionType === 'margin_percent') {
    return `${value.toFixed(1)}%`
  }
  return `$${value.toFixed(2)}`
}

function formatConditionValue(conditionType: string, value: number): string {
  if (conditionType === 'gross_percent' || conditionType === 'net_percent' || conditionType === 'margin_percent') {
    return `${value}%`
  }
  return `$${value.toFixed(2)}`
}

export function evaluateOffer(
  offerGross: number,
  binGross: number,
  rules: Rule[],
  feeProfile: FeeProfile,
  shopifyCost?: number | null,
  shopifyPrice?: number | null
): EvaluationResult {
  const feeBreakdown = calculateFees(offerGross, feeProfile)

  // Calculate margin info if cost is available
  let marginInfo: EvaluationResult['marginInfo'] | undefined
  if (shopifyCost && shopifyCost > 0) {
    const profit = feeBreakdown.estimatedNet - shopifyCost
    // Margin % = Profit / Offer Amount (the buyer's offer gross), not markup on cost.
    const marginPercent = offerGross > 0 ? (profit / offerGross) * 100 : 0
    marginInfo = {
      cost: shopifyCost,
      profit: Math.round(profit * 100) / 100,
      marginPercent: Math.round(marginPercent * 100) / 100,
    }
  }

  // Sort rules by priority (lower number = higher priority)
  const sortedRules = [...rules]
    .filter((r) => r.isActive)
    .sort((a, b) => a.priority - b.priority)

  // Track why each rule failed so we can explain the outcome.
  const noMatchReasons: string[] = []
  // Aggregate model: every active rule is a criterion that must be satisfied.
  const matchedRules: Rule[] = []
  const failedRules: Rule[] = []
  const counterCandidates: { rule: Rule; price: number }[] = []
  // Full trace of every active rule evaluated, in priority order.
  const evaluations: RuleEvaluation[] = []

  const recordEvaluation = (rule: Rule, matched: boolean, description: string) => {
    evaluations.push({
      ruleId: rule.id,
      ruleName: rule.name,
      priority: rule.priority,
      conditionType: rule.conditionType,
      conditionOperator: rule.conditionOperator,
      conditionValue: rule.conditionValue,
      actionType: rule.actionType,
      matched,
      description,
    })
  }

  if (sortedRules.length === 0) {
    return {
      matchedRule: null,
      decision: 'no_match',
      feeBreakdown,
      marginInfo,
      noMatchReasons: ['No active rules are configured.'],
      evaluations,
    }
  }

  for (const rule of sortedRules) {
    const conditionValue = parseFloat(rule.conditionValue)
    let testValue: number
    const typeLabel = CONDITION_TYPE_LABELS[rule.conditionType] || rule.conditionType

    // Determine what value to test based on condition type
    switch (rule.conditionType) {
      case 'gross_percent':
        testValue = binGross > 0 ? (offerGross / binGross) * 100 : 0
        break
      case 'net_percent':
        // Net as a percent of the Shopify sticker (selling) price, e.g.
        // estimatedNet / shopifyPrice. Requires Shopify price data.
        if (!shopifyPrice || shopifyPrice <= 0) {
          failedRules.push(rule)
          const msg = `"${rule.name}" could not be confirmed: needs Shopify sticker price to evaluate net %, but none is available.`
          noMatchReasons.push(msg)
          recordEvaluation(rule, false, msg)
          continue
        }
        testValue = (feeBreakdown.estimatedNet / shopifyPrice) * 100
        break
      case 'gross_floor':
        testValue = offerGross
        break
      case 'net_floor':
        testValue = feeBreakdown.estimatedNet
        break
      case 'margin_percent':
        // Cannot confirm this criterion without cost data — counts as a fail.
        if (!marginInfo) {
          failedRules.push(rule)
          const msg = `"${rule.name}" could not be confirmed: needs Shopify cost data to evaluate margin, but none is available.`
          noMatchReasons.push(msg)
          recordEvaluation(rule, false, msg)
          continue
        }
        testValue = marginInfo.marginPercent
        break
      case 'min_profit':
        // Cannot confirm this criterion without cost data — counts as a fail.
        if (!marginInfo) {
          failedRules.push(rule)
          const msg = `"${rule.name}" could not be confirmed: needs Shopify cost data to evaluate profit, but none is available.`
          noMatchReasons.push(msg)
          recordEvaluation(rule, false, msg)
          continue
        }
        testValue = marginInfo.profit
        break
      default:
        failedRules.push(rule)
        {
          const msg = `"${rule.name}" could not be confirmed: unknown condition type "${rule.conditionType}".`
          noMatchReasons.push(msg)
          recordEvaluation(rule, false, msg)
        }
        continue
    }

    // Check if condition matches
    let matches = false
    switch (rule.conditionOperator) {
      case 'gte':
        matches = testValue >= conditionValue
        break
      case 'lte':
        matches = testValue <= conditionValue
        break
      case 'gt':
        matches = testValue > conditionValue
        break
      case 'lt':
        matches = testValue < conditionValue
        break
      case 'eq':
        matches = Math.abs(testValue - conditionValue) < 0.01
        break
    }

    if (matches) {
      matchedRules.push(rule)
      const opLabel = OPERATOR_LABELS[rule.conditionOperator] || rule.conditionOperator
      recordEvaluation(
        rule,
        true,
        `"${rule.name}" matched: ${typeLabel} is ${formatTestValue(rule.conditionType, testValue)}, ` +
          `meeting the requirement ${opLabel} ${formatConditionValue(rule.conditionType, conditionValue)}.`
      )

      // If this matched rule is a counter, compute its counter price so we can
      // pick the highest one later.
      if (rule.actionType === 'counter' && rule.counterFormula && rule.counterValue) {
        const counterVal = parseFloat(rule.counterValue)
        let price: number | undefined
        switch (rule.counterFormula) {
          case 'gross_percent':
            price = Math.round(binGross * (counterVal / 100) * 100) / 100
            break
          case 'net_target': {
            // Work backwards from target net to find gross
            let targetGross = counterVal / (1 - parseFloat(feeProfile.tier1Rate) * (1 - parseFloat(feeProfile.trsFvfDiscount)))
            targetGross += parseFloat(feeProfile.fixedPerTransaction)
            price = Math.round(targetGross * 100) / 100
            break
          }
          case 'fixed':
            price = counterVal
            break
        }
        if (price !== undefined) {
          counterCandidates.push({ rule, price })
        }
      }
      continue
    }

    // Condition did not match — record a human-readable explanation.
    failedRules.push(rule)
    const opLabel = OPERATOR_LABELS[rule.conditionOperator] || rule.conditionOperator
    const failMsg =
      `"${rule.name}" did not match: ${typeLabel} is ${formatTestValue(rule.conditionType, testValue)}, ` +
      `but the rule requires ${opLabel} ${formatConditionValue(rule.conditionType, conditionValue)}.`
    noMatchReasons.push(failMsg)
    recordEvaluation(rule, false, failMsg)
  }

  // Aggregate decision: ALL active rules must be satisfied (AND semantics).
  // - Accept/counter only when every active rule matched.
  // - Among matched counter rules, the highest counter price is applied.
  // - If any rule failed (or could not be confirmed), decline.
  const allMatched = failedRules.length === 0 && matchedRules.length > 0

  if (allMatched) {
    if (counterCandidates.length > 0) {
      // Highest counter price wins.
      const best = counterCandidates.reduce((a, b) => (b.price > a.price ? b : a))
      return {
        matchedRule: best.rule,
        decision: 'counter',
        counterPrice: best.price,
        feeBreakdown,
        marginInfo,
        evaluations,
      }
    }

    return {
      matchedRule: matchedRules[0],
      decision: 'accept',
      feeBreakdown,
      marginInfo,
      evaluations,
    }
  }

  // One or more rules failed → decline.
  return {
    matchedRule: failedRules[0] ?? null,
    decision: 'decline',
    feeBreakdown,
    marginInfo,
    noMatchReasons,
    evaluations,
  }
}
