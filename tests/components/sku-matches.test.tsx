import { describe, it, expect, vi, beforeEach } from 'vitest'
import { render, screen, waitFor } from '@testing-library/react'
import userEvent from '@testing-library/user-event'
import type { EbayOffer } from '@/lib/ebay/types'

// Mock the server actions the component imports. These run on the server in the
// real app, so in tests we replace them with controllable spies.
const getEbayOffers = vi.fn()
const respondToOffer = vi.fn()
const simulateOffer = vi.fn()
const sendBidNotificationIfMatched = vi.fn()

vi.mock('@/app/actions/ebay', () => ({
  getEbayOffers: () => getEbayOffers(),
  respondToOffer: (...args: unknown[]) => respondToOffer(...args),
}))
vi.mock('@/app/actions/rules', () => ({
  simulateOffer: (...args: unknown[]) => simulateOffer(...args),
}))
vi.mock('@/app/actions/email', () => ({
  sendBidNotificationIfMatched: (...args: unknown[]) => sendBidNotificationIfMatched(...args),
}))

// Imported after the mocks are registered.
import { SkuMatches } from '@/components/sku-matches'

const makeOffer = (overrides: Partial<EbayOffer> = {}): EbayOffer => ({
  offerId: 'BO-1',
  itemId: '700',
  itemTitle: 'Vintage Camera',
  itemSku: 'CAM-1',
  itemPictureUrl: null,
  offerPrice: 42,
  currency: 'USD',
  quantity: 1,
  buyerUserId: 'buyer123',
  offerStatus: 'Active',
  expirationTime: '',
  createdTime: '',
  bestOfferCodeType: 'BestOffer',
  offerType: 'best_offer',
  ...overrides,
})

beforeEach(() => {
  vi.clearAllMocks()
  // jsdom doesn't implement Notification; stub it so the mount effect is safe.
  // @ts-expect-error - partial stub for tests
  globalThis.Notification = { permission: 'denied', requestPermission: vi.fn() }
})

describe('SkuMatches', () => {
  it('shows the empty state when the API returns no offers', async () => {
    getEbayOffers.mockResolvedValue({ success: true, offers: [], totalCount: 0 })
    render(<SkuMatches />)
    expect(await screen.findByText(/No offers or bids found/i)).toBeInTheDocument()
  })

  it('renders an offer card with title, price, SKU, and buyer', async () => {
    getEbayOffers.mockResolvedValue({ success: true, offers: [makeOffer()], totalCount: 1 })
    render(<SkuMatches />)

    expect(await screen.findByText('Vintage Camera')).toBeInTheDocument()
    expect(screen.getByText('$42.00')).toBeInTheDocument()
    expect(screen.getByText('CAM-1')).toBeInTheDocument()
    expect(screen.getByText(/Buyer:\s*buyer123/)).toBeInTheDocument()
  })

  it('links the item title to its eBay listing', async () => {
    getEbayOffers.mockResolvedValue({ success: true, offers: [makeOffer()], totalCount: 1 })
    render(<SkuMatches />)

    const link = await screen.findByRole('link', { name: /Vintage Camera/i })
    expect(link).toHaveAttribute('href', 'https://www.ebay.com/itm/700')
    expect(link).toHaveAttribute('target', '_blank')
  })

  it('reports the offer count back to the parent via onMatchCountChange', async () => {
    getEbayOffers.mockResolvedValue({ success: true, offers: [makeOffer(), makeOffer({ offerId: 'BO-2' })], totalCount: 2 })
    const onMatchCountChange = vi.fn()
    render(<SkuMatches onMatchCountChange={onMatchCountChange} />)

    await waitFor(() => expect(onMatchCountChange).toHaveBeenCalledWith(2))
  })

  it('shows action buttons for active offers and calls respondToOffer on Accept', async () => {
    getEbayOffers.mockResolvedValue({ success: true, offers: [makeOffer()], totalCount: 1 })
    respondToOffer.mockResolvedValue({ success: true })
    const user = userEvent.setup()
    render(<SkuMatches />)

    const acceptBtn = await screen.findByRole('button', { name: /Accept/i })
    await user.click(acceptBtn)

    await waitFor(() =>
      expect(respondToOffer).toHaveBeenCalledWith('BO-1', '700', 'Accept', undefined)
    )
  })

  it('surfaces an error message when the fetch fails', async () => {
    getEbayOffers.mockResolvedValue({ success: false, offers: [], totalCount: 0, error: 'Token expired' })
    render(<SkuMatches />)
    expect(await screen.findByText(/Token expired/i)).toBeInTheDocument()
  })
})
