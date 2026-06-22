// Client-side load-priority coordination.
//
// Next.js runs Server Actions sequentially per session, so a heavy inventory
// full-catalog crawl (getAllEbayInventory / getAllShopifyProducts) can run
// ahead of — and block — the Active Bids tab's getEbayOffers initial load and
// its 15s poll. Active Bids is the force-mounted primary view, so it must take
// priority over the inventory pages.
//
// The Active Bids component wraps each of its eBay fetches in
// begin/endActiveBidsCritical(). The inventory pages await waitForActiveBidsIdle()
// before kicking off their heavy background crawl, so those crawls never start
// while Active Bids is mid-fetch. A timeout guarantees inventory never hangs
// forever if Active Bids errors or stops polling.

let activeBidsBusy = 0
let waiters: Array<() => void> = []

export function beginActiveBidsCritical(): void {
  activeBidsBusy++
}

export function endActiveBidsCritical(): void {
  activeBidsBusy = Math.max(0, activeBidsBusy - 1)
  if (activeBidsBusy === 0 && waiters.length > 0) {
    const pending = waiters
    waiters = []
    pending.forEach((resolve) => resolve())
  }
}

export function waitForActiveBidsIdle(timeoutMs = 8000): Promise<void> {
  if (activeBidsBusy === 0) return Promise.resolve()
  return new Promise<void>((resolve) => {
    const fn = () => {
      clearTimeout(timer)
      resolve()
    }
    const timer = setTimeout(() => {
      waiters = waiters.filter((w) => w !== fn)
      resolve()
    }, timeoutMs)
    waiters.push(fn)
  })
}
