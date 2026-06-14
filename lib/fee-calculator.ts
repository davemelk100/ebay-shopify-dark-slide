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
  // Set on a counter/decline recommendation when the buyer's offer fails the
  // rules on eBay (because of marketplace fees) but WOULD satisfy every active
  // rule if the deal were done directly off eBay with no fees. Surfaced as a
  // suggestion to take the deal off-platform.
  recommendOffEbay?: boolean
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

// Computes the metric a rule tests, as a function of the gross offer/counter
// amount `g`. Returns null when the metric can't be evaluated for lack of data
// (e.g. net %/margin without Shopify price/cost) or an unknown condition type.
// Every metric here is non-decreasing in `g`, which the counter solver relies on.
function computeRuleTestValue(
  conditionType: string,
  g: number,
  binGross: number,
  feeProfile: FeeProfile,
  shopifyCost?: number | null,
  shopifyPrice?: number | null
): number | null {
  const net = calculateFees(g, feeProfile).estimatedNet
  switch (conditionType) {
    case 'gross_percent':
      return binGross > 0 ? (g / binGross) * 100 : 0
    case 'net_percent':
      if (!shopifyPrice || shopifyPrice <= 0) return null
      return (net / shopifyPrice) * 100
    case 'gross_floor':
      return g
    case 'net_floor':
      return net
    case 'margin_percent':
      if (!shopifyCost || shopifyCost <= 0) return null
      return g > 0 ? ((net - shopifyCost) / g) * 100 : 0
    case 'min_profit':
      if (!shopifyCost || shopifyCost <= 0) return null
      return net - shopifyCost
    default:
      return null
  }
}

function ruleSatisfiedAt(
  rule: Rule,
  g: number,
  binGross: number,
  feeProfile: FeeProfile,
  shopifyCost?: number | null,
  shopifyPrice?: number | null
): boolean | null {
  const tv = computeRuleTestValue(rule.conditionType, g, binGross, feeProfile, shopifyCost, shopifyPrice)
  if (tv === null) return null
  const cv = parseFloat(rule.conditionValue)
  switch (rule.conditionOperator) {
    case 'gte':
      return tv >= cv
    case 'lte':
      return tv <= cv
    case 'gt':
      return tv > cv
    case 'lt':
      return tv < cv
    case 'eq':
      return Math.abs(tv - cv) < 0.01
    default:
      return false
  }
}

// Finds the smallest cent value in [loCents, hiCents] where `predicate` is true,
// assuming the predicate is monotonic false→true over the range.
function smallestSatisfyingCents(
  predicate: (cents: number) => boolean,
  loCents: number,
  hiCents: number
): number | null {
  let lo = loCents
  let hi = hiCents
  let ans: number | null = null
  while (lo <= hi) {
    const mid = Math.floor((lo + hi) / 2)
    if (predicate(mid)) {
      ans = mid
      hi = mid - 1
    } else {
      lo = mid + 1
    }
  }
  return ans
}

// Finds the largest cent value in [loCents, hiCents] where `predicate` is true,
// assuming the predicate is monotonic true→false over the range.
function largestSatisfyingCents(
  predicate: (cents: number) => boolean,
  loCents: number,
  hiCents: number
): number | null {
  let lo = loCents
  let hi = hiCents
  let ans: number | null = null
  while (lo <= hi) {
    const mid = Math.floor((lo + hi) / 2)
    if (predicate(mid)) {
      ans = mid
      lo = mid + 1
    } else {
      hi = mid - 1
    }
  }
  return ans
}

// When an offer fails the rules, find the minimum counter amount (in dollars)
// that would satisfy ALL active rules. The counter must be at least the buyer's
// offer and no more than the Buy-It-Now price. Returns null when no amount in
// that range can satisfy every rule (in which case the decision stays Decline).
//
// All rule metrics are non-decreasing in the gross amount, so each rule maps to
// either a lower bound (gte/gt), an upper bound (lte/lt), or a point (eq). The
// feasible region is the intersection of those bounds; the minimum counter is
// the bottom of that region.
export function findMinimumViableCounter(
  activeRules: Rule[],
  binGross: number,
  offerGross: number,
  feeProfile: FeeProfile,
  shopifyCost?: number | null,
  shopifyPrice?: number | null
): number | null {
  if (activeRules.length === 0) return null

  const binCents = Math.round(binGross * 100)
  if (binCents <= 0) return null

  // If any rule can't be confirmed at any price (missing data / unknown type),
  // no counter can ever satisfy it.
  for (const rule of activeRules) {
    if (
      computeRuleTestValue(rule.conditionType, binGross, binGross, feeProfile, shopifyCost, shopifyPrice) === null
    ) {
      return null
    }
  }

  // Counter floor is the buyer's offer; ceiling is the BIN price.
  let gMinCents = Math.max(0, Math.round(offerGross * 100))
  let gMaxCents = binCents

  for (const rule of activeRules) {
    const pred = (cents: number) =>
      ruleSatisfiedAt(rule, cents / 100, binGross, feeProfile, shopifyCost, shopifyPrice) === true

    switch (rule.conditionOperator) {
      case 'gte':
      case 'gt': {
        // Lower bound: smallest amount that satisfies it.
        const s = smallestSatisfyingCents(pred, 0, binCents)
        if (s === null) return null // unsatisfiable even at BIN
        gMinCents = Math.max(gMinCents, s)
        break
      }
      case 'lte':
      case 'lt': {
        // Upper bound: largest amount that still satisfies it.
        const l = largestSatisfyingCents(pred, 0, binCents)
        if (l === null) return null // unsatisfiable even at $0
        gMaxCents = Math.min(gMaxCents, l)
        break
      }
      case 'eq': {
        const s = smallestSatisfyingCents(pred, 0, binCents)
        if (s === null) return null
        gMinCents = Math.max(gMinCents, s)
        gMaxCents = Math.min(gMaxCents, s)
        break
      }
      default:
        return null
    }
  }

  if (gMinCents > gMaxCents) return null

  const candidate = gMinCents / 100
  // Final safety check that the chosen amount satisfies every rule.
  const ok = activeRules.every(
    (rule) => ruleSatisfiedAt(rule, candidate, binGross, feeProfile, shopifyCost, shopifyPrice) === true
  )
  return ok ? candidate : null
}

// Builds a zero-fee version of a fee profile, representing a direct off-eBay
// deal where the seller pays no marketplace fees (so estimated net == gross).
function zeroFeeProfile(base: FeeProfile): FeeProfile {
  return {
    ...base,
    fixedPerTransaction: '0',
    tier1Rate: '0',
    tier2Rate: '0',
    trsFvfDiscount: '0',
  }
}

// Returns true only when every active rule can be confirmed (no missing data)
// AND is satisfied at gross amount `g` under the given fee profile.
function allRulesSatisfiedAt(
  activeRules: Rule[],
  g: number,
  binGross: number,
  feeProfile: FeeProfile,
  shopifyCost?: number | null,
  shopifyPrice?: number | null
): boolean {
  if (activeRules.length === 0) return false
  return activeRules.every(
    (rule) => ruleSatisfiedAt(rule, g, binGross, feeProfile, shopifyCost, shopifyPrice) === true
  )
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

  // The buyer's offer failed the rules on eBay (because of fees). Check whether
  // that same offer would satisfy every active rule if the deal were done
  // directly off eBay with no marketplace fees — if so, recommend taking it
  // off-platform alongside the counter/decline recommendation.
  const recommendOffEbay = allRulesSatisfiedAt(
    sortedRules,
    offerGross,
    binGross,
    zeroFeeProfile(feeProfile),
    shopifyCost,
    shopifyPrice
  )

  // One or more rules failed. Before declining, see if there's a minimum
  // counter amount (≥ the buyer's offer, ≤ BIN) that would satisfy every active
  // rule. If so, recommend Counter at that amount; otherwise Decline.
  const minCounter = findMinimumViableCounter(
    sortedRules,
    binGross,
    offerGross,
    feeProfile,
    shopifyCost,
    shopifyPrice
  )

  if (minCounter !== null) {
    return {
      matchedRule: null,
      decision: 'counter',
      counterPrice: minCounter,
      feeBreakdown,
      marginInfo,
      noMatchReasons,
      evaluations,
      recommendOffEbay,
    }
  }

  return {
    matchedRule: failedRules[0] ?? null,
    decision: 'decline',
    feeBreakdown,
    marginInfo,
    noMatchReasons,
    evaluations,
    recommendOffEbay,
  }
}
