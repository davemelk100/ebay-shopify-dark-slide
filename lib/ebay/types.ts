// Shared eBay domain types. Extracted from the server action so they can be
// imported by pure parser functions (and their tests) without pulling in
// 'use server' code.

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
}

export interface ItemInfo {
  picture: string | null
  sku: string | null
  title: string | null
  price: number | null
}
