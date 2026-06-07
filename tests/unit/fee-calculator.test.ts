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

  it('declines when the offer is below a gross_percent threshold', () => {
    const rule = makeRule({ conditionType: 'gross_percent', conditionOperator: 'lt', conditionValue: '70', actionType: 'decline' })
    // 60/100 = 60% < 70 -> decline
    const result = evaluateOffer(60, 100, [rule], feeProfile)
    expect(result.decision).toBe('decline')
  })

  it('respects rule priority (lower number wins)', () => {
    const high = makeRule({ id: 1, priority: 1, conditionValue: '0', conditionOperator: 'gte', actionType: 'accept' })
    const low = makeRule({ id: 2, priority: 5, conditionValue: '0', conditionOperator: 'gte', actionType: 'decline' })
    const result = evaluateOffer(90, 100, [low, high], feeProfile)
    expect(result.matchedRule?.id).toBe(1)
    expect(result.decision).toBe('accept')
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

  it('skips margin rules when no Shopify cost is available', () => {
    const marginRule = makeRule({ conditionType: 'margin_percent', conditionOperator: 'gte', conditionValue: '20', actionType: 'accept' })
    const result = evaluateOffer(90, 100, [marginRule], feeProfile)
    expect(result.decision).toBe('no_match')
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
