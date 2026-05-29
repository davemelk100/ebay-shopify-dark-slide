'use client'

import { useState } from 'react'
import { Accordion, AccordionContent, AccordionItem, AccordionTrigger } from '@/components/ui/accordion'
import { Badge } from '@/components/ui/badge'
import { EbayOffers } from '@/components/ebay-offers'
import { EbaySales } from '@/components/ebay-sales'
import { EbayInventory } from '@/components/ebay-inventory'

export function EbayAccordion() {
  const [salesStats, setSalesStats] = useState<{ count: number; total: number } | null>(null)

  return (
    <Accordion type="multiple" defaultValue={["offers", "sales", "inventory"]} className="space-y-4">
      <AccordionItem value="offers" className="border rounded-lg px-4">
        <AccordionTrigger className="text-base font-semibold">Offers & Bids</AccordionTrigger>
        <AccordionContent>
          <EbayOffers />
        </AccordionContent>
      </AccordionItem>
      <AccordionItem value="sales" className="border rounded-lg px-4">
        <AccordionTrigger className="text-base font-semibold">
          <div className="flex items-center gap-2">
            Recent Sales
            {salesStats && salesStats.count > 0 && (
              <Badge className="bg-green-500 font-normal">
                {salesStats.count} Sales (${salesStats.total.toFixed(2)})
              </Badge>
            )}
          </div>
        </AccordionTrigger>
        <AccordionContent>
          <EbaySales onStatsChange={(count, total) => setSalesStats({ count, total })} />
        </AccordionContent>
      </AccordionItem>
      <AccordionItem value="inventory" className="border rounded-lg px-4">
        <AccordionTrigger className="text-base font-semibold">Inventory</AccordionTrigger>
        <AccordionContent>
          <EbayInventory />
        </AccordionContent>
      </AccordionItem>
    </Accordion>
  )
}
