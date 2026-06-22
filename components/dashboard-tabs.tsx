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
  { value: 'matches', label: 'Active Bids', icon: Handshake, iconClassName: 'fill-[#0EA5E9]/40 text-[#0369A1]' },
  { value: 'ebay', label: 'eBay', icon: Tag, iconClassName: 'fill-[#F5AF02]/40 text-[#E53238]' },
  { value: 'shopify', label: 'Shopify', icon: ShoppingBag, iconClassName: 'fill-[#95BF47]/40 text-[#5E8E3E]' },
  { value: 'rules', label: 'Rules', icon: SlidersHorizontal, iconClassName: 'fill-[#A855F7]/40 text-[#7E22CE] [&_circle]:fill-[#A855F7]/70' },
  { value: 'fees', label: 'Fee Profiles', icon: Receipt, iconClassName: 'fill-[#F97316]/40 text-[#C2410C]' },
  { value: 'history', label: 'Audit History', icon: History, iconClassName: 'fill-[#14B8A6]/40 text-[#0F766E]' },
  { value: 'access', label: 'Access', icon: Users, iconClassName: 'fill-[#EC4899]/40 text-[#BE185D]' },
] as const

export function DashboardTabs({ children }: { children: React.ReactNode }) {
  const [value, setValue] = useState('matches')

  return (
    <Tabs value={value} onValueChange={setValue} className="space-y-6">
      {/* Mobile: dropdown menu */}
      <div className="md:hidden px-4">
        <Select value={value} onValueChange={setValue}>
          <SelectTrigger className="w-full !h-[60px] pl-[5px] text-2xl font-semibold uppercase justify-start [&>svg:last-child]:size-5 [&_[data-slot=select-value]]:flex [&_[data-slot=select-value]]:items-center [&_[data-slot=select-value]]:flex-none" aria-label="Select section">
            <SelectValue />
          </SelectTrigger>
          <SelectContent>
            {TABS.map((tab) => (
              <SelectItem key={tab.value} value={tab.value}>
                <span className="flex items-center gap-2 font-normal">
                  <tab.icon className={`!h-[34px] !w-auto sm:!h-5 ${('iconClassName' in tab && tab.iconClassName) || 'fill-primary/20 text-primary'}`} />
                  {tab.label}
                </span>
              </SelectItem>
            ))}
          </SelectContent>
        </Select>
      </div>

      {/* Tablet & desktop: tab list */}
      <div className="hidden md:block px-4">
        <TabsList aria-label="Main navigation" className="flex w-full h-auto">
          {TABS.map((tab) => (
            <TabsTrigger
              key={tab.value}
              value={tab.value}
              className="relative flex-1 gap-1.5 font-normal transition-all duration-300 focus-visible:z-10 focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-ring data-[state=active]:bg-gradient-to-b data-[state=active]:from-white/55 data-[state=active]:to-white/15 data-[state=active]:backdrop-blur-xl data-[state=active]:backdrop-saturate-200 data-[state=active]:border-white/50 data-[state=active]:ring-1 data-[state=active]:ring-inset data-[state=active]:ring-white/30 data-[state=active]:shadow-[inset_0_1px_1px_rgba(255,255,255,0.7),inset_0_-1px_2px_rgba(255,255,255,0.15),0_10px_28px_-8px_rgba(0,0,0,0.3)] dark:data-[state=active]:from-white/15 dark:data-[state=active]:to-white/5 dark:data-[state=active]:border-white/15 dark:data-[state=active]:ring-white/10 dark:data-[state=active]:shadow-[inset_0_1px_1px_rgba(255,255,255,0.25),inset_0_-1px_2px_rgba(255,255,255,0.05),0_10px_28px_-8px_rgba(0,0,0,0.5)]"
            >
              <tab.icon className={`size-5 ${('iconClassName' in tab && tab.iconClassName) || 'fill-primary/20 text-primary'}`} />
              {tab.label}
            </TabsTrigger>
          ))}
        </TabsList>
      </div>

      <div className="mx-auto w-full max-w-5xl px-2 sm:px-4">
        {children}
      </div>
    </Tabs>
  )
}
