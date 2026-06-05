'use client'

import { useState, useEffect, useCallback, useRef } from 'react'
import { getEbayOffers, getEbaySales, respondToOffer, type EbayOffer, type EbaySale } from '@/app/actions/ebay'
import { sendBidNotificationIfMatched } from '@/app/actions/email'
import { simulateOffer } from '@/app/actions/rules'
import { Badge } from '@/components/ui/badge'
import { Card, CardContent } from '@/components/ui/card'
import { Loader2, RefreshCw, Check, X, ArrowRight, DollarSign, ShoppingCart, Bell, BellOff, Gavel, Zap } from 'lucide-react'
import { Button } from '@/components/ui/button'
import { Input } from '@/components/ui/input'
import { format } from 'date-fns'

const POLL_INTERVAL = 15 * 1000 // Poll every 15 seconds

// Show browser notification for new bids
function showBidNotification(offer: EbayOffer) {
  if (typeof window === 'undefined' || !('Notification' in window)) return
  if (Notification.permission !== 'granted') return
  
  const title = 'New eBay Bid!'
  const body = `$${offer.offerPrice.toFixed(2)} on ${offer.itemTitle || 'an item'}`
  
  const notification = new Notification(title, {
    body,
    icon: '/favicon.ico',
    tag: offer.offerId, // Prevent duplicate notifications
    requireInteraction: true,
  })
  
  // Focus window when notification is clicked
  notification.onclick = () => {
    window.focus()
    notification.close()
  }
}

interface SkuMatchesProps {
  onMatchCountChange?: (count: number) => void
}

interface RuleEvaluation {
  decision: string
  ruleName: string | null
  counterPrice?: number
  estimatedNet: number
  marginPercent?: number
  profit?: number
}

export function SkuMatches({ onMatchCountChange }: SkuMatchesProps) {
  const [loading, setLoading] = useState(true)
  const [error, setError] = useState<string | null>(null)
  const [lastUpdated, setLastUpdated] = useState<Date | null>(null)
  const [pollingForActive, setPollingForActive] = useState(false)
  const [isPolling, setIsPolling] = useState(true)
  const [allOffers, setAllOffers] = useState<EbayOffer[]>([])
  const [recentSales, setRecentSales] = useState<EbaySale[]>([])
  const [actionInProgress, setActionInProgress] = useState<string | null>(null)
  const [counterPrices, setCounterPrices] = useState<Map<string, string>>(new Map())
  const [notificationsEnabled, setNotificationsEnabled] = useState(false)
  const [evaluatingOfferId, setEvaluatingOfferId] = useState<string | null>(null)
  const [ruleEvaluations, setRuleEvaluations] = useState<Map<string, RuleEvaluation>>(new Map())
  const pollIntervalRef = useRef<NodeJS.Timeout | null>(null)
  const previousOfferIdsRef = useRef<Set<string>>(new Set())

  const toggleNotifications = () => {
    // Simple toggle - just flip the state
    setNotificationsEnabled(prev => !prev)
    
    // If enabling, try to get browser permission (but don't block on it)
    if (!notificationsEnabled && typeof window !== 'undefined' && 'Notification' in window) {
      if (Notification.permission === 'default') {
        Notification.requestPermission()
      }
    }
  }

  const fetchMatches = useCallback(async () => {
    setLoading(true)
    setError(null)
    
    try {
      // Fetch offers and sales in parallel
      const [allOffersResult, salesResult] = await Promise.all([
        getEbayOffers(),
        getEbaySales()
      ])
      
      if (!allOffersResult.success) {
        throw new Error(allOffersResult.error || 'Failed to fetch offers')
      }
      
      setAllOffers(allOffersResult.offers)
      
      // Initialize previous offer IDs on first load
      previousOfferIdsRef.current = new Set(allOffersResult.offers.map(o => o.offerId))
      
      if (salesResult.success) {
        setRecentSales(salesResult.sales)
      }
      
      setLastUpdated(new Date())
      setLoading(false)
      onMatchCountChange?.(allOffersResult.offers.length)
      
    } catch (err) {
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
          // Check for new offers that weren't in the previous set
          const newOffers = allOffersResult.offers.filter(
            offer => !previousOfferIdsRef.current.has(offer.offerId)
          )
          
          // Show notifications and send emails for new offers (only if SKU matches Shopify)
          if (newOffers.length > 0) {
            for (const offer of newOffers) {
              // Browser notification (if enabled)
              if (notificationsEnabled) {
                showBidNotification(offer)
              }
              
              // Email notification only if SKU matches Shopify inventory
              if (offer.itemSku) {
                sendBidNotificationIfMatched({
                  itemTitle: offer.itemTitle || 'Unknown Item',
                  itemId: offer.itemId,
                  itemSku: offer.itemSku,
                  bidPrice: offer.offerPrice,
                  bidderUserId: offer.buyerUserId,
                  bidCount: offer.bidCount,
                  offerType: offer.offerType,
                  expirationTime: offer.expirationTime,
                })
              }
            }
          }
          
          // Update the previous offer IDs
          previousOfferIdsRef.current = new Set(allOffersResult.offers.map(o => o.offerId))
          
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

  // Evaluate an offer against the active ruleset
  const handleApplyRule = async (offer: EbayOffer) => {
    setEvaluatingOfferId(offer.offerId)
    setError(null)
    try {
      // For auction bids there is no BIN price, so use the offer price as the BIN baseline.
      // For best offers, eBay does not expose BIN here, so we also fall back to offer price.
      const binPrice = offer.offerPrice
      const result = await simulateOffer(offer.offerPrice, binPrice, null)
      if (result.success && result.result) {
        const evaluation: RuleEvaluation = {
          decision: result.result.decision,
          ruleName: result.result.ruleName,
          counterPrice: result.result.counterPrice,
          estimatedNet: result.result.feeBreakdown.estimatedNet,
          marginPercent: result.result.marginInfo?.marginPercent,
          profit: result.result.marginInfo?.profit,
        }
        setRuleEvaluations(prev => new Map(prev).set(offer.offerId, evaluation))
        // Pre-fill the counter input if the rule recommends a counter
        if (evaluation.decision === 'counter' && evaluation.counterPrice) {
          setCounterPrices(prev => new Map(prev).set(offer.offerId, evaluation.counterPrice!.toFixed(2)))
        }
      } else {
        setError(result.error || 'Failed to evaluate rule. Make sure you have an active fee profile.')
      }
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Failed to evaluate rule')
    } finally {
      setEvaluatingOfferId(null)
    }
  }

  // Execute the rule's recommended decision
  const handleExecuteRule = async (offer: EbayOffer, evaluation: RuleEvaluation) => {
    if (evaluation.decision === 'accept') {
      await handleOfferAction(offer.itemId, offer.offerId, 'Accept')
    } else if (evaluation.decision === 'decline') {
      await handleOfferAction(offer.itemId, offer.offerId, 'Decline')
    } else if (evaluation.decision === 'counter' && evaluation.counterPrice) {
      await handleOfferAction(offer.itemId, offer.offerId, 'Counter', evaluation.counterPrice)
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
            variant={notificationsEnabled ? "default" : "outline"}
            size="sm"
            onClick={toggleNotifications}
            className={`text-xs ${notificationsEnabled ? 'bg-green-600 hover:bg-green-700' : ''}`}
            title={notificationsEnabled ? 'Click to disable notifications' : 'Click to enable notifications'}
          >
            {notificationsEnabled ? (
              <>
                <Bell className="h-3 w-3 mr-1" />
                <span>On</span>
              </>
            ) : (
              <>
                <BellOff className="h-3 w-3 mr-1" />
                <span>Off</span>
              </>
            )}
          </Button>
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

      {/* Active eBay Bids */}
      <Card className="mb-6 border-purple-200 bg-purple-50/50 dark:border-purple-900 dark:bg-purple-950/20">
        <CardContent className="p-4">
          <div className="flex items-center gap-2 mb-3">
            <DollarSign className="h-4 w-4 text-purple-600" />
            <span className="text-sm font-semibold text-purple-700 dark:text-purple-400">Active eBay Bids</span>
            <Badge variant="secondary" className="text-xs">{allOffers.length} bids</Badge>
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
                const evaluation = ruleEvaluations.get(offer.offerId)
                return (
                  <div 
                    key={offer.offerId || index}
                    className="p-3 rounded-lg bg-white/50 dark:bg-black/20 border"
                  >
                    <div className="flex justify-between items-start">
                      <div className="flex gap-3">
                        {offer.itemPictureUrl ? (
                          <img
                            src={offer.itemPictureUrl || "/placeholder.svg"}
                            alt={offer.itemTitle || 'Item'}
                            className="w-16 h-16 object-cover rounded flex-shrink-0 border"
                            crossOrigin="anonymous"
                          />
                        ) : (
                          <div className="w-16 h-16 bg-muted rounded flex items-center justify-center flex-shrink-0 border">
                            <DollarSign className="h-6 w-6 text-muted-foreground" />
                          </div>
                        )}
                        <div>
                          <p className="font-medium text-sm">{offer.itemTitle || 'Unknown Item'}</p>
                          <p className="text-xs text-muted-foreground">Item ID: {offer.itemId}</p>
                          <p className="text-xs text-muted-foreground">Offer ID: {offer.offerId}</p>
                          <p className="text-xs text-muted-foreground">Buyer: {offer.buyerUserId || 'Unknown'}</p>
                        </div>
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
                        <Button
                          size="sm"
                          variant="outline"
                          className="text-xs ml-auto border-purple-300 text-purple-700 hover:bg-purple-100 dark:border-purple-700 dark:text-purple-300 dark:hover:bg-purple-900/40"
                          onClick={() => handleApplyRule(offer)}
                          disabled={evaluatingOfferId === offer.offerId || actionInProgress === offer.offerId}
                        >
                          {evaluatingOfferId === offer.offerId ? (
                            <Loader2 className="h-3 w-3 animate-spin mr-1" />
                          ) : (
                            <Gavel className="h-3 w-3 mr-1" />
                          )}
                          Apply Rule
                        </Button>
                      </div>
                    )}

                    {/* Rule Evaluation Result */}
                    {evaluation && (
                      <div className="mt-3 p-3 rounded-lg bg-purple-100/60 dark:bg-purple-900/30 border border-purple-200 dark:border-purple-800">
                        <div className="flex items-center justify-between gap-2 flex-wrap">
                          <div className="flex items-center gap-2">
                            <span className="text-xs font-medium text-muted-foreground">Rule recommends:</span>
                            <Badge
                              className={`text-xs ${
                                evaluation.decision === 'accept'
                                  ? 'bg-green-600 text-white'
                                  : evaluation.decision === 'decline'
                                  ? 'bg-red-600 text-white'
                                  : evaluation.decision === 'counter'
                                  ? 'bg-blue-600 text-white'
                                  : 'bg-gray-400 text-white'
                              }`}
                            >
                              {evaluation.decision === 'no_match'
                                ? 'No matching rule'
                                : evaluation.decision === 'counter' && evaluation.counterPrice
                                ? `Counter at $${evaluation.counterPrice.toFixed(2)}`
                                : evaluation.decision.charAt(0).toUpperCase() + evaluation.decision.slice(1)}
                            </Badge>
                          </div>
                          {evaluation.decision !== 'no_match' && (
                            <Button
                              size="sm"
                              className="bg-purple-600 hover:bg-purple-700 text-white text-xs"
                              onClick={() => handleExecuteRule(offer, evaluation)}
                              disabled={actionInProgress === offer.offerId}
                            >
                              {actionInProgress === offer.offerId ? (
                                <Loader2 className="h-3 w-3 animate-spin mr-1" />
                              ) : (
                                <Zap className="h-3 w-3 mr-1" />
                              )}
                              Execute
                            </Button>
                          )}
                        </div>
                        <div className="flex flex-wrap gap-x-4 gap-y-1 mt-2 text-xs text-muted-foreground">
                          {evaluation.ruleName && (
                            <span>Matched: <span className="font-medium text-foreground">{evaluation.ruleName}</span></span>
                          )}
                          <span>Est. Net: <span className="font-medium text-foreground">${evaluation.estimatedNet.toFixed(2)}</span></span>
                          {evaluation.profit !== undefined && (
                            <span>Profit: <span className="font-medium text-foreground">${evaluation.profit.toFixed(2)}</span></span>
                          )}
                          {evaluation.marginPercent !== undefined && (
                            <span>Margin: <span className="font-medium text-foreground">{evaluation.marginPercent.toFixed(1)}%</span></span>
                          )}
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

      {/* Recent Sales */}
      <Card className="mb-6 border-green-200 bg-green-50/50 dark:border-green-900 dark:bg-green-950/20">
        <CardContent className="p-4">
          <div className="flex items-center gap-2 mb-3">
            <ShoppingCart className="h-4 w-4 text-green-600" />
            <span className="text-sm font-semibold text-green-700 dark:text-green-400">Recent Sales (Last 30 Days)</span>
            <Badge variant="secondary" className="text-xs">{recentSales.length} sales</Badge>
          </div>
          
          {recentSales.length === 0 ? (
            <div className="text-center py-4 text-muted-foreground">
              <p className="text-sm">No recent sales found</p>
              <p className="text-xs mt-1">Sales from the last 30 days will appear here</p>
            </div>
          ) : (
            <div className="space-y-3">
              {recentSales.slice(0, 20).map((sale, index) => (
                <div 
                  key={sale.transactionId || index}
                  className="p-3 rounded-lg bg-white/50 dark:bg-black/20 border"
                >
                  <div className="flex justify-between items-start">
                    <div className="flex gap-3">
                      {sale.pictureUrl ? (
                        <img 
                          src={sale.pictureUrl || "/placeholder.svg"} 
                          alt={sale.title}
                          className="w-16 h-16 object-cover rounded flex-shrink-0 border"
                          crossOrigin="anonymous"
                        />
                      ) : (
                        <div className="w-16 h-16 bg-muted rounded flex items-center justify-center flex-shrink-0 border">
                          <ShoppingCart className="h-6 w-6 text-muted-foreground" />
                        </div>
                      )}
                      <div>
                        <p className="font-medium text-sm">{sale.title || 'Unknown Item'}</p>
                        <p className="text-xs text-muted-foreground">Item ID: {sale.itemId}</p>
                        {sale.sku && (
                          <p className="text-xs font-mono bg-muted px-1 rounded inline-block mt-0.5">
                            SKU: {sale.sku}
                          </p>
                        )}
                        <p className="text-xs text-muted-foreground mt-1">Buyer: {sale.buyerUserId || 'Unknown'}</p>
                      </div>
                    </div>
                    <div className="text-right">
                      <p className="text-lg font-bold text-green-600">${sale.salePrice.toFixed(2)}</p>
                      <p className="text-xs text-muted-foreground">Qty: {sale.quantity}</p>
                      <Badge className="bg-green-500 text-white text-xs mt-1">
                        {sale.orderStatus || 'Sold'}
                      </Badge>
                    </div>
                  </div>
                  {sale.saleTime && (
                    <p className="text-xs text-muted-foreground mt-2">
                      Sold: {format(new Date(sale.saleTime), 'MMM d, yyyy h:mm a')}
                    </p>
                  )}
                </div>
              ))}
              {recentSales.length > 20 && (
                <p className="text-xs text-center text-muted-foreground pt-2">
                  Showing 20 of {recentSales.length} sales
                </p>
              )}
            </div>
          )}
        </CardContent>
      </Card>
    </div>
  )
}
