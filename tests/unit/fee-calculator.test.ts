import { describe, it, expect } from 'vitest'
import {
  calculateFees,
  evaluateOffer,
  type FeeProfile,
  type Rule,
} from '@/lib/fee-calculator'

// A representative eBay fee profile: 13.25% up to $2.5k, 2.35% above,
// $0.40 fixed per order, with a 10% TRS discount on the FVF.
const feeProfile: FeeProfile = {
  id: 1,
  name: 'Standard',
  isActive: true,
  fixedPerTransaction: '0.40',
  tier1Rate: '0.1325',
  tier1Cap: '2500',
  tier2Rate: '0.0235',
  trsFvfDiscount: '0.10',
}

const makeRule = (overrides: Partial<Rule>): Rule => ({
  id: 1,
  name: 'Rule',
  priority: 1,
  isActive: true,
  conditionType: 'gross_floor',
  conditionOperator: 'gte',
  conditionValue: '0',
  actionType: 'accept',
  counterFormula: null,
  counterValue: null,
  ...overrides,
})

describe('calculateFees', () => {
  it('computes tier-1 FVF, TRS discount, fixed fee, and net for a sub-cap price', () => {
    const result = calculateFees(100, feeProfile)
    // fvfRaw = 100 * 0.1325 = 13.25
    expect(result.fvfRaw).toBe(13.25)
    // afterTrs = 13.25 * 0.9 = 11.925 -> 11.93 (rounded)
    expect(result.fvfAfterTrs).toBe(11.93)
    expect(result.fixedFee).toBe(0.4)
    // totalFees = 11.925 + 0.40 = 12.325 -> 12.33
    expect(result.totalFees).toBe(12.33)
    // net = 100 - 12.325 = 87.675 -> 87.68
    expect(result.estimatedNet).toBe(87.68)
    expect(result.netPercent).toBeCloseTo(87.68, 1)
  })

  it('applies tiered rates for prices above the tier-1 cap', () => {
    const result = calculateFees(3000, feeProfile)
    // tier1: 2500 * 0.1325 = 331.25; tier2: 500 * 0.0235 = 11.75; raw = 343
    expect(result.fvfRaw).toBe(343)
  })

  it('handles a zero gross price without dividing by zero', () => {
    const result = calculateFees(0, feeProfile)
    expect(result.estimatedNet).toBe(-0.4)
    expect(result.netPercent).toBe(0)
  })
})

describe('evaluateOffer', () => {
  it('returns no_match when no active rule applies', () => {
    const result = evaluateOffer(50, 100, [], feeProfile)
    expect(result.decision).toBe('no_match')
    expect(result.matchedRule).toBeNull()
  })

  it('accepts when the offer gross meets a gross_floor rule', () => {
    const rule = makeRule({ conditionType: 'gross_floor', conditionOperator: 'gte', conditionValue: '80', actionType: 'accept' })
    const result = evaluateOffer(90, 100, [rule], feeProfile)
    expect(result.decision).toBe('accept')
    expect(result.matchedRule?.id).toBe(1)
  })

  it('counters at the minimum viable amount when a criterion fails (offer below a gross_percent threshold)', () => {
    // Requires offer >= 70% of BIN; 60/100 = 60% fails. The minimum counter
    // that satisfies the rule is 70% of BIN = $70.
    const rule = makeRule({ conditionType: 'gross_percent', conditionOperator: 'gte', conditionValue: '70', actionType: 'accept' })
    const result = evaluateOffer(60, 100, [rule], feeProfile)
    expect(result.decision).toBe('counter')
    expect(result.counterPrice).toBe(70)
  })

  it('accepts only when ALL active rules match', () => {
    const a = makeRule({ id: 1, conditionType: 'gross_floor', conditionOperator: 'gte', conditionValue: '50', actionType: 'accept' })
    const b = makeRule({ id: 2, conditionType: 'gross_percent', conditionOperator: 'gte', conditionValue: '80', actionType: 'accept' })
    // 90 >= 50 and 90% >= 80 -> both match -> accept
    const result = evaluateOffer(90, 100, [a, b], feeProfile)
    expect(result.decision).toBe('accept')
  })

  it('counters at the minimum viable amount when only some rules match (1 of 2)', () => {
    const a = makeRule({ id: 1, conditionType: 'gross_floor', conditionOperator: 'gte', conditionValue: '50', actionType: 'accept' })
    const b = makeRule({ id: 2, conditionType: 'gross_percent', conditionOperator: 'gte', conditionValue: '95', actionType: 'accept' })
    // 90 >= 50 passes, but 90% >= 95 fails. The minimum counter satisfying both
    // is max($50, 95% of $100) = $95.
    const result = evaluateOffer(90, 100, [a, b], feeProfile)
    expect(result.decision).toBe('counter')
    expect(result.counterPrice).toBe(95)
  })

  it('declines when no counter amount within [offer, BIN] can satisfy all rules', () => {
    // Requires offer >= 120% of BIN, which is impossible since the counter is
    // capped at the BIN price -> decline.
    const rule = makeRule({ conditionType: 'gross_percent', conditionOperator: 'gte', conditionValue: '120', actionType: 'accept' })
    const result = evaluateOffer(60, 100, [rule], feeProfile)
    expect(result.decision).toBe('decline')
  })

  it('declines when rules cannot be confirmed for lack of data (margin without cost)', () => {
    const marginRule = makeRule({ conditionType: 'margin_percent', conditionOperator: 'gte', conditionValue: '20', actionType: 'accept' })
    const result = evaluateOffer(60, 100, [marginRule], feeProfile)
    expect(result.decision).toBe('decline')
  })

  it('counters at the highest counter price when all rules match', () => {
    const a = makeRule({
      id: 1, conditionType: 'gross_floor', conditionOperator: 'gte', conditionValue: '0',
      actionType: 'counter', counterFormula: 'gross_percent', counterValue: '80',
    })
    const b = makeRule({
      id: 2, conditionType: 'gross_floor', conditionOperator: 'gte', conditionValue: '0',
      actionType: 'counter', counterFormula: 'gross_percent', counterValue: '90',
    })
    // both match; highest counter (90% of 100 = 90) wins
    const result = evaluateOffer(60, 100, [a, b], feeProfile)
    expect(result.decision).toBe('counter')
    expect(result.counterPrice).toBe(90)
    expect(result.matchedRule?.id).toBe(2)
  })

  it('skips inactive rules', () => {
    const inactive = makeRule({ isActive: false, actionType: 'accept' })
    const result = evaluateOffer(90, 100, [inactive], feeProfile)
    expect(result.decision).toBe('no_match')
  })

  it('computes a counter price as a percent of BIN gross', () => {
    const rule = makeRule({
      conditionType: 'gross_floor',
      conditionOperator: 'gte',
      conditionValue: '0',
      actionType: 'counter',
      counterFormula: 'gross_percent',
      counterValue: '85',
    })
    const result = evaluateOffer(60, 100, [rule], feeProfile)
    expect(result.decision).toBe('counter')
    expect(result.counterPrice).toBe(85) // 100 * 0.85
  })

  it('declines margin rules when no Shopify cost is available (criterion cannot be confirmed)', () => {
    const marginRule = makeRule({ conditionType: 'margin_percent', conditionOperator: 'gte', conditionValue: '20', actionType: 'accept' })
    const result = evaluateOffer(90, 100, [marginRule], feeProfile)
    expect(result.decision).toBe('decline')
  })

  it('evaluates margin rules and reports margin info when cost is provided', () => {
    const marginRule = makeRule({ conditionType: 'min_profit', conditionOperator: 'gte', conditionValue: '10', actionType: 'accept' })
    const result = evaluateOffer(90, 100, [marginRule], feeProfile, 50)
    expect(result.marginInfo).toBeDefined()
    expect(result.marginInfo?.cost).toBe(50)
    // net(90) ~= 90 - (90*0.1325*0.9 + 0.4) = 90 - 11.13 = 78.87; profit ~= 28.87 >= 10
    expect(result.decision).toBe('accept')
    expect(result.marginInfo?.profit).toBeGreaterThan(10)
  })
})
