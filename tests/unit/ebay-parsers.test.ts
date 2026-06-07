import { describe, it, expect } from 'vitest'
import {
  extractTagValue,
  extractAllItems,
  extractItemInfoFromInventory,
  extractBidsFromInventory,
  extractBestOffers,
  isPlaceholderTitle,
} from '@/lib/ebay/parsers'

describe('extractTagValue', () => {
  it('returns the trimmed text of the first matching tag', () => {
    expect(extractTagValue('<Ack> Success </Ack>', 'Ack')).toBe('Success')
  })

  it('matches tags that carry attributes', () => {
    expect(extractTagValue('<Price currencyID="USD">19.99</Price>', 'Price')).toBe('19.99')
  })

  it('returns an empty string when the tag is absent', () => {
    expect(extractTagValue('<Foo>bar</Foo>', 'Ack')).toBe('')
  })
})

describe('extractAllItems', () => {
  const xml = `
    <ItemArray>
      <Item>
        <ItemID>110011</ItemID>
        <Title>Vintage Camera</Title>
        <SKU>CAM-1</SKU>
        <ListingType>FixedPriceItem</ListingType>
        <BestOfferEnabled>true</BestOfferEnabled>
        <Quantity>3</Quantity>
        <QuantitySold>1</QuantitySold>
        <WatchCount>7</WatchCount>
        <PictureDetails><GalleryURL>https://img/110011.jpg</GalleryURL></PictureDetails>
        <SellingStatus><CurrentPrice currencyID="USD">249.00</CurrentPrice><ListingStatus>Active</ListingStatus></SellingStatus>
      </Item>
      <Item>
        <ItemID>110012</ItemID>
        <Title>Tripod</Title>
        <ListingType>FixedPriceItem</ListingType>
        <BestOfferEnabled>false</BestOfferEnabled>
        <SellingStatus><CurrentPrice currencyID="USD">39.50</CurrentPrice></SellingStatus>
      </Item>
    </ItemArray>`

  it('parses every Item block into a listing', () => {
    const items = extractAllItems(xml)
    expect(items).toHaveLength(2)
  })

  it('maps fields, prices, flags, and falls back to a constructed view URL', () => {
    const [first] = extractAllItems(xml)
    expect(first.itemId).toBe('110011')
    expect(first.title).toBe('Vintage Camera')
    expect(first.sku).toBe('CAM-1')
    expect(first.currentPrice).toBe(249)
    expect(first.quantity).toBe(3)
    expect(first.quantitySold).toBe(1)
    expect(first.watchCount).toBe(7)
    expect(first.bestOfferEnabled).toBe(true)
    expect(first.pictureUrl).toBe('https://img/110011.jpg')
    expect(first.viewItemUrl).toBe('https://www.ebay.com/itm/110011')
  })

  it('defaults sku to null and bestOfferEnabled to false when missing', () => {
    const second = extractAllItems(xml)[1]
    expect(second.sku).toBeNull()
    expect(second.bestOfferEnabled).toBe(false)
    expect(second.listingStatus).toBe('Active')
  })

  it('skips items without an ItemID', () => {
    const items = extractAllItems('<Item><Title>No ID</Title></Item>')
    expect(items).toHaveLength(0)
  })
})

describe('extractItemInfoFromInventory', () => {
  it('builds a map of itemId -> picture/sku/title/price', () => {
    const xml = `
      <Item><ItemID>1</ItemID><Title>Red Shoe</Title><SKU>RS-1</SKU><GalleryURL>https://img/1.jpg</GalleryURL><BuyItNowPrice>49.99</BuyItNowPrice></Item>
      <Item><ItemID>2</ItemID><Title>Blue Hat</Title></Item>`
    const map = extractItemInfoFromInventory(xml)
    expect(map.get('1')).toEqual({ picture: 'https://img/1.jpg', sku: 'RS-1', title: 'Red Shoe', price: 49.99 })
    expect(map.get('2')).toEqual({ picture: null, sku: null, title: 'Blue Hat', price: null })
  })
})

describe('extractBidsFromInventory', () => {
  const future = '2999-01-01T00:00:00.000Z'
  const past = '2000-01-01T00:00:00.000Z'
  const now = new Date('2024-01-01T00:00:00.000Z')

  const auctionXml = (endTime: string, bidCount = 2) => `
    <Item>
      <ItemID>900</ItemID>
      <Title>Rare Coin</Title>
      <SKU>COIN-9</SKU>
      <ListingType>Chinese</ListingType>
      <GalleryURL>https://img/900.jpg</GalleryURL>
      <ListingDetails><EndTime>${endTime}</EndTime></ListingDetails>
      <SellingStatus>
        <CurrentPrice currencyID="USD">75.00</CurrentPrice>
        <BidCount>${bidCount}</BidCount>
        <HighBidder><UserID>topbidder</UserID></HighBidder>
      </SellingStatus>
    </Item>`

  it('parses an active auction bid with all fields', () => {
    const [bid] = extractBidsFromInventory(auctionXml(future), now)
    expect(bid.offerId).toBe('bid-900')
    expect(bid.itemId).toBe('900')
    expect(bid.itemTitle).toBe('Rare Coin')
    expect(bid.itemSku).toBe('COIN-9')
    expect(bid.itemPictureUrl).toBe('https://img/900.jpg')
    expect(bid.offerPrice).toBe(75)
    expect(bid.buyerUserId).toBe('topbidder')
    expect(bid.offerType).toBe('bid')
    expect(bid.bidCount).toBe(2)
  })

  it('skips auctions that have already ended', () => {
    expect(extractBidsFromInventory(auctionXml(past), now)).toHaveLength(0)
  })

  it('ignores auctions with zero bids', () => {
    expect(extractBidsFromInventory(auctionXml(future, 0), now)).toHaveLength(0)
  })

  it('ignores fixed-price listings', () => {
    const xml = `<Item><ItemID>5</ItemID><ListingType>FixedPriceItem</ListingType>
      <SellingStatus><BidCount>3</BidCount></SellingStatus></Item>`
    expect(extractBidsFromInventory(xml, now)).toHaveLength(0)
  })
})

describe('extractBestOffers', () => {
  const xml = `
    <GetBestOffersResponse>
      <Ack>Success</Ack>
      <ItemBestOffersArray>
        <ItemID>700</ItemID>
        <BestOffer>
          <BestOfferID>BO-1</BestOfferID>
          <Price currencyID="USD">42.00</Price>
          <Quantity>1</Quantity>
          <Status>Active</Status>
          <BestOfferCodeType>BestOffer</BestOfferCodeType>
          <Buyer><UserID>buyer123</UserID></Buyer>
          <BuyerMessage>Will you take 42?</BuyerMessage>
        </BestOffer>
      </ItemBestOffersArray>
    </GetBestOffersResponse>`

  it('parses a best offer with buyer and message', () => {
    const [offer] = extractBestOffers(xml)
    expect(offer.offerId).toBe('BO-1')
    expect(offer.itemId).toBe('700')
    expect(offer.offerPrice).toBe(42)
    expect(offer.buyerUserId).toBe('buyer123')
    expect(offer.offerStatus).toBe('Active')
    expect(offer.offerType).toBe('best_offer')
    expect(offer.message).toBe('Will you take 42?')
  })

  it('falls back to a placeholder title when none is present', () => {
    const [offer] = extractBestOffers(xml)
    expect(offer.itemTitle).toBe('Item 700')
  })

  it('returns an empty array on an Ack Failure response', () => {
    expect(extractBestOffers('<r><Ack>Failure</Ack></r>')).toHaveLength(0)
  })

  it('returns an empty array when no best offers are present', () => {
    expect(extractBestOffers('<r><Ack>Success</Ack></r>')).toHaveLength(0)
  })
})

describe('isPlaceholderTitle', () => {
  it('flags empty, Unknown Item, and "Item {id}" titles', () => {
    expect(isPlaceholderTitle({ itemTitle: '', itemId: '1' })).toBe(true)
    expect(isPlaceholderTitle({ itemTitle: 'Unknown Item', itemId: '1' })).toBe(true)
    expect(isPlaceholderTitle({ itemTitle: 'Item 1', itemId: '1' })).toBe(true)
  })

  it('treats a real title as non-placeholder', () => {
    expect(isPlaceholderTitle({ itemTitle: 'Rare Coin', itemId: '1' })).toBe(false)
  })
})
