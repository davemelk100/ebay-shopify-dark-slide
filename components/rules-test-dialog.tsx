'use client'

import { useState } from 'react'
import { Button } from '@/components/ui/button'
import {
  Dialog,
  DialogContent,
  DialogHeader,
  DialogTitle,
  DialogDescription,
} from '@/components/ui/dialog'
import { Input } from '@/components/ui/input'
import { Label } from '@/components/ui/label'
import {
  Loader2,
  PlayCircle,
  CheckCircle,
  XCircle,
  MessageSquare,
  HelpCircle,
} from 'lucide-react'
import { simulateOffer } from '@/app/actions/rules'
import { SAMPLE_CARDS, type SampleCard } from '@/lib/sample-cards'

interface RulesTestDialogProps {
  open: boolean
  onOpenChange: (open: boolean) => void
}

interface SimulationResult {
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
    matched: boolean
    description: string
  }[]
}

const DECISION_CONFIG: Record<
  string,
  { icon: React.ReactNode; color: string; label: string }
> = {
  accept: {
    icon: <CheckCircle className="h-5 w-5" />,
    color: 'bg-emerald-500/10 text-emerald-600 border-emerald-500/30',
    label: 'Accept',
  },
  decline: {
    icon: <XCircle className="h-5 w-5" />,
    color: 'bg-red-500/10 text-red-600 border-red-500/30',
    label: 'Decline',
  },
  counter: {
    icon: <MessageSquare className="h-5 w-5" />,
    color: 'bg-amber-500/10 text-amber-600 border-amber-500/30',
    label: 'Counter',
  },
  no_match: {
    icon: <HelpCircle className="h-5 w-5" />,
    color: 'bg-muted text-muted-foreground border-border',
    label: 'No Matching Rule',
  },
}

export function RulesTestDialog({ open, onOpenChange }: RulesTestDialogProps) {
  const [selectedCard, setSelectedCard] = useState<SampleCard>(SAMPLE_CARDS[0])
  const [offerPrice, setOfferPrice] = useState(
    Math.round(SAMPLE_CARDS[0].ebayPrice * 0.9 * 100) / 100
  )
  const [loading, setLoading] = useState(false)
  const [result, setResult] = useState<SimulationResult | null>(null)
  const [error, setError] = useState<string | null>(null)

  const handleSelectCard = (card: SampleCard) => {
    setSelectedCard(card)
    setOfferPrice(Math.round(card.ebayPrice * 0.9 * 100) / 100)
    setResult(null)
    setError(null)
  }

  const handleTest = async () => {
    setLoading(true)
    setError(null)
    setResult(null)

    const response = await simulateOffer(
      offerPrice,
      selectedCard.ebayPrice,
      selectedCard.shopifyCost,
      selectedCard.shopifyPrice
    )

    if (response.success && response.result) {
      setResult(response.result)
    } else {
      setError(response.error || 'Failed to run the rule test')
    }

    setLoading(false)
  }

  const decisionConfig = result
    ? DECISION_CONFIG[result.decision] || DECISION_CONFIG.no_match
    : null

  const offerPctOfBin = selectedCard.ebayPrice
    ? Math.round((offerPrice / selectedCard.ebayPrice) * 100)
    : 0

  return (
    <Dialog open={open} onOpenChange={onOpenChange}>
      <DialogContent className="max-w-lg max-h-[90vh] overflow-y-auto">
        <DialogHeader>
          <DialogTitle>Test Automation Rules</DialogTitle>
          <DialogDescription>
            Run your active rules against a sample card record. These are test
            fixtures only &mdash; no live eBay or Shopify products are affected.
          </DialogDescription>
        </DialogHeader>

        <div className="space-y-4">
          {/* Sample card picker */}
          <div className="space-y-2">
            <Label>Sample Card</Label>
            <div className="grid gap-2">
              {SAMPLE_CARDS.map((card) => {
                const active = card.id === selectedCard.id
                return (
                  <button
                    key={card.id}
                    type="button"
                    onClick={() => handleSelectCard(card)}
                    className={`text-left rounded-lg border p-3 transition-colors ${
                      active
                        ? 'border-primary bg-primary/5 ring-1 ring-primary'
                        : 'border-border hover:bg-muted/50'
                    }`}
                  >
                    <p className="font-medium text-sm">{card.title}</p>
                    <div className="flex flex-wrap gap-x-4 gap-y-0.5 mt-1 text-xs text-muted-foreground">
                      <span>SKU: {card.sku}</span>
                      <span>BIN: ${card.ebayPrice.toFixed(2)}</span>
                      <span>Sticker: ${card.shopifyPrice.toFixed(2)}</span>
                      <span>
                        Cost:{' '}
                        {card.shopifyCost !== null
                          ? `$${card.shopifyCost.toFixed(2)}`
                          : 'n/a'}
                      </span>
                    </div>
                  </button>
                )
              })}
            </div>
          </div>

          {/* Offer input */}
          <div className="space-y-2">
            <Label htmlFor="rules-test-offer">Simulated Offer Price</Label>
            <div className="flex gap-2">
              <div className="relative flex-1">
                <span className="absolute left-3 top-1/2 -translate-y-1/2 text-muted-foreground">
                  $
                </span>
                <Input
                  id="rules-test-offer"
                  type="number"
                  step="0.01"
                  min="0"
                  value={offerPrice}
                  onChange={(e) => setOfferPrice(parseFloat(e.target.value) || 0)}
                  className="pl-7"
                />
              </div>
              <Button onClick={handleTest} disabled={loading}>
                {loading ? (
                  <Loader2 className="h-4 w-4 animate-spin" />
                ) : (
                  <>
                    <PlayCircle className="h-4 w-4 mr-2" />
                    Run Test
                  </>
                )}
              </Button>
            </div>
            <p className="text-xs text-muted-foreground">{offerPctOfBin}% of BIN price</p>
          </div>

          {/* Quick presets */}
          <div className="flex gap-2 flex-wrap">
            <span className="text-xs text-muted-foreground self-center">Quick:</span>
            {[95, 90, 85, 80, 75].map((pct) => (
              <Button
                key={pct}
                variant="outline"
                size="sm"
                className="h-7 text-xs"
                onClick={() =>
                  setOfferPrice(
                    Math.round(selectedCard.ebayPrice * (pct / 100) * 100) / 100
                  )
                }
              >
                {pct}%
              </Button>
            ))}
          </div>

          {/* Error */}
          {error && (
            <div className="bg-red-500/10 border border-red-500/30 rounded-lg p-3 text-sm text-red-600">
              {error}
            </div>
          )}

          {/* Result */}
          {result && (
            <div className="space-y-4 border-t pt-4">
              {/* Decision */}
              <div className={`rounded-lg p-4 border ${decisionConfig?.color}`}>
                <div className="flex items-center gap-3">
                  {decisionConfig?.icon}
                  <div>
                    <p className="font-semibold text-lg">{decisionConfig?.label}</p>
                    {result.ruleName && (
                      <p className="text-sm opacity-80">Matched rule: {result.ruleName}</p>
                    )}
                    {result.decision === 'counter' && result.counterPrice && (
                      <p className="text-sm font-medium mt-1">
                        Counter at: ${result.counterPrice.toFixed(2)}
                      </p>
                    )}
                  </div>
                </div>
              </div>

              {/* Fee breakdown */}
              <div className="bg-muted/30 rounded-lg p-3">
                <p className="text-xs font-medium text-muted-foreground mb-2">
                  Fee Breakdown
                </p>
                <div className="grid grid-cols-2 gap-x-4 gap-y-1 text-sm">
                  <span className="text-muted-foreground">Offer:</span>
                  <span className="text-right">
                    ${result.feeBreakdown.grossPrice.toFixed(2)}
                  </span>

                  <span className="text-muted-foreground">Fixed Fee:</span>
                  <span className="text-right text-red-600">
                    -${result.feeBreakdown.fixedFee.toFixed(2)}
                  </span>

                  <span className="text-muted-foreground">FVF:</span>
                  <span className="text-right text-red-600">
                    -${result.feeBreakdown.fvfRaw.toFixed(2)}
                  </span>

                  {result.feeBreakdown.fvfRaw - result.feeBreakdown.fvfAfterTrs > 0 && (
                    <>
                      <span className="text-muted-foreground">TRS Discount:</span>
                      <span className="text-right text-emerald-600">
                        +$
                        {(
                          result.feeBreakdown.fvfRaw -
                          result.feeBreakdown.fvfAfterTrs
                        ).toFixed(2)}
                      </span>
                    </>
                  )}

                  <span className="text-muted-foreground">Total Fees:</span>
                  <span className="text-right text-red-600">
                    -${result.feeBreakdown.totalFees.toFixed(2)}
                  </span>

                  <span className="font-medium pt-1 border-t">Est. Net:</span>
                  <span className="text-right font-semibold pt-1 border-t">
                    ${result.feeBreakdown.estimatedNet.toFixed(2)}
                  </span>
                </div>
              </div>

              {/* Margin info */}
              {result.marginInfo && (
                <div className="bg-muted/30 rounded-lg p-3">
                  <p className="text-xs font-medium text-muted-foreground mb-2">
                    Margin Analysis (from Shopify Cost)
                  </p>
                  <div className="grid grid-cols-2 gap-x-4 gap-y-1 text-sm">
                    <span className="text-muted-foreground">Cost:</span>
                    <span className="text-right">
                      ${result.marginInfo.cost.toFixed(2)}
                    </span>

                    <span className="text-muted-foreground">Profit:</span>
                    <span
                      className={`text-right font-medium ${
                        result.marginInfo.profit >= 0
                          ? 'text-emerald-600'
                          : 'text-red-600'
                      }`}
                    >
                      ${result.marginInfo.profit.toFixed(2)}
                    </span>

                    <span className="text-muted-foreground">Margin:</span>
                    <span
                      className={`text-right font-semibold ${
                        result.marginInfo.marginPercent >= 0
                          ? 'text-emerald-600'
                          : 'text-red-600'
                      }`}
                    >
                      {result.marginInfo.marginPercent.toFixed(1)}%
                    </span>
                  </div>
                </div>
              )}

              {result.marginInfo == null && selectedCard.shopifyCost === null && (
                <p className="text-xs text-muted-foreground text-center">
                  No cost data on this sample card &mdash; margin rules can&apos;t be evaluated.
                </p>
              )}

              {/* All rules evaluated */}
              {result.evaluations && result.evaluations.length > 0 ? (
                <div className="bg-muted/30 rounded-lg p-3">
                  <p className="text-xs font-medium text-muted-foreground mb-2">
                    Rules Processed (
                    {result.evaluations.filter((e) => e.matched).length}/
                    {result.evaluations.length} matched)
                  </p>
                  <ul className="space-y-1.5">
                    {result.evaluations.map((ev) => (
                      <li
                        key={ev.ruleId}
                        className="flex items-start gap-2 text-xs"
                      >
                        {ev.matched ? (
                          <CheckCircle className="h-4 w-4 text-emerald-600 mt-0.5 flex-shrink-0" />
                        ) : (
                          <XCircle className="h-4 w-4 text-red-500 mt-0.5 flex-shrink-0" />
                        )}
                        <span className="text-muted-foreground">{ev.description}</span>
                      </li>
                    ))}
                  </ul>
                </div>
              ) : (
                <p className="text-xs text-muted-foreground text-center">
                  No active rules to evaluate. Add and activate a rule first.
                </p>
              )}
            </div>
          )}
        </div>
      </DialogContent>
    </Dialog>
  )
}
