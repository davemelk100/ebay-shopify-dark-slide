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

  for (const rule of sortedRules) {
    const conditionValue = parseFloat(rule.conditionValue)
    let testValue: number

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
        if (!marginInfo) continue
        testValue = marginInfo.marginPercent
        break
      case 'min_profit':
        // Skip this rule if no cost data available
        if (!marginInfo) continue
        testValue = marginInfo.profit
        break
      default:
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
  }

  return {
    matchedRule: null,
    decision: 'no_match',
    feeBreakdown,
    marginInfo,
  }
}
