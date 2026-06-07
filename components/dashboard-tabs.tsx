'use client'

import { useState } from 'react'
import { Tabs, TabsList, TabsTrigger } from '@/components/ui/tabs'
import {
  Select,
  SelectContent,
  SelectItem,
  SelectTrigger,
  SelectValue,
} from '@/components/ui/select'

const TABS = [
  { value: 'matches', label: 'Active Bids' },
  { value: 'ebay', label: 'eBay' },
  { value: 'shopify', label: 'Shopify' },
  { value: 'rules', label: 'Rules' },
  { value: 'fees', label: 'Fee Profiles' },
  { value: 'history', label: 'Audit History' },
  { value: 'access', label: 'Access' },
] as const

export function DashboardTabs({ children }: { children: React.ReactNode }) {
  const [value, setValue] = useState('matches')

  return (
    <Tabs value={value} onValueChange={setValue} className="space-y-6">
      {/* Mobile: dropdown menu */}
      <div className="md:hidden">
        <Select value={value} onValueChange={setValue}>
          <SelectTrigger className="w-full" aria-label="Select section">
            <SelectValue />
          </SelectTrigger>
          <SelectContent>
            {TABS.map((tab) => (
              <SelectItem key={tab.value} value={tab.value}>
                {tab.label}
              </SelectItem>
            ))}
          </SelectContent>
        </Select>
      </div>

      {/* Tablet & desktop: tab list */}
      <div className="hidden md:flex flex-wrap items-center gap-2">
        <TabsList className="flex flex-wrap h-auto">
          {TABS.map((tab) => (
            <TabsTrigger key={tab.value} value={tab.value}>
              {tab.label}
            </TabsTrigger>
          ))}
        </TabsList>
      </div>

      {children}
    </Tabs>
  )
}
