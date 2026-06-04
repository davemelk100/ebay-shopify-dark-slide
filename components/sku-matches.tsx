'use client'

import { useState, useEffect, useCallback, useRef } from 'react'
import { findShopifyProductBySku } from '@/app/actions/shopify'
import { getEbayInventory, getItemsWithActiveOffers } from '@/app/actions/ebay'
import { Badge } from '@/components/ui/badge'
import { Card, CardContent } from '@/components/ui/card'
import { Loader2, Package, Clock, RefreshCw, Star, Zap, PlayCircle, Bell } from 'lucide-react'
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
import { TestOfferDialog } from './test-offer-dialog'

const STORAGE_KEY = 'sku-matches-cache-v5'
const CACHE_DURATION = 30 * 60 * 1000 // 30 minutes
const POLL_INTERVAL = 15 * 1000 // Poll every 15 seconds for faster offer detection

interface MatchedProduct {
  ebaySku: string
  ebayItemId: string
  ebayPrice: number
  ebayTitle: string
  matchedAt: string // When the match was discovered
  shopifyProduct: {
    id: string
    title: string
    handle: string
    status: string
    sku: string
    price: number
    cost: number | null
    inventoryQuantity: number
    createdAt: string
    imageUrl: string | null
  }
}

interface CachedData {
  matches: MatchedProduct[]
  lastUpdated: string
  version: number
}

interface SkuMatchesProps {
  onMatchCountChange?: (count: number) => void
}

function getFromStorage(): CachedData | null {
  if (typeof window === 'undefined') return null
  try {
    const data = localStorage.getItem(STORAGE_KEY)
    if (!data) return null
    const parsed = JSON.parse(data) as CachedData
    const cacheAge = Date.now() - new Date(parsed.lastUpdated).getTime()
    if (cacheAge > CACHE_DURATION) return null
    return parsed
  } catch {
    return null
  }
}

function saveToStorage(matches: MatchedProduct[], lastUpdated: Date) {
  if (typeof window === 'undefined') return
  try {
    const data: CachedData = {
      matches,
      lastUpdated: lastUpdated.toISOString(),
      version: 2,
    }
    localStorage.setItem(STORAGE_KEY, JSON.stringify(data))
  } catch {
    // Ignore storage errors
  }
}

export function SkuMatches({ onMatchCountChange }: SkuMatchesProps) {
  const [loading, setLoading] = useState(true)
  const [matchedProducts, setMatchedProducts] = useState<MatchedProduct[]>([])
  const [displayedCount, setDisplayedCount] = useState(10)
  const [error, setError] = useState<string | null>(null)
  const [lastUpdated, setLastUpdated] = useState<Date | null>(null)
  const [pollingForActive, setPollingForActive] = useState(false)
  const [newActiveMatch, setNewActiveMatch] = useState<MatchedProduct | null>(null)
  const [testDialogOpen, setTestDialogOpen] = useState(false)
  const [testingItem, setTestingItem] = useState<MatchedProduct | null>(null)
  const [isPolling, setIsPolling] = useState(true)
  const [newMatchesFound, setNewMatchesFound] = useState<MatchedProduct[]>([])
  const [recentMatchesLimit, setRecentMatchesLimit] = useState(10)
  const [itemIdsWithOffers, setItemIdsWithOffers] = useState<Set<string>>(new Set())
  const previousSkusRef = useRef<Set<string>>(new Set())
  const pollIntervalRef = useRef<NodeJS.Timeout | null>(null)
  
  // Displayed items (paginated)
  const displayedProducts = matchedProducts.slice(0, displayedCount)
  const hasMore = displayedCount < matchedProducts.length

  const fetchMatches = useCallback(async () => {
    setLoading(true)
    setError(null)
    
    try {
      // Fetch item IDs with active offers in parallel with eBay inventory
      const [ebayResult, offersResult] = await Promise.all([
        getEbayInventory(1, 100),
        getItemsWithActiveOffers()
      ])
      
      if (!ebayResult.success || !ebayResult.items) {
        throw new Error(ebayResult.error || 'Failed to fetch eBay inventory')
      }
      
      // Update item IDs with active offers
      if (offersResult.success && offersResult.itemIds) {
        setItemIdsWithOffers(new Set(offersResult.itemIds))
      }
      
      // Build eBay SKU map
      const ebaySkuMap = new Map<string, { price: number; title: string; itemId: string }>()
      for (const item of ebayResult.items) {
        if (item.sku && !ebaySkuMap.has(item.sku)) {
          ebaySkuMap.set(item.sku, { price: item.currentPrice, title: item.title, itemId: item.itemId })
        }
      }
      
      // Query Shopify for each eBay SKU directly (in parallel batches)
      const skus = [...ebaySkuMap.keys()]
      const matches: MatchedProduct[] = []
      const batchSize = 10
      
      for (let i = 0; i < skus.length; i += batchSize) {
        const batch = skus.slice(i, i + batchSize)
        
        const results = await Promise.all(
          batch.map(sku => findShopifyProductBySku(sku))
        )
        
        results.forEach((result, index) => {
          if (result.success && result.product) {
            const sku = batch[index]
            const ebayData = ebaySkuMap.get(sku)!
            const variant = result.product.variants.find(v => v.sku === sku)
            
            matches.push({
              ebaySku: sku,
              ebayItemId: ebayData.itemId,
              ebayPrice: ebayData.price,
              ebayTitle: ebayData.title,
              matchedAt: new Date().toISOString(),
              shopifyProduct: {
                id: result.product.id,
                title: result.product.title,
                handle: result.product.handle,
                status: result.product.status,
                sku: sku,
                price: variant?.price ?? 0,
                cost: variant?.cost ?? null,
                inventoryQuantity: variant?.inventoryQuantity ?? 0,
                createdAt: result.product.createdAt,
                imageUrl: result.product.imageUrl,
              },
            })
            
            // Update UI incrementally as matches are found
            if (matches.length === 1 || matches.length % 5 === 0) {
              const sorted = [...matches].sort((a, b) => 
                new Date(b.matchedAt).getTime() - new Date(a.matchedAt).getTime()
              )
              setMatchedProducts(sorted)
              onMatchCountChange?.(sorted.length)
            }
          }
        })
      }
      
      // Final sort by matchedAt (most recent first)
      matches.sort((a, b) => 
        new Date(b.matchedAt).getTime() - new Date(a.matchedAt).getTime()
      )
      
      setMatchedProducts(matches)
      setLastUpdated(new Date())
      saveToStorage(matches, new Date())
      onMatchCountChange?.(matches.length)
    } catch (err) {
      setError(err instanceof Error ? err.message : 'An error occurred')
    } finally {
      setLoading(false)
    }
  }, [onMatchCountChange])

  // Load matches on mount
  useEffect(() => {
    // Try localStorage cache for instant display
    const cached = getFromStorage()
    if (cached && cached.matches.length > 0) {
      setMatchedProducts(cached.matches)
      setLastUpdated(new Date(cached.lastUpdated))
      setLoading(false)
      onMatchCountChange?.(cached.matches.length)
      // Initialize previous SKUs from cache
      cached.matches.forEach(m => previousSkusRef.current.add(m.ebaySku))
      return
    }
    
    // Fetch fresh data
    fetchMatches()
  }, [fetchMatches, onMatchCountChange])

  // Poll for new ACTIVE matches every 60 seconds
  useEffect(() => {
    if (!isPolling || matchedProducts.length === 0) return
    
    // Initialize previous SKUs set on first run
    if (previousSkusRef.current.size === 0) {
      matchedProducts.forEach(m => previousSkusRef.current.add(m.ebaySku))
    }
    
    const checkForActiveMatches = async () => {
      setPollingForActive(true)
      const newMatches: MatchedProduct[] = []
      
      try {
        // Fetch both inventory and active offers
        const [ebayResult, offersResult] = await Promise.all([
          getEbayInventory(1, 100),
          getItemsWithActiveOffers()
        ])
        
        if (!ebayResult.success || !ebayResult.items) return
        
        // Update active offers set
        if (offersResult.success && offersResult.itemIds) {
          setItemIdsWithOffers(new Set(offersResult.itemIds))
        }
        
        // Check all eBay items for new matches
        for (const item of ebayResult.items) {
          if (!item.sku) continue
          
          // Skip if we already have this SKU
          if (previousSkusRef.current.has(item.sku)) continue
          
          const result = await findShopifyProductBySku(item.sku)
          if (result.success && result.product) {
            const variant = result.product.variants.find(v => v.sku === item.sku)
            const newMatch: MatchedProduct = {
              ebaySku: item.sku,
              ebayItemId: item.itemId,
              ebayPrice: item.currentPrice,
              ebayTitle: item.title,
              matchedAt: new Date().toISOString(),
              shopifyProduct: {
                id: result.product.id,
                title: result.product.title,
                handle: result.product.handle,
                status: result.product.status,
                sku: item.sku,
                price: variant?.price ?? 0,
                cost: variant?.cost ?? null,
                inventoryQuantity: variant?.inventoryQuantity ?? 0,
                createdAt: result.product.createdAt,
                imageUrl: result.product.imageUrl,
              },
            }
            
            newMatches.push(newMatch)
            previousSkusRef.current.add(item.sku)
          }
        }
        
        if (newMatches.length > 0) {
          setNewMatchesFound(prev => [...newMatches, ...prev])
          setMatchedProducts(prev => {
            const updated = [...newMatches, ...prev].sort((a, b) => 
              new Date(b.matchedAt).getTime() - new Date(a.matchedAt).getTime()
            )
            saveToStorage(updated, new Date())
            onMatchCountChange?.(updated.length)
            return updated
          })
          setLastUpdated(new Date())
        }
      } catch {
        // Silently fail polling
      } finally {
        setPollingForActive(false)
      }
    }
    
    const initialTimeout = setTimeout(checkForActiveMatches, 3000) // Start checking after 3 seconds
    pollIntervalRef.current = setInterval(checkForActiveMatches, POLL_INTERVAL)
    
    return () => {
      clearTimeout(initialTimeout)
      if (pollIntervalRef.current) clearInterval(pollIntervalRef.current)
    }
  }, [isPolling, matchedProducts.length, onMatchCountChange])

  if (loading && matchedProducts.length === 0) {
    return (
      <div className="flex flex-col items-center gap-2 text-sm text-muted-foreground py-8">
        <div className="flex items-center gap-2">
          <Loader2 className="h-4 w-4 animate-spin" />
          Scanning for SKU matches...
        </div>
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

  const mostRecentMatch = matchedProducts[0]
  
  // Filter to only show today's matches
  const today = new Date()
  today.setHours(0, 0, 0, 0)
  const todaysMatches = matchedProducts.filter(m => {
    const matchDate = new Date(m.matchedAt)
    matchDate.setHours(0, 0, 0, 0)
    return matchDate.getTime() >= today.getTime()
  })
  
  // Filter today's matches to only items that have received offers
  const matchesWithOffers = todaysMatches.filter(m => itemIdsWithOffers.has(m.ebayItemId))
  const recentMatches = matchesWithOffers.slice(0, recentMatchesLimit)
  const hasMoreRecentMatches = recentMatchesLimit < matchesWithOffers.length

  return (
    <div>
      {/* Polling Status Bar */}
      <div className="flex items-center justify-between mb-4 p-3 bg-muted/50 rounded-lg">
        <div className="flex items-center gap-3">
          <div className="flex items-center gap-2">
            {pollingForActive ? (
              <Loader2 className="h-4 w-4 animate-spin text-blue-500" />
            ) : isPolling ? (
              <div className="h-2 w-2 rounded-full bg-green-500 animate-pulse" />
            ) : (
              <div className="h-2 w-2 rounded-full bg-gray-400" />
            )}
            <span className="text-sm text-muted-foreground">
              {pollingForActive ? 'Checking for new matches...' : isPolling ? 'Auto-polling active' : 'Polling paused'}
            </span>
          </div>
          {lastUpdated && (
            <span className="text-xs text-muted-foreground">
              Last updated: {format(lastUpdated, 'h:mm:ss a')}
            </span>
          )}
        </div>
        <div className="flex items-center gap-2">
          <Button
            variant={isPolling ? "default" : "outline"}
            size="sm"
            onClick={() => setIsPolling(!isPolling)}
            className="text-xs"
          >
            {isPolling ? 'Pause' : 'Resume'} Polling
          </Button>
          <Button
            variant="outline"
            size="sm"
            onClick={fetchMatches}
            disabled={loading}
            className="text-xs"
          >
            <RefreshCw className={`h-3 w-3 mr-1 ${loading ? 'animate-spin' : ''}`} />
            Refresh
          </Button>
        </div>
      </div>
      
      {/* New Matches Found Alert */}
      {newMatchesFound.length > 0 && (
        <Card className="mb-4 border-blue-300 bg-blue-50/50 dark:border-blue-800 dark:bg-blue-950/20">
          <CardContent className="p-3">
            <div className="flex items-center justify-between">
              <div className="flex items-center gap-2">
                <Bell className="h-4 w-4 text-blue-600" />
                <span className="text-sm font-medium text-blue-700 dark:text-blue-400">
                  {newMatchesFound.length} new match{newMatchesFound.length > 1 ? 'es' : ''} found during polling
                </span>
              </div>
              <Button 
                variant="ghost" 
                size="sm" 
                onClick={() => setNewMatchesFound([])}
                className="text-xs text-blue-700 hover:text-blue-900"
              >
                Dismiss
              </Button>
            </div>
          </CardContent>
        </Card>
      )}

      {/* New Active Match Alert */}
      {newActiveMatch && (
        <Card className="mb-6 border-green-300 bg-green-50/50 dark:border-green-800 dark:bg-green-950/20 animate-pulse">
          <CardContent className="p-4">
            <div className="flex items-center justify-between">
              <div className="flex items-center gap-2">
                <Zap className="h-5 w-5 text-green-600" />
                <span className="text-sm font-semibold text-green-700 dark:text-green-400">New Active Match Found!</span>
                <Badge className="bg-green-500 text-white text-xs">ACTIVE</Badge>
              </div>
              <Button 
                variant="ghost" 
                size="sm" 
                onClick={() => setNewActiveMatch(null)}
                className="text-green-700 hover:text-green-900"
              >
                Dismiss
              </Button>
            </div>
            <div className="mt-2 flex gap-3 items-center">
              {newActiveMatch.shopifyProduct.imageUrl ? (
                <img
                  src={newActiveMatch.shopifyProduct.imageUrl}
                  alt={newActiveMatch.shopifyProduct.title}
                  loading="lazy"
                  className="w-12 h-12 object-cover rounded border"
                />
              ) : (
                <div className="w-12 h-12 bg-muted rounded flex items-center justify-center border">
                  <Package className="h-5 w-5 text-muted-foreground" />
                </div>
              )}
              <div className="flex-1 min-w-0">
                <p className="font-medium truncate">{newActiveMatch.shopifyProduct.title}</p>
                <p className="text-sm text-muted-foreground">SKU: {newActiveMatch.ebaySku}</p>
              </div>
            </div>
          </CardContent>
        </Card>
      )}
      
      {/* Today's Matches with Active Bids - Real-time */}
      {matchesWithOffers.length > 0 ? (
        <Card className="mb-6 border-green-200 bg-green-50/50 dark:border-green-900 dark:bg-green-950/20">
          <CardContent className="p-4">
            <div className="flex items-center gap-2 mb-3">
              <Zap className="h-4 w-4 text-green-600" />
              <span className="text-sm font-semibold text-green-700 dark:text-green-400">Today&apos;s Matches with Active Bids</span>
              <Badge variant="secondary" className="text-xs">{recentMatches.length} of {matchesWithOffers.length} today</Badge>
            </div>
            <div className="space-y-3">
              {recentMatches.map((match, index) => (
                <div 
                  key={match.ebaySku} 
                  className={`flex gap-3 items-center ${index > 0 ? 'pt-3 border-t border-green-200/50 dark:border-green-800/50' : ''}`}
              >
                {match.shopifyProduct.imageUrl ? (
                  <img
                    src={match.shopifyProduct.imageUrl}
                    alt={match.shopifyProduct.title}
                    loading="lazy"
                    className="w-14 h-14 object-cover rounded-lg border shrink-0"
                  />
                ) : (
                  <div className="w-14 h-14 bg-muted rounded-lg flex items-center justify-center border shrink-0">
                    <Package className="h-6 w-6 text-muted-foreground" />
                  </div>
                )}
                <div className="flex-1 min-w-0">
                  <div className="flex items-center gap-2">
                    <h3 className="font-medium text-sm truncate" title={match.shopifyProduct.title}>
                      {match.shopifyProduct.title}
                    </h3>
                    {match.shopifyProduct.status === 'ACTIVE' ? (
                      <Badge className="bg-green-500 text-white text-[10px] px-1.5 py-0">Active</Badge>
                    ) : (
                      <Badge variant="secondary" className="text-[10px] px-1.5 py-0">{match.shopifyProduct.status}</Badge>
                    )}
                  </div>
                  <div className="flex flex-wrap items-center gap-2 mt-1">
                    <code className="text-[10px] bg-muted px-1.5 py-0.5 rounded font-mono">
                      {match.ebaySku}
                    </code>
                    <span className="text-[10px] text-muted-foreground flex items-center gap-1">
                      <Clock className="h-2.5 w-2.5" />
                      Matched {format(new Date(match.matchedAt), 'h:mm a')}
                    </span>
                  </div>
                  <div className="flex gap-3 mt-1 text-xs">
                    <span>
                      <span className="text-muted-foreground">eBay:</span>{' '}
                      <span className="font-semibold">${match.ebayPrice.toFixed(2)}</span>
                    </span>
                    <span>
                      <span className="text-muted-foreground">Shopify:</span>{' '}
                      <span className="font-semibold">${match.shopifyProduct.price.toFixed(2)}</span>
                    </span>
                    <span>
                      <span className="text-muted-foreground">Cost:</span>{' '}
                      <span className="font-semibold">{match.shopifyProduct.cost !== null ? `$${match.shopifyProduct.cost.toFixed(2)}` : '-'}</span>
                    </span>
                  </div>
                </div>
              </div>
            ))}
          </div>
          {/* Load More / Show All */}
          {hasMoreRecentMatches && (
            <div className="flex justify-center gap-2 mt-4 pt-3 border-t border-green-200/50 dark:border-green-800/50">
              <Button
                variant="ghost"
                size="sm"
                onClick={() => setRecentMatchesLimit(prev => prev + 10)}
                className="text-xs text-green-700 hover:text-green-900 dark:text-green-400"
              >
                Load More ({Math.min(10, matchesWithOffers.length - recentMatchesLimit)} more)
              </Button>
              <Button
                variant="ghost"
                size="sm"
                onClick={() => setRecentMatchesLimit(matchesWithOffers.length)}
                className="text-xs text-green-700 hover:text-green-900 dark:text-green-400"
              >
                Show All ({matchesWithOffers.length - recentMatchesLimit} remaining)
              </Button>
            </div>
          )}
          {recentMatchesLimit > 10 && (
            <div className="flex justify-center mt-2">
              <Button
                variant="ghost"
                size="sm"
                onClick={() => setRecentMatchesLimit(10)}
                className="text-xs text-muted-foreground"
              >
                Collapse to 10
              </Button>
            </div>
          )}
        </CardContent>
      </Card>
      ) : (
        <Card className="mb-6 border-muted">
          <CardContent className="p-4 text-center text-muted-foreground">
            <Zap className="h-6 w-6 mx-auto mb-2 opacity-50" />
            <p className="text-sm">No matches with active bids today yet</p>
            <p className="text-xs mt-1">Items will appear here in real-time when they have active Best Offers or auction bids</p>
          </CardContent>
        </Card>
      )}

      <div className="flex items-center justify-between mb-4">
        <div className="flex items-center gap-2 text-sm text-muted-foreground">
          {loading ? (
            <>
              <Loader2 className="h-3 w-3 animate-spin" />
              <span className="text-xs">Loading...</span>
            </>
          ) : (
            lastUpdated && (
              <span>Updated {format(lastUpdated, 'MMM d, yyyy h:mm a')}</span>
            )
          )}
          <Badge variant="secondary">{matchedProducts.length} matches{loading ? '...' : ''}</Badge>
          {pollingForActive && (
            <span className="text-xs flex items-center gap-1">
              <span className="h-2 w-2 bg-green-500 rounded-full animate-pulse" />
              Watching for active
            </span>
          )}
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
              <TableHead className="w-[80px]">Test</TableHead>
            </TableRow>
          </TableHeader>
          <TableBody>
            {displayedProducts.map((match) => (
              <TableRow key={match.ebaySku}>
                <TableCell>
                  {match.shopifyProduct.imageUrl ? (
                    <img
                      src={match.shopifyProduct.imageUrl}
                      alt={match.shopifyProduct.title}
                      loading="lazy"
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
                  ${match.shopifyProduct.price.toFixed(2)}
                </TableCell>
                <TableCell className="text-right">
                  {match.shopifyProduct.cost !== null ? (
                    <span className="font-medium">${match.shopifyProduct.cost.toFixed(2)}</span>
                  ) : (
                    <span className="text-muted-foreground">-</span>
                  )}
                </TableCell>
                <TableCell>
                  <Button
                    variant="ghost"
                    size="sm"
                    className="h-7 text-xs"
                    onClick={() => {
                      setTestingItem(match)
                      setTestDialogOpen(true)
                    }}
                  >
                    <PlayCircle className="h-3 w-3 mr-1" />
                    Test
                  </Button>
                </TableCell>
              </TableRow>
            ))}
          </TableBody>
        </Table>
      </div>
      
      {/* Load More */}
      {hasMore && (
        <div className="flex justify-center mt-4">
          <Button
            variant="outline"
            onClick={() => setDisplayedCount(prev => prev + 10)}
          >
            Load More ({matchedProducts.length - displayedCount} remaining)
          </Button>
        </div>
      )}

      {/* Test Offer Dialog */}
      {testingItem && (
        <TestOfferDialog
          open={testDialogOpen}
          onOpenChange={setTestDialogOpen}
          item={{
            sku: testingItem.ebaySku,
            title: testingItem.shopifyProduct.title,
            ebayPrice: testingItem.ebayPrice,
            shopifyPrice: testingItem.shopifyProduct.price,
            shopifyCost: testingItem.shopifyProduct.cost,
          }}
        />
      )}
    </div>
  )
}
