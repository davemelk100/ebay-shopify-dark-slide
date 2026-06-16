import { NextRequest, NextResponse } from 'next/server'
import { createHash, timingSafeEqual } from 'crypto'
import { db } from '@/lib/db'
import { rules, feeProfiles, auditLog, rulesetVersions } from '@/lib/db/schema'
import { eq, desc, and } from 'drizzle-orm'
import { evaluateOffer } from '@/lib/fee-calculator'
import { findShopifyProductBySku } from '@/app/actions/shopify'
import { getEbayItemDetails } from '@/app/actions/ebay'
import { sendBidNotificationToAllUsers, type ShopifyMatchInfo } from '@/app/actions/email'
import { SHARED_RULES_OWNER_ID } from '@/lib/shared-rules'

/**
 * Constant-time comparison of two strings to avoid timing attacks.
 */
function safeEqual(a: string, b: string): boolean {
  const bufA = Buffer.from(a)
  const bufB = Buffer.from(b)
  if (bufA.length !== bufB.length) return false
  return timingSafeEqual(bufA, bufB)
}

/**
 * Verify an incoming webhook POST. We no longer trust a client-supplied
 * X-User-ID header. Instead the caller must present the shared verification
 * token (configured as EBAY_NOTIFICATION_VERIFICATION_TOKEN) via either:
 *   - the `x-ebay-verification-token` header, or
 *   - a `?token=` query-string parameter (used when registering the URL with eBay).
 * Returns true only when a token is configured AND it matches.
 */
function isVerifiedRequest(request: NextRequest): boolean {
  const expected = process.env.EBAY_NOTIFICATION_VERIFICATION_TOKEN
  if (!expected) {
    // Fail closed: if no token is configured, reject everything.
    console.error('[v0] EBAY_NOTIFICATION_VERIFICATION_TOKEN is not configured; rejecting webhook')
    return false
  }
  const headerToken = request.headers.get('x-ebay-verification-token')
  const queryToken = request.nextUrl.searchParams.get('token')
  const provided = headerToken || queryToken || ''
  return provided.length > 0 && safeEqual(provided, expected)
}

/**
 * Resolve the owning user for a notification on the server side, never from a
 * client header. Maps the eBay seller id to a user when EBAY_SELLER_USER_MAP is
 * configured (format: "sellerId1:userId1,sellerId2:userId2"); otherwise falls
 * back to DEFAULT_USER_ID for single-owner setups.
 */
function resolveUserId(sellerId: string): string | null {
  const map = process.env.EBAY_SELLER_USER_MAP
  if (map && sellerId) {
    for (const pair of map.split(',')) {
      const [seller, user] = pair.split(':').map((s) => s.trim())
      if (seller && user && seller.toLowerCase() === sellerId.toLowerCase()) {
        return user
      }
    }
  }
  return process.env.DEFAULT_USER_ID || null
}

// eBay Platform Notifications endpoint
// This handles incoming SOAP/XML notifications for Best Offers

interface ParsedNotification {
  notificationType: string
  bestOfferId: string
  itemId: string
  buyerUserId: string
  buyerMessage: string
  threadId: string
  offerPrice: number
  quantity: number
  binPrice: number
  sellerId: string
  correlationId: string
}

function parseEbayNotification(xml: string): ParsedNotification | null {
  try {
    // Extract key fields from eBay SOAP notification
    // This is a simplified parser - production would use a proper XML parser
    
    const getTagValue = (tag: string) => {
      const regex = new RegExp(`<${tag}[^>]*>([^<]*)</${tag}>`, 'i')
      const match = xml.match(regex)
      return match ? match[1].trim() : ''
    }

    const getNestedValue = (parent: string, child: string) => {
      const parentRegex = new RegExp(`<${parent}[^>]*>([\\s\\S]*?)</${parent}>`, 'i')
      const parentMatch = xml.match(parentRegex)
      if (!parentMatch) return ''
      const childRegex = new RegExp(`<${child}[^>]*>([^<]*)</${child}>`, 'i')
      const childMatch = parentMatch[1].match(childRegex)
      return childMatch ? childMatch[1].trim() : ''
    }

    const notificationType = getTagValue('NotificationEventName')
    
    // Only process BestOffer notifications
    if (!notificationType.includes('BestOffer')) {
      return null
    }

    return {
      notificationType,
      bestOfferId: getTagValue('BestOfferID'),
      itemId: getTagValue('ItemID'),
      buyerUserId: getNestedValue('Buyer', 'UserID'),
      buyerMessage: getNestedValue('BestOffer', 'BuyerMessage'),
      // Opportunistic: eBay doesn't document this on Trading API notifications,
      // but capture it if a payload ever includes it.
      threadId: getTagValue('ThreadID') || getTagValue('ThreadId'),
      offerPrice: parseFloat(getNestedValue('BestOffer', 'Price') || '0'),
      quantity: parseInt(getNestedValue('BestOffer', 'Quantity') || '1', 10),
      binPrice: parseFloat(getNestedValue('Item', 'BuyItNowPrice') || getNestedValue('Item', 'CurrentPrice') || '0'),
      sellerId: getNestedValue('Seller', 'UserID'),
      correlationId: getTagValue('CorrelationID'),
    }
  } catch {
    return null
  }
}

async function respondToOffer(
  bestOfferId: string,
  action: 'Accept' | 'Decline' | 'Counter',
  counterPrice?: number
): Promise<{ success: boolean; response?: string; error?: string }> {
  // This would make the actual eBay API call
  // For now, we'll simulate the response
  
  const ebayToken = process.env.EBAY_AUTH_TOKEN
  const ebayEndpoint = process.env.EBAY_API_ENDPOINT || 'https://api.ebay.com/ws/api.dll'

  if (!ebayToken) {
    return { success: false, error: 'EBAY_AUTH_TOKEN not configured' }
  }

  // Build the SOAP request
  const soapAction = action === 'Accept' 
    ? 'RespondToBestOffer'
    : action === 'Decline'
    ? 'RespondToBestOffer'
    : 'RespondToBestOffer'

  const actionValue = action === 'Accept' ? 'Accept' : action === 'Decline' ? 'Decline' : 'Counter'

  const requestBody = `<?xml version="1.0" encoding="utf-8"?>
<RespondToBestOfferRequest xmlns="urn:ebay:apis:eBLBaseComponents">
  <RequesterCredentials>
    <eBayAuthToken>${ebayToken}</eBayAuthToken>
  </RequesterCredentials>
  <BestOfferID>${bestOfferId}</BestOfferID>
  <Action>${actionValue}</Action>
  ${counterPrice ? `<CounterOfferPrice currencyID="USD">${counterPrice.toFixed(2)}</CounterOfferPrice>` : ''}
</RespondToBestOfferRequest>`

  try {
    const response = await fetch(ebayEndpoint, {
      method: 'POST',
      headers: {
        'Content-Type': 'text/xml',
        'X-EBAY-API-SITEID': '0',
        'X-EBAY-API-COMPATIBILITY-LEVEL': '967',
        'X-EBAY-API-CALL-NAME': soapAction,
      },
      body: requestBody,
    })

    const responseText = await response.text()
    
    if (responseText.includes('<Ack>Success</Ack>') || responseText.includes('<Ack>Warning</Ack>')) {
      return { success: true, response: responseText }
    } else {
      const errorMatch = responseText.match(/<ShortMessage>([^<]+)<\/ShortMessage>/)
      return { 
        success: false, 
        error: errorMatch ? errorMatch[1] : 'Unknown eBay API error',
        response: responseText 
      }
    }
  } catch (error) {
    return { 
      success: false, 
      error: error instanceof Error ? error.message : 'Network error' 
    }
  }
}

export async function POST(request: NextRequest) {
  const correlationId = crypto.randomUUID()

  // Reject any request that does not present the shared verification token.
  if (!isVerifiedRequest(request)) {
    return NextResponse.json({ error: 'Unauthorized' }, { status: 401 })
  }

  try {
    const body = await request.text()
    
    // Parse the eBay notification
    const notification = parseEbayNotification(body)
    
    if (!notification) {
      return NextResponse.json(
        { error: 'Invalid or unsupported notification' },
        { status: 400 }
      )
    }

    // Resolve the owning user server-side from the seller id in the payload.
    // Never trust a client-supplied user id header.
    const userId = resolveUserId(notification.sellerId)

    if (!userId) {
      return NextResponse.json(
        { error: 'User not found for seller' },
        { status: 404 }
      )
    }

    // Get the active ruleset version. Rules are shared across all accounts, so
    // we always read the published ruleset owned by SHARED_RULES_OWNER_ID
    // (sourced from sam@legacycardz.net), regardless of which seller the offer
    // belongs to. The resulting audit log is still recorded under that seller.
    const [latestVersion] = await db
      .select()
      .from(rulesetVersions)
      .where(and(eq(rulesetVersions.userId, SHARED_RULES_OWNER_ID), eq(rulesetVersions.isPublished, true)))
      .orderBy(desc(rulesetVersions.version))
      .limit(1)

    if (!latestVersion) {
      // No published rules, log and skip
      await db.insert(auditLog).values({
        bestOfferId: notification.bestOfferId,
        itemId: notification.itemId,
        buyerHandle: notification.buyerUserId,
        buyerMessage: notification.buyerMessage || null,
        threadId: notification.threadId || null,
        quantity: notification.quantity,
        offerGross: notification.offerPrice.toString(),
        binGross: notification.binPrice.toString(),
        feeProfileSnapshot: {},
        configVersion: 0,
        decision: 'no_match',
        correlationId,
        isDryRun: true,
        userId,
      })

      // Still notify users of the incoming bid even when no rules are set up.
      try {
        await sendBidNotificationToAllUsers({
          itemTitle: `Item ${notification.itemId}`,
          itemId: notification.itemId,
          itemSku: null,
          bidPrice: notification.offerPrice,
          bidderUserId: notification.buyerUserId,
          offerType: 'best_offer',
        })
      } catch (emailErr) {
        console.error('[v0] Failed to send bid notifications to users:', emailErr)
      }

      return NextResponse.json({ status: 'no_rules_configured' })
    }

    // Parse the stored rules and fee profile
    const storedRules = latestVersion.rulesSnapshot as Array<{
      id: number
      name: string
      priority: number
      isActive: boolean
      conditionType: string
      conditionOperator: string
      conditionValue: string
      actionType: string
      counterFormula: string | null
      counterValue: string | null
    }>

    const storedFeeProfile = latestVersion.feeProfileSnapshot as {
      id: number
      name: string
      isActive: boolean
      fixedPerTransaction: string
      tier1Rate: string
      tier1Cap: string
      tier2Rate: string
      trsFvfDiscount: string
    }

    // Try to get Shopify cost for this item's SKU. Also capture the item title,
    // SKU, and matched Shopify product so we can email all users about the bid.
    let shopifyCost: number | null = null
    let itemTitle = ''
    let itemSku: string | null = null
    let shopifyMatch: ShopifyMatchInfo | null = null
    try {
      // First get the eBay item details to find the SKU
      const ebayItem = await getEbayItemDetails(notification.itemId)
      if (ebayItem.success && ebayItem.item) {
        itemTitle = ebayItem.item.title
        itemSku = ebayItem.item.sku
        if (ebayItem.item.sku) {
          // Look up the Shopify product by SKU
          const shopifyResult = await findShopifyProductBySku(ebayItem.item.sku)
          if (shopifyResult.success && shopifyResult.product) {
            const variant = shopifyResult.product.variants.find(v => v.sku === ebayItem.item?.sku)
            shopifyCost = variant?.cost ?? null
            if (variant) {
              shopifyMatch = {
                productTitle: shopifyResult.product.title,
                productId: shopifyResult.product.id,
                price: variant.price,
                cost: variant.cost ?? null,
                inventoryQuantity: variant.inventoryQuantity,
              }
            }
          }
        }
      }
    } catch {
      // Silently continue without cost data if lookup fails
    }

    // Evaluate the offer against rules (now with optional Shopify cost)
    const result = evaluateOffer(
      notification.offerPrice,
      notification.binPrice,
      storedRules,
      storedFeeProfile,
      shopifyCost
    )

    // Check if we're in dry run mode
    // In production, this would be stored per-user
    const isDryRun = process.env.DRY_RUN_MODE === 'true'

    let apiResponse: { success: boolean; response?: string; error?: string } | null = null

    // Execute the action if not in dry run mode
    if (!isDryRun && result.decision !== 'no_match') {
      const action = result.decision === 'accept' 
        ? 'Accept' 
        : result.decision === 'decline' 
        ? 'Decline' 
        : 'Counter'
      
      apiResponse = await respondToOffer(
        notification.bestOfferId,
        action,
        result.counterPrice
      )
    }

    // Log the decision
    const decision = isDryRun && result.decision !== 'no_match'
      ? `would_have_${result.decision}`
      : result.decision

    await db.insert(auditLog).values({
      bestOfferId: notification.bestOfferId,
      itemId: notification.itemId,
      buyerHandle: notification.buyerUserId,
      buyerMessage: notification.buyerMessage || null,
      threadId: notification.threadId || null,
      quantity: notification.quantity,
      offerGross: notification.offerPrice.toString(),
      binGross: notification.binPrice.toString(),
      counterGross: result.counterPrice?.toString(),
      feeProfileSnapshot: storedFeeProfile,
      fvfRaw: result.feeBreakdown.fvfRaw.toString(),
      fvfAfterTrs: result.feeBreakdown.fvfAfterTrs.toString(),
      fixedFee: result.feeBreakdown.fixedFee.toString(),
      feesTotal: result.feeBreakdown.totalFees.toString(),
      estimatedNet: result.feeBreakdown.estimatedNet.toString(),
      ruleId: result.matchedRule?.id,
      ruleName: result.matchedRule?.name,
      configVersion: latestVersion.version,
      decision,
      counterPrice: result.counterPrice?.toString(),
      apiResponse: apiResponse ? apiResponse : undefined,
      apiError: apiResponse?.error,
      correlationId,
      isDryRun,
      userId,
    })

    // Notify every registered user of the new bid, server-side, so alerts are
    // delivered regardless of who has the app open. Never let an email failure
    // fail the webhook.
    try {
      await sendBidNotificationToAllUsers(
        {
          itemTitle: itemTitle || `Item ${notification.itemId}`,
          itemId: notification.itemId,
          itemSku,
          bidPrice: notification.offerPrice,
          bidderUserId: notification.buyerUserId,
          offerType: 'best_offer',
        },
        shopifyMatch,
      )
    } catch (emailErr) {
      console.error('[v0] Failed to send bid notifications to users:', emailErr)
    }

    return NextResponse.json({
      status: 'processed',
      decision,
      correlationId,
      isDryRun,
      ...(result.counterPrice && { counterPrice: result.counterPrice }),
    })

  } catch (error) {
    console.error('Error processing notification:', error)
    return NextResponse.json(
      { error: 'Internal server error', correlationId },
      { status: 500 }
    )
  }
}

// eBay sends a GET request to validate the endpoint. For challenge-based
// validation (used by eBay's notification subscriptions), it includes a
// `challenge_code`; we must respond with
// sha256(challengeCode + verificationToken + endpointUrl).
export async function GET(request: NextRequest) {
  const challengeCode = request.nextUrl.searchParams.get('challenge_code')
  const verificationToken = process.env.EBAY_NOTIFICATION_VERIFICATION_TOKEN

  if (challengeCode) {
    if (!verificationToken) {
      return NextResponse.json(
        { error: 'EBAY_NOTIFICATION_VERIFICATION_TOKEN not configured' },
        { status: 500 },
      )
    }
    // The endpoint URL must match exactly what is registered with eBay.
    const endpointUrl =
      process.env.EBAY_NOTIFICATION_ENDPOINT_URL ||
      `${request.nextUrl.origin}${request.nextUrl.pathname}`

    const hash = createHash('sha256')
    hash.update(challengeCode)
    hash.update(verificationToken)
    hash.update(endpointUrl)
    const challengeResponse = hash.digest('hex')

    return NextResponse.json({ challengeResponse })
  }

  return NextResponse.json({ status: 'ok', service: 'ebay-offer-automation' })
}
