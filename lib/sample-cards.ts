// Sample card records used to test Automation Rules WITHOUT touching any live
// eBay/Shopify product. These are fictional cards with representative pricing so
// a user can validate that their rules behave as expected.
//
// Fields mirror what the rule engine needs:
//   - ebayPrice:    the eBay Buy-It-Now (BIN) price (gross)
//   - shopifyPrice: the Shopify sticker / selling price (used by net_percent rules)
//   - shopifyCost:  the Shopify cost basis (used by margin / min-profit rules)

export interface SampleCard {
  id: string
  sku: string
  title: string
  ebayPrice: number
  shopifyPrice: number
  shopifyCost: number | null
}

export const SAMPLE_CARDS: SampleCard[] = [
  {
    id: 'sample-high-margin',
    sku: 'SAMPLE-HM-001',
    title: '1954 Topps Al Kaline #201 PSA 4 (High Margin)',
    ebayPrice: 1260,
    shopifyPrice: 1200,
    shopifyCost: 810.84,
  },
  {
    id: 'sample-thin-margin',
    sku: 'SAMPLE-TM-002',
    title: '1986 Fleer Michael Jordan #57 PSA 7 (Thin Margin)',
    ebayPrice: 5200,
    shopifyPrice: 4995,
    shopifyCost: 4600,
  },
  {
    id: 'sample-budget',
    sku: 'SAMPLE-BG-003',
    title: '2018 Topps Update Juan Soto #US300 PSA 9 (Budget)',
    ebayPrice: 65,
    shopifyPrice: 60,
    shopifyCost: 28.5,
  },
  {
    id: 'sample-no-cost',
    sku: 'SAMPLE-NC-004',
    title: '1989 Upper Deck Ken Griffey Jr. #1 PSA 8 (No Cost Data)',
    ebayPrice: 180,
    shopifyPrice: 165,
    shopifyCost: null,
  },
  {
    id: 'sample-premium',
    sku: 'SAMPLE-PR-005',
    title: '2003-04 Topps Chrome LeBron James #111 PSA 10 (Premium)',
    ebayPrice: 9800,
    shopifyPrice: 9250,
    shopifyCost: 6100,
  },
]
