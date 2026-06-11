'use client'

import { useState } from 'react'
import { Button } from '@/components/ui/button'
import {
  Dialog,
  DialogContent,
  DialogHeader,
  DialogTitle,
} from '@/components/ui/dialog'
import { Input } from '@/components/ui/input'
import { Label } from '@/components/ui/label'
import { Badge } from '@/components/ui/badge'
import { Loader2, PlayCircle, CheckCircle, XCircle, MessageSquare, HelpCircle } from 'lucide-react'
import { simulateOffer } from '@/app/actions/rules'

interface TestOfferDialogProps {
  open: boolean
  onOpenChange: (open: boolean) => void
  item: {
    sku: string
    title: string
    ebayPrice: number
    shopifyPrice: number
    shopifyCost: number | null
  }
}

const DECISION_CONFIG: Record<string, { icon: React.ReactNode; color: string; label: string }> = {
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
    color: 'bg-gray-500/10 text-gray-600 border-gray-500/30',
    label: 'No Matching Rule',
  },
}

export function TestOfferDialog({ open, onOpenChange, item }: TestOfferDialogProps) {
  const [offerPrice, setOfferPrice] = useState(Math.round(item.ebayPrice * 0.9 * 100) / 100)
  const [loading, setLoading] = useState(false)
  const [result, setResult] = useState<{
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
    evaluations?: {
      ruleId: number
      ruleName: string
      priority: number
      matched: boolean
      description: string
    }[]
  } | null>(null)
  const [error, setError] = useState<string | null>(null)

  const handleTest = async () => {
    setLoading(true)
    setError(null)
    setResult(null)
    
    const response = await simulateOffer(offerPrice, item.ebayPrice, item.shopifyCost)
    
    if (response.success && response.result) {
      setResult(response.result)
    } else {
      setError(response.error || 'Failed to simulate offer')
    }
    
    setLoading(false)
  }

  const decisionConfig = result ? DECISION_CONFIG[result.decision] || DECISION_CONFIG.no_match : null

  return (
    <Dialog open={open} onOpenChange={onOpenChange}>
      <DialogContent className="max-w-lg">
        <DialogHeader>
          <DialogTitle>Test Rules on Offer</DialogTitle>
        </DialogHeader>

        <div className="space-y-4">
          {/* Item Info */}
          <div className="bg-muted/50 rounded-lg p-3">
            <p className="font-medium text-sm truncate" title={item.title}>{item.title}</p>
            <div className="flex gap-4 mt-1 text-xs text-muted-foreground">
              <span>SKU: {item.sku}</span>
              <span>BIN: ${item.ebayPrice.toFixed(2)}</span>
              {item.shopifyCost !== null && <span>Cost: ${item.shopifyCost.toFixed(2)}</span>}
            </div>
          </div>

          {/* Offer Input */}
          <div className="space-y-2">
            <Label>Simulated Offer Price</Label>
            <div className="flex gap-2">
              <div className="relative flex-1">
                <span className="absolute left-3 top-1/2 -translate-y-1/2 text-muted-foreground">$</span>
                <Input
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
                    Test
                  </>
                )}
              </Button>
            </div>
            <p className="text-xs text-muted-foreground">
              {Math.round((offerPrice / item.ebayPrice) * 100)}% of BIN price
            </p>
          </div>

          {/* Quick Presets */}
          <div className="flex gap-2 flex-wrap">
            <span className="text-xs text-muted-foreground self-center">Quick:</span>
            {[95, 90, 85, 80, 75].map((pct) => (
              <Button
                key={pct}
                variant="outline"
                size="sm"
                className="h-7 text-xs"
                onClick={() => setOfferPrice(Math.round(item.ebayPrice * (pct / 100) * 100) / 100)}
              >
                {pct}%
              </Button>
            ))}
          </div>

          {/* Error */}
          {error && (
            <div className="bg-red-50 border border-red-200 rounded-lg p-3 text-sm text-red-700">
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
                      <p className="text-sm opacity-80">Rule: {result.ruleName}</p>
                    )}
                    {result.decision === 'counter' && result.counterPrice && (
                      <p className="text-sm font-medium mt-1">
                        Counter at: ${result.counterPrice.toFixed(2)}
                      </p>
                    )}
                  </div>
                </div>
              </div>

              {/* Fee Breakdown */}
              <div className="bg-muted/30 rounded-lg p-3">
                <p className="text-xs font-medium text-muted-foreground mb-2">Fee Breakdown</p>
                <div className="grid grid-cols-2 gap-x-4 gap-y-1 text-sm">
                  <span className="text-muted-foreground">Offer:</span>
                  <span className="text-right">${result.feeBreakdown.grossPrice.toFixed(2)}</span>
                  
                  <span className="text-muted-foreground">Fixed Fee:</span>
                  <span className="text-right text-red-600">-${result.feeBreakdown.fixedFee.toFixed(2)}</span>
                  
                  <span className="text-muted-foreground">FVF:</span>
                  <span className="text-right text-red-600">-${result.feeBreakdown.fvfRaw.toFixed(2)}</span>
                  
                  {result.feeBreakdown.fvfRaw - result.feeBreakdown.fvfAfterTrs > 0 && (
                    <>
                      <span className="text-muted-foreground">TRS Discount:</span>
                      <span className="text-right text-green-600">+${(result.feeBreakdown.fvfRaw - result.feeBreakdown.fvfAfterTrs).toFixed(2)}</span>
                    </>
                  )}
                  
                  <span className="text-muted-foreground">Total Fees:</span>
                  <span className="text-right text-red-600">-${result.feeBreakdown.totalFees.toFixed(2)}</span>
                  
                  <span className="font-medium pt-1 border-t">Est. Net:</span>
                  <span className="text-right font-semibold pt-1 border-t">${result.feeBreakdown.estimatedNet.toFixed(2)}</span>
                </div>
              </div>

              {/* Margin Info */}
              {result.marginInfo && (
                <div className="bg-blue-50/50 border border-blue-200 rounded-lg p-3">
                  <p className="text-xs font-medium text-blue-700 mb-2">Margin Analysis (from Shopify Cost)</p>
                  <div className="grid grid-cols-2 gap-x-4 gap-y-1 text-sm">
                    <span className="text-blue-600/80">Cost:</span>
                    <span className="text-right">${result.marginInfo.cost.toFixed(2)}</span>
                    
                    <span className="text-blue-600/80">Profit:</span>
                    <span className={`text-right font-medium ${result.marginInfo.profit >= 0 ? 'text-green-600' : 'text-red-600'}`}>
                      ${result.marginInfo.profit.toFixed(2)}
                    </span>
                    
                    <span className="text-blue-600/80">Margin:</span>
                    <span className={`text-right font-semibold ${result.marginInfo.marginPercent >= 0 ? 'text-green-600' : 'text-red-600'}`}>
                      {result.marginInfo.marginPercent.toFixed(1)}%
                    </span>
                  </div>
                </div>
              )}

              {!result.marginInfo && item.shopifyCost === null && (
                <p className="text-xs text-muted-foreground text-center">
                  No Shopify cost data available for margin analysis
                </p>
              )}

              {/* All rules evaluated */}
              {result.evaluations && result.evaluations.length > 0 && (
                <div className="bg-muted/30 rounded-lg p-3">
                  <p className="text-xs font-medium text-muted-foreground mb-2">
                    All Rules Evaluated ({result.evaluations.filter(e => e.matched).length}/{result.evaluations.length} matched)
                  </p>
                  <ul className="space-y-1.5">
                    {result.evaluations.map((ev) => (
                      <li key={ev.ruleId} className="flex items-start gap-2 text-xs">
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
              )}
            </div>
          )}
        </div>
      </DialogContent>
    </Dialog>
  )
}
