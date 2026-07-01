'use client'

import { useState, useEffect, useCallback, useRef } from 'react'
import { getEbayOffers, respondToOffer, type EbayOffer, type EbayOfferHistoryEntry } from '@/app/actions/ebay'
import { findShopifyProductsBySkus } from '@/app/actions/shopify'
import { sendBidNotificationIfMatched } from '@/app/actions/email'
import { simulateOffer, getAuditLogsForItems, type AuditLog } from '@/app/actions/rules'
import {
  isStaleServerActionError,
  reloadForStaleDeployment,
  clearStaleDeploymentGuard,
} from '@/lib/stale-deployment'
import { beginActiveBidsCritical, endActiveBidsCritical } from '@/lib/load-priority'
import { Badge } from '@/components/ui/badge'
import { Card, CardContent } from '@/components/ui/card'
import { Loader2, RefreshCw, Check, X, DollarSign, Gavel, Zap, Undo2, ExternalLink, CheckCircle2, AlertCircle, Send, History, ChevronDown } from 'lucide-react'
import { Button } from '@/components/ui/button'
import { Input } from '@/components/ui/input'
import { Textarea } from '@/components/ui/textarea'
import {
  AlertDialog,
  AlertDialogAction,
  AlertDialogCancel,
  AlertDialogContent,
  AlertDialogDescription,
  AlertDialogFooter,
  AlertDialogHeader,
  AlertDialogTitle,
} from '@/components/ui/alert-dialog'
import { format } from 'date-fns'

const POLL_INTERVAL = 60 * 1000 // Poll every 60 seconds (reduces eBay API rate-limit usage)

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
  noMatchReasons?: string[]
  // True when the offer fails on eBay (fees) but would satisfy all rules if
  // done directly off eBay with no fees.
  recommendOffEbay?: boolean
  // Full trace of every active rule that was evaluated, in priority order.
  evaluations?: {
    ruleId: number
    ruleName: string
    priority: number
    matched: boolean
    description: string
  }[]
}

// Records the outcome of an action taken on a bid (Accept/Decline/Counter),
// including which rule (if any) drove it and whether the eBay call succeeded.
interface ActionResult {
  action: 'Accept' | 'Decline' | 'Counter'
  counterPrice?: number
  success: boolean
  error?: string
  appliedViaRule: boolean
  ruleName?: string | null
  ruleDecision?: string
}

interface ShopifyMatch {
  createdAt: string
  cost: number | null
  price: number
  sku: string | null
}

type TimelineDot = 'green' | 'red' | 'blue' | 'gray'

// A normalized offer-history timeline row that can originate from either eBay's
// negotiation thread or the app's own audit log.
interface TimelineItem {
  id: string
  createdAt: string | null
  label: string
  dot: TimelineDot
  buyerOffer: number | null
  quantity: number | null
  counter: number | null
  ruleName: string | null
  estimatedNet: number | null
  buyerMessage: string | null
  sellerMessage: string | null
  errorText: string | null
}

export function SkuMatches({ onMatchCountChange }: SkuMatchesProps) {
  const [loading, setLoading] = useState(true)
  const [error, setError] = useState<string | null>(null)
  const [lastUpdated, setLastUpdated] = useState<Date | null>(null)
  const [allOffers, setAllOffers] = useState<EbayOffer[]>([])
  const [actionInProgress, setActionInProgress] = useState<string | null>(null)
  const [counterPrices, setCounterPrices] = useState<Map<string, string>>(new Map())
  // Manual counter UI: which offer's counter panel is expanded, and the seller's
  // message to the buyer for each offer.
  const [openCounterId, setOpenCounterId] = useState<string | null>(null)
  const [counterMessages, setCounterMessages] = useState<Map<string, string>>(new Map())
  // When set, the counter panel for this offer shows a confirmation summary
  // instead of the edit form. Counters can't be undone once sent, so we require
  // an explicit confirm step.
  const [confirmingCounterId, setConfirmingCounterId] = useState<string | null>(null)
  // Generic "are you sure?" confirmation for non-reversible actions (Accept,
  // Decline, and executing a rule's recommendation). When set, an alert dialog
  // is shown; confirming runs onConfirm.
  const [pendingConfirm, setPendingConfirm] = useState<{
    title: string
    description: string
    confirmLabel: string
    destructive?: boolean
    onConfirm: () => void
  } | null>(null)
  const [evaluatingOfferId, setEvaluatingOfferId] = useState<string | null>(null)
  const [ruleEvaluations, setRuleEvaluations] = useState<Map<string, RuleEvaluation>>(new Map())
  // Outcome of the last action taken on each offer, keyed by offerId. Kept after
  // the offer is removed so the user can see which rules were applied and whether
  // the action succeeded.
  const [actionResults, setActionResults] = useState<Map<string, ActionResult>>(new Map())
  const [shopifyMatches, setShopifyMatches] = useState<Map<string, ShopifyMatch>>(new Map())
  // Offer history (eBay-style timeline) per offer card. Lazily loaded from the
  // audit log when the user expands the section, keyed by offerId.
  const [openHistoryId, setOpenHistoryId] = useState<string | null>(null)
  const [historyByOffer, setHistoryByOffer] = useState<Map<string, AuditLog[]>>(new Map())
  const [historyLoadingId, setHistoryLoadingId] = useState<string | null>(null)
  const [historyErrorId, setHistoryErrorId] = useState<string | null>(null)
  // True while we're still resolving Shopify SKU matches for the current offers.
  // visibleOffers requires a confirmed Shopify match, so without this the UI would
  // briefly render "0 bids" between the eBay fetch finishing and matching completing.
  const [matching, setMatching] = useState(false)
  const pollIntervalRef = useRef<NodeJS.Timeout | null>(null)
  const previousOfferIdsRef = useRef<Set<string>>(new Set())
  // Tracks SKUs we've already looked up in Shopify (matched OR unmatched) so we don't
  // re-query the same SKU repeatedly when there is no Shopify match.
  const checkedSkusRef = useRef<Set<string>>(new Set())

  const fetchMatches = useCallback(async () => {
    setLoading(true)
    setError(null)
    
    // Claim priority on the sequential server-action queue so inventory page
    // background crawls defer until Active Bids has loaded.
    beginActiveBidsCritical()
    try {
      const allOffersResult = await getEbayOffers()
      
      if (!allOffersResult.success) {
        throw new Error(allOffersResult.error || 'Failed to fetch offers')
      }
      
      setAllOffers(allOffersResult.offers)
      
      // Initialize previous offer IDs on first load
      previousOfferIdsRef.current = new Set(allOffersResult.offers.map(o => o.offerId))
      
      setLastUpdated(new Date())
      setLoading(false)
      onMatchCountChange?.(allOffersResult.offers.length)
      // A successful server-action round-trip means the bundle is in sync, so
      // reset the reload guard — a future (genuinely new) deployment can reload.
      clearStaleDeploymentGuard()
      
    } catch (err) {
      // If a new deployment invalidated this page's server-action IDs, reload
      // to pull the new bundle instead of stranding the user on an error.
      if (isStaleServerActionError(err)) {
        reloadForStaleDeployment()
        return
      }
      setError(err instanceof Error ? err.message : 'Failed to fetch data')
      setLoading(false)
    } finally {
      endActiveBidsCritical()
    }
  }, [onMatchCountChange])

  // Load matches on mount
  useEffect(() => {
    // Request browser notification permission once on mount
    if (typeof window !== 'undefined' && 'Notification' in window && Notification.permission === 'default') {
      Notification.requestPermission()
    }
    // Skip cache for test - always fetch fresh
    fetchMatches()
  }, [fetchMatches])

  // Poll for new offers every 15 seconds
  useEffect(() => {
    const checkForOffers = async () => {
      // Don't burn eBay API calls while the tab is hidden/backgrounded.
      if (typeof document !== 'undefined' && document.hidden) {
        return
      }
      beginActiveBidsCritical()
      try {
        const allOffersResult = await getEbayOffers()
        // If the fetch failed (e.g. eBay rate-limited a poll), keep the last good
        // data on screen instead of clearing it. Overwriting with an empty/failed
        // result is what made bids appear only sporadically.
        if (!allOffersResult.success) {
          return
        }
        {
          // Check for new offers that weren't in the previous set
          const newOffers = allOffersResult.offers.filter(
            offer => !previousOfferIdsRef.current.has(offer.offerId)
          )
          
          // Show notifications and send emails for new offers (only if SKU matches Shopify)
          if (newOffers.length > 0) {
            for (const offer of newOffers) {
              // Browser notification (permission handled at browser level)
              showBidNotification(offer)
              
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
        endActiveBidsCritical()
      }
    }
    
    const initialTimeout = setTimeout(checkForOffers, 3000)
    pollIntervalRef.current = setInterval(checkForOffers, POLL_INTERVAL)

    // When the tab becomes visible again, refresh immediately so the user sees
    // up-to-date data without waiting for the next interval tick.
    const handleVisibility = () => {
      if (!document.hidden) checkForOffers()
    }
    document.addEventListener('visibilitychange', handleVisibility)

    return () => {
      clearTimeout(initialTimeout)
      if (pollIntervalRef.current) clearInterval(pollIntervalRef.current)
      document.removeEventListener('visibilitychange', handleVisibility)
    }
  }, [])

  // Look up matching Shopify product data (created date, cost, price) for each offer's SKU
  useEffect(() => {
    const skus = Array.from(
      new Set(allOffers.map(o => o.itemSku).filter((s): s is string => !!s))
    )
    // Only query SKUs we have NOT already checked. We track checked SKUs in a ref so a
    // SKU with no Shopify match isn't re-queried on every poll/render (which previously
    // caused the same lookup to fire hundreds of times in a loop).
    const missing = skus.filter(sku => !checkedSkusRef.current.has(sku))
    if (missing.length === 0) return

    // We have SKUs to resolve — mark matching in progress so the UI shows a
    // spinner instead of a premature "0 bids" while lookups are in flight.
    setMatching(true)

    // Mark as in-flight immediately so concurrent re-runs (the poll creates a
    // new allOffers array reference every tick, which re-runs this effect) don't
    // fire duplicate lookups for the same SKU.
    missing.forEach(sku => checkedSkusRef.current.add(sku))

    ;(async () => {
      // Keep Active Bids' priority while it resolves SKUs against the Shopify
      // catalog. This also warms the shared server-side catalog cache, so when
      // the Shopify inventory tab later runs its crawl it returns instantly.
      beginActiveBidsCritical()
      try {
        // Resolve ONLY the SKUs on the current bids via Shopify's variant search
        // index, batched into a couple of parallel queries. The old approach
        // crawled the entire ~3600-product catalog (sequential, ~1.3s per page),
        // which made Active Bids take over a minute even though getEbayOffers
        // itself is ~1.3s. We only ever need a handful of bid SKUs, so a targeted
        // bulk lookup keeps the server-action queue free and loads near-instantly.
        const result = await findShopifyProductsBySkus(missing)

        if (!result.success || !result.matches) {
          // Couldn't resolve the SKUs — allow a retry on the next poll.
          missing.forEach(sku => checkedSkusRef.current.delete(sku))
          return
        }

        const matches = result.matches
        const norm = (s: string | null | undefined) => (s ?? '').trim().toLowerCase()
        setShopifyMatches(prev => {
          const next = new Map(prev)
          for (const sku of missing) {
            const match = matches[norm(sku)]
            if (match) next.set(sku, match)
          }
          return next
        })
      } finally {
        setMatching(false)
        endActiveBidsCritical()
      }
    })()
  }, [allOffers])

  // Spinner while the eBay fetch is in progress. The Shopify-matching window is
  // handled by a second guard below (which also checks visibleOffers) so a
  // background poll can't blank already-displayed bids.
  if (loading) {
    return (
      <div className="flex flex-col items-center justify-center gap-3 py-12">
        <img
          src="/loading-spinner.png"
          alt="Loading"
          className="h-12 w-12 animate-spin [animation-duration:1s]"
        />
        <p className="text-sm text-muted-foreground">Fetching eBay data...</p>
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
    counterPrice?: number,
    ruleContext?: { ruleName: string | null; decision: string },
    sellerMessage?: string,
    counterQuantity?: number
  ) => {
    setActionInProgress(offerId)
    try {
      // Pass the buyer's original offer details so the action is recorded to the
      // audit log and appears in the bid & offer history thread.
      const sourceOffer = allOffers.find(o => o.offerId === offerId)
      const offerContext = sourceOffer
        ? {
            offerGross: sourceOffer.offerPrice,
            buyerHandle: sourceOffer.buyerUserId,
            quantity: sourceOffer.quantity,
            buyerMessage: sourceOffer.message,
          }
        : undefined
      const result = await respondToOffer(
        offerId,
        itemId,
        action,
        counterPrice,
        sellerMessage,
        counterQuantity,
        offerContext,
      )
      // Record the outcome (and which rule drove it, if any) so the user can see
      // what was applied and whether it succeeded.
      setActionResults(prev => new Map(prev).set(offerId, {
        action,
        counterPrice,
        success: result.success,
        error: result.error,
        appliedViaRule: !!ruleContext,
        ruleName: ruleContext?.ruleName,
        ruleDecision: ruleContext?.decision,
      }))
      if (result.success) {
        // Keep the card visible briefly so the result banner is seen, then refresh.
        setTimeout(() => {
          setAllOffers(prev => prev.filter(o => o.offerId !== offerId))
          fetchMatches()
        }, 4000)
      } else {
        setError(result.error || 'Failed to respond to offer')
      }
    } catch (err) {
      // A new deployment invalidates the loaded bundle's server-action IDs;
      // reload to fetch the new build rather than showing an unrecoverable error.
      if (isStaleServerActionError(err)) {
        reloadForStaleDeployment()
        return
      }
      const message = err instanceof Error ? err.message : 'Failed to respond to offer'
      setActionResults(prev => new Map(prev).set(offerId, {
        action,
        counterPrice,
        success: false,
        error: message,
        appliedViaRule: !!ruleContext,
        ruleName: ruleContext?.ruleName,
        ruleDecision: ruleContext?.decision,
      }))
      setError(message)
    } finally {
      setActionInProgress(null)
    }
  }

  // Step 1: validate the entered counter and show the confirmation summary.
  // Counter offers are binding and cannot be retracted once sent, so we require
  // an explicit confirm step before submitting to eBay.
  const handleReviewCounter = (offer: EbayOffer) => {
    const raw = counterPrices.get(offer.offerId)
    const price = parseFloat(raw ?? '')
    if (!raw || isNaN(price) || price <= 0) {
      setError('Enter a valid counter offer amount.')
      return
    }
    setError(null)
    setConfirmingCounterId(offer.offerId)
  }

  // Step 2: actually submit the counter offer after the user confirms.
  const handleConfirmCounter = async (offer: EbayOffer) => {
    const raw = counterPrices.get(offer.offerId)
    const price = parseFloat(raw ?? '')
    if (!raw || isNaN(price) || price <= 0) {
      setError('Enter a valid counter offer amount.')
      return
    }
    const message = counterMessages.get(offer.offerId)
    await handleOfferAction(offer.itemId, offer.offerId, 'Counter', price, undefined, message, offer.quantity)
    // Collapse the panel and clear the confirmation after submitting.
    setConfirmingCounterId(null)
    setOpenCounterId(null)
  }

  // Evaluate an offer against the active ruleset
  const handleApplyRule = async (offer: EbayOffer) => {
    setEvaluatingOfferId(offer.offerId)
    setError(null)
    try {
      // The BIN/sticker baseline is the eBay listing price. Percentage rules (e.g.
      // "90% of eBay sticker price") compare offerPrice against this. Only fall back
      // to the offer price if no listing price is available, so the percent stays valid.
      const binPrice = offer.listingPrice && offer.listingPrice > 0 ? offer.listingPrice : offer.offerPrice
      // Pass the matched Shopify cost so margin/min-profit rules can also evaluate.
      const shopifyCost = (offer.itemSku ? shopifyMatches.get(offer.itemSku)?.cost : null) ?? null
      // Pass the Shopify sticker (selling) price so net-% rules divide net by it.
      const shopifyPrice = (offer.itemSku ? shopifyMatches.get(offer.itemSku)?.price : null) ?? null
      const result = await simulateOffer(offer.offerPrice, binPrice, shopifyCost, shopifyPrice)
      if (result.success && result.result) {
        const evaluation: RuleEvaluation = {
          decision: result.result.decision,
          ruleName: result.result.ruleName,
          counterPrice: result.result.counterPrice,
          estimatedNet: result.result.feeBreakdown.estimatedNet,
          marginPercent: result.result.marginInfo?.marginPercent,
          profit: result.result.marginInfo?.profit,
          noMatchReasons: result.result.noMatchReasons,
          evaluations: result.result.evaluations,
          recommendOffEbay: result.result.recommendOffEbay,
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
      // A new deployment can invalidate the server-action IDs baked into the
      // currently-loaded page bundle, producing "Server Action ... was not found
      // on the server". Re-fetching data won't fix that — only loading the new
      // bundle will — so detect it and force a one-time full page reload.
      if (isStaleServerActionError(err)) {
        reloadForStaleDeployment()
        return
      }
      setError(err instanceof Error ? err.message : 'Failed to evaluate rule')
    } finally {
      setEvaluatingOfferId(null)
    }
  }

  // Execute the rule's recommended decision
  const handleExecuteRule = async (offer: EbayOffer, evaluation: RuleEvaluation) => {
    const ruleContext = { ruleName: evaluation.ruleName, decision: evaluation.decision }
    if (evaluation.decision === 'accept') {
      await handleOfferAction(offer.itemId, offer.offerId, 'Accept', undefined, ruleContext)
    } else if (evaluation.decision === 'decline') {
      await handleOfferAction(offer.itemId, offer.offerId, 'Decline', undefined, ruleContext)
    } else if (evaluation.decision === 'counter' && evaluation.counterPrice) {
      await handleOfferAction(offer.itemId, offer.offerId, 'Counter', evaluation.counterPrice, ruleContext, undefined, offer.quantity)
    }
  }

  // Undo a rule evaluation: clear the result and any auto-filled counter price
  const handleUndoRule = (offer: EbayOffer, evaluation: RuleEvaluation) => {
    setRuleEvaluations(prev => {
      const next = new Map(prev)
      next.delete(offer.offerId)
      return next
    })
    // Remove the counter price only if it was auto-filled by the rule
    if (evaluation.decision === 'counter' && evaluation.counterPrice) {
      const autoFilled = evaluation.counterPrice.toFixed(2)
      if (counterPrices.get(offer.offerId) === autoFilled) {
        setCounterPrices(prev => {
          const next = new Map(prev)
          next.delete(offer.offerId)
          return next
        })
      }
    }
  }

  // Toggle the eBay-style offer history timeline for a card. Lazily loads the
  // audit-log entries for this item the first time it's opened, then filters to
  // this specific offer thread (matching bestOfferId) so the timeline mirrors
  // eBay's per-thread Summary view.
  const toggleHistory = async (offer: EbayOffer) => {
    if (openHistoryId === offer.offerId) {
      setOpenHistoryId(null)
      return
    }
    setOpenHistoryId(offer.offerId)
    setHistoryErrorId(null)

    // Already loaded — just expand.
    if (historyByOffer.has(offer.offerId)) return

    setHistoryLoadingId(offer.offerId)
    // The eBay negotiation thread is already on the offer object, so the timeline
    // can render even if the audit-log lookup (which only adds app-side context)
    // fails. Only surface an error when there's no eBay thread to fall back on.
    const hasEbayThread = (offer.offerHistory?.length ?? 0) > 0
    try {
      const res = await getAuditLogsForItems([offer.itemId])
      if (res.success && res.logs) {
        // Prefer entries for this exact offer thread; fall back to all entries
        // for the item if none reference this bestOfferId (older records).
        const forThread = res.logs.filter(l => l.bestOfferId === offer.offerId)
        const logs = forThread.length > 0 ? forThread : res.logs
        setHistoryByOffer(prev => new Map(prev).set(offer.offerId, logs))
      } else if (hasEbayThread) {
        // Audit lookup failed but we still have eBay's thread — show it.
        setHistoryByOffer(prev => new Map(prev).set(offer.offerId, []))
      } else {
        setHistoryErrorId(offer.offerId)
      }
    } catch {
      if (hasEbayThread) {
        setHistoryByOffer(prev => new Map(prev).set(offer.offerId, []))
      } else {
        setHistoryErrorId(offer.offerId)
      }
    } finally {
      setHistoryLoadingId(null)
    }
  }

  // Maps an audit-log entry to an eBay-style timeline label describing what
  // action was taken (and by whom, from the seller's perspective).
  const describeHistoryEntry = (entry: AuditLog): string => {
    const dryRun = entry.isDryRun ? ' (dry run)' : ''
    switch (entry.decision) {
      case 'accept':
        return `You accepted the offer${dryRun}`
      case 'decline':
        return `You declined the offer${dryRun}`
      case 'counter':
        return `You responded with a counteroffer${dryRun}`
      case 'no_match':
        return `Evaluated — no matching rule${dryRun}`
      default:
        return `${entry.decision.charAt(0).toUpperCase() + entry.decision.slice(1)}${dryRun}`
    }
  }

  // Normalize a date-ish value (Date | string) to an ISO string, or null.
  const toIso = (v: unknown): string | null => {
    if (!v) return null
    const d = new Date(v as string)
    return isNaN(d.getTime()) ? null : d.toISOString()
  }

  // Describe an eBay-side thread entry from the seller's perspective.
  const describeEbayEntry = (
    entry: EbayOfferHistoryEntry
  ): { label: string; dot: TimelineDot } => {
    const isSellerCounter = entry.codeType === 'SellerCounterOffer'
    const isBuyerCounter = entry.codeType === 'BuyerCounterOffer'
    switch (entry.status) {
      case 'Accepted':
        return { label: 'Offer accepted', dot: 'green' }
      case 'Declined':
        return { label: 'Offer declined', dot: 'red' }
      case 'Expired':
        return { label: 'Offer expired', dot: 'gray' }
      case 'Retracted':
        return { label: 'Buyer retracted the offer', dot: 'gray' }
      case 'Countered':
        return {
          label: isSellerCounter
            ? 'You sent a counteroffer'
            : isBuyerCounter
            ? 'Buyer sent a counteroffer'
            : 'Offer countered',
          dot: 'blue',
        }
      case 'Pending':
        if (isSellerCounter) return { label: 'You sent a counteroffer (awaiting buyer)', dot: 'blue' }
        if (isBuyerCounter) return { label: 'Buyer sent a counteroffer', dot: 'blue' }
        return { label: 'Buyer made an offer', dot: 'gray' }
      default:
        return { label: entry.status || 'Offer activity', dot: 'gray' }
    }
  }

  // Build a single chronological timeline (newest first) for a card by merging
  // eBay's authoritative negotiation thread with the app's own audit entries.
  // Executed accept/decline/counter actions already appear in eBay's thread, so
  // we only add app entries that carry extra context (rule evaluations, dry runs,
  // and failures) to avoid duplicate rows.
  const buildTimeline = (offer: EbayOffer, auditLogs: AuditLog[]): TimelineItem[] => {
    const items: TimelineItem[] = []
    const hasEbayThread = (offer.offerHistory?.length ?? 0) > 0

    for (const e of offer.offerHistory ?? []) {
      const { label, dot } = describeEbayEntry(e)
      items.push({
        id: `ebay-${e.offerId}-${e.status}`,
        createdAt: toIso(e.creationTime),
        label,
        dot,
        buyerOffer: Number.isFinite(e.price) ? e.price : null,
        quantity: e.quantity ?? null,
        counter: null,
        ruleName: null,
        estimatedNet: null,
        buyerMessage: e.buyerMessage ?? null,
        sellerMessage: e.sellerMessage ?? null,
        errorText: null,
      })
    }

    for (const log of auditLogs) {
      const isExecutedAction =
        !log.isDryRun &&
        !log.apiError &&
        (log.decision === 'accept' || log.decision === 'decline' || log.decision === 'counter')
      if (isExecutedAction && hasEbayThread) continue

      const dot: TimelineDot = log.apiError
        ? 'red'
        : log.decision === 'accept'
        ? 'green'
        : log.decision === 'decline'
        ? 'red'
        : log.decision === 'counter'
        ? 'blue'
        : 'gray'

      items.push({
        id: `app-${log.id}`,
        createdAt: toIso(log.createdAt),
        label: describeHistoryEntry(log),
        dot,
        buyerOffer: log.offerGross != null ? Number(log.offerGross) : null,
        quantity: log.quantity ?? null,
        counter:
          log.counterPrice != null
            ? Number(log.counterPrice)
            : log.counterGross != null
            ? Number(log.counterGross)
            : null,
        ruleName: log.ruleName ?? null,
        estimatedNet: log.estimatedNet != null ? Number(log.estimatedNet) : null,
        buyerMessage: log.buyerMessage ?? null,
        sellerMessage: log.sellerMessage ?? null,
        errorText: log.apiError ?? null,
      })
    }

    items.sort((a, b) => {
      const ta = a.createdAt ? Date.parse(a.createdAt) : 0
      const tb = b.createdAt ? Date.parse(b.createdAt) : 0
      return tb - ta
    })
    return items
  }

  // Only show a pending item when its eBay SKU has a matching Shopify SKU.
  // The SKU is the join key between eBay and Shopify; without a match they are not
  // the same item, so the card is hidden. Compare normalized (trim +
  // case-insensitive) so trivial formatting differences don't hide a real match.
  const normSku = (s: string | null | undefined) => (s ?? '').trim().toLowerCase()
  const visibleOffers = allOffers.filter(offer => {
    if (!offer.itemSku) return false
    const shopify = shopifyMatches.get(offer.itemSku)
    return !!shopify?.sku && normSku(shopify.sku) === normSku(offer.itemSku)
  })

  // Show the spinner while the eBay fetch is in progress, or while Shopify SKU
  // matching is still resolving AND we have nothing to show yet. visibleOffers
  // requires a confirmed Shopify match, so rendering before matching finishes
  // would briefly flash "0 bids". We only block on `matching` when there are no
  // visible offers (initial load) so a background poll resolving a new SKU never
  // blanks already-displayed bids back into a spinner.
  if (loading || (matching && visibleOffers.length === 0)) {
    return (
      <div className="flex flex-col items-center justify-center gap-3 py-12">
        <img
          src="/loading-spinner.png"
          alt="Loading"
          className="h-12 w-12 animate-spin [animation-duration:1s]"
        />
        <p className="text-sm text-muted-foreground">Fetching eBay data...</p>
      </div>
    )
  }

  return (
    <div>
      {/* Active eBay Bids */}
        <Card className="mb-6 py-0 border-[#0EA5E9]/40 bg-[#0EA5E9]/10 dark:border-[#0369A1] dark:bg-[#0EA5E9]/10">
          <CardContent className="p-4">
            <div className="flex items-center gap-2 mb-3">
              <DollarSign className="h-4 w-4 fill-[#0EA5E9]/40 text-[#0369A1]" />
              <span className="text-lg font-semibold text-[#0369A1] dark:text-[#0EA5E9]">Active Bids</span>
            <Badge variant="secondary" className="text-xs">{visibleOffers.length} {visibleOffers.length === 1 ? 'bid' : 'bids'}</Badge>
          </div>
          
          {visibleOffers.length === 0 ? null : (
            <div className="space-y-3">
              {visibleOffers.map((offer, index) => {
                const evaluation = ruleEvaluations.get(offer.offerId)
                const actionResult = actionResults.get(offer.offerId)
                const shopify = offer.itemSku ? shopifyMatches.get(offer.itemSku) : undefined
                return (
                  <div 
                    key={offer.offerId || index}
                    className="p-3 rounded-lg bg-white/50 dark:bg-black/20 border"
                  >
                    <div className="flex flex-col sm:flex-row sm:justify-between sm:items-start gap-2">
                      <div className="flex flex-col sm:flex-row gap-3">
                        {offer.itemPictureUrl ? (
                          <img
                            src={offer.itemPictureUrl || "/placeholder.svg"}
                            alt={offer.itemTitle || 'Item'}
                            className="w-32 h-auto sm:w-20 sm:h-20 rounded flex-shrink-0 border object-contain bg-muted"
                            crossOrigin="anonymous"
                          />
                        ) : (
                          <div className="w-32 h-32 sm:w-20 sm:h-20 bg-muted rounded flex items-center justify-center flex-shrink-0 border">
                            <DollarSign className="h-8 w-8 sm:h-6 sm:w-6 text-muted-foreground" />
                          </div>
                        )}
                        <div className="text-left min-w-0">
                          <a
                            href={`https://www.ebay.com/itm/${offer.itemId}`}
                            target="_blank"
                            rel="noopener noreferrer"
                            className="font-bold text-lg leading-tight sm:font-medium sm:text-sm text-primary hover:text-primary/70 transition-colors inline-flex items-center gap-1"
                          >
                            {offer.itemTitle || 'Unknown Item'}
                            <ExternalLink className="h-3 w-3 flex-shrink-0" />
                          </a>
                          <p className="text-sm text-muted-foreground">Item ID: {offer.itemId}</p>
                          {offer.itemSku && (
                            <p className="text-sm text-muted-foreground flex items-center gap-1">
                              eBay SKU: <span className="font-mono bg-muted px-1 rounded">{offer.itemSku}</span>
                              {shopify?.sku && shopify.sku === offer.itemSku && (
                                <Check className="h-3 w-3 text-green-600" aria-label="SKUs match" />
                              )}
                            </p>
                          )}
                          {shopify && (
                            <p className="text-sm text-muted-foreground flex items-center gap-1">
                              Shopify SKU: <span className="font-mono bg-muted px-1 rounded">{shopify.sku || '—'}</span>
                              {shopify.sku && shopify.sku === offer.itemSku && (
                                <Check className="h-3 w-3 text-green-600" aria-label="SKUs match" />
                              )}
                            </p>
                          )}
                          <p className="text-sm text-muted-foreground">Offer ID: {offer.offerId}</p>
                          <p className="text-sm text-muted-foreground">Buyer: {offer.buyerUserId || 'Unknown'}</p>
                        </div>
                      </div>
                      <div className="text-left sm:text-right">
                        <p className="text-2xl sm:text-lg font-bold text-green-600">${offer.offerPrice.toFixed(2)}</p>
                        <Badge variant={offer.offerStatus === 'Pending' ? 'default' : 'secondary'} className="text-xs">
                          {offer.offerStatus || 'Unknown Status'}
                        </Badge>
                        <p className="text-sm text-muted-foreground mt-1">{offer.offerType}</p>
                      </div>
                    </div>

                    {/* Shopify & eBay data points */}
                    <div className="grid grid-cols-2 sm:grid-cols-5 gap-2 mt-3 pt-3 border-t text-xs text-left">
                      <div>
                        <p className="font-light text-muted-foreground">Shopify Created</p>
                        <p className="font-medium text-foreground">
                          {shopify ? format(new Date(shopify.createdAt), 'MMM d, yyyy') : '—'}
                        </p>
                      </div>
                      <div>
                        <p className="font-light text-muted-foreground">Shopify Cost</p>
                        <p className="font-medium text-foreground">
                          {shopify && shopify.cost != null ? `$${shopify.cost.toFixed(2)}` : '—'}
                        </p>
                      </div>
                      <div>
                        <p className="font-light text-muted-foreground">Shopify Price</p>
                        <p className="font-medium text-foreground">
                          {shopify ? `$${shopify.price.toFixed(2)}` : '—'}
                        </p>
                      </div>
                      <div>
                        <p className="text-muted-foreground">eBay Price</p>
                        <p className="font-medium text-foreground">
                          {offer.listingPrice != null && offer.listingPrice > 0 ? `$${offer.listingPrice.toFixed(2)}` : '—'}
                        </p>
                      </div>
                      <div>
                        <p className="text-muted-foreground">{offer.offerType === 'bid' ? 'Bid Amount' : 'Offer Amount'}</p>
                        <p className="font-medium text-foreground">${offer.offerPrice.toFixed(2)}</p>
                      </div>
                    </div>
                    
                    {/* Action Buttons */}
                    {(offer.offerStatus === 'Pending' || offer.offerStatus === 'Active' || !offer.offerStatus) && (
                      <div className="flex flex-col sm:flex-row sm:flex-wrap sm:items-center gap-2 mt-3 pt-3 border-t">
                        <Button
                          size="sm"
                          className="w-full sm:w-auto sm:min-w-[110px] sm:px-6 bg-green-600 hover:bg-green-700 text-white text-sm"
                          onClick={() =>
                            setPendingConfirm({
                              title: 'Accept this offer?',
                              description: `Accepting will sell "${offer.itemTitle || 'this item'}" to ${offer.buyerUserId || 'the buyer'} for $${offer.offerPrice.toFixed(2)}. This is binding and cannot be undone.`,
                              confirmLabel: 'Accept Offer',
                              onConfirm: () => handleOfferAction(offer.itemId, offer.offerId, 'Accept'),
                            })
                          }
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
                          className="w-full sm:w-auto sm:min-w-[110px] sm:px-6 text-sm"
                          onClick={() =>
                            setPendingConfirm({
                              title: 'Decline this offer?',
                              description: `Declining will reject ${offer.buyerUserId || 'the buyer'}'s $${offer.offerPrice.toFixed(2)} offer on "${offer.itemTitle || 'this item'}". This cannot be undone.`,
                              confirmLabel: 'Decline Offer',
                              destructive: true,
                              onConfirm: () => handleOfferAction(offer.itemId, offer.offerId, 'Decline'),
                            })
                          }
                          disabled={actionInProgress === offer.offerId}
                        >
                          {actionInProgress === offer.offerId ? (
                            <Loader2 className="h-3 w-3 animate-spin mr-1" />
                          ) : (
                            <X className="h-3 w-3 mr-1" />
                          )}
                          Decline
                        </Button>
                        <Button
                          size="sm"
                          variant="outline"
                          className="w-full sm:w-auto sm:min-w-[110px] sm:px-6 text-sm border-blue-300 text-blue-700 hover:bg-blue-100 dark:border-blue-700 dark:text-blue-300 dark:hover:bg-blue-900/40"
                          onClick={() => {
                            setConfirmingCounterId(null)
                            setOpenCounterId(prev => (prev === offer.offerId ? null : offer.offerId))
                          }}
                          disabled={actionInProgress === offer.offerId}
                          aria-expanded={openCounterId === offer.offerId}
                        >
                          <DollarSign className="h-3 w-3 mr-1" />
                          Counter
                        </Button>
                        <Button
                          size="sm"
                          variant="outline"
                          className="w-full sm:w-auto text-sm sm:ml-auto border-purple-300 text-purple-700 hover:bg-purple-100 dark:border-purple-700 dark:text-purple-300 dark:hover:bg-purple-900/40"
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

                    {/* Manual Counter Panel */}
                    {openCounterId === offer.offerId &&
                      (offer.offerStatus === 'Pending' || offer.offerStatus === 'Active' || !offer.offerStatus) && (
                      <div className="mt-3 p-3 rounded-lg bg-blue-50 dark:bg-blue-950/30 border border-blue-200 dark:border-blue-800">
                        {confirmingCounterId === offer.offerId ? (
                          // Confirmation summary — counters can't be undone once sent.
                          <div className="flex flex-col gap-3">
                            <div className="flex items-start gap-2">
                              <AlertCircle className="h-4 w-4 text-amber-600 dark:text-amber-500 mt-0.5 shrink-0" />
                              <p className="text-sm font-medium text-foreground">
                                Confirm this counter offer. Once sent, it&apos;s binding and can&apos;t be undone.
                              </p>
                            </div>
                            <dl className="rounded-md bg-background/60 border border-blue-200 dark:border-blue-800 p-2.5 text-xs">
                              <div className="flex items-center justify-between py-0.5">
                                <dt className="text-muted-foreground">Counter amount</dt>
                                <dd className="font-semibold text-foreground">
                                  ${parseFloat(counterPrices.get(offer.offerId) || '0').toFixed(2)}
                                </dd>
                              </div>
                              <div className="flex items-center justify-between py-0.5">
                                <dt className="text-muted-foreground">Quantity</dt>
                                <dd className="font-medium text-foreground">{offer.quantity}</dd>
                              </div>
                              <div className="flex items-start justify-between py-0.5 gap-3">
                                <dt className="text-muted-foreground shrink-0">Comment</dt>
                                <dd className="text-foreground text-right break-words">
                                  {counterMessages.get(offer.offerId)?.trim() || (
                                    <span className="text-muted-foreground italic">None</span>
                                  )}
                                </dd>
                              </div>
                            </dl>
                            <div className="flex items-center gap-2">
                              <Button
                                size="sm"
                                className="bg-blue-600 hover:bg-blue-700 text-white text-sm"
                                onClick={() => handleConfirmCounter(offer)}
                                disabled={actionInProgress === offer.offerId}
                              >
                                {actionInProgress === offer.offerId ? (
                                  <Loader2 className="h-3 w-3 animate-spin mr-1" />
                                ) : (
                                  <Send className="h-3 w-3 mr-1" />
                                )}
                                Confirm &amp; Send
                              </Button>
                              <Button
                                size="sm"
                                variant="ghost"
                                className="text-sm text-muted-foreground hover:text-foreground"
                                onClick={() => setConfirmingCounterId(null)}
                                disabled={actionInProgress === offer.offerId}
                              >
                                Back
                              </Button>
                            </div>
                          </div>
                        ) : (
                          <>
                            <p className="text-sm font-medium text-foreground mb-2">Send a counter offer to the buyer</p>
                            <div className="flex flex-col gap-3">
                              <div className="flex flex-col gap-1">
                                <label
                                  htmlFor={`counter-amount-${offer.offerId}`}
                                  className="text-xs font-medium text-muted-foreground"
                                >
                                  Counter amount (USD)
                                </label>
                                <div className="relative">
                                  <DollarSign className="absolute left-2 top-1/2 -translate-y-1/2 h-3.5 w-3.5 text-muted-foreground" />
                                  <Input
                                    id={`counter-amount-${offer.offerId}`}
                                    type="number"
                                    min="0"
                                    step="0.01"
                                    inputMode="decimal"
                                    placeholder={offer.offerPrice.toFixed(2)}
                                    className="pl-7 h-9 text-sm"
                                    value={counterPrices.get(offer.offerId) ?? ''}
                                    onChange={e =>
                                      setCounterPrices(prev => new Map(prev).set(offer.offerId, e.target.value))
                                    }
                                  />
                                </div>
                              </div>
                              <div className="flex flex-col gap-1">
                                <label
                                  htmlFor={`counter-message-${offer.offerId}`}
                                  className="text-xs font-medium text-muted-foreground"
                                >
                                  Comment to buyer (optional)
                                </label>
                                <Textarea
                                  id={`counter-message-${offer.offerId}`}
                                  rows={2}
                                  maxLength={250}
                                  placeholder="Add a short message to the buyer..."
                                  className="text-sm resize-none"
                                  value={counterMessages.get(offer.offerId) ?? ''}
                                  onChange={e =>
                                    setCounterMessages(prev => new Map(prev).set(offer.offerId, e.target.value))
                                  }
                                />
                              </div>
                              <div className="flex items-center gap-2">
                                <Button
                                  size="sm"
                                  className="bg-blue-600 hover:bg-blue-700 text-white text-sm"
                                  onClick={() => handleReviewCounter(offer)}
                                  disabled={actionInProgress === offer.offerId}
                                >
                                  <Send className="h-3 w-3 mr-1" />
                                  Review Counter
                                </Button>
                                <Button
                                  size="sm"
                                  variant="ghost"
                                  className="text-sm text-muted-foreground hover:text-foreground"
                                  onClick={() => setOpenCounterId(null)}
                                  disabled={actionInProgress === offer.offerId}
                                >
                                  Cancel
                                </Button>
                              </div>
                            </div>
                          </>
                        )}
                      </div>
                    )}

                    {/* Rule Evaluation Result */}
                    {evaluation && (
                      <div className="mt-3 p-3 rounded-lg bg-purple-100/60 dark:bg-purple-900/30 border border-purple-200 dark:border-purple-800">
                        <div className="flex items-center justify-between gap-2 flex-wrap">
                          <div className="flex items-center gap-2">
                            <span className="text-sm font-medium text-muted-foreground">Rule recommends:</span>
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
                            <div className="flex items-center gap-2">
                              <Button
                                size="sm"
                                className="bg-purple-600 hover:bg-purple-700 text-white text-sm"
                                onClick={() => {
                                  const actionLabel =
                                    evaluation.decision === 'counter' && evaluation.counterPrice
                                      ? `counter at $${evaluation.counterPrice.toFixed(2)}`
                                      : evaluation.decision
                                  setPendingConfirm({
                                    title: 'Execute rule recommendation?',
                                    description: `This will ${actionLabel} ${offer.buyerUserId || 'the buyer'}'s offer on "${offer.itemTitle || 'this item'}"${evaluation.ruleName ? ` based on the "${evaluation.ruleName}" rule` : ''}. This is binding and cannot be undone.`,
                                    confirmLabel: 'Execute',
                                    destructive: evaluation.decision === 'decline',
                                    onConfirm: () => handleExecuteRule(offer, evaluation),
                                  })
                                }}
                                disabled={actionInProgress === offer.offerId}
                              >
                                {actionInProgress === offer.offerId ? (
                                  <Loader2 className="h-3 w-3 animate-spin mr-1" />
                                ) : (
                                  <Zap className="h-3 w-3 mr-1" />
                                )}
                                Execute
                              </Button>
                              <Button
                                size="sm"
                                variant="ghost"
                                className="text-sm text-muted-foreground hover:text-foreground"
                                onClick={() => handleUndoRule(offer, evaluation)}
                                disabled={actionInProgress === offer.offerId}
                              >
                                <Undo2 className="h-3 w-3 mr-1" />
                                Undo
                              </Button>
                            </div>
                          )}
                          {evaluation.decision === 'no_match' && (
                            <Button
                              size="sm"
                              variant="ghost"
                              className="text-sm text-muted-foreground hover:text-foreground"
                              onClick={() => handleUndoRule(offer, evaluation)}
                            >
                              <Undo2 className="h-3 w-3 mr-1" />
                              Undo
                            </Button>
                          )}
                        </div>
                        {evaluation.recommendOffEbay &&
                          (evaluation.decision === 'counter' || evaluation.decision === 'decline') && (
                            <div className="mt-2 flex items-start gap-2 rounded-md bg-amber-100/70 dark:bg-amber-900/30 border border-amber-300 dark:border-amber-800 p-2">
                              <ExternalLink className="h-3.5 w-3.5 text-amber-700 dark:text-amber-400 mt-0.5 flex-shrink-0" />
                              <p className="text-sm text-amber-900 dark:text-amber-200">
                                <span className="font-medium">Consider moving this deal off eBay.</span>{' '}
                                This offer of ${offer.offerPrice.toFixed(2)} fails your rules on eBay
                                because of marketplace fees, but it would meet all of them if completed
                                directly with no fees.
                              </p>
                            </div>
                          )}
                        <div className="flex flex-wrap gap-x-4 gap-y-1 mt-2 text-xs text-muted-foreground">
                          {evaluation.ruleName && (evaluation.decision === 'accept' || evaluation.decision === 'counter') && (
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
                        {evaluation.evaluations && evaluation.evaluations.length > 0 && (
                          <div className="mt-2 pt-2 border-t border-purple-200 dark:border-purple-800">
                            <p className="text-sm font-medium text-muted-foreground mb-1">
                              Rules processed ({evaluation.evaluations.filter(e => e.matched).length}/{evaluation.evaluations.length} matched):
                            </p>
                            <ul className="space-y-1">
                              {evaluation.evaluations.map((ev) => (
                                <li key={ev.ruleId} className="flex items-start gap-1.5 text-xs text-muted-foreground">
                                  {ev.matched ? (
                                    <Check className="h-3.5 w-3.5 text-green-600 mt-0.5 flex-shrink-0" />
                                  ) : (
                                    <X className="h-3.5 w-3.5 text-red-500 mt-0.5 flex-shrink-0" />
                                  )}
                                  <span>{ev.description}</span>
                                </li>
                              ))}
                            </ul>
                          </div>
                        )}
                      </div>
                    )}
                    {/* Action Result: shows the action taken, which rule (if any) drove it, and outcome */}
                    {actionResult && (
                      <div
                        className={`mt-3 p-3 rounded-lg border ${
                          actionResult.success
                            ? 'bg-green-50 border-green-200 dark:bg-green-950/30 dark:border-green-900'
                            : 'bg-red-50 border-red-200 dark:bg-red-950/30 dark:border-red-900'
                        }`}
                        role="status"
                      >
                        <div className="flex items-start gap-2">
                          {actionResult.success ? (
                            <CheckCircle2 className="h-4 w-4 text-green-600 dark:text-green-400 mt-0.5 flex-shrink-0" />
                          ) : (
                            <AlertCircle className="h-4 w-4 text-red-600 dark:text-red-400 mt-0.5 flex-shrink-0" />
                          )}
                          <div className="text-xs">
                            <p
                              className={`font-medium ${
                                actionResult.success
                                  ? 'text-green-700 dark:text-green-300'
                                  : 'text-red-700 dark:text-red-300'
                              }`}
                            >
                              {actionResult.action === 'Counter'
                                ? `Counter${actionResult.counterPrice ? ` at $${actionResult.counterPrice.toFixed(2)}` : ''}`
                                : actionResult.action}
                              {actionResult.success ? ' applied successfully' : ' failed to apply'}
                            </p>
                            <p className="text-muted-foreground mt-1">
                              {actionResult.appliedViaRule ? (
                                <>
                                  Rule applied:{' '}
                                  <span className="font-medium text-foreground">
                                    {actionResult.ruleName || 'Active ruleset'}
                                  </span>
                                  {actionResult.ruleDecision ? ` (${actionResult.ruleDecision})` : ''}
                                </>
                              ) : (
                                'Applied manually (no rule)'
                              )}
                            </p>
                            {!actionResult.success && actionResult.error && (
                              <p className="text-red-600 dark:text-red-400 mt-1">{actionResult.error}</p>
                            )}
                          </div>
                        </div>
                      </div>
                    )}
                    
                    {offer.createdTime && (
                      <p className="text-sm text-muted-foreground mt-2">
                        Placed: {format(new Date(offer.createdTime), 'MMM d, h:mm a')}
                      </p>
                    )}

                    {offer.expirationTime && (
                      <p className="text-sm text-muted-foreground mt-2">
                        Expires: {format(new Date(offer.expirationTime), 'MMM d, h:mm a')}
                      </p>
                    )}

                    {/* Offer history (eBay-style timeline) */}
                    <div className="mt-3 pt-3 border-t">
                      <button
                        type="button"
                        onClick={() => toggleHistory(offer)}
                        className="flex items-center gap-1.5 text-sm font-medium text-muted-foreground hover:text-foreground transition-colors"
                        aria-expanded={openHistoryId === offer.offerId}
                      >
                        <History className="h-3.5 w-3.5" />
                        Offer history
                        <ChevronDown
                          className={`h-3.5 w-3.5 transition-transform ${
                            openHistoryId === offer.offerId ? 'rotate-180' : ''
                          }`}
                        />
                      </button>

                      {openHistoryId === offer.offerId && (() => {
                        const timeline = buildTimeline(offer, historyByOffer.get(offer.offerId) ?? [])
                        return (
                        <div className="mt-2">
                          {historyLoadingId === offer.offerId ? (
                            <div className="flex items-center gap-2 text-xs text-muted-foreground py-2">
                              <Loader2 className="h-3.5 w-3.5 animate-spin" />
                              Loading history...
                            </div>
                          ) : historyErrorId === offer.offerId ? (
                            <p className="text-sm text-red-600 py-2">Couldn&apos;t load offer history.</p>
                          ) : timeline.length === 0 ? (
                            <p className="text-sm text-muted-foreground py-2">
                              No recorded activity yet. Actions you take on this offer will appear here.
                            </p>
                          ) : (
                            <ol className="relative border-l border-muted-foreground/20 pl-4 space-y-3">
                              {timeline.map((entry) => (
                                  <li key={entry.id} className="relative">
                                    <span
                                      className={`absolute -left-[21px] top-1 h-2.5 w-2.5 rounded-full border-2 border-background ${
                                        entry.dot === 'green'
                                          ? 'bg-green-500'
                                          : entry.dot === 'red'
                                          ? 'bg-red-500'
                                          : entry.dot === 'blue'
                                          ? 'bg-blue-500'
                                          : 'bg-muted-foreground/40'
                                      }`}
                                      aria-hidden="true"
                                    />
                                    <div className="flex items-start justify-between gap-2">
                                      <p className="text-sm font-medium text-foreground">
                                        {entry.label}
                                      </p>
                                      {entry.createdAt && (
                                        <p className="text-[11px] text-muted-foreground whitespace-nowrap">
                                          {format(new Date(entry.createdAt), 'MMM d, yyyy h:mm a')}
                                        </p>
                                      )}
                                    </div>
                                    <div className="mt-1 grid grid-cols-1 sm:grid-cols-2 gap-x-4 gap-y-0.5 text-[11px] text-muted-foreground">
                                      {entry.buyerOffer != null && (
                                        <span>
                                          Buyer offer:{' '}
                                          <span className="font-medium text-foreground">
                                            ${entry.buyerOffer.toFixed(2)}
                                          </span>
                                          {entry.quantity != null && ` (${entry.quantity} × $${entry.buyerOffer.toFixed(2)})`}
                                        </span>
                                      )}
                                      {entry.counter != null && (
                                        <span>
                                          Counter price:{' '}
                                          <span className="font-medium text-foreground">
                                            ${entry.counter.toFixed(2)}
                                          </span>
                                        </span>
                                      )}
                                      {entry.ruleName && (
                                        <span>
                                          Rule: <span className="font-medium text-foreground">{entry.ruleName}</span>
                                        </span>
                                      )}
                                      {entry.estimatedNet != null && (
                                        <span>
                                          Est. net:{' '}
                                          <span className="font-medium text-foreground">
                                            ${entry.estimatedNet.toFixed(2)}
                                          </span>
                                        </span>
                                      )}
                                    </div>
                                    {entry.buyerMessage && (
                                      <p className="mt-1 text-[11px] text-muted-foreground">
                                        <span className="font-medium text-foreground">Buyer:</span> &ldquo;{entry.buyerMessage}&rdquo;
                                      </p>
                                    )}
                                    {entry.sellerMessage && (
                                      <p className="mt-0.5 text-[11px] text-muted-foreground">
                                        <span className="font-medium text-foreground">You:</span> &ldquo;{entry.sellerMessage}&rdquo;
                                      </p>
                                    )}
                                    {entry.errorText && (
                                      <p className="mt-0.5 text-[11px] text-red-600">Failed: {entry.errorText}</p>
                                    )}
                                  </li>
                              ))}
                            </ol>
                          )}
                        </div>
                        )
                      })()}
                    </div>
                  </div>
                )
              })}
            </div>
          )}
        </CardContent>
      </Card>

      {/* Confirmation dialog for binding actions (Accept / Decline / Execute) */}
      <AlertDialog
        open={!!pendingConfirm}
        onOpenChange={(open) => {
          if (!open) setPendingConfirm(null)
        }}
      >
        <AlertDialogContent>
          <AlertDialogHeader>
            <AlertDialogTitle>{pendingConfirm?.title}</AlertDialogTitle>
            <AlertDialogDescription>{pendingConfirm?.description}</AlertDialogDescription>
          </AlertDialogHeader>
          <AlertDialogFooter>
            <AlertDialogCancel>Cancel</AlertDialogCancel>
            <AlertDialogAction
              className={
                pendingConfirm?.destructive
                  ? 'bg-destructive text-white hover:bg-destructive/90'
                  : undefined
              }
              onClick={() => {
                pendingConfirm?.onConfirm()
                setPendingConfirm(null)
              }}
            >
              {pendingConfirm?.confirmLabel}
            </AlertDialogAction>
          </AlertDialogFooter>
        </AlertDialogContent>
      </AlertDialog>
    </div>
  )
}
