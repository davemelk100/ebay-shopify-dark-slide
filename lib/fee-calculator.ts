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
}

// Human-readable labels for rule condition types and operators.
const CONDITION_TYPE_LABELS: Record<string, string> = {
  gross_percent: 'offer as % of BIN price',
  net_percent: 'net as % of BIN net',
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
  shopifyCost?: number | null
): EvaluationResult {
  const feeBreakdown = calculateFees(offerGross, feeProfile)
  const binFeeBreakdown = calculateFees(binGross, feeProfile)

  // Calculate margin info if cost is available
  let marginInfo: EvaluationResult['marginInfo'] | undefined
  if (shopifyCost && shopifyCost > 0) {
    const profit = feeBreakdown.estimatedNet - shopifyCost
    const marginPercent = (profit / shopifyCost) * 100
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

  // Track why each rule failed so we can explain a no_match outcome.
  const noMatchReasons: string[] = []

  if (sortedRules.length === 0) {
    noMatchReasons.push('No active rules are configured.')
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
        testValue =
          binFeeBreakdown.estimatedNet > 0
            ? (feeBreakdown.estimatedNet / binFeeBreakdown.estimatedNet) * 100
            : 0
        break
      case 'gross_floor':
        testValue = offerGross
        break
      case 'net_floor':
        testValue = feeBreakdown.estimatedNet
        break
      case 'margin_percent':
        // Skip this rule if no cost data available
        if (!marginInfo) {
          noMatchReasons.push(
            `"${rule.name}" skipped: needs Shopify cost data to evaluate margin, but none is available.`
          )
          continue
        }
        testValue = marginInfo.marginPercent
        break
      case 'min_profit':
        // Skip this rule if no cost data available
        if (!marginInfo) {
          noMatchReasons.push(
            `"${rule.name}" skipped: needs Shopify cost data to evaluate profit, but none is available.`
          )
          continue
        }
        testValue = marginInfo.profit
        break
      default:
        noMatchReasons.push(`"${rule.name}" skipped: unknown condition type "${rule.conditionType}".`)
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
      const result: EvaluationResult = {
        matchedRule: rule,
        decision: rule.actionType as 'accept' | 'decline' | 'counter',
        feeBreakdown,
        marginInfo,
      }

      // Calculate counter price if action is counter
      if (rule.actionType === 'counter' && rule.counterFormula && rule.counterValue) {
        const counterVal = parseFloat(rule.counterValue)
        switch (rule.counterFormula) {
          case 'gross_percent':
            result.counterPrice = Math.round(binGross * (counterVal / 100) * 100) / 100
            break
          case 'net_target':
            // Work backwards from target net to find gross
            // net = gross - fees, fees = gross * effectiveRate + fixed
            // Approximate by iterating
            let targetGross = counterVal / (1 - parseFloat(feeProfile.tier1Rate) * (1 - parseFloat(feeProfile.trsFvfDiscount)))
            targetGross += parseFloat(feeProfile.fixedPerTransaction)
            result.counterPrice = Math.round(targetGross * 100) / 100
            break
          case 'fixed':
            result.counterPrice = counterVal
            break
        }
      }

      return result
    }

    // Condition did not match — record a human-readable explanation.
    const opLabel = OPERATOR_LABELS[rule.conditionOperator] || rule.conditionOperator
    noMatchReasons.push(
      `"${rule.name}" did not match: ${typeLabel} is ${formatTestValue(rule.conditionType, testValue)}, ` +
        `but the rule requires ${opLabel} ${formatConditionValue(rule.conditionType, conditionValue)}.`
    )
  }

  return {
    matchedRule: null,
    decision: 'no_match',
    feeBreakdown,
    marginInfo,
    noMatchReasons,
  }
}
