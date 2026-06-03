'use client'

import { useState, useEffect, useCallback, useMemo } from 'react'
import { findShopifyProductBySku, type ShopifyProduct } from '@/app/actions/shopify'
import { getEbayInventory } from '@/app/actions/ebay'
import { Badge } from '@/components/ui/badge'
import { Loader2, Package, Clock, RefreshCw } from 'lucide-react'
import { Button } from '@/components/ui/button'
import { formatDistanceToNow } from 'date-fns'
import {
  Table,
  TableBody,
  TableCell,
  TableHead,
  TableHeader,
  TableRow,
} from '@/components/ui/table'

interface MatchedProduct {
  ebaySku: string
  ebayPrice: number
  ebayTitle: string
  shopifyProduct: ShopifyProduct
}

interface SkuMatchesProps {
  onMatchCountChange?: (count: number) => void
}

export function SkuMatches({ onMatchCountChange }: SkuMatchesProps) {
  const [loading, setLoading] = useState(true)
  const [matchedProducts, setMatchedProducts] = useState<MatchedProduct[]>([])
  const [error, setError] = useState<string | null>(null)
  const [lastUpdated, setLastUpdated] = useState<Date | null>(null)

  const fetchMatches = useCallback(async () => {
    setLoading(true)
    setError(null)
    
    try {
      // Get eBay inventory to extract SKUs
      const ebayResult = await getEbayInventory(1, 100)
      
      if (!ebayResult.success) {
        setError(ebayResult.error || 'Failed to fetch eBay inventory')
        setLoading(false)
        return
      }
      
      if (!ebayResult.items || ebayResult.items.length === 0) {
        setError('No eBay listings found')
        setLoading(false)
        return
      }
      
      // Get unique SKUs from eBay listings with their prices
      const skuMap = new Map<string, { price: number; title: string }>()
      for (const item of ebayResult.items) {
        if (item.sku && !skuMap.has(item.sku)) {
          skuMap.set(item.sku, { price: item.currentPrice, title: item.title })
        }
      }
      
      const skus = [...skuMap.keys()].slice(0, 50) // Limit to 50 SKUs
      
      if (skus.length === 0) {
        setError('No SKUs found in eBay listings')
        setLoading(false)
        return
      }
      
      // Find matching Shopify products for each SKU - PARALLEL batch processing
      const batchSize = 10
      const matches: MatchedProduct[] = []
      
      for (let i = 0; i < skus.length; i += batchSize) {
        const batch = skus.slice(i, i + batchSize)
        const results = await Promise.all(
          batch.map(sku => findShopifyProductBySku(sku))
        )
        
        results.forEach((result, index) => {
          if (result.success && result.product) {
            const sku = batch[index]
            const ebayData = skuMap.get(sku)!
            matches.push({
              ebaySku: sku,
              ebayPrice: ebayData.price,
              ebayTitle: ebayData.title,
              shopifyProduct: result.product,
            })
          }
        })
      }
      
      // Sort by Shopify product creation date (most recent first)
      matches.sort((a, b) => 
        new Date(b.shopifyProduct.createdAt).getTime() - new Date(a.shopifyProduct.createdAt).getTime()
      )
      
      setMatchedProducts(matches)
      setLastUpdated(new Date())
      onMatchCountChange?.(matches.length)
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

  if (loading && matchedProducts.length === 0) {
    return (
      <div className="flex items-center gap-2 text-sm text-muted-foreground py-8 justify-center">
        <Loader2 className="h-4 w-4 animate-spin" />
        Scanning eBay SKUs for Shopify matches...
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

  if (matchedProducts.length === 0) {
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
            <span>Updated {formatDistanceToNow(lastUpdated, { addSuffix: true })}</span>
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
            {matchedProducts.map((match) => {
              const variant = match.shopifyProduct.variants.find(v => v.sku === match.ebaySku)
              const shopifyPrice = variant?.price ?? 0
              const cost = variant?.cost ?? null
              
              return (
                <TableRow key={match.ebaySku}>
                  <TableCell>
                    {match.shopifyProduct.imageUrl ? (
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
                      <p className="text-sm font-medium truncate" title={match.shopifyProduct.title}>
                        {match.shopifyProduct.title}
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
                      {formatDistanceToNow(new Date(match.shopifyProduct.createdAt), { addSuffix: true })}
                    </span>
                  </TableCell>
                  <TableCell className="text-right font-medium">
                    ${match.ebayPrice.toFixed(2)}
                  </TableCell>
                  <TableCell className="text-right font-medium">
                    ${shopifyPrice.toFixed(2)}
                  </TableCell>
                  <TableCell className="text-right">
                    {cost !== null ? (
                      <span className="font-medium">${cost.toFixed(2)}</span>
                    ) : (
                      <span className="text-muted-foreground">-</span>
                    )}
                  </TableCell>
                </TableRow>
              )
            })}
          </TableBody>
        </Table>
      </div>
    </div>
  )
}
