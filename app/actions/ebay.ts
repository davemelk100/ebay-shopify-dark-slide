'use server'

import { auth } from '@/lib/auth'
import { headers } from 'next/headers'
import { db } from '@/lib/db'
import { sales as salesTable, auditLog } from '@/lib/db/schema'
import { desc, eq, sql } from 'drizzle-orm'
import {
  extractTagValue,
  extractAllItems as parseAllItems,
  extractItemInfoFromInventory as parseItemInfoFromInventory,
  extractBidsFromInventory as parseBidsFromInventory,
} from '@/lib/ebay/parsers'

export interface EbayListing {
  itemId: string
  title: string
  sku: string | null
  currentPrice: number
  currency: string
  quantity: number
  quantitySold: number
  listingType: string
  bestOfferEnabled: boolean
  pictureUrl: string | null
  viewItemUrl: string
  watchCount: number
  startTime: string
  endTime: string
  listingStatus: string
}

export interface EbayInventoryResponse {
  success: boolean
  items: EbayListing[]
  totalCount: number
  error?: string
}

async function getUserId() {
  const session = await auth.api.getSession({ headers: await headers() })
  if (!session?.user) throw new Error('Unauthorized')
  return session.user.id
}

// In-memory cache for refreshed token (in production, store in DB)
let cachedAccessToken: string | null = null
let tokenExpiresAt: number | null = null

// Refresh OAuth token using refresh token
async function refreshAccessToken(): Promise<string | null> {
  const refreshToken = process.env.EBAY_REFRESH_TOKEN
  const appId = process.env.EBAY_APP_ID
  const certId = process.env.EBAY_CERT_ID
  const env = process.env.EBAY_ENV || 'sandbox'
  
  if (!refreshToken || !appId || !certId) {
    console.log('[v0] Missing credentials for token refresh')
    return null
  }
  
  const tokenUrl = env === 'production'
    ? 'https://api.ebay.com/identity/v1/oauth2/token'
    : 'https://api.sandbox.ebay.com/identity/v1/oauth2/token'
  
  const credentials = Buffer.from(`${appId}:${certId}`).toString('base64')
  
  try {
    const response = await fetch(tokenUrl, {
      method: 'POST',
      headers: {
        'Content-Type': 'application/x-www-form-urlencoded',
        'Authorization': `Basic ${credentials}`,
      },
      body: new URLSearchParams({
        grant_type: 'refresh_token',
        refresh_token: refreshToken,
        scope: 'https://api.ebay.com/oauth/api_scope https://api.ebay.com/oauth/api_scope/sell.inventory https://api.ebay.com/oauth/api_scope/sell.marketing https://api.ebay.com/oauth/api_scope/sell.account https://api.ebay.com/oauth/api_scope/sell.fulfillment',
      }).toString(),
    })
    
    const data = await response.json()
    
    if (data.access_token) {
      cachedAccessToken = data.access_token
      // Token typically expires in 2 hours, cache for 1.5 hours
      tokenExpiresAt = Date.now() + (data.expires_in ? (data.expires_in - 300) * 1000 : 5400000)
      return data.access_token
    } else {
      console.log('[v0] Token refresh failed:', JSON.stringify(data))
      return null
    }
  } catch (error) {
    console.log('[v0] Token refresh error:', error)
    return null
  }
}

// Get valid access token (refresh if needed)
async function getValidAccessToken(): Promise<string | null> {
  // Check if we have a cached token that's still valid
  if (cachedAccessToken && tokenExpiresAt && Date.now() < tokenExpiresAt) {
    return cachedAccessToken
  }
  
  // Try to refresh the token
  return await refreshAccessToken()
}

function buildEbayHeaders(callName: string, accessToken?: string) {
  const baseHeaders: Record<string, string> = {
    'Content-Type': 'text/xml',
    'X-EBAY-API-SITEID': process.env.EBAY_SITE_ID || '0',
    'X-EBAY-API-COMPATIBILITY-LEVEL': process.env.EBAY_COMPAT_LEVEL || '967',
    'X-EBAY-API-CALL-NAME': callName,
    'X-EBAY-API-APP-NAME': process.env.EBAY_APP_ID || '',
    'X-EBAY-API-DEV-NAME': process.env.EBAY_DEV_ID || '',
    'X-EBAY-API-CERT-NAME': process.env.EBAY_CERT_ID || '',
  }
  
  // If we have an OAuth access token, add IAF header
  if (accessToken) {
    baseHeaders['X-EBAY-API-IAF-TOKEN'] = accessToken
  }
  
  return baseHeaders
}

// Detect if token is OAuth (starts with v^1) or Auth'n'Auth (longer base64)
function isOAuthToken(token: string): boolean {
  return token.startsWith('v^1') || token.startsWith('v^2')
}

function getEbayEndpoint() {
  const env = process.env.EBAY_ENV || 'sandbox'
  return env === 'production'
    ? 'https://api.ebay.com/ws/api.dll'
    : 'https://api.sandbox.ebay.com/ws/api.dll'
}

function extractAllItems(xml: string): EbayListing[] {
  return parseAllItems(xml)
}

export async function getEbayInventory(pageNumber: number = 1, entriesPerPage: number = 25): Promise<EbayInventoryResponse> {
  await getUserId() // Ensure user is authenticated
  
  const ebayToken = process.env.EBAY_AUTH_TOKEN
  
  if (!ebayToken) {
    return { success: false, items: [], totalCount: 0, error: 'EBAY_AUTH_TOKEN not configured' }
  }
  
  const useOAuth = isOAuthToken(ebayToken)
  
  // For OAuth, get a fresh access token using the refresh token
  let accessToken: string | undefined
  if (useOAuth) {
    const freshToken = await getValidAccessToken()
    if (!freshToken) {
      return { success: false, items: [], totalCount: 0, error: 'Failed to refresh eBay access token. Please check your refresh token.' }
    }
    accessToken = freshToken
  }
  
  // For OAuth tokens, don't include RequesterCredentials in XML - use header instead
  const requestBody = useOAuth 
    ? `<?xml version="1.0" encoding="utf-8"?>
<GetMyeBaySellingRequest xmlns="urn:ebay:apis:eBLBaseComponents">
  <ActiveList>
    <Include>true</Include>
    <Pagination>
      <EntriesPerPage>${entriesPerPage}</EntriesPerPage>
      <PageNumber>${pageNumber}</PageNumber>
    </Pagination>
    <Sort>TimeLeft</Sort>
  </ActiveList>
  <DetailLevel>ReturnAll</DetailLevel>
</GetMyeBaySellingRequest>`
    : `<?xml version="1.0" encoding="utf-8"?>
<GetMyeBaySellingRequest xmlns="urn:ebay:apis:eBLBaseComponents">
  <RequesterCredentials>
    <eBayAuthToken>${ebayToken}</eBayAuthToken>
  </RequesterCredentials>
  <ActiveList>
    <Include>true</Include>
    <Pagination>
      <EntriesPerPage>${entriesPerPage}</EntriesPerPage>
      <PageNumber>${pageNumber}</PageNumber>
    </Pagination>
    <Sort>TimeLeft</Sort>
  </ActiveList>
  <DetailLevel>ReturnAll</DetailLevel>
</GetMyeBaySellingRequest>`

  try {
    const response = await fetch(getEbayEndpoint(), {
      method: 'POST',
      headers: buildEbayHeaders('GetMyeBaySelling', accessToken),
      body: requestBody,
    })
    
    const responseText = await response.text()
    
    // Check for errors
    if (responseText.includes('<Ack>Failure</Ack>')) {
      const errorMatch = responseText.match(/<ShortMessage>([^<]+)<\/ShortMessage>/)
      const longErrorMatch = responseText.match(/<LongMessage>([^<]+)<\/LongMessage>/)
      const error = longErrorMatch?.[1] || errorMatch?.[1] || 'Unknown eBay API error'
      return { success: false, items: [], totalCount: 0, error }
    }
    
    // Parse items
    const allItems = extractAllItems(responseText)
    
    // Get total count
    const totalMatch = responseText.match(/<TotalNumberOfEntries>(\d+)<\/TotalNumberOfEntries>/i)
    const totalCount = totalMatch ? parseInt(totalMatch[1], 10) : allItems.length
    
    // eBay API sometimes returns more items than requested, so we slice to the requested amount
    // The API handles server-side pagination, but we ensure we only return entriesPerPage items
    const items = allItems.slice(0, entriesPerPage)
    
    return { success: true, items, totalCount }
    
  } catch (error) {
    return { 
      success: false, 
      items: [], 
      totalCount: 0, 
      error: error instanceof Error ? error.message : 'Network error fetching eBay inventory' 
    }
  }
}

// Short-lived cache + in-flight de-duplication for the full inventory crawl,
// so repeated callers (the inventory page plus any re-mounts) share one crawl
// instead of each kicking off their own serialized multi-page fetch.
const ALL_INVENTORY_TTL = 60 * 1000 // 60s
let allInventoryCache: { data: EbayInventoryResponse; expiresAt: number } | null = null
let allInventoryInFlight: Promise<EbayInventoryResponse> | null = null

async function crawlAllEbayInventory(): Promise<EbayInventoryResponse> {
  const PAGE_SIZE = 200 // eBay GetMyeBaySelling max entries per page
  const first = await getEbayInventory(1, PAGE_SIZE)

  if (!first.success) {
    return first
  }

  const all = [...first.items]
  const totalCount = first.totalCount
  const totalPages = Math.ceil(totalCount / PAGE_SIZE)

  for (let p = 2; p <= totalPages; p++) {
    const res = await getEbayInventory(p, PAGE_SIZE)
    if (!res.success) break
    all.push(...res.items)
  }

  return { success: true, items: all, totalCount }
}

// Fetch the entire active inventory in a single server action by paging
// server-side. This collapses what used to be many serialized client->server
// round trips into one request, so it no longer floods Next.js's server-action
// queue and block other requests (including the fast initial preview).
export async function getAllEbayInventory(): Promise<EbayInventoryResponse> {
  if (allInventoryCache && allInventoryCache.expiresAt > Date.now()) {
    return allInventoryCache.data
  }

  if (allInventoryInFlight) {
    return allInventoryInFlight
  }

  allInventoryInFlight = crawlAllEbayInventory()
  try {
    const data = await allInventoryInFlight
    if (data.success) {
      allInventoryCache = { data, expiresAt: Date.now() + ALL_INVENTORY_TTL }
    }
    return data
  } finally {
    allInventoryInFlight = null
  }
}

// A single entry in eBay's own Best Offer negotiation thread for a listing.
// Unlike the app's audit log (which only records actions THIS app took), this
// comes straight from eBay's GetBestOffers response and includes the full
// back-and-forth: the buyer's original offer, seller/buyer counteroffers, and
// terminal states (accepted/declined/expired/retracted) — regardless of whether
// the app was involved.
export interface EbayOfferHistoryEntry {
  offerId: string
  price: number
  quantity: number
  status: string // Pending, Accepted, Declined, Expired, Countered, Retracted, ...
  codeType: string // BestOffer, SellerCounterOffer, BuyerCounterOffer
  buyerUserId: string
  creationTime: string
  expirationTime: string
  buyerMessage?: string
  sellerMessage?: string
}

export interface EbayOffer {
  offerId: string
  itemId: string
  itemTitle: string
  itemSku: string | null
  itemPictureUrl: string | null
  offerPrice: number
  currency: string
  quantity: number
  buyerUserId: string
  offerStatus: string
  expirationTime: string
  createdTime: string
  bestOfferCodeType: string
  offerType: 'best_offer' | 'bid' // Distinguish between Best Offer and Auction Bid
  bidCount?: number
  listingPrice?: number // The item's eBay listing/current price (asking price)
  message?: string
  // Full eBay-side negotiation thread for this listing (best offers only).
  offerHistory?: EbayOfferHistoryEntry[]
}

export interface EbayOffersResponse {
  success: boolean
  offers: EbayOffer[]
  totalCount: number
  error?: string
}

// Build a map of itemId -> { picture URL, sku, title } from all items in a GetMyeBaySelling response
function extractItemInfoFromInventory(xml: string): Map<string, { picture: string | null; sku: string | null; title: string | null; price: number | null }> {
  return parseItemInfoFromInventory(xml)
}

// Fetch a single item's picture URL and SKU via the GetItem Trading API call.
// Used as a fallback when the GetMyeBaySelling / GetBestOffers responses omit them.
type ItemInfo = { picture: string | null; sku: string | null; title: string | null; price: number | null }

// In-memory cache for GetItem results. A listing's picture, SKU, title, and price
// are effectively static, so there's no reason to re-fetch them on every 15s poll.
// Caching collapses the per-item GetItem calls (the biggest rate-limit multiplier)
// down to roughly one call per item per TTL window instead of one per poll.
const ITEM_INFO_TTL_MS = 6 * 60 * 60 * 1000 // 6 hours
const itemInfoCache = new Map<string, { info: ItemInfo; expires: number }>()

async function fetchItemInfo(
  itemId: string,
  ebayToken: string,
  useOAuth: boolean,
  accessToken?: string
): Promise<ItemInfo> {
  const cached = itemInfoCache.get(itemId)
  if (cached && cached.expires > Date.now()) {
    return cached.info
  }

  const info = await fetchItemInfoUncached(itemId, ebayToken, useOAuth, accessToken)

  // Only cache a successful lookup (at least one field resolved). Caching an
  // all-null failure would hide the item until the TTL expired.
  if (info.picture || info.sku || info.title || info.price != null) {
    itemInfoCache.set(itemId, { info, expires: Date.now() + ITEM_INFO_TTL_MS })
  }

  return info
}

async function fetchItemInfoUncached(
  itemId: string,
  ebayToken: string,
  useOAuth: boolean,
  accessToken?: string
): Promise<ItemInfo> {
  try {
    const requestBody = useOAuth
      ? `<?xml version="1.0" encoding="utf-8"?>
<GetItemRequest xmlns="urn:ebay:apis:eBLBaseComponents">
  <ItemID>${itemId}</ItemID>
  <DetailLevel>ReturnAll</DetailLevel>
  <OutputSelector>Item.Title</OutputSelector>
  <OutputSelector>Item.SKU</OutputSelector>
  <OutputSelector>Item.PictureDetails.GalleryURL</OutputSelector>
  <OutputSelector>Item.PictureDetails.PictureURL</OutputSelector>
  <OutputSelector>Item.SellingStatus.CurrentPrice</OutputSelector>
  <OutputSelector>Item.BuyItNowPrice</OutputSelector>
  <OutputSelector>Item.StartPrice</OutputSelector>
</GetItemRequest>`
      : `<?xml version="1.0" encoding="utf-8"?>
<GetItemRequest xmlns="urn:ebay:apis:eBLBaseComponents">
  <RequesterCredentials>
    <eBayAuthToken>${ebayToken}</eBayAuthToken>
  </RequesterCredentials>
  <ItemID>${itemId}</ItemID>
  <DetailLevel>ReturnAll</DetailLevel>
  <OutputSelector>Item.Title</OutputSelector>
  <OutputSelector>Item.SKU</OutputSelector>
  <OutputSelector>Item.PictureDetails.GalleryURL</OutputSelector>
  <OutputSelector>Item.PictureDetails.PictureURL</OutputSelector>
  <OutputSelector>Item.SellingStatus.CurrentPrice</OutputSelector>
  <OutputSelector>Item.BuyItNowPrice</OutputSelector>
  <OutputSelector>Item.StartPrice</OutputSelector>
</GetItemRequest>`

    const response = await fetch(getEbayEndpoint(), {
      method: 'POST',
      headers: buildEbayHeaders('GetItem', accessToken),
      body: requestBody,
    })

    const text = await response.text()
    if (text.includes('<Ack>Failure</Ack>')) {
      return { picture: null, sku: null, title: null, price: null }
    }

    const picMatch = text.match(/<GalleryURL>([^<]+)<\/GalleryURL>/i) ||
                     text.match(/<PictureURL>([^<]+)<\/PictureURL>/i)
    const skuMatch = text.match(/<SKU>([^<]+)<\/SKU>/i)
    const titleMatch = text.match(/<Title>([^<]+)<\/Title>/i)
    // Listing price: current price (SellingStatus) first, then BuyItNow, then StartPrice.
    const priceMatch =
      text.match(/<SellingStatus>[\s\S]*?<CurrentPrice[^>]*>([^<]+)<\/CurrentPrice>/i) ||
      text.match(/<BuyItNowPrice[^>]*>([^<]+)<\/BuyItNowPrice>/i) ||
      text.match(/<StartPrice[^>]*>([^<]+)<\/StartPrice>/i)
    const price = priceMatch ? parseFloat(priceMatch[1]) : null
    return {
      picture: picMatch ? picMatch[1].trim() : null,
      sku: skuMatch ? skuMatch[1].trim() : null,
      title: titleMatch ? titleMatch[1].trim() : null,
      price: price != null && !Number.isNaN(price) ? price : null,
    }
  } catch {
    return { picture: null, sku: null, title: null, price: null }
  }
}

// Extract bids from auction listings in GetMyeBaySelling response
function extractBidsFromInventory(xml: string): EbayOffer[] {
  return parseBidsFromInventory(xml)
}

// Get Best Offers and Bids
export async function getEbayOffers(): Promise<EbayOffersResponse> {
  await getUserId()
  
  const ebayToken = process.env.EBAY_AUTH_TOKEN
  
  if (!ebayToken) {
    return { success: false, offers: [], totalCount: 0, error: 'EBAY_AUTH_TOKEN not configured' }
  }
  
  const useOAuth = isOAuthToken(ebayToken)
  
  let accessToken: string | undefined
  if (useOAuth) {
    const freshToken = await getValidAccessToken()
    if (!freshToken) {
      return { success: false, offers: [], totalCount: 0, error: 'Failed to refresh eBay access token' }
    }
    accessToken = freshToken
  }

  try {
    // Fetch Best Offers using GetBestOffers API (without ItemID to get all)
    const bestOffersRequestBody = useOAuth 
      ? `<?xml version="1.0" encoding="utf-8"?>
<GetBestOffersRequest xmlns="urn:ebay:apis:eBLBaseComponents">
  <BestOfferStatus>All</BestOfferStatus>
</GetBestOffersRequest>`
      : `<?xml version="1.0" encoding="utf-8"?>
<GetBestOffersRequest xmlns="urn:ebay:apis:eBLBaseComponents">
  <RequesterCredentials>
    <eBayAuthToken>${ebayToken}</eBayAuthToken>
  </RequesterCredentials>
  <BestOfferStatus>All</BestOfferStatus>
</GetBestOffersRequest>`

    // Build the inventory (active listings) request body up front so we can fire
    // it concurrently with GetBestOffers. These two calls are independent — the
    // inventory call is the slow one (ReturnAll on up to 200 listings) — so
    // running them in parallel roughly halves the base wait for Active Bids.
    const inventoryRequestBody = useOAuth
      ? `<?xml version="1.0" encoding="utf-8"?>
<GetMyeBaySellingRequest xmlns="urn:ebay:apis:eBLBaseComponents">
  <ActiveList>
    <Include>true</Include>
    <Pagination>
      <EntriesPerPage>200</EntriesPerPage>
      <PageNumber>1</PageNumber>
    </Pagination>
  </ActiveList>
  <DetailLevel>ReturnAll</DetailLevel>
</GetMyeBaySellingRequest>`
      : `<?xml version="1.0" encoding="utf-8"?>
<GetMyeBaySellingRequest xmlns="urn:ebay:apis:eBLBaseComponents">
  <RequesterCredentials>
    <eBayAuthToken>${ebayToken}</eBayAuthToken>
  </RequesterCredentials>
  <ActiveList>
    <Include>true</Include>
    <Pagination>
      <EntriesPerPage>200</EntriesPerPage>
      <PageNumber>1</PageNumber>
    </Pagination>
  </ActiveList>
  <DetailLevel>ReturnAll</DetailLevel>
</GetMyeBaySellingRequest>`

    // Kick off both requests concurrently.
    const bestOffersPromise = fetch(getEbayEndpoint(), {
      method: 'POST',
      headers: buildEbayHeaders('GetBestOffers', accessToken),
      body: bestOffersRequestBody,
    })
    const inventoryPromise = fetch(getEbayEndpoint(), {
      method: 'POST',
      headers: buildEbayHeaders('GetMyeBaySelling', accessToken),
      body: inventoryRequestBody,
    })
    // If GetBestOffers fails below we return early without awaiting this promise.
    // Attach a no-op catch so an in-flight rejection isn't reported as unhandled.
    inventoryPromise.catch(() => {})

    const bestOffersResponse = await bestOffersPromise
    const bestOffersText = await bestOffersResponse.text()

    const allOffers: EbayOffer[] = []
    // The complete eBay Best Offer thread per listing (every offer/counter/terminal
    // state), used to populate each card's "Offer history" timeline. We collect
    // ALL offers here — not just the live Pending ones pushed into allOffers.
    const historyByItem = new Map<string, EbayOfferHistoryEntry[]>()

    // Helper to surface eBay's own error message from a response body.
    const extractEbayError = (xml: string): string | null => {
      const m = xml.match(/<LongMessage>([^<]+)<\/LongMessage>/i) ||
                xml.match(/<ShortMessage>([^<]+)<\/ShortMessage>/i)
      return m ? m[1].trim() : null
    }

    // Detect a genuine API failure on the Best Offers call. GetBestOffers is the
    // primary source of offers, so a Failure here means the data is incomplete.
    // We must NOT report this as an empty success — the 15s poller would then
    // overwrite the user's currently-displayed bids with an empty list, which is
    // exactly what made bids "show only sporadically". Return failure instead so
    // the client keeps the last good data.
    const bestOffersFailed = bestOffersText.includes('<Ack>Failure</Ack>')
    if (bestOffersFailed) {
      const ebayError = extractEbayError(bestOffersText)
      return {
        success: false,
        offers: [],
        totalCount: 0,
        error: ebayError || 'eBay GetBestOffers request failed (possibly rate-limited). Keeping previous results.',
      }
    }

    // Parse Best Offers from response
    {
      // The response contains one <ItemBestOffers> block PER LISTING, each with its
      // own <ItemID> and one or more <BestOffer> entries. Iterate per listing so each
      // listing's offers are tagged with the correct itemId (matching the whole
      // <ItemBestOffersArray> and reusing the first ItemID would merge every listing).
      const perItemRegex = /<ItemBestOffers>([\s\S]*?)<\/ItemBestOffers>/gi
      const itemSections: string[] = []
      let itemSectionMatch
      while ((itemSectionMatch = perItemRegex.exec(bestOffersText)) !== null) {
        itemSections.push(itemSectionMatch[1])
      }
      // Fallback: if the per-item wrapper isn't present, treat the whole array as one section.
      if (itemSections.length === 0) {
        const arrMatch = bestOffersText.match(/<ItemBestOffersArray>([\s\S]*?)<\/ItemBestOffersArray>/i)
        if (arrMatch) itemSections.push(arrMatch[1])
      }

      for (const itemSection of itemSections) {
          // Get item details
          const itemIdMatch = itemSection.match(/<ItemID>([^<]+)<\/ItemID>/i)
          const itemId = itemIdMatch ? itemIdMatch[1] : ''
          
          // Parse each best offer
          const offerRegex = /<BestOffer>([\s\S]*?)<\/BestOffer>/gi
          let offerMatch
          
          while ((offerMatch = offerRegex.exec(itemSection)) !== null) {
            const offerXml = offerMatch[1]
            
            const getVal = (tag: string) => {
              const r = new RegExp(`<${tag}[^>]*>([^<]*)</${tag}>`, 'i')
              const m = offerXml.match(r)
              return m ? m[1].trim() : ''
            }
            
            const getNestedVal = (parent: string, child: string) => {
              const parentRegex = new RegExp(`<${parent}[^>]*>([\\s\\S]*?)</${parent}>`, 'i')
              const parentMatch = offerXml.match(parentRegex)
              if (!parentMatch) return ''
              const childRegex = new RegExp(`<${child}[^>]*>([^<]*)</${child}>`, 'i')
              const childMatch = parentMatch[1].match(childRegex)
              return childMatch ? childMatch[1].trim() : ''
            }
            
            const offer: EbayOffer = {
              offerId: getVal('BestOfferID'),
              itemId: itemId,
              itemTitle: getVal('Title') || `Item ${itemId}`,
              itemSku: getVal('SKU') || null,
              itemPictureUrl: null,
              offerPrice: parseFloat(getVal('Price') || '0'),
              currency: 'USD',
              quantity: parseInt(getVal('Quantity') || '1', 10),
              buyerUserId: getNestedVal('Buyer', 'UserID'),
              offerStatus: getVal('Status'),
              expirationTime: getVal('ExpirationTime'),
              createdTime: getVal('CreationTime'),
              bestOfferCodeType: getVal('BestOfferCodeType'),
              offerType: 'best_offer',
              message: getVal('BuyerMessage') || undefined,
            }

            // Record EVERY parsed offer into the per-item negotiation thread,
            // regardless of status, so the "Offer history" timeline reflects the
            // real eBay back-and-forth even when the app never acted on it.
            if (offer.offerId && itemId) {
              const entry: EbayOfferHistoryEntry = {
                offerId: offer.offerId,
                price: offer.offerPrice,
                quantity: offer.quantity,
                status: offer.offerStatus,
                codeType: offer.bestOfferCodeType,
                buyerUserId: offer.buyerUserId,
                creationTime: offer.createdTime,
                expirationTime: offer.expirationTime,
                buyerMessage: offer.message,
                sellerMessage: getVal('SellerMessage') || undefined,
              }
              const arr = historyByItem.get(itemId)
              if (arr) arr.push(entry)
              else historyByItem.set(itemId, [entry])
            }

            // eBay returns a buyer's actionable Best Offer with status "Pending"
            // (awaiting the seller's response). Accepted/Declined/Expired/Countered/
            // Retracted offers are negotiation history, not live/actionable offers.
            if (offer.offerId && offer.offerStatus.startsWith('Pending')) {
              allOffers.push(offer)
            }
          }
      }
    }
    
    // Also get auction bids from inventory. This request was already started
    // concurrently with GetBestOffers above; await its result here.
    const inventoryResponse = await inventoryPromise
    const inventoryText = await inventoryResponse.text()

    // A failure on the inventory call means auction bids and item enrichment
    // (pictures, SKUs, titles, listing prices) are incomplete. Treat it as a
    // failure so the client retains its last good data instead of flashing a
    // partial/empty list.
    if (inventoryText.includes('<Ack>Failure</Ack>')) {
      const ebayError = extractEbayError(inventoryText)
      return {
        success: false,
        offers: [],
        totalCount: 0,
        error: ebayError || 'eBay GetMyeBaySelling request failed (possibly rate-limited). Keeping previous results.',
      }
    }

    {
      const auctionBids = extractBidsFromInventory(inventoryText)
      allOffers.push(...auctionBids)
    }

    // Only ONE card per listing (Item ID). A listing can return an entire active
    // Best Offer negotiation thread (multiple Pending counter-offers, each a unique
    // offerId). Collapse each listing to its single most recent offer.
    {
      const latestByItem = new Map<string, EbayOffer>()
      for (const offer of allOffers) {
        const existing = latestByItem.get(offer.itemId)
        if (!existing) {
          latestByItem.set(offer.itemId, offer)
          continue
        }
        const offerTime = Date.parse(offer.createdTime || '') || 0
        const existingTime = Date.parse(existing.createdTime || '') || 0
        // Prefer newer createdTime; fall back to higher offerId (eBay IDs increment).
        const isNewer = offerTime !== existingTime
          ? offerTime > existingTime
          : Number(offer.offerId) > Number(existing.offerId)
        if (isNewer) latestByItem.set(offer.itemId, offer)
      }
      allOffers.length = 0
      allOffers.push(...latestByItem.values())
    }

    // Attach each listing's full Best Offer negotiation thread (newest first) to
    // its surviving card so the UI can render real offer history.
    for (const offer of allOffers) {
      const hist = historyByItem.get(offer.itemId)
      if (hist && hist.length > 0) {
        offer.offerHistory = [...hist].sort(
          (a, b) => (Date.parse(b.creationTime || '') || 0) - (Date.parse(a.creationTime || '') || 0)
        )
      }
    }

    // Build a map of itemId -> { picture, sku, title } from the active inventory listings,
    // then backfill any offers (e.g. Best Offers) that are missing them.
    const isPlaceholderTitle = (offer: EbayOffer) =>
      !offer.itemTitle || offer.itemTitle === `Item ${offer.itemId}` || offer.itemTitle === 'Unknown Item'
    const itemInfoMap = extractItemInfoFromInventory(inventoryText)
    for (const offer of allOffers) {
      const info = offer.itemId ? itemInfoMap.get(offer.itemId) : undefined
      if (info) {
        if (!offer.itemPictureUrl && info.picture) offer.itemPictureUrl = info.picture
        if (!offer.itemSku && info.sku) offer.itemSku = info.sku
        if (isPlaceholderTitle(offer) && info.title) offer.itemTitle = info.title
        if ((offer.listingPrice == null || offer.listingPrice === 0) && info.price != null) offer.listingPrice = info.price
      }
    }

    // For any offers still missing a picture, SKU, title, or listing price, fetch them
    // directly via GetItem. Best Offer listings often aren't in the active inventory
    // page, so GetItem is the reliable source for their eBay listing price.
    // De-duplicate by itemId so we only make one call per unique item.
    const missingItemIds = Array.from(
      new Set(allOffers.filter(o => (!o.itemPictureUrl || !o.itemSku || isPlaceholderTitle(o) || o.listingPrice == null || o.listingPrice === 0) && o.itemId).map(o => o.itemId))
    )
    if (missingItemIds.length > 0) {
      const fetched = await Promise.all(
        missingItemIds.map(async (itemId) => ({
          itemId,
          info: await fetchItemInfo(itemId, ebayToken, useOAuth, accessToken),
        }))
      )
      const fetchedMap = new Map(fetched.map(f => [f.itemId, f.info]))
      for (const offer of allOffers) {
        const info = fetchedMap.get(offer.itemId)
        if (info) {
          if (!offer.itemPictureUrl && info.picture) offer.itemPictureUrl = info.picture
          if (!offer.itemSku && info.sku) offer.itemSku = info.sku
          if (isPlaceholderTitle(offer) && info.title) offer.itemTitle = info.title
          if ((offer.listingPrice == null || offer.listingPrice === 0) && info.price != null) offer.listingPrice = info.price
        }
      }
    }

    return { success: true, offers: allOffers, totalCount: allOffers.length }
    
  } catch (error) {
    return {
      success: false,
      offers: [],
      totalCount: 0,
      error: error instanceof Error ? error.message : 'Network error fetching offers'
    }
  }
}

// Get item IDs that have active/pending Best Offers or auction bids
export async function getItemsWithActiveOffers(): Promise<{ 
  success: boolean
  itemIds: string[]
  error?: string 
}> {
  try {
    const result = await getEbayOffers()
    
    if (!result.success) {
      return { success: false, itemIds: [], error: result.error }
    }
    
    // Filter for active/pending offers only
    const activeStatuses = ['Active', 'Pending', 'active', 'pending', '']
    const activeOffers = result.offers.filter(offer => 
      activeStatuses.includes(offer.offerStatus) || offer.offerType === 'bid'
    )
    
    // Get unique item IDs
    const itemIds = [...new Set(activeOffers.map(offer => offer.itemId))]
    
    return { success: true, itemIds }
  } catch (error) {
    return { 
      success: false, 
      itemIds: [], 
      error: error instanceof Error ? error.message : 'Unknown error' 
    }
  }
}

// Get a single item's details
export async function getEbayItem(itemId: string): Promise<{ success: boolean; item?: EbayListing; error?: string }> {
  await getUserId()
  
  const ebayToken = process.env.EBAY_AUTH_TOKEN
  
  if (!ebayToken) {
    return { success: false, error: 'EBAY_AUTH_TOKEN not configured' }
  }
  
  const useOAuth = isOAuthToken(ebayToken)
  
  // For OAuth, get a fresh access token using the refresh token
  let accessToken: string | undefined
  if (useOAuth) {
    const freshToken = await getValidAccessToken()
    if (!freshToken) {
      return { success: false, error: 'Failed to refresh eBay access token' }
    }
    accessToken = freshToken
  }
  
  const requestBody = useOAuth
    ? `<?xml version="1.0" encoding="utf-8"?>
<GetItemRequest xmlns="urn:ebay:apis:eBLBaseComponents">
  <ItemID>${itemId}</ItemID>
  <DetailLevel>ReturnAll</DetailLevel>
</GetItemRequest>`
    : `<?xml version="1.0" encoding="utf-8"?>
<GetItemRequest xmlns="urn:ebay:apis:eBLBaseComponents">
  <RequesterCredentials>
    <eBayAuthToken>${ebayToken}</eBayAuthToken>
  </RequesterCredentials>
  <ItemID>${itemId}</ItemID>
  <DetailLevel>ReturnAll</DetailLevel>
</GetItemRequest>`

  try {
    const response = await fetch(getEbayEndpoint(), {
      method: 'POST',
      headers: buildEbayHeaders('GetItem', accessToken),
      body: requestBody,
    })
    
    const responseText = await response.text()
    
    if (responseText.includes('<Ack>Failure</Ack>')) {
      const errorMatch = responseText.match(/<LongMessage>([^<]+)<\/LongMessage>/)
      return { success: false, error: errorMatch?.[1] || 'Unknown error' }
    }
    
    const items = extractAllItems(responseText)
    
    if (items.length > 0) {
      return { success: true, item: items[0] }
    }
    
    return { success: false, error: 'Item not found' }
    
  } catch (error) {
    return { 
      success: false, 
      error: error instanceof Error ? error.message : 'Network error' 
    }
  }
}

// Recent transaction/sale interface
export interface EbaySale {
  transactionId: string
  itemId: string
  title: string
  sku: string | null
  salePrice: number
  quantity: number
  buyerUserId: string
  saleTime: string
  orderStatus: string
  pictureUrl: string | null
}

export interface EbaySalesResponse {
  success: boolean
  sales: EbaySale[]
  totalCount: number
  error?: string
}

// Get recent sales/transactions
export async function getEbaySales(): Promise<EbaySalesResponse> {
  const userId = await getUserId()
  
  const ebayToken = process.env.EBAY_AUTH_TOKEN
  
  if (!ebayToken) {
    return { success: false, sales: [], totalCount: 0, error: 'EBAY_AUTH_TOKEN not configured' }
  }
  
  const useOAuth = isOAuthToken(ebayToken)
  
  let accessToken: string | undefined
  if (useOAuth) {
    const freshToken = await getValidAccessToken()
    if (!freshToken) {
      return { success: false, sales: [], totalCount: 0, error: 'Failed to refresh eBay access token' }
    }
    accessToken = freshToken
  }
  
  // Use GetMyeBaySelling with SoldList to get recent sales
  const requestBody = useOAuth
    ? `<?xml version="1.0" encoding="utf-8"?>
<GetMyeBaySellingRequest xmlns="urn:ebay:apis:eBLBaseComponents">
  <ActiveList>
    <Include>false</Include>
  </ActiveList>
  <SoldList>
    <Include>true</Include>
    <DurationInDays>30</DurationInDays>
    <Pagination>
      <EntriesPerPage>50</EntriesPerPage>
      <PageNumber>1</PageNumber>
    </Pagination>
    <Sort>EndTimeDescending</Sort>
  </SoldList>
  <OutputSelector>SoldList.ItemArray.Item.ItemID</OutputSelector>
  <OutputSelector>SoldList.ItemArray.Item.Title</OutputSelector>
  <OutputSelector>SoldList.ItemArray.Item.SKU</OutputSelector>
  <OutputSelector>SoldList.ItemArray.Item.SellingStatus</OutputSelector>
  <OutputSelector>SoldList.ItemArray.Item.QuantitySold</OutputSelector>
  <OutputSelector>SoldList.ItemArray.Item.PictureDetails</OutputSelector>
  <OutputSelector>SoldList.OrderTransactionArray</OutputSelector>
</GetMyeBaySellingRequest>`
    : `<?xml version="1.0" encoding="utf-8"?>
<GetMyeBaySellingRequest xmlns="urn:ebay:apis:eBLBaseComponents">
  <RequesterCredentials>
    <eBayAuthToken>${ebayToken}</eBayAuthToken>
  </RequesterCredentials>
  <ActiveList>
    <Include>false</Include>
  </ActiveList>
  <SoldList>
    <Include>true</Include>
    <DurationInDays>30</DurationInDays>
    <Pagination>
      <EntriesPerPage>50</EntriesPerPage>
      <PageNumber>1</PageNumber>
    </Pagination>
    <Sort>EndTimeDescending</Sort>
  </SoldList>
  <OutputSelector>SoldList.ItemArray.Item.ItemID</OutputSelector>
  <OutputSelector>SoldList.ItemArray.Item.Title</OutputSelector>
  <OutputSelector>SoldList.ItemArray.Item.SKU</OutputSelector>
  <OutputSelector>SoldList.ItemArray.Item.SellingStatus</OutputSelector>
  <OutputSelector>SoldList.ItemArray.Item.QuantitySold</OutputSelector>
  <OutputSelector>SoldList.ItemArray.Item.PictureDetails</OutputSelector>
  <OutputSelector>SoldList.OrderTransactionArray</OutputSelector>
</GetMyeBaySellingRequest>`

  try {
    const response = await fetch(getEbayEndpoint(), {
      method: 'POST',
      headers: buildEbayHeaders('GetMyeBaySelling', accessToken),
      body: requestBody,
    })
    
    const responseText = await response.text()
    
    if (responseText.includes('<Ack>Failure</Ack>')) {
      const errorMatch = responseText.match(/<LongMessage>([^<]+)<\/LongMessage>/)
      return { success: false, sales: [], totalCount: 0, error: errorMatch?.[1] || 'Unknown eBay API error' }
    }
    
    // Parse sales from SoldList
    const sales: EbaySale[] = []
    const itemRegex = /<OrderTransaction>([\s\S]*?)<\/OrderTransaction>/gi
    let match
    
    while ((match = itemRegex.exec(responseText)) !== null) {
      const orderXml = match[1]
      
      const getVal = (tag: string) => {
        const r = new RegExp(`<${tag}[^>]*>([^<]*)</${tag}>`, 'i')
        const m = orderXml.match(r)
        return m ? m[1].trim() : ''
      }
      
      const getNestedVal = (parent: string, child: string) => {
        const parentRegex = new RegExp(`<${parent}[^>]*>([\\s\\S]*?)</${parent}>`, 'i')
        const parentMatch = orderXml.match(parentRegex)
        if (!parentMatch) return ''
        const childRegex = new RegExp(`<${child}[^>]*>([^<]*)</${child}>`, 'i')
        const childMatch = parentMatch[1].match(childRegex)
        return childMatch ? childMatch[1].trim() : ''
      }
      
      // Extract picture URL
      const pictureMatch = orderXml.match(/<GalleryURL>([^<]+)<\/GalleryURL>/i) ||
                          orderXml.match(/<PictureURL>([^<]+)<\/PictureURL>/i)
      
      const sale: EbaySale = {
        transactionId: getVal('TransactionID') || getVal('OrderID') || `sale-${Date.now()}-${Math.random()}`,
        itemId: getVal('ItemID'),
        title: getVal('Title'),
        sku: getVal('SKU') || null,
        salePrice: parseFloat(getNestedVal('Transaction', 'TransactionPrice') || getNestedVal('SellingStatus', 'CurrentPrice') || '0'),
        quantity: parseInt(getNestedVal('Transaction', 'QuantityPurchased') || getVal('QuantitySold') || '1', 10),
        buyerUserId: getNestedVal('Buyer', 'UserID'),
        saleTime: getNestedVal('Transaction', 'CreatedDate') || getVal('EndTime') || '',
        orderStatus: getNestedVal('Transaction', 'Status') || getVal('OrderStatus') || 'Completed',
        pictureUrl: pictureMatch ? pictureMatch[1] : null,
      }
      
      if (sale.itemId) {
        sales.push(sale)
      }
    }
    
    // If no OrderTransaction found, try parsing Item elements from SoldList
    if (sales.length === 0) {
      const soldListMatch = responseText.match(/<SoldList>([\s\S]*?)<\/SoldList>/i)
      if (soldListMatch) {
        const soldListXml = soldListMatch[1]
        const itemRegex2 = /<Item>([\s\S]*?)<\/Item>/gi
        let itemMatch
        
        while ((itemMatch = itemRegex2.exec(soldListXml)) !== null) {
          const itemXml = itemMatch[1]
          
          const getVal = (tag: string) => {
            const r = new RegExp(`<${tag}[^>]*>([^<]*)</${tag}>`, 'i')
            const m = itemXml.match(r)
            return m ? m[1].trim() : ''
          }
          
          const getNestedVal = (parent: string, child: string) => {
            const parentRegex = new RegExp(`<${parent}[^>]*>([\\s\\S]*?)</${parent}>`, 'i')
            const parentMatch = itemXml.match(parentRegex)
            if (!parentMatch) return ''
            const childRegex = new RegExp(`<${child}[^>]*>([^<]*)</${child}>`, 'i')
            const childMatch = parentMatch[1].match(childRegex)
            return childMatch ? childMatch[1].trim() : ''
          }
          
          const pictureMatch = itemXml.match(/<GalleryURL>([^<]+)<\/GalleryURL>/i) ||
                              itemXml.match(/<PictureURL>([^<]+)<\/PictureURL>/i)
          
          const sale: EbaySale = {
            transactionId: getNestedVal('Transaction', 'TransactionID') || `sale-${getVal('ItemID')}`,
            itemId: getVal('ItemID'),
            title: getVal('Title'),
            sku: getVal('SKU') || null,
            salePrice: parseFloat(getNestedVal('SellingStatus', 'CurrentPrice') || '0'),
            quantity: parseInt(getVal('QuantitySold') || '1', 10),
            buyerUserId: getNestedVal('Buyer', 'UserID') || getNestedVal('HighBidder', 'UserID') || '',
            saleTime: getVal('EndTime') || '',
            orderStatus: 'Completed',
            pictureUrl: pictureMatch ? pictureMatch[1] : null,
          }
          
          if (sale.itemId && sale.salePrice > 0) {
            sales.push(sale)
          }
        }
      }
    }
    
    // Sort by sale time, newest first
    sales.sort((a, b) => new Date(b.saleTime).getTime() - new Date(a.saleTime).getTime())

    // Persist every observed sale so the full history accumulates over time
    // (eBay only returns the trailing 30 days). Upsert by the unique eBay
    // transaction id so re-fetching the same sale just refreshes its details.
    if (sales.length > 0) {
      try {
        await db
          .insert(salesTable)
          .values(
            sales.map((s) => ({
              transactionId: s.transactionId,
              itemId: s.itemId,
              title: s.title,
              sku: s.sku,
              salePrice: s.salePrice.toFixed(2),
              quantity: s.quantity,
              buyerUserId: s.buyerUserId || null,
              saleTime: s.saleTime ? new Date(s.saleTime) : null,
              orderStatus: s.orderStatus || null,
              pictureUrl: s.pictureUrl,
              userId,
            }))
          )
          .onConflictDoUpdate({
            target: salesTable.transactionId,
            set: {
              salePrice: sql`excluded.sale_price`,
              quantity: sql`excluded.quantity`,
              orderStatus: sql`excluded.order_status`,
              pictureUrl: sql`excluded.picture_url`,
              saleTime: sql`excluded.sale_time`,
            },
          })
      } catch (persistErr) {
        // Don't fail the request if persistence hiccups — the live data is
        // still useful. Just log it.
        console.log('[v0] Failed to persist sales:', persistErr instanceof Error ? persistErr.message : persistErr)
      }
    }

    // Return only the 10 most recent sales for display, sourced from the
    // persisted store so historical sales (beyond eBay's 30-day window) are
    // included. totalCount reflects the full tracked history.
    const recentRows = await db
      .select()
      .from(salesTable)
      .where(eq(salesTable.userId, userId))
      .orderBy(desc(salesTable.saleTime))
      .limit(10)

    const totalCount = await db.$count(salesTable, eq(salesTable.userId, userId))

    const recent: EbaySale[] = recentRows.map((r) => ({
      transactionId: r.transactionId,
      itemId: r.itemId,
      title: r.title,
      sku: r.sku,
      salePrice: Number(r.salePrice),
      quantity: r.quantity,
      buyerUserId: r.buyerUserId || '',
      saleTime: r.saleTime ? r.saleTime.toISOString() : '',
      orderStatus: r.orderStatus || 'Completed',
      pictureUrl: r.pictureUrl,
    }))

    return { success: true, sales: recent, totalCount }
    
  } catch (error) {
    return {
      success: false,
      sales: [],
      totalCount: 0,
      error: error instanceof Error ? error.message : 'Network error fetching sales'
    }
  }
}

// Get details for a specific eBay item by ID
export async function getEbayItemDetails(itemId: string): Promise<{
  success: boolean
  item?: EbayListing
  error?: string
}> {
  try {
    const accessToken = await getValidAccessToken()
    const authToken = process.env.EBAY_AUTH_TOKEN
    
    if (!accessToken && !authToken) {
      return { success: false, error: 'No eBay credentials configured' }
    }
    
    const useOAuth = accessToken && (!authToken || isOAuthToken(authToken))
    const tokenToUse = useOAuth ? accessToken : authToken
    
    const requestBody = `<?xml version="1.0" encoding="utf-8"?>
<GetItemRequest xmlns="urn:ebay:apis:eBLBaseComponents">
  ${useOAuth ? '' : `<RequesterCredentials><eBayAuthToken>${tokenToUse}</eBayAuthToken></RequesterCredentials>`}
  <ItemID>${itemId}</ItemID>
  <DetailLevel>ReturnAll</DetailLevel>
  <IncludeItemSpecifics>true</IncludeItemSpecifics>
</GetItemRequest>`
    
    const response = await fetch(getEbayEndpoint(), {
      method: 'POST',
      headers: buildEbayHeaders('GetItem', useOAuth ? accessToken! : undefined),
      body: requestBody,
    })
    
    const text = await response.text()
    
    const ack = extractTagValue(text, 'Ack')
    if (ack !== 'Success' && ack !== 'Warning') {
      const errorMsg = extractTagValue(text, 'ShortMessage') || 'Unknown error'
      return { success: false, error: errorMsg }
    }
    
    // Parse the item from response
    const itemMatch = text.match(/<Item>([\s\S]*?)<\/Item>/i)
    if (!itemMatch) {
      return { success: false, error: 'Item not found in response' }
    }
    
    const itemXml = itemMatch[1]
    
    const getVal = (tag: string) => {
      const r = new RegExp(`<${tag}[^>]*>([^<]*)</${tag}>`, 'i')
      const m = itemXml.match(r)
      return m ? m[1].trim() : ''
    }
    
    const getNestedVal = (parent: string, child: string) => {
      const parentRegex = new RegExp(`<${parent}[^>]*>([\\s\\S]*?)</${parent}>`, 'i')
      const parentMatch = itemXml.match(parentRegex)
      if (!parentMatch) return ''
      const childRegex = new RegExp(`<${child}[^>]*>([^<]*)</${child}>`, 'i')
      const childMatch = parentMatch[1].match(childRegex)
      return childMatch ? childMatch[1].trim() : ''
    }
    
    let pictureUrl: string | null = null
    const picMatch = itemXml.match(/<PictureDetails>[\s\S]*?<GalleryURL>([^<]+)<\/GalleryURL>/i)
    if (picMatch) {
      pictureUrl = picMatch[1]
    } else {
      const picMatch2 = itemXml.match(/<PictureURL>([^<]+)<\/PictureURL>/i)
      if (picMatch2) pictureUrl = picMatch2[1]
    }
    
    const item: EbayListing = {
      itemId: getVal('ItemID'),
      title: getVal('Title'),
      sku: getVal('SKU') || null,
      currentPrice: parseFloat(getNestedVal('SellingStatus', 'CurrentPrice') || getNestedVal('BuyItNowPrice', '') || '0'),
      currency: 'USD',
      quantity: parseInt(getVal('Quantity') || '1', 10),
      quantitySold: parseInt(getVal('QuantitySold') || '0', 10),
      listingType: getVal('ListingType'),
      bestOfferEnabled: getVal('BestOfferEnabled')?.toLowerCase() === 'true',
      pictureUrl,
      viewItemUrl: `https://www.ebay.com/itm/${getVal('ItemID')}`,
      watchCount: parseInt(getVal('WatchCount') || '0', 10),
      startTime: getNestedVal('ListingDetails', 'StartTime') || getVal('StartTime'),
      endTime: getNestedVal('ListingDetails', 'EndTime') || getVal('EndTime'),
      listingStatus: getNestedVal('SellingStatus', 'ListingStatus') || 'Active',
    }
    
    return { success: true, item }
    
  } catch (error) {
    return {
      success: false,
      error: error instanceof Error ? error.message : 'Network error fetching item'
    }
  }
}

// Get offers for a specific item
export async function getOffersForItem(itemId: string): Promise<{
  success: boolean
  offers: EbayOffer[]
  error?: string
}> {
  try {
    const result = await getEbayOffers()
    if (!result.success) {
      return { success: false, offers: [], error: result.error }
    }
    
    const itemOffers = result.offers.filter(o => o.itemId === itemId)
    return { success: true, offers: itemOffers }
  } catch (error) {
    return {
      success: false,
      offers: [],
      error: error instanceof Error ? error.message : 'Unknown error'
    }
  }
}

// Respond to a Best Offer
export async function respondToOffer(
  bestOfferId: string,
  itemId: string,
  action: 'Accept' | 'Decline' | 'Counter',
  counterPrice?: number,
  sellerMessage?: string,
  counterQuantity?: number,
  // Optional context about the buyer's original offer. When provided, the manual
  // action is recorded to the audit log on success so it appears in the bid &
  // offer history thread (Active Bids and Past Sales) alongside automated ones.
  offerContext?: {
    offerGross: number
    binGross?: number
    buyerHandle?: string
    quantity?: number
    buyerMessage?: string
  }
): Promise<{ success: boolean; error?: string }> {
  const userId = await getUserId()
  
  const ebayToken = process.env.EBAY_AUTH_TOKEN
  
  if (!ebayToken) {
    return { success: false, error: 'EBAY_AUTH_TOKEN not configured' }
  }

  const useOAuth = isOAuthToken(ebayToken)
  
  let accessToken: string | undefined
  if (useOAuth) {
    const freshToken = await getValidAccessToken()
    if (!freshToken) {
      return { success: false, error: 'Failed to refresh eBay access token' }
    }
    accessToken = freshToken
  }

  const actionValue = action === 'Accept' ? 'Accept' : action === 'Decline' ? 'Decline' : 'Counter'

  // eBay's SellerResponse carries a free-text message to the buyer. It's only
  // meaningful on a counter; escape XML-special characters so the request stays
  // well-formed.
  const escapeXml = (s: string) =>
    s.replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;').replace(/"/g, '&quot;').replace(/'/g, '&apos;')
  const trimmedMessage = sellerMessage?.trim()
  const sellerResponseXml =
    action === 'Counter' && trimmedMessage
      ? `<SellerResponse>${escapeXml(trimmedMessage)}</SellerResponse>`
      : ''

  // eBay requires CounterOfferQuantity on a counter. Default to 1 if not given.
  const counterQuantityXml =
    action === 'Counter'
      ? `<CounterOfferQuantity>${Math.max(1, Math.floor(counterQuantity || 1))}</CounterOfferQuantity>`
      : ''

  const requestBody = useOAuth
    ? `<?xml version="1.0" encoding="utf-8"?>
<RespondToBestOfferRequest xmlns="urn:ebay:apis:eBLBaseComponents">
  <ItemID>${itemId}</ItemID>
  <BestOfferID>${bestOfferId}</BestOfferID>
  <Action>${actionValue}</Action>
  ${counterPrice ? `<CounterOfferPrice currencyID="USD">${counterPrice.toFixed(2)}</CounterOfferPrice>` : ''}
  ${counterQuantityXml}
  ${sellerResponseXml}
</RespondToBestOfferRequest>`
    : `<?xml version="1.0" encoding="utf-8"?>
<RespondToBestOfferRequest xmlns="urn:ebay:apis:eBLBaseComponents">
  <RequesterCredentials>
    <eBayAuthToken>${ebayToken}</eBayAuthToken>
  </RequesterCredentials>
  <ItemID>${itemId}</ItemID>
  <BestOfferID>${bestOfferId}</BestOfferID>
  <Action>${actionValue}</Action>
  ${counterPrice ? `<CounterOfferPrice currencyID="USD">${counterPrice.toFixed(2)}</CounterOfferPrice>` : ''}
  ${counterQuantityXml}
  ${sellerResponseXml}
</RespondToBestOfferRequest>`

  try {
    const response = await fetch(getEbayEndpoint(), {
      method: 'POST',
      headers: buildEbayHeaders('RespondToBestOffer', accessToken),
      body: requestBody,
    })

    const responseText = await response.text()
    
    if (responseText.includes('<Ack>Success</Ack>') || responseText.includes('<Ack>Warning</Ack>')) {
      // Record the manual action so it shows up in the bid & offer history
      // thread. Only logged when offerContext is supplied (the buyer's original
      // offer amount is a required audit field). A logging failure must not fail
      // the user's action, so it's best-effort.
      if (offerContext) {
        try {
          const decision =
            action === 'Accept' ? 'accept' : action === 'Decline' ? 'decline' : 'counter'
          await db.insert(auditLog).values({
            bestOfferId,
            itemId,
            buyerHandle: offerContext.buyerHandle || null,
            quantity: offerContext.quantity ?? counterQuantity ?? 1,
            offerGross: offerContext.offerGross.toFixed(2),
            binGross: offerContext.binGross != null ? offerContext.binGross.toFixed(2) : null,
            counterGross: counterPrice != null ? counterPrice.toFixed(2) : null,
            counterPrice: counterPrice != null ? counterPrice.toFixed(2) : null,
            // Persist the buyer's message on the offer and the seller's reply
            // (only meaningful on a counter).
            buyerMessage: offerContext.buyerMessage || null,
            sellerMessage: action === 'Counter' ? trimmedMessage || null : null,
            // Manual actions aren't driven by a stored ruleset; use sentinel
            // values for the NOT NULL config columns.
            feeProfileSnapshot: {},
            configVersion: 0,
            decision,
            correlationId: `manual-${crypto.randomUUID()}`,
            isDryRun: false,
            userId,
          })
        } catch (logErr) {
          console.log(
            '[v0] Failed to log manual offer action:',
            logErr instanceof Error ? logErr.message : logErr,
          )
        }
      }
      return { success: true }
    } else {
      const errorMatch = responseText.match(/<ShortMessage>([^<]+)<\/ShortMessage>/)
      return { 
        success: false, 
        error: errorMatch ? errorMatch[1] : 'Unknown eBay API error'
      }
    }
  } catch (error) {
    return { 
      success: false, 
      error: error instanceof Error ? error.message : 'Network error' 
    }
  }
}

export interface EbayApiCallUsage {
  callName: string
  dailyLimit: number
  dailyUsage: number
  dailyRemaining: number
}

export interface EbayApiUsageResponse {
  success: boolean
  // Aggregate daily limit/usage across all Trading API calls (the "compatible
  // application" tier shares one daily bucket; approved apps get much higher caps).
  dailyLimit: number
  dailyUsage: number
  dailyRemaining: number
  resetTime: string | null
  // Per-call breakdown for the calls this app actually uses.
  calls: EbayApiCallUsage[]
  error?: string
}

// Fetch the app's real API call limits and current usage from eBay via
// GetApiAccessRules. This reflects the actual approved tier (default 5,000/day,
// or up to ~1.5M/day after the Application Growth Check) rather than a guess.
export async function getEbayApiUsage(): Promise<EbayApiUsageResponse> {
  await getUserId()

  const empty: EbayApiUsageResponse = {
    success: false,
    dailyLimit: 0,
    dailyUsage: 0,
    dailyRemaining: 0,
    resetTime: null,
    calls: [],
  }

  const ebayToken = process.env.EBAY_AUTH_TOKEN
  if (!ebayToken) {
    return { ...empty, error: 'EBAY_AUTH_TOKEN not configured' }
  }

  const useOAuth = isOAuthToken(ebayToken)
  let accessToken: string | undefined
  if (useOAuth) {
    const freshToken = await getValidAccessToken()
    if (!freshToken) {
      return { ...empty, error: 'Failed to refresh eBay access token.' }
    }
    accessToken = freshToken
  }

  const requestBody = useOAuth
    ? `<?xml version="1.0" encoding="utf-8"?>
<GetApiAccessRulesRequest xmlns="urn:ebay:apis:eBLBaseComponents" />`
    : `<?xml version="1.0" encoding="utf-8"?>
<GetApiAccessRulesRequest xmlns="urn:ebay:apis:eBLBaseComponents">
  <RequesterCredentials>
    <eBayAuthToken>${ebayToken}</eBayAuthToken>
  </RequesterCredentials>
</GetApiAccessRulesRequest>`

  // Calls this app relies on most. We surface these specifically since GetItem
  // (the per-item enrichment) tends to be the tightest sub-limit.
  const TRACKED_CALLS = ['GetBestOffers', 'GetMyeBaySelling', 'GetItem']

  try {
    const response = await fetch(getEbayEndpoint(), {
      method: 'POST',
      headers: buildEbayHeaders('GetApiAccessRules', accessToken),
      body: requestBody,
    })

    const responseText = await response.text()

    if (responseText.includes('<Ack>Failure</Ack>')) {
      const longErrorMatch = responseText.match(/<LongMessage>([^<]+)<\/LongMessage>/)
      const shortErrorMatch = responseText.match(/<ShortMessage>([^<]+)<\/ShortMessage>/)
      return {
        ...empty,
        error: longErrorMatch?.[1] || shortErrorMatch?.[1] || 'Unknown eBay API error',
      }
    }

    // Each rule block describes one call's daily limit + usage.
    const ruleBlocks = responseText.match(/<ApiCallRule>[\s\S]*?<\/ApiCallRule>/g) || []
    const calls: EbayApiCallUsage[] = []
    let aggregateLimit = 0
    let aggregateUsage = 0
    let resetTime: string | null = null

    for (const block of ruleBlocks) {
      const callName = extractTagValue(block, 'CallName') || ''
      const dailyLimit = parseInt(extractTagValue(block, 'DailyHardLimit') || '0', 10)
      const dailyUsage = parseInt(extractTagValue(block, 'DailyUsage') || '0', 10)
      const reset = extractTagValue(block, 'Period')

      // An entry with an empty/aggregate CallName is the overall daily bucket.
      if (!callName || callName === 'AggregateUsage') {
        if (dailyLimit > 0) aggregateLimit = dailyLimit
        aggregateUsage = Math.max(aggregateUsage, dailyUsage)
        if (reset) resetTime = reset
        continue
      }

      if (TRACKED_CALLS.includes(callName) && dailyLimit > 0) {
        calls.push({
          callName,
          dailyLimit,
          dailyUsage,
          dailyRemaining: Math.max(0, dailyLimit - dailyUsage),
        })
      }
    }

    // Fall back to the largest tracked-call limit if no aggregate bucket exists.
    if (aggregateLimit === 0 && calls.length > 0) {
      const top = calls.reduce((a, b) => (b.dailyLimit > a.dailyLimit ? b : a))
      aggregateLimit = top.dailyLimit
      aggregateUsage = top.dailyUsage
    }

    return {
      success: true,
      dailyLimit: aggregateLimit,
      dailyUsage: aggregateUsage,
      dailyRemaining: Math.max(0, aggregateLimit - aggregateUsage),
      resetTime,
      calls: calls.sort((a, b) => a.callName.localeCompare(b.callName)),
    }
  } catch (error) {
    return {
      ...empty,
      error: error instanceof Error ? error.message : 'Network error fetching API usage',
    }
  }
}
