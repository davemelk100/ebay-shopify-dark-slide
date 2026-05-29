'use client'

import { useState, useEffect, useCallback, useRef } from 'react'
import { getEbayOffers, type EbayOffer } from '@/app/actions/ebay'
import { Card, CardContent, CardHeader, CardTitle } from '@/components/ui/card'
import { Button } from '@/components/ui/button'
import { Badge } from '@/components/ui/badge'
import { RefreshCw, Clock, DollarSign, User, MessageSquare, AlertCircle, Bell, Gavel, ChevronLeft, ChevronRight, ChevronsLeft, ChevronsRight, Package } from 'lucide-react'
import { formatDistanceToNow } from 'date-fns'
import { Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from '@/components/ui/select'

export function EbayOffers() {
  const [offers, setOffers] = useState<EbayOffer[]>([])
  const [loading, setLoading] = useState(true)
  const [error, setError] = useState<string | null>(null)
  const [lastUpdated, setLastUpdated] = useState<Date | null>(null)
  const [autoRefresh, setAutoRefresh] = useState(true)
  const [newOfferIds, setNewOfferIds] = useState<Set<string>>(new Set())
  const [page, setPage] = useState(1)
  const [itemsPerPage, setItemsPerPage] = useState(9)
  const previousOfferIds = useRef<Set<string>>(new Set())
  const isFirstLoad = useRef(true)

  const fetchOffers = useCallback(async () => {
    try {
      setLoading(true)
      setError(null)
      const result = await getEbayOffers()
      
      console.log('[v0] Offers fetch result:', result.success, 'count:', result.offers.length)
      console.log('[v0] Offer IDs received:', result.offers.map(o => o.offerId))
      console.log('[v0] Previous IDs:', Array.from(previousOfferIds.current))
      console.log('[v0] Is first load:', isFirstLoad.current)
      
      if (result.success) {
        // Detect new offers (not on first load)
        if (!isFirstLoad.current) {
          const newIds = new Set<string>()
          
          result.offers.forEach(offer => {
            if (!previousOfferIds.current.has(offer.offerId)) {
              console.log('[v0] NEW OFFER DETECTED:', offer.offerId)
              newIds.add(offer.offerId)
            }
          })
          
          console.log('[v0] New offer IDs:', Array.from(newIds))
          
          if (newIds.size > 0) {
            setNewOfferIds(newIds)
            // Play notification sound for new offers
            try {
              const audio = new Audio('/notification.mp3')
              audio.volume = 0.5
              audio.play().catch(() => {}) // Ignore autoplay restrictions
            } catch {}
            
            // Clear "new" highlight after 10 seconds
            setTimeout(() => {
              setNewOfferIds(new Set())
            }, 10000)
          }
          
          // Update previous IDs with current
          previousOfferIds.current = new Set(result.offers.map(o => o.offerId))
        } else {
          console.log('[v0] First load - setting initial offer IDs')
          previousOfferIds.current = new Set(result.offers.map(o => o.offerId))
          isFirstLoad.current = false
        }
        
        // Filter out expired offers (expirationTime in the past)
        const now = new Date()
        const activeOffers = result.offers.filter(offer => {
          if (offer.expirationTime) {
            const expDate = new Date(offer.expirationTime)
            return expDate > now
          }
          // Keep offers without expiration time
          return true
        })
        
        // Sort offers: bids first, then pending, then by creation time (newest first)
        const sortedOffers = [...activeOffers].sort((a, b) => {
          // Bids first
          if (a.offerType === 'bid' && b.offerType !== 'bid') return -1
          if (a.offerType !== 'bid' && b.offerType === 'bid') return 1
          // Then pending
          const aIsPending = a.offerStatus?.toLowerCase() === 'pending' ? 0 : 1
          const bIsPending = b.offerStatus?.toLowerCase() === 'pending' ? 0 : 1
          if (aIsPending !== bIsPending) return aIsPending - bIsPending
          return new Date(b.createdTime).getTime() - new Date(a.createdTime).getTime()
        })
        
        setOffers(sortedOffers)
        setLastUpdated(new Date())
      } else {
        setError(result.error || 'Failed to fetch offers')
      }
    } catch (err) {
      setError(err instanceof Error ? err.message : 'An error occurred')
    } finally {
      setLoading(false)
    }
  }, [])

  useEffect(() => {
    fetchOffers()
  }, [fetchOffers])

  // Auto-refresh every 10 seconds for real-time updates
  useEffect(() => {
    if (!autoRefresh) return
    
    const interval = setInterval(() => {
      fetchOffers()
    }, 10000)
    
    return () => clearInterval(interval)
  }, [autoRefresh, fetchOffers])

  const getStatusBadge = (status: string, offerType?: string) => {
    if (offerType === 'bid') {
      return <Badge variant="outline" className="bg-purple-50 text-purple-700 border-purple-200 flex items-center gap-1"><Gavel className="h-3 w-3" />Auction Bid</Badge>
    }
    switch (status?.toLowerCase()) {
      case 'pending':
        return <Badge variant="outline" className="bg-yellow-50 text-yellow-700 border-yellow-200">Pending</Badge>
      case 'accepted':
        return <Badge variant="outline" className="bg-green-50 text-green-700 border-green-200">Accepted</Badge>
      case 'declined':
        return <Badge variant="outline" className="bg-red-50 text-red-700 border-red-200">Declined</Badge>
      case 'expired':
        return <Badge variant="outline" className="bg-gray-50 text-gray-700 border-gray-200">Expired</Badge>
      case 'countered':
        return <Badge variant="outline" className="bg-blue-50 text-blue-700 border-blue-200">Countered</Badge>
      case 'active':
        return <Badge variant="outline" className="bg-green-50 text-green-700 border-green-200">Active</Badge>
      default:
        return <Badge variant="outline">{status || 'Unknown'}</Badge>
    }
  }

  // Pagination calculations
  const totalPages = Math.ceil(offers.length / itemsPerPage)
  const startIndex = (page - 1) * itemsPerPage
  const endIndex = startIndex + itemsPerPage
  const paginatedOffers = offers.slice(startIndex, endIndex)
  const startItem = offers.length > 0 ? startIndex + 1 : 0
  const endItem = Math.min(endIndex, offers.length)

  const handleItemsPerPageChange = (value: string) => {
    setItemsPerPage(Number(value))
    setPage(1)
  }

  const getPageNumbers = () => {
    const pages: (number | string)[] = []
    const maxVisiblePages = 5
    
    if (totalPages <= maxVisiblePages) {
      for (let i = 1; i <= totalPages; i++) pages.push(i)
    } else {
      if (page <= 3) {
        for (let i = 1; i <= 4; i++) pages.push(i)
        pages.push('...')
        pages.push(totalPages)
      } else if (page >= totalPages - 2) {
        pages.push(1)
        pages.push('...')
        for (let i = totalPages - 3; i <= totalPages; i++) pages.push(i)
      } else {
        pages.push(1)
        pages.push('...')
        for (let i = page - 1; i <= page + 1; i++) pages.push(i)
        pages.push('...')
        pages.push(totalPages)
      }
    }
    return pages
  }

  return (
    <Card>
      <CardHeader className="pb-3">
        <div className="flex items-center justify-between">
          <CardTitle className="flex items-center gap-2">
            <svg className="h-6 w-auto" viewBox="0 0 300 120" xmlns="http://www.w3.org/2000/svg">
              <text x="0" y="85" fontFamily="Arial, sans-serif" fontWeight="bold" fontSize="90">
                <tspan fill="#E53238">e</tspan>
                <tspan fill="#0064D2">b</tspan>
                <tspan fill="#F5AF02">a</tspan>
                <tspan fill="#86B817">y</tspan>
              </text>
            </svg>
            Offers &amp; Bids
            {newOfferIds.size > 0 && (
              <Badge className="ml-2 bg-red-500 animate-pulse flex items-center gap-1">
                <Bell className="h-3 w-3" />
                {newOfferIds.size} New!
              </Badge>
            )}
            {offers.filter(o => o.offerType === 'bid').length > 0 && (
              <Badge className="ml-2 bg-purple-500 flex items-center gap-1">
                <Gavel className="h-3 w-3" />
                {offers.filter(o => o.offerType === 'bid').length} Bids
              </Badge>
            )}
            {offers.filter(o => o.offerStatus?.toLowerCase() === 'pending' && o.offerType !== 'bid').length > 0 && (
              <Badge className="ml-2 bg-yellow-500">
                {offers.filter(o => o.offerStatus?.toLowerCase() === 'pending' && o.offerType !== 'bid').length} Pending Offers
              </Badge>
            )}
          </CardTitle>
          <div className="flex items-center gap-2">
            <label className="flex items-center gap-2 text-sm text-muted-foreground">
              <input
                type="checkbox"
                checked={autoRefresh}
                onChange={(e) => setAutoRefresh(e.target.checked)}
                className="rounded"
              />
              Auto-refresh
            </label>
            <Button 
              variant="outline" 
              size="sm" 
              onClick={fetchOffers}
              disabled={loading}
            >
              <RefreshCw className={`h-4 w-4 mr-2 ${loading ? 'animate-spin' : ''}`} />
              Refresh
            </Button>
          </div>
        </div>
        {lastUpdated && (
          <p className="text-xs text-muted-foreground mt-1">
            Last updated: {formatDistanceToNow(lastUpdated, { addSuffix: true })}
          </p>
        )}
      </CardHeader>
      <CardContent>
        {error ? (
          <div className="flex items-center gap-2 p-4 bg-destructive/10 text-destructive rounded-lg">
            <AlertCircle className="h-5 w-5" />
            <div>
              <p className="font-medium">Error fetching offers</p>
              <p className="text-sm">{error}</p>
            </div>
          </div>
        ) : loading && offers.length === 0 ? (
          <div className="flex items-center justify-center py-8">
            <RefreshCw className="h-6 w-6 animate-spin text-muted-foreground" />
            <span className="ml-2 text-muted-foreground">Loading offers...</span>
          </div>
        ) : offers.length === 0 ? (
          <div className="text-center py-8 text-muted-foreground">
            <DollarSign className="h-12 w-12 mx-auto mb-3 opacity-50" />
            <p>No offers or bids found</p>
            <p className="text-sm">Offers and auction bids will appear here in real-time</p>
          </div>
        ) : (
          <>
            {totalPages > 1 && (
              <div className="flex flex-col sm:flex-row items-center justify-between gap-4 mb-4 pb-4 border-b">
                <div className="flex items-center gap-2 text-sm text-muted-foreground">
                  <span>Show</span>
                  <Select value={String(itemsPerPage)} onValueChange={handleItemsPerPageChange}>
                    <SelectTrigger className="w-[70px] h-8">
                      <SelectValue />
                    </SelectTrigger>
                    <SelectContent>
                      <SelectItem value="6">6</SelectItem>
                      <SelectItem value="9">9</SelectItem>
                      <SelectItem value="12">12</SelectItem>
                      <SelectItem value="24">24</SelectItem>
                    </SelectContent>
                  </Select>
                  <span>per page</span>
                  <span className="ml-2">
                    Showing {startItem}-{endItem} of {offers.length}
                  </span>
                </div>
                
                <div className="flex items-center gap-1">
                  <Button
                    variant="outline"
                    size="icon"
                    className="h-8 w-8"
                    onClick={() => setPage(1)}
                    disabled={page <= 1 || loading}
                  >
                    <ChevronsLeft className="h-4 w-4" />
                  </Button>
                  <Button
                    variant="outline"
                    size="icon"
                    className="h-8 w-8"
                    onClick={() => setPage((p) => Math.max(1, p - 1))}
                    disabled={page <= 1 || loading}
                  >
                    <ChevronLeft className="h-4 w-4" />
                  </Button>
                  
                  {getPageNumbers().map((pageNum, idx) => (
                    pageNum === '...' ? (
                      <span key={`ellipsis-${idx}`} className="px-2 text-muted-foreground">...</span>
                    ) : (
                      <Button
                        key={pageNum}
                        variant={page === pageNum ? "default" : "outline"}
                        size="icon"
                        className="h-8 w-8"
                        onClick={() => setPage(pageNum as number)}
                        disabled={loading}
                      >
                        {pageNum}
                      </Button>
                    )
                  ))}
                  
                  <Button
                    variant="outline"
                    size="icon"
                    className="h-8 w-8"
                    onClick={() => setPage((p) => Math.min(totalPages, p + 1))}
                    disabled={page >= totalPages || loading}
                  >
                    <ChevronRight className="h-4 w-4" />
                  </Button>
                  <Button
                    variant="outline"
                    size="icon"
                    className="h-8 w-8"
                    onClick={() => setPage(totalPages)}
                    disabled={page >= totalPages || loading}
                  >
                    <ChevronsRight className="h-4 w-4" />
                  </Button>
                </div>
              </div>
            )}

            <div className="grid grid-cols-1 md:grid-cols-2 lg:grid-cols-3 gap-4">
              {paginatedOffers.map((offer) => (
              <div
                key={offer.offerId}
                className={`flex flex-col p-4 border rounded-lg transition-all duration-500 ${
                  newOfferIds.has(offer.offerId) 
                    ? 'bg-green-50 border-green-300 ring-2 ring-green-400 animate-pulse' 
                    : 'hover:bg-muted/50'
                }`}
              >
                <div className="flex items-start gap-3 mb-3">
                  {offer.itemPictureUrl ? (
                    <img
                      src={offer.itemPictureUrl}
                      alt={offer.itemTitle}
                      className="h-16 w-16 object-cover rounded shrink-0"
                      onError={(e) => {
                        e.currentTarget.src = ''
                        e.currentTarget.className = 'hidden'
                      }}
                    />
                  ) : (
                    <div className="h-16 w-16 bg-muted rounded flex items-center justify-center shrink-0">
                      <Package className="h-6 w-6 text-muted-foreground" />
                    </div>
                  )}
                  <div className="flex-1 min-w-0">
                    <div className="flex items-center gap-2 mb-1">
                      {getStatusBadge(offer.offerStatus, offer.offerType)}
                    </div>
                    <h4 className="font-medium text-sm line-clamp-2" title={offer.itemTitle}>
                      {offer.itemTitle || `Item ${offer.itemId}`}
                    </h4>
                    {offer.itemSku && (
                      <p className="text-xs text-muted-foreground mt-0.5">
                        SKU: {offer.itemSku}
                      </p>
                    )}
                  </div>
                </div>
                
                <div className="flex items-center gap-2 mb-2">
                  <span className="text-lg font-bold text-green-600">
                    ${offer.offerPrice.toFixed(2)}
                  </span>
                  {offer.quantity > 1 && (
                    <span className="text-sm text-muted-foreground">
                      x{offer.quantity}
                    </span>
                  )}
                  {offer.offerType === 'bid' && offer.bidCount && (
                    <span className="text-sm text-purple-600 font-medium">
                      ({offer.bidCount} {offer.bidCount === 1 ? 'bid' : 'bids'})
                    </span>
                  )}
                </div>
                
                <div className="flex flex-col gap-1 mt-auto text-xs text-muted-foreground">
                  <span className="flex items-center gap-1">
                    <User className="h-3 w-3" />
                    {offer.buyerUserId || 'Unknown Buyer'}
                  </span>
                  {offer.createdTime && (
                    <span className="flex items-center gap-1">
                      <Clock className="h-3 w-3" />
                      {formatDistanceToNow(new Date(offer.createdTime), { addSuffix: true })}
                    </span>
                  )}
                  {offer.expirationTime && (
                    <span className="flex items-center gap-1 text-orange-600">
                      <Clock className="h-3 w-3" />
                      Expires {formatDistanceToNow(new Date(offer.expirationTime), { addSuffix: true })}
                    </span>
                  )}
                </div>
                
                {offer.message && (
                  <div className="mt-2 p-2 bg-muted rounded text-sm flex items-start gap-2">
                    <MessageSquare className="h-4 w-4 mt-0.5 shrink-0" />
                    <p className="italic line-clamp-2">&quot;{offer.message}&quot;</p>
                  </div>
                )}
                
                {offer.offerStatus?.toLowerCase() === 'pending' && offer.offerType !== 'bid' && (
                  <div className="flex gap-2 mt-3 pt-3 border-t">
                    <Button size="sm" className="flex-1 bg-green-600 hover:bg-green-700" disabled>
                      Accept
                    </Button>
                    <Button size="sm" variant="outline" className="flex-1" disabled>
                      Counter
                    </Button>
                    <Button size="sm" variant="outline" className="flex-1 text-red-600 hover:text-red-700" disabled>
                      Decline
                    </Button>
                  </div>
                )}
              </div>
              ))}
            </div>
          </>
        )}
      </CardContent>
    </Card>
  )
}
