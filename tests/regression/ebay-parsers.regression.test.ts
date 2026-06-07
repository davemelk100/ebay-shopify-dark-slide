import { describe, it, expect } from 'vitest'
import {
  extractBidsFromInventory,
  extractItemInfoFromInventory,
  isPlaceholderTitle,
} from '@/lib/ebay/parsers'

/**
 * Regression tests.
 *
 * Each case here documents a specific bug that was observed in production and
 * fixed. They exist to ensure those exact bugs never come back. When adding a
 * new case, link it to the symptom that was reported so future maintainers know
 * what behavior must be preserved.
 */

describe('regression: auction bid HighBidder UserID (buyerUserId was always empty)', () => {
  // Symptom: Active eBay Bids cards showed an empty buyer. The HighBidder block
  // contains a nested <UserID>, but the parser used a text-only regex
  // (`<HighBidder>([^<]*)</HighBidder>`) which never matched, so buyerUserId = ''.
  const xml = `
    <ItemArray>
      <Item>
        <ItemID>111222333</ItemID>
        <Title>Vintage Camera</Title>
        <ListingType>Chinese</ListingType>
        <ListingDetails><EndTime>2999-01-01T00:00:00.000Z</EndTime></ListingDetails>
        <SellingStatus>
          <CurrentPrice currencyID="USD">85.00</CurrentPrice>
          <BidCount>4</BidCount>
          <HighBidder>
            <UserID>top_bidder_99</UserID>
            <FeedbackScore>250</FeedbackScore>
          </HighBidder>
        </SellingStatus>
      </Item>
    </ItemArray>`

  it('resolves the nested HighBidder UserID', () => {
    const bids = extractBidsFromInventory(xml, new Date('2024-01-01T00:00:00Z'))
    expect(bids).toHaveLength(1)
    expect(bids[0].buyerUserId).toBe('top_bidder_99')
  })
})

describe('regression: missing SKU backfill (SKU only appeared on auction bids)', () => {
  // Symptom: Best Offers showed no SKU. The fix added SKU to the inventory info
  // map so offers missing a SKU could be backfilled from the active listing.
  const xml = `
    <ItemArray>
      <Item>
        <ItemID>444555666</ItemID>
        <Title>Mechanical Keyboard</Title>
        <SKU>KB-TKL-BROWN</SKU>
        <PictureDetails><GalleryURL>https://img.ebay.com/kb.jpg</GalleryURL></PictureDetails>
      </Item>
    </ItemArray>`

  it('exposes the SKU in the inventory info map for backfill', () => {
    const info = extractItemInfoFromInventory(xml)
    expect(info.get('444555666')?.sku).toBe('KB-TKL-BROWN')
  })
})

describe('regression: missing title backfill (cards showed "Item {id}" / "Unknown Item")', () => {
  // Symptom: Active eBay Bids cards showed a placeholder title instead of the
  // real listing title. The fix added Title to the inventory info map and a
  // placeholder detector so offers with a placeholder title get backfilled.
  const xml = `
    <ItemArray>
      <Item>
        <ItemID>777888999</ItemID>
        <Title>Limited Edition Sneakers Size 10</Title>
      </Item>
    </ItemArray>`

  it('exposes the real title in the inventory info map for backfill', () => {
    const info = extractItemInfoFromInventory(xml)
    expect(info.get('777888999')?.title).toBe('Limited Edition Sneakers Size 10')
  })

  it('treats empty, "Unknown Item", and "Item {id}" as placeholders', () => {
    expect(isPlaceholderTitle({ itemTitle: '', itemId: '777888999' })).toBe(true)
    expect(isPlaceholderTitle({ itemTitle: 'Unknown Item', itemId: '777888999' })).toBe(true)
    expect(isPlaceholderTitle({ itemTitle: 'Item 777888999', itemId: '777888999' })).toBe(true)
  })

  it('does not treat a real title as a placeholder', () => {
    expect(
      isPlaceholderTitle({ itemTitle: 'Limited Edition Sneakers Size 10', itemId: '777888999' })
    ).toBe(false)
  })
})
