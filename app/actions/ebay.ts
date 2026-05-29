'use server'

import { auth } from '@/lib/auth'
import { headers } from 'next/headers'

export interface EbayListing {
  itemId: string
  title: string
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

function buildEbayHeaders(callName: string, useOAuth: boolean = false) {
  const baseHeaders: Record<string, string> = {
    'Content-Type': 'text/xml',
    'X-EBAY-API-SITEID': process.env.EBAY_SITE_ID || '0',
    'X-EBAY-API-COMPATIBILITY-LEVEL': process.env.EBAY_COMPAT_LEVEL || '967',
    'X-EBAY-API-CALL-NAME': callName,
    'X-EBAY-API-APP-NAME': process.env.EBAY_APP_ID || '',
    'X-EBAY-API-DEV-NAME': process.env.EBAY_DEV_ID || '',
    'X-EBAY-API-CERT-NAME': process.env.EBAY_CERT_ID || '',
  }
  
  // If using OAuth token, add IAF header instead of XML token
  if (useOAuth) {
    baseHeaders['X-EBAY-API-IAF-TOKEN'] = process.env.EBAY_AUTH_TOKEN || ''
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

function extractTagValue(xml: string, tag: string): string {
  const regex = new RegExp(`<${tag}[^>]*>([^<]*)</${tag}>`, 'i')
  const match = xml.match(regex)
  return match ? match[1].trim() : ''
}

function extractAllItems(xml: string): EbayListing[] {
  const items: EbayListing[] = []
  
  // Match all ItemArray > Item blocks
  const itemRegex = /<Item>([\s\S]*?)<\/Item>/gi
  let match
  
  while ((match = itemRegex.exec(xml)) !== null) {
    const itemXml = match[1]
    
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
    
    // Get picture URL
    let pictureUrl: string | null = null
    const picMatch = itemXml.match(/<PictureDetails>[\s\S]*?<GalleryURL>([^<]+)<\/GalleryURL>/i)
    if (picMatch) {
      pictureUrl = picMatch[1]
    } else {
      const picMatch2 = itemXml.match(/<PictureURL>([^<]+)<\/PictureURL>/i)
      if (picMatch2) {
        pictureUrl = picMatch2[1]
      }
    }
    
    const item: EbayListing = {
      itemId: getVal('ItemID'),
      title: getVal('Title'),
      currentPrice: parseFloat(getNestedVal('SellingStatus', 'CurrentPrice') || getNestedVal('BuyItNowPrice', '') || '0'),
      currency: 'USD',
      quantity: parseInt(getVal('Quantity') || '1', 10),
      quantitySold: parseInt(getVal('QuantitySold') || '0', 10),
      listingType: getVal('ListingType'),
      bestOfferEnabled: getVal('BestOfferEnabled')?.toLowerCase() === 'true',
      pictureUrl,
      viewItemUrl: getVal('ListingDetails')?.includes('ViewItemURL') 
        ? getNestedVal('ListingDetails', 'ViewItemURL')
        : `https://www.ebay.com/itm/${getVal('ItemID')}`,
      watchCount: parseInt(getVal('WatchCount') || '0', 10),
      startTime: getNestedVal('ListingDetails', 'StartTime') || getVal('StartTime'),
      endTime: getNestedVal('ListingDetails', 'EndTime') || getVal('EndTime'),
      listingStatus: getNestedVal('SellingStatus', 'ListingStatus') || 'Active',
    }
    
    if (item.itemId) {
      items.push(item)
    }
  }
  
  return items
}

export async function getEbayInventory(pageNumber: number = 1, entriesPerPage: number = 25): Promise<EbayInventoryResponse> {
  await getUserId() // Ensure user is authenticated
  
  const ebayToken = process.env.EBAY_AUTH_TOKEN
  
  if (!ebayToken) {
    return { success: false, items: [], totalCount: 0, error: 'EBAY_AUTH_TOKEN not configured' }
  }
  
  const useOAuth = isOAuthToken(ebayToken)
  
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
    console.log('[v0] Fetching eBay inventory from:', getEbayEndpoint())
    console.log('[v0] Using OAuth token:', useOAuth)
    
    const response = await fetch(getEbayEndpoint(), {
      method: 'POST',
      headers: buildEbayHeaders('GetMyeBaySelling', useOAuth),
      body: requestBody,
    })
    
    const responseText = await response.text()
    
    console.log('[v0] eBay API Response status:', response.status)
    console.log('[v0] eBay API Response (first 500 chars):', responseText.substring(0, 500))
    
    // Check for errors
    if (responseText.includes('<Ack>Failure</Ack>')) {
      const errorMatch = responseText.match(/<ShortMessage>([^<]+)<\/ShortMessage>/)
      const longErrorMatch = responseText.match(/<LongMessage>([^<]+)<\/LongMessage>/)
      const error = longErrorMatch?.[1] || errorMatch?.[1] || 'Unknown eBay API error'
      console.log('[v0] eBay API Error:', error)
      return { success: false, items: [], totalCount: 0, error }
    }
    
    // Parse items
    const items = extractAllItems(responseText)
    
    // Get total count
    const totalMatch = responseText.match(/<TotalNumberOfEntries>(\d+)<\/TotalNumberOfEntries>/i)
    const totalCount = totalMatch ? parseInt(totalMatch[1], 10) : items.length
    
    console.log('[v0] Parsed', items.length, 'items, total:', totalCount)
    
    return { success: true, items, totalCount }
    
  } catch (error) {
    console.log('[v0] eBay fetch error:', error)
    return { 
      success: false, 
      items: [], 
      totalCount: 0, 
      error: error instanceof Error ? error.message : 'Network error fetching eBay inventory' 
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
      headers: buildEbayHeaders('GetItem', useOAuth),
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
