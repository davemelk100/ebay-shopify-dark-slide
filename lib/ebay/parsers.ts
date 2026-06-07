// Pure XML parsing helpers for eBay Trading API responses.
//
// These functions contain no I/O, auth, or server-only code, so they can be
// unit tested in isolation with response fixtures. The 'use server' action file
// (app/actions/ebay.ts) re-exports and uses them.

import type { EbayListing, EbayOffer, ItemInfo } from './types'

// Extract the text content of the first matching tag in an XML string.
export function extractTagValue(xml: string, tag: string): string {
  const regex = new RegExp(`<${tag}[^>]*>([^<]*)</${tag}>`, 'i')
  const match = xml.match(regex)
  return match ? match[1].trim() : ''
}

// Parse all <Item> blocks from a GetMyeBaySelling/GetSellerList response into listings.
export function extractAllItems(xml: string): EbayListing[] {
  const items: EbayListing[] = []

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
      sku: getVal('SKU') || null,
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

// Build a map of itemId -> { picture URL, sku, title } from all items in a
// GetMyeBaySelling response. Used to backfill offers missing those fields.
export function extractItemInfoFromInventory(xml: string): Map<string, ItemInfo> {
  const map = new Map<string, ItemInfo>()
  const itemRegex = /<Item>([\s\S]*?)<\/Item>/gi
  let match
  while ((match = itemRegex.exec(xml)) !== null) {
    const itemXml = match[1]
    const idMatch = itemXml.match(/<ItemID>([^<]+)<\/ItemID>/i)
    if (!idMatch) continue
    const itemId = idMatch[1].trim()
    const picMatch = itemXml.match(/<GalleryURL>([^<]+)<\/GalleryURL>/i) ||
                     itemXml.match(/<PictureURL>([^<]+)<\/PictureURL>/i)
    const skuMatch = itemXml.match(/<SKU>([^<]+)<\/SKU>/i)
    const titleMatch = itemXml.match(/<Title>([^<]+)<\/Title>/i)
    // The item's eBay listing price: current price (SellingStatus), then BuyItNow, then StartPrice.
    const priceMatch =
      itemXml.match(/<SellingStatus>[\s\S]*?<CurrentPrice[^>]*>([^<]+)<\/CurrentPrice>/i) ||
      itemXml.match(/<BuyItNowPrice[^>]*>([^<]+)<\/BuyItNowPrice>/i) ||
      itemXml.match(/<StartPrice[^>]*>([^<]+)<\/StartPrice>/i)
    const price = priceMatch ? parseFloat(priceMatch[1]) : null
    map.set(itemId, {
      picture: picMatch ? picMatch[1].trim() : null,
      sku: skuMatch ? skuMatch[1].trim() : null,
      title: titleMatch ? titleMatch[1].trim() : null,
      price: price && !Number.isNaN(price) ? price : null,
    })
  }
  return map
}

// Parse auction bids from a GetMyeBaySelling ActiveList response.
// `now` is injectable so the "skip expired auction" logic is deterministic in tests.
export function extractBidsFromInventory(xml: string, now: Date = new Date()): EbayOffer[] {
  const bids: EbayOffer[] = []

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

    // Check if this is an auction listing with bids.
    // BidCount/CurrentPrice live inside <SellingStatus>, but reading them directly
    // from the item block is more robust across the various GetMyeBaySelling shapes
    // (the nested-parent lookup can miss them depending on element ordering).
    const listingType = getVal('ListingType')
    const bidCount = parseInt(
      getVal('BidCount') || getNestedVal('SellingStatus', 'BidCount') || '0',
      10,
    )

    // Only include auction items that have at least 1 bid and haven't expired
    if ((listingType === 'Chinese' || listingType === 'Auction') && bidCount > 0) {
      const itemId = getVal('ItemID')
      const title = getVal('Title')
      const endTime = getNestedVal('ListingDetails', 'EndTime') || getVal('EndTime')
      const sku = getVal('SKU') || null
      const pictureMatch = itemXml.match(/<GalleryURL>([^<]+)<\/GalleryURL>/i) ||
                          itemXml.match(/<PictureURL>([^<]+)<\/PictureURL>/i)
      const pictureUrl = pictureMatch ? pictureMatch[1] : null
      const currentPrice = parseFloat(
        getNestedVal('SellingStatus', 'CurrentPrice') || getVal('CurrentPrice') || '0',
      )
      // The item's eBay listing price: BuyItNow if set, otherwise the auction start price.
      const listingPrice = parseFloat(
        getNestedVal('BuyItNowPrice', '') || getVal('BuyItNowPrice') ||
        getNestedVal('StartPrice', '') || getVal('StartPrice') || '0',
      ) || currentPrice
      // HighBidder contains a nested <UserID>, so match its full block (not text-only).
      const highBidderMatch = itemXml.match(/<HighBidder[^>]*>([\s\S]*?)<\/HighBidder>/i)
      const highBidder = highBidderMatch ? highBidderMatch[1] : ''
      const highBidderUserId = highBidder ? (() => {
        const userMatch = highBidder.match(/<UserID>([^<]+)<\/UserID>/i)
        return userMatch ? userMatch[1] : ''
      })() : ''

      // Skip expired auctions
      if (endTime) {
        const endDate = new Date(endTime)
        if (endDate < now) {
          continue
        }
      }

      const bid: EbayOffer = {
        offerId: `bid-${itemId}`,
        itemId,
        itemTitle: title,
        itemSku: sku,
        itemPictureUrl: pictureUrl,
        offerPrice: currentPrice,
        currency: 'USD',
        quantity: 1,
        buyerUserId: highBidderUserId,
        offerStatus: 'Active',
        expirationTime: endTime,
        createdTime: '',
        bestOfferCodeType: 'Bid',
        offerType: 'bid',
        bidCount,
        listingPrice,
      }

      bids.push(bid)
    }
  }

  return bids
}

// Parse Best Offers from a GetBestOffers response into offers.
export function extractBestOffers(xml: string): EbayOffer[] {
  const allOffers: EbayOffer[] = []

  if (xml.includes('<Ack>Failure</Ack>')) return allOffers

  const itemBestOffersRegex = /<ItemBestOffersArray>([\s\S]*?)<\/ItemBestOffersArray>/gi
  const itemBestOffersMatch = xml.match(itemBestOffersRegex)
  if (!itemBestOffersMatch) return allOffers

  for (const itemSection of itemBestOffersMatch) {
    const itemIdMatch = itemSection.match(/<ItemID>([^<]+)<\/ItemID>/i)
    const itemId = itemIdMatch ? itemIdMatch[1] : ''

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

      if (offer.offerId) {
        allOffers.push(offer)
      }
    }
  }

  return allOffers
}

// A title is considered a placeholder if it is empty, "Unknown Item", or "Item {id}".
export function isPlaceholderTitle(offer: Pick<EbayOffer, 'itemTitle' | 'itemId'>): boolean {
  return !offer.itemTitle || offer.itemTitle === `Item ${offer.itemId}` || offer.itemTitle === 'Unknown Item'
}
