'use client'

import { useState, useEffect } from 'react'
import { Card, CardContent, CardHeader, CardTitle } from '@/components/ui/card'
import { Input } from '@/components/ui/input'
import { Label } from '@/components/ui/label'
import { Badge } from '@/components/ui/badge'
import { calculateFees, type FeeBreakdown } from '@/lib/fee-calculator'
import type { FeeProfile } from '@/lib/db/schema'

interface FeeCalculatorProps {
  profile: FeeProfile | null
}

export function FeeCalculator({ profile }: FeeCalculatorProps) {
  const [grossPrice, setGrossPrice] = useState('')
  const [breakdown, setBreakdown] = useState<FeeBreakdown | null>(null)

  useEffect(() => {
    if (profile && grossPrice) {
      const price = parseFloat(grossPrice)
      if (!isNaN(price) && price > 0) {
        const result = calculateFees(price, {
          id: profile.id,
          name: profile.name,
          isActive: profile.isActive,
          fixedPerTransaction: profile.fixedPerTransaction,
          tier1Rate: profile.tier1Rate,
          tier1Cap: profile.tier1Cap,
          tier2Rate: profile.tier2Rate,
          trsFvfDiscount: profile.trsFvfDiscount,
        })
        setBreakdown(result)
      } else {
        setBreakdown(null)
      }
    } else {
      setBreakdown(null)
    }
  }, [grossPrice, profile])

  if (!profile) {
    return (
      <Card>
        <CardHeader>
          <CardTitle className="text-lg">Fee Calculator</CardTitle>
        </CardHeader>
        <CardContent>
          <p className="text-muted-foreground text-sm">
            Set an active fee profile to use the calculator.
          </p>
        </CardContent>
      </Card>
    )
  }

  return (
    <Card>
      <CardHeader>
        <CardTitle className="text-lg">Fee Calculator</CardTitle>
      </CardHeader>
      <CardContent className="space-y-4">
        <div className="space-y-2">
          <Label>Sale Price (Gross)</Label>
          <div className="relative">
            <span className="absolute left-3 top-1/2 -translate-y-1/2 text-muted-foreground">
              $
            </span>
            <Input
              type="number"
              step="0.01"
              className="pl-6"
              placeholder="0.00"
              value={grossPrice}
              onChange={(e) => setGrossPrice(e.target.value)}
            />
          </div>
        </div>

        {breakdown && (
          <div className="space-y-3 pt-4 border-t">
            <div className="flex justify-between text-sm">
              <span className="text-muted-foreground">FVF (before TRS)</span>
              <span>-${breakdown.fvfRaw.toFixed(2)}</span>
            </div>
            <div className="flex justify-between text-sm">
              <span className="text-muted-foreground">FVF (after TRS discount)</span>
              <span>-${breakdown.fvfAfterTrs.toFixed(2)}</span>
            </div>
            <div className="flex justify-between text-sm">
              <span className="text-muted-foreground">Fixed Fee</span>
              <span>-${breakdown.fixedFee.toFixed(2)}</span>
            </div>
            <div className="flex justify-between text-sm font-medium border-t pt-3">
              <span className="text-muted-foreground">Total Fees</span>
              <span className="text-red-600">-${breakdown.totalFees.toFixed(2)}</span>
            </div>
            <div className="flex justify-between items-center pt-2">
              <span className="font-medium">Estimated Net</span>
              <div className="text-right">
                <span className="text-xl font-bold text-emerald-600">
                  ${breakdown.estimatedNet.toFixed(2)}
                </span>
                <Badge variant="secondary" className="ml-2">
                  {breakdown.netPercent.toFixed(1)}%
                </Badge>
              </div>
            </div>
          </div>
        )}

        <p className="text-xs text-muted-foreground">
          Using profile: {profile.name}
        </p>
      </CardContent>
    </Card>
  )
}
