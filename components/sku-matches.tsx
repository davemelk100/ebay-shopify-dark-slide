'use client'

import { useState, useEffect, useCallback, useMemo } from 'react'
import { scanAllSkus, type SkuScanResult } from '@/app/actions/shopify'
import { Badge } from '@/components/ui/badge'
import { Loader2, Package, Clock, RefreshCw } from 'lucide-react'
import { Button } from '@/components/ui/button'
import { format } from 'date-fns'
import {
  Table,
  TableBody,
  TableCell,
  TableHead,
  TableHeader,
  TableRow,
} from '@/components/ui/table'

interface SkuMatchesProps {
  onMatchCountChange?: (count: number) => void
}

export function SkuMatches({ onMatchCountChange }: SkuMatchesProps) {
  const [loading, setLoading] = useState(true)
  const [matches, setMatches] = useState<SkuScanResult[]>([])
  const [error, setError] = useState<string | null>(null)
  const [lastUpdated, setLastUpdated] = useState<Date | null>(null)

  const fetchMatches = useCallback(async () => {
    setLoading(true)
    setError(null)
    
    try {
      const result = await scanAllSkus()
      
      if (!result.success) {
        setError(result.error || 'Failed to scan SKUs')
        setLoading(false)
        return
      }
      
      // Filter to only matched items and sort by creation date
      const matchedItems = result.matches
        .filter(m => m.shopifyProduct)
        .sort((a, b) => 
          new Date(b.shopifyProduct!.createdAt).getTime() - new Date(a.shopifyProduct!.createdAt).getTime()
        )
      
      setMatches(matchedItems)
      setLastUpdated(new Date())
      onMatchCountChange?.(matchedItems.length)
    } catch (err) {
      setError(err instanceof Error ? err.message : 'An error occurred')
    } finally {
      setLoading(false)
    }
  }, [onMatchCountChange])

  useEffect(() => {
    fetchMatches()
    
    // Refresh every 10 minutes (reduced frequency for performance)
    const interval = setInterval(fetchMatches, 10 * 60 * 1000)
    return () => clearInterval(interval)
  }, [fetchMatches])

  if (loading && matches.length === 0) {
    return (
      <div className="flex items-center gap-2 text-sm text-muted-foreground py-8 justify-center">
        <Loader2 className="h-4 w-4 animate-spin" />
        Scanning for SKU matches...
      </div>
    )
  }

  if (error) {
    return (
      <div className="py-8 text-center">
        <p className="text-sm text-destructive mb-4">{error}</p>
        <Button variant="outline" size="sm" onClick={fetchMatches}>
          <RefreshCw className="h-4 w-4 mr-2" />
          Retry
        </Button>
      </div>
    )
  }

  if (matches.length === 0) {
    return (
      <div className="py-8 text-center text-sm text-muted-foreground">
        No matching Shopify products found for eBay SKUs
      </div>
    )
  }

  return (
    <div>
      <div className="flex items-center justify-between mb-4">
        <div className="flex items-center gap-2 text-sm text-muted-foreground">
          {lastUpdated && (
            <span>Updated {format(lastUpdated, 'MMM d, yyyy h:mm a')}</span>
          )}
          {loading && <Loader2 className="h-3 w-3 animate-spin" />}
        </div>
        <Button variant="outline" size="sm" onClick={fetchMatches} disabled={loading}>
          <RefreshCw className={`h-4 w-4 mr-2 ${loading ? 'animate-spin' : ''}`} />
          Refresh
        </Button>
      </div>
      
      <div className="border rounded-lg overflow-hidden">
        <Table>
          <TableHeader>
            <TableRow>
              <TableHead className="w-[60px]">Image</TableHead>
              <TableHead>Title</TableHead>
              <TableHead>SKU</TableHead>
              <TableHead>Created</TableHead>
              <TableHead className="text-right">eBay Price</TableHead>
              <TableHead className="text-right">Shopify Price</TableHead>
              <TableHead className="text-right">Cost</TableHead>
            </TableRow>
          </TableHeader>
          <TableBody>
            {matches.map((match) => (
              <TableRow key={match.ebaySku}>
                <TableCell>
                  {match.shopifyProduct?.imageUrl ? (
                    <img
                      src={match.shopifyProduct.imageUrl}
                      alt={match.shopifyProduct.title}
                      className="w-10 h-10 object-cover rounded"
                    />
                  ) : (
                    <div className="w-10 h-10 bg-muted rounded flex items-center justify-center">
                      <Package className="h-4 w-4 text-muted-foreground" />
                    </div>
                  )}
                </TableCell>
                <TableCell>
                  <div className="max-w-[300px]">
                    <p className="text-sm font-medium truncate" title={match.shopifyProduct?.title}>
                      {match.shopifyProduct?.title}
                    </p>
                    <p className="text-xs text-muted-foreground truncate" title={match.ebayTitle}>
                      eBay: {match.ebayTitle}
                    </p>
                  </div>
                </TableCell>
                <TableCell>
                  <code className="text-xs bg-muted px-1.5 py-0.5 rounded">
                    {match.ebaySku}
                  </code>
                </TableCell>
                <TableCell>
                  <span className="text-xs text-muted-foreground flex items-center gap-1">
                    <Clock className="h-3 w-3" />
                    {match.shopifyProduct?.createdAt ? format(new Date(match.shopifyProduct.createdAt), 'MMM d, yyyy') : '-'}
                  </span>
                </TableCell>
                <TableCell className="text-right font-medium">
                  ${match.ebayPrice.toFixed(2)}
                </TableCell>
                <TableCell className="text-right font-medium">
                  ${(match.shopifyProduct?.price ?? 0).toFixed(2)}
                </TableCell>
                <TableCell className="text-right">
                  {match.shopifyProduct?.cost !== null && match.shopifyProduct?.cost !== undefined ? (
                    <span className="font-medium">${match.shopifyProduct.cost.toFixed(2)}</span>
                  ) : (
                    <span className="text-muted-foreground">-</span>
                  )}
                </TableCell>
              </TableRow>
            ))}
          </TableBody>
        </Table>
      </div>
    </div>
  )
}
