'use client'

import { useState } from 'react'
import { getEbayApiUsage, type EbayApiUsageResponse } from '@/app/actions/ebay'
import { Card, CardContent, CardHeader, CardTitle } from '@/components/ui/card'
import { Button } from '@/components/ui/button'
import { Progress } from '@/components/ui/progress'
import { RefreshCw, AlertCircle } from 'lucide-react'

export function EbayApiUsage() {
  const [usage, setUsage] = useState<EbayApiUsageResponse | null>(null)
  const [loading, setLoading] = useState(false)

  const loadUsage = async () => {
    setLoading(true)
    try {
      const result = await getEbayApiUsage()
      setUsage(result)
    } catch (err) {
      setUsage({
        success: false,
        dailyLimit: 0,
        dailyUsage: 0,
        dailyRemaining: 0,
        resetTime: null,
        calls: [],
        error: err instanceof Error ? err.message : 'Failed to load usage',
      })
    } finally {
      setLoading(false)
    }
  }

  const percentUsed =
    usage && usage.dailyLimit > 0
      ? Math.min(100, Math.round((usage.dailyUsage / usage.dailyLimit) * 100))
      : 0

  return (
    <Card>
      <CardHeader className="flex flex-col gap-3 sm:flex-row sm:items-center sm:justify-between">
        <CardTitle className="text-lg">eBay API Usage</CardTitle>
        <Button variant="outline" size="sm" onClick={loadUsage} disabled={loading}>
          <RefreshCw className={`mr-2 h-4 w-4 ${loading ? 'animate-spin' : ''}`} />
          {usage ? 'Refresh' : 'Check Usage'}
        </Button>
      </CardHeader>
      <CardContent>
        {!usage && !loading && (
          <p className="text-sm text-muted-foreground">
            Check your live daily eBay API call limit and how much you&apos;ve used today.
          </p>
        )}

        {usage && !usage.success && (
          <div className="flex items-start gap-2 rounded-lg border border-destructive/30 bg-destructive/5 p-3 text-sm text-destructive">
            <AlertCircle className="h-4 w-4 mt-0.5 flex-shrink-0" />
            <span>{usage.error || 'Could not load API usage.'}</span>
          </div>
        )}

        {usage && usage.success && (
          <div className="flex flex-col gap-4">
            <div>
              <div className="flex items-baseline justify-between mb-1">
                <span className="text-sm text-muted-foreground">Daily calls used</span>
                <span className="text-sm font-medium">
                  {usage.dailyUsage.toLocaleString()} / {usage.dailyLimit.toLocaleString()}
                </span>
              </div>
              <Progress value={percentUsed} />
              <div className="flex items-center justify-between mt-1">
                <span className="text-xs text-muted-foreground">{percentUsed}% used</span>
                <span className="text-xs text-muted-foreground">
                  {usage.dailyRemaining.toLocaleString()} remaining
                </span>
              </div>
            </div>

            {usage.calls.length > 0 && (
              <dl className="grid grid-cols-1 sm:grid-cols-3 gap-3">
                {usage.calls.map((call) => {
                  const pct =
                    call.dailyLimit > 0
                      ? Math.min(100, Math.round((call.dailyUsage / call.dailyLimit) * 100))
                      : 0
                  return (
                    <div key={call.callName} className="rounded-lg border p-3">
                      <dt className="text-xs font-medium break-all">{call.callName}</dt>
                      <dd className="mt-1 text-sm">
                        {call.dailyUsage.toLocaleString()} / {call.dailyLimit.toLocaleString()}
                      </dd>
                      <Progress value={pct} className="mt-2 h-1.5" />
                    </div>
                  )
                })}
              </dl>
            )}

            <p className="text-sm text-muted-foreground">
              Limits reset daily at midnight Pacific Time
              {usage.resetTime ? ` (period: ${usage.resetTime})` : ''}.
            </p>
          </div>
        )}
      </CardContent>
    </Card>
  )
}
