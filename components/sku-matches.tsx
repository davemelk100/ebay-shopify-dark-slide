'use client'

import { useState, useEffect, useCallback } from 'react'
import { getShopifyProducts, type ShopifyProduct } from '@/app/actions/shopify'
import { getEbayInventory } from '@/app/actions/ebay'
import { Badge } from '@/components/ui/badge'
import { Card, CardContent } from '@/components/ui/card'
import { Loader2, Package, Clock, RefreshCw, Star } from 'lucide-react'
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
  const [progress, setProgress] = useState<string>('')

  const fetchMatches = useCallback(async () => {
    setLoading(true)
    setError(null)
    setMatchedProducts([]) // Reset matches
    setProgress('Fetching Shopify products...')
    
    try {
      // Step 1: Fetch ALL Shopify products and build SKU map (cursor-based pagination)
      const shopifySkuMap = new Map<string, ShopifyProduct>()
      let cursor: string | undefined
      let hasMoreShopify = true
      let shopifyPageCount = 0
      
      while (hasMoreShopify) {
        shopifyPageCount++
        setProgress(`Fetching Shopify products (page ${shopifyPageCount})...`)
        const result = await getShopifyProducts(100, cursor)
        
        if (!result.success || !result.products || result.products.length === 0) {
          hasMoreShopify = false
          break
        }
        
        for (const product of result.products) {
          for (const variant of product.variants) {
            if (variant.sku && !shopifySkuMap.has(variant.sku)) {
              shopifySkuMap.set(variant.sku, product)
            }
          }
        }
        
        hasMoreShopify = result.pageInfo?.hasNextPage ?? false
        cursor = result.pageInfo?.endCursor
        if (shopifyPageCount > 200) break // Safety limit
      }
      
      setProgress(`Found ${shopifySkuMap.size} Shopify SKUs. Fetching eBay inventory...`)
      
      // Step 2: Fetch eBay inventory and match incrementally
      const matchesFound: MatchedProduct[] = []
      const seenEbaySkus = new Set<string>()
      
      // Helper to check for matches and update UI
      const processEbayItems = (items: Array<{ sku?: string; currentPrice: number; title: string }>) => {
        let newMatchesFound = false
        for (const item of items) {
          if (item.sku && !seenEbaySkus.has(item.sku)) {
            seenEbaySkus.add(item.sku)
            const shopifyProduct = shopifySkuMap.get(item.sku)
            if (shopifyProduct) {
              matchesFound.push({
                ebaySku: item.sku,
                ebayPrice: item.currentPrice,
                ebayTitle: item.title,
                shopifyProduct,
              })
              newMatchesFound = true
            }
          }
        }
        
        if (newMatchesFound) {
          // Sort and update state immediately when new matches found
          const sorted = [...matchesFound].sort((a, b) => 
            new Date(b.shopifyProduct.createdAt).getTime() - new Date(a.shopifyProduct.createdAt).getTime()
          )
          setMatchedProducts(sorted)
          onMatchCountChange?.(sorted.length)
        }
      }
      
      // First page
      const firstPage = await getEbayInventory(1, 100)
      if (!firstPage.success) {
        throw new Error(firstPage.error || 'Failed to fetch eBay inventory')
      }
      
      processEbayItems(firstPage.items || [])
      
      // Calculate total pages and fetch remaining in parallel batches
      const totalItems = firstPage.totalItems || firstPage.items?.length || 0
      const totalPages = Math.ceil(totalItems / 100)
      
      if (totalPages > 1) {
        const batchSize = 10
        for (let startPage = 2; startPage <= totalPages; startPage += batchSize) {
          const endPage = Math.min(startPage + batchSize - 1, totalPages)
          setProgress(`Fetching eBay inventory (pages ${startPage}-${endPage} of ${totalPages})... ${matchesFound.length} matches found`)
          
          const pagePromises = []
          for (let p = startPage; p <= endPage; p++) {
            pagePromises.push(getEbayInventory(p, 100))
          }
          
          const results = await Promise.all(pagePromises)
          for (const result of results) {
            if (result.success && result.items) {
              processEbayItems(result.items)
            }
          }
        }
      }
      
      setLastUpdated(new Date())
      setProgress('')
    } catch (err) {
      setError(err instanceof Error ? err.message : 'An error occurred')
      setProgress('')
    } finally {
      setLoading(false)
    }
  }, [onMatchCountChange])

  useEffect(() => {
    fetchMatches()
    
    // Refresh every 10 minutes
    const interval = setInterval(fetchMatches, 10 * 60 * 1000)
    return () => clearInterval(interval)
  }, [fetchMatches])

  if (loading && matchedProducts.length === 0) {
    return (
      <div className="flex flex-col items-center gap-2 text-sm text-muted-foreground py-8">
        <div className="flex items-center gap-2">
          <Loader2 className="h-4 w-4 animate-spin" />
          Scanning for SKU matches...
        </div>
        {progress && <div className="text-xs">{progress}</div>}
      </div>
    )
  }

  if (error && matchedProducts.length === 0) {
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

  if (!loading && matchedProducts.length === 0) {
    return (
      <div className="py-8 text-center text-sm text-muted-foreground">
        No matching Shopify products found for eBay SKUs
      </div>
    )
  }

  // Get the most recently created match (already sorted by createdAt desc)
  const mostRecentMatch = matchedProducts[0]
  const mostRecentVariant = mostRecentMatch.shopifyProduct.variants.find(v => v.sku === mostRecentMatch.ebaySku)
  const mostRecentPrice = mostRecentVariant?.price ?? 0
  const mostRecentCost = mostRecentVariant?.cost ?? null

  return (
    <div>
      {/* Most Recent Match Highlight */}
      <Card className="mb-6 border-blue-200 bg-blue-50/50 dark:border-blue-900 dark:bg-blue-950/20">
        <CardContent className="p-4">
          <div className="flex items-center gap-2 mb-3">
            <Star className="h-4 w-4 text-blue-600" />
            <span className="text-sm font-semibold text-blue-700 dark:text-blue-400">Most Recent Shopify Match</span>
            {mostRecentMatch.shopifyProduct.status === 'ACTIVE' ? (
              <Badge className="bg-green-500 text-white text-xs">Active</Badge>
            ) : (
              <Badge variant="secondary" className="text-xs">{mostRecentMatch.shopifyProduct.status}</Badge>
            )}
          </div>
          <div className="flex gap-4">
            {mostRecentMatch.shopifyProduct.imageUrl ? (
              <img
                src={mostRecentMatch.shopifyProduct.imageUrl}
                alt={mostRecentMatch.shopifyProduct.title}
                className="w-20 h-20 object-cover rounded-lg border"
              />
            ) : (
              <div className="w-20 h-20 bg-muted rounded-lg flex items-center justify-center border">
                <Package className="h-8 w-8 text-muted-foreground" />
              </div>
            )}
            <div className="flex-1 min-w-0">
              <h3 className="font-semibold text-base truncate" title={mostRecentMatch.shopifyProduct.title}>
                {mostRecentMatch.shopifyProduct.title}
              </h3>
              <p className="text-sm text-muted-foreground truncate" title={mostRecentMatch.ebayTitle}>
                eBay: {mostRecentMatch.ebayTitle}
              </p>
              <div className="flex flex-wrap items-center gap-3 mt-2">
                <code className="text-xs bg-muted px-2 py-1 rounded font-mono">
                  SKU: {mostRecentMatch.ebaySku}
                </code>
                <span className="text-xs text-muted-foreground flex items-center gap-1">
                  <Clock className="h-3 w-3" />
                  Created {format(new Date(mostRecentMatch.shopifyProduct.createdAt), 'MMM d, yyyy')}
                </span>
              </div>
              <div className="flex gap-4 mt-2 text-sm">
                <span>
                  <span className="text-muted-foreground">eBay:</span>{' '}
                  <span className="font-semibold">${mostRecentMatch.ebayPrice.toFixed(2)}</span>
                </span>
                <span>
                  <span className="text-muted-foreground">Shopify:</span>{' '}
                  <span className="font-semibold">${mostRecentPrice.toFixed(2)}</span>
                </span>
                <span>
                  <span className="text-muted-foreground">Cost:</span>{' '}
                  <span className="font-semibold">{mostRecentCost !== null ? `$${mostRecentCost.toFixed(2)}` : '-'}</span>
                </span>
              </div>
            </div>
          </div>
        </CardContent>
      </Card>

      <div className="flex items-center justify-between mb-4">
        <div className="flex items-center gap-2 text-sm text-muted-foreground">
          {loading ? (
            <>
              <Loader2 className="h-3 w-3 animate-spin" />
              <span className="text-xs">{progress || 'Loading...'}</span>
            </>
          ) : (
            lastUpdated && (
              <span>Updated {format(lastUpdated, 'MMM d, yyyy h:mm a')}</span>
            )
          )}
          <Badge variant="secondary">{matchedProducts.length} matches{loading ? '...' : ''}</Badge>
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
                      {format(new Date(match.shopifyProduct.createdAt), 'MMM d, yyyy')}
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
