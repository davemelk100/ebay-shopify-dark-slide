'use client'

import { useState, useEffect, useCallback, useRef } from 'react'
import { getEbayInventory, getEbayOffers, respondToOffer, type EbayOffer } from '@/app/actions/ebay'
import { findShopifyProductBySku } from '@/app/actions/shopify'
import { Badge } from '@/components/ui/badge'
import { Card, CardContent } from '@/components/ui/card'
import { Loader2, Package, RefreshCw, Check, X, ArrowRight, DollarSign } from 'lucide-react'
import { Button } from '@/components/ui/button'
import { Input } from '@/components/ui/input'
import { format } from 'date-fns'

const POLL_INTERVAL = 15 * 1000 // Poll every 15 seconds

interface MatchedProduct {
  ebaySku: string
  ebayItemId: string
  ebayPrice: number
  ebayTitle: string
  matchedAt: string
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

interface SkuMatchesProps {
  onMatchCountChange?: (count: number) => void
}

export function SkuMatches({ onMatchCountChange }: SkuMatchesProps) {
  const [loading, setLoading] = useState(true)
  const [matchedProducts, setMatchedProducts] = useState<MatchedProduct[]>([])
  const [error, setError] = useState<string | null>(null)
  const [lastUpdated, setLastUpdated] = useState<Date | null>(null)
  const [pollingForActive, setPollingForActive] = useState(false)
  const [isPolling, setIsPolling] = useState(true)
  const [allOffers, setAllOffers] = useState<EbayOffer[]>([])
  const [actionInProgress, setActionInProgress] = useState<string | null>(null)
  const [counterPrices, setCounterPrices] = useState<Map<string, string>>(new Map())
  const pollIntervalRef = useRef<NodeJS.Timeout | null>(null)

  const fetchMatches = useCallback(async () => {
    setLoading(true)
    setError(null)
    
    try {
      // Fetch ALL offers from eBay (no filtering)
      const allOffersResult = await getEbayOffers()
      
      if (!allOffersResult.success) {
        throw new Error(allOffersResult.error || 'Failed to fetch offers')
      }
      
      // Store all offers for display - this is the test data
      console.log('[v0] All eBay offers fetched:', allOffersResult.offers.length)
      console.log('[v0] Offers data:', JSON.stringify(allOffersResult.offers.slice(0, 5), null, 2))
      setAllOffers(allOffersResult.offers)
      
      // Also fetch eBay inventory to get item details
      const ebayResult = await getEbayInventory(1, 100)
      console.log('[v0] eBay inventory fetched:', ebayResult.items?.length || 0, 'items')
      
      if (ebayResult.success && ebayResult.items) {
        // Check each eBay item's SKU against Shopify
        const itemsToCheck = ebayResult.items.slice(0, 20)
        const matches: MatchedProduct[] = []
        
        // Check Shopify for each SKU in parallel
        const shopifyResults = await Promise.all(
          itemsToCheck.map(item => 
            item.sku ? findShopifyProductBySku(item.sku) : Promise.resolve({ success: false, product: null })
          )
        )
        
        for (let i = 0; i < itemsToCheck.length; i++) {
          const item = itemsToCheck[i]
          const shopifyResult = shopifyResults[i]
          
          const hasShopifyMatch = shopifyResult.success && shopifyResult.product
          const variant = hasShopifyMatch 
            ? shopifyResult.product!.variants.find(v => v.sku === item.sku) 
            : null
          
          console.log(`[v0] SKU "${item.sku}": ${hasShopifyMatch ? 'MATCH FOUND - ' + shopifyResult.product!.title : 'No match'}`)
          
          matches.push({
            ebaySku: item.sku || 'NO-SKU',
            ebayItemId: item.itemId,
            ebayPrice: item.currentPrice,
            ebayTitle: item.title,
            matchedAt: new Date().toISOString(),
            shopifyProduct: hasShopifyMatch ? {
              id: shopifyResult.product!.id,
              title: shopifyResult.product!.title,
              handle: shopifyResult.product!.handle,
              status: shopifyResult.product!.status,
              sku: item.sku || '',
              price: variant?.price ?? 0,
              cost: variant?.cost ?? null,
              inventoryQuantity: variant?.inventoryQuantity ?? 0,
              createdAt: shopifyResult.product!.createdAt,
              imageUrl: shopifyResult.product!.imageUrl,
            } : {
              id: '',
              title: '',
              handle: '',
              status: 'NOT_FOUND',
              sku: item.sku || '',
              price: 0,
              cost: null,
              inventoryQuantity: item.quantity || 0,
              createdAt: new Date().toISOString(),
              imageUrl: item.imageUrl || null,
            },
          })
        }
        
        // Sort to show matches first
        matches.sort((a, b) => {
          const aMatch = a.shopifyProduct.status !== 'NOT_FOUND' ? 1 : 0
          const bMatch = b.shopifyProduct.status !== 'NOT_FOUND' ? 1 : 0
          return bMatch - aMatch
        })
        
        const matchCount = matches.filter(m => m.shopifyProduct.status !== 'NOT_FOUND').length
        console.log(`[v0] Total matches: ${matchCount} out of ${matches.length} items`)
        
        setMatchedProducts(matches)
        onMatchCountChange?.(matchCount)
      }
      
      setLastUpdated(new Date())
      setLoading(false)
      
    } catch (err) {
      console.log('[v0] Fetch error:', err)
      setError(err instanceof Error ? err.message : 'Failed to fetch data')
      setLoading(false)
    }
  }, [onMatchCountChange])

  // Load matches on mount
  useEffect(() => {
    // Skip cache for test - always fetch fresh
    fetchMatches()
  }, [fetchMatches])

  // Poll for new offers every 15 seconds
  useEffect(() => {
    if (!isPolling) return
    
    const checkForOffers = async () => {
      setPollingForActive(true)
      try {
        const allOffersResult = await getEbayOffers()
        if (allOffersResult.success) {
          console.log('[v0] Polling: found', allOffersResult.offers.length, 'offers')
          setAllOffers(allOffersResult.offers)
        }
      } catch {
        // Silently fail polling
      } finally {
        setPollingForActive(false)
      }
    }
    
    const initialTimeout = setTimeout(checkForOffers, 3000)
    pollIntervalRef.current = setInterval(checkForOffers, POLL_INTERVAL)
    
    return () => {
      clearTimeout(initialTimeout)
      if (pollIntervalRef.current) clearInterval(pollIntervalRef.current)
    }
  }, [isPolling])

  if (loading) {
    return (
      <div className="flex flex-col items-center gap-2 text-sm text-muted-foreground py-8">
        <div className="flex items-center gap-2">
          <Loader2 className="h-4 w-4 animate-spin" />
          Fetching eBay data...
        </div>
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

  // Handler for responding to offers
  const handleOfferAction = async (
    itemId: string, 
    offerId: string, 
    action: 'Accept' | 'Decline' | 'Counter',
    counterPrice?: number
  ) => {
    setActionInProgress(offerId)
    try {
      const result = await respondToOffer(offerId, itemId, action, counterPrice)
      if (result.success) {
        setAllOffers(prev => prev.filter(o => o.offerId !== offerId))
        fetchMatches()
      } else {
        setError(result.error || 'Failed to respond to offer')
      }
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Failed to respond to offer')
    } finally {
      setActionInProgress(null)
    }
  }

  return (
    <div>
      {/* Status Bar */}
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
              {pollingForActive ? 'Checking eBay...' : isPolling ? 'Auto-polling' : 'Paused'}
            </span>
          </div>
          {lastUpdated && (
            <span className="text-xs text-muted-foreground">
              Updated: {format(lastUpdated, 'h:mm:ss a')}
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
            {isPolling ? 'Pause' : 'Resume'}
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

      {/* TEST: All eBay Offers (raw data) */}
      <Card className="mb-6 border-purple-200 bg-purple-50/50 dark:border-purple-900 dark:bg-purple-950/20">
        <CardContent className="p-4">
          <div className="flex items-center gap-2 mb-3">
            <DollarSign className="h-4 w-4 text-purple-600" />
            <span className="text-sm font-semibold text-purple-700 dark:text-purple-400">TEST: All eBay Offers/Bids (Raw)</span>
            <Badge variant="secondary" className="text-xs">{allOffers.length} offers</Badge>
          </div>
          
          {allOffers.length === 0 ? (
            <div className="text-center py-4 text-muted-foreground">
              <p className="text-sm">No offers or bids found from eBay API</p>
              <p className="text-xs mt-1">This could mean no active Best Offers or auction bids on your listings</p>
            </div>
          ) : (
            <div className="space-y-3">
              {allOffers.map((offer, index) => {
                const currentCounterPrice = counterPrices.get(offer.offerId) || ''
                return (
                  <div 
                    key={offer.offerId || index}
                    className="p-3 rounded-lg bg-white/50 dark:bg-black/20 border"
                  >
                    <div className="flex justify-between items-start">
                      <div>
                        <p className="font-medium text-sm">{offer.itemTitle || 'Unknown Item'}</p>
                        <p className="text-xs text-muted-foreground">Item ID: {offer.itemId}</p>
                        <p className="text-xs text-muted-foreground">Offer ID: {offer.offerId}</p>
                        <p className="text-xs text-muted-foreground">Buyer: {offer.buyerUserId || 'Unknown'}</p>
                      </div>
                      <div className="text-right">
                        <p className="text-lg font-bold text-green-600">${offer.offerPrice.toFixed(2)}</p>
                        <Badge variant={offer.offerStatus === 'Pending' ? 'default' : 'secondary'} className="text-xs">
                          {offer.offerStatus || 'Unknown Status'}
                        </Badge>
                        <p className="text-xs text-muted-foreground mt-1">{offer.offerType}</p>
                      </div>
                    </div>
                    
                    {/* Action Buttons */}
                    {(offer.offerStatus === 'Pending' || offer.offerStatus === 'Active' || !offer.offerStatus) && (
                      <div className="flex items-center gap-2 mt-3 pt-3 border-t">
                        <Button
                          size="sm"
                          className="bg-green-600 hover:bg-green-700 text-white text-xs"
                          onClick={() => handleOfferAction(offer.itemId, offer.offerId, 'Accept')}
                          disabled={actionInProgress === offer.offerId}
                        >
                          {actionInProgress === offer.offerId ? (
                            <Loader2 className="h-3 w-3 animate-spin mr-1" />
                          ) : (
                            <Check className="h-3 w-3 mr-1" />
                          )}
                          Accept
                        </Button>
                        <Button
                          size="sm"
                          variant="destructive"
                          className="text-xs"
                          onClick={() => handleOfferAction(offer.itemId, offer.offerId, 'Decline')}
                          disabled={actionInProgress === offer.offerId}
                        >
                          {actionInProgress === offer.offerId ? (
                            <Loader2 className="h-3 w-3 animate-spin mr-1" />
                          ) : (
                            <X className="h-3 w-3 mr-1" />
                          )}
                          Decline
                        </Button>
                        <div className="flex items-center gap-1 ml-2">
                          <Input
                            type="number"
                            step="0.01"
                            placeholder="Counter $"
                            value={currentCounterPrice}
                            onChange={(e) => setCounterPrices(prev => new Map(prev).set(offer.offerId, e.target.value))}
                            className="w-24 h-8 text-xs"
                          />
                          <Button
                            size="sm"
                            variant="outline"
                            className="text-xs"
                            onClick={() => {
                              const price = parseFloat(currentCounterPrice)
                              if (!isNaN(price) && price > 0) {
                                handleOfferAction(offer.itemId, offer.offerId, 'Counter', price)
                              }
                            }}
                            disabled={actionInProgress === offer.offerId || !currentCounterPrice}
                          >
                            <ArrowRight className="h-3 w-3 mr-1" />
                            Counter
                          </Button>
                        </div>
                      </div>
                    )}
                    
                    {offer.expirationTime && (
                      <p className="text-xs text-muted-foreground mt-2">
                        Expires: {format(new Date(offer.expirationTime), 'MMM d, h:mm a')}
                      </p>
                    )}
                  </div>
                )
              })}
            </div>
          )}
        </CardContent>
      </Card>

      {/* TEST: eBay Inventory Items with Shopify Match Status */}
      <Card className="mb-6 border-blue-200 bg-blue-50/50 dark:border-blue-900 dark:bg-blue-950/20">
        <CardContent className="p-4">
          <div className="flex items-center gap-2 mb-3">
            <Package className="h-4 w-4 text-blue-600" />
            <span className="text-sm font-semibold text-blue-700 dark:text-blue-400">eBay Inventory vs Shopify SKU Match</span>
            <Badge variant="secondary" className="text-xs">{matchedProducts.length} items</Badge>
            <Badge className="bg-green-500 text-white text-xs">
              {matchedProducts.filter(m => m.shopifyProduct.status !== 'NOT_FOUND').length} matched
            </Badge>
          </div>
          
          {matchedProducts.length === 0 ? (
            <div className="text-center py-4 text-muted-foreground">
              <p className="text-sm">No inventory items loaded</p>
            </div>
          ) : (
            <div className="space-y-2">
              {matchedProducts.map((item, index) => {
                const hasMatch = item.shopifyProduct.status !== 'NOT_FOUND'
                return (
                  <div 
                    key={item.ebayItemId || index}
                    className={`p-3 rounded border ${hasMatch ? 'bg-green-50 border-green-200 dark:bg-green-950/20 dark:border-green-800' : 'bg-white/50 dark:bg-black/20'}`}
                  >
                    <div className="flex justify-between items-start">
                      <div className="flex items-center gap-3">
                        {item.shopifyProduct.imageUrl ? (
                          <img src={item.shopifyProduct.imageUrl} alt="" className="w-12 h-12 rounded object-cover" />
                        ) : (
                          <div className="w-12 h-12 bg-muted rounded flex items-center justify-center">
                            <Package className="h-5 w-5 text-muted-foreground" />
                          </div>
                        )}
                        <div>
                          <p className="text-sm font-medium truncate max-w-[280px]">{item.ebayTitle}</p>
                          <p className="text-xs text-muted-foreground">
                            eBay ID: {item.ebayItemId}
                          </p>
                          <p className="text-xs font-mono bg-muted px-1 rounded inline-block mt-0.5">
                            SKU: {item.ebaySku}
                          </p>
                        </div>
                      </div>
                      <div className="text-right">
                        <p className="font-semibold">${item.ebayPrice.toFixed(2)}</p>
                        {hasMatch ? (
                          <Badge className="bg-green-500 text-white text-xs mt-1">SHOPIFY MATCH</Badge>
                        ) : (
                          <Badge variant="outline" className="text-xs mt-1 text-muted-foreground">No Match</Badge>
                        )}
                      </div>
                    </div>
                    
                    {/* Show Shopify product details if matched */}
                    {hasMatch && (
                      <div className="mt-2 pt-2 border-t border-green-200 dark:border-green-800">
                        <p className="text-xs text-green-700 dark:text-green-400 font-medium">
                          Shopify: {item.shopifyProduct.title}
                        </p>
                        <div className="flex gap-4 text-xs text-muted-foreground mt-1">
                          <span>Price: ${item.shopifyProduct.price.toFixed(2)}</span>
                          <span>Cost: {item.shopifyProduct.cost !== null ? `$${item.shopifyProduct.cost.toFixed(2)}` : 'N/A'}</span>
                          <span>Qty: {item.shopifyProduct.inventoryQuantity}</span>
                          <span>Status: {item.shopifyProduct.status}</span>
                        </div>
                      </div>
                    )}
                  </div>
                )
              })}
            </div>
          )}
        </CardContent>
      </Card>
    </div>
  )
}
