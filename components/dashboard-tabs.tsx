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
import {
  Handshake,
  Tag,
  ShoppingBag,
  SlidersHorizontal,
  Receipt,
  History,
  Users,
} from 'lucide-react'

const TABS = [
  { value: 'matches', label: 'Active Bids', icon: Handshake },
  { value: 'ebay', label: 'eBay', icon: Tag },
  { value: 'shopify', label: 'Shopify', icon: ShoppingBag },
  { value: 'rules', label: 'Rules', icon: SlidersHorizontal },
  { value: 'fees', label: 'Fee Profiles', icon: Receipt },
  { value: 'history', label: 'Audit History', icon: History },
  { value: 'access', label: 'Access', icon: Users },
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
                <span className="flex items-center gap-2">
                  <tab.icon className="h-4 w-4 fill-primary/20 text-primary" />
                  {tab.label}
                </span>
              </SelectItem>
            ))}
          </SelectContent>
        </Select>
      </div>

      {/* Tablet & desktop: tab list */}
      <div className="hidden md:block">
        <TabsList className="flex w-full h-auto">
          {TABS.map((tab) => (
            <TabsTrigger key={tab.value} value={tab.value} className="flex-1 gap-1.5">
              <tab.icon className="h-4 w-4 fill-primary/20 text-primary" />
              {tab.label}
            </TabsTrigger>
          ))}
        </TabsList>
      </div>

      {children}
    </Tabs>
  )
}
