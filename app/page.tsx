import { redirect } from 'next/navigation'
import { headers } from 'next/headers'
import { auth } from '@/lib/auth'
import { db } from '@/lib/db'
import { rules, feeProfiles, auditLog, rulesetVersions } from '@/lib/db/schema'
import { eq, desc } from 'drizzle-orm'
import { RulesList } from '@/components/rules-list'
import { FeeProfilesList } from '@/components/fee-profiles-list'
import { FeeCalculator } from '@/components/fee-calculator'
import { AuditHistory } from '@/components/audit-history'
import { PublishControl } from '@/components/publish-control'
import { DashboardHeader } from '@/components/dashboard-header'
import { EbayAccordion } from '@/components/ebay-accordion'
import { ShopifyInventory } from '@/components/shopify-inventory'
import { Tabs, TabsContent, TabsList, TabsTrigger } from '@/components/ui/tabs'
import { getAuditLogs, exportAuditLogs } from '@/app/actions/rules'

export default async function DashboardPage() {
  const session = await auth.api.getSession({ headers: await headers() })
  if (!session?.user) redirect('/sign-in')

  const userId = session.user.id

  // Fetch all data in parallel
  const [userRules, userFeeProfiles, recentLogs, latestVersion] = await Promise.all([
    db.select().from(rules).where(eq(rules.userId, userId)).orderBy(rules.priority),
    db.select().from(feeProfiles).where(eq(feeProfiles.userId, userId)),
    db.select().from(auditLog).where(eq(auditLog.userId, userId)).orderBy(desc(auditLog.createdAt)).limit(100),
    db.select().from(rulesetVersions).where(eq(rulesetVersions.userId, userId)).orderBy(desc(rulesetVersions.version)).limit(1),
  ])

  const activeProfile = userFeeProfiles.find((p) => p.isActive) || null
  const currentVersion = latestVersion[0]?.version || 0

  // Check for unpublished changes
  const hasUnpublishedChanges = latestVersion.length === 0 || 
    (userRules.length > 0 && latestVersion[0]?.isPublished === false)

  return (
    <div className="min-h-screen bg-background">
      <DashboardHeader user={session.user} />
      
      <main className="container mx-auto px-4 py-8 max-w-7xl">
        <Tabs defaultValue="rules" className="space-y-6">
          <div className="flex items-center justify-between">
            <TabsList className="grid w-full max-w-md grid-cols-3">
              <TabsTrigger value="rules">Rules</TabsTrigger>
              <TabsTrigger value="fees">Fee Profiles</TabsTrigger>
              <TabsTrigger value="history">Audit History</TabsTrigger>
            </TabsList>
            <TabsList className="grid grid-cols-2">
              <TabsTrigger value="ebay" className="flex items-center gap-2 px-4 py-2">
                <svg className="h-10 w-auto" viewBox="0 0 300 120" xmlns="http://www.w3.org/2000/svg">
                  <text x="0" y="85" fontFamily="Arial, sans-serif" fontWeight="bold" fontSize="90">
                    <tspan fill="#E53238">e</tspan>
                    <tspan fill="#0064D2">b</tspan>
                    <tspan fill="#F5AF02">a</tspan>
                    <tspan fill="#86B817">y</tspan>
                  </text>
                </svg>
              </TabsTrigger>
              <TabsTrigger value="shopify" className="flex items-center gap-2 px-4 py-2">
                <svg className="h-10 w-auto" viewBox="0 0 109.5 124.5" xmlns="http://www.w3.org/2000/svg">
                  <path fill="#95BF47" d="M95.9 23.9c-.1-.6-.6-1-1.1-1-.5 0-9.3-.2-9.3-.2s-7.4-7.2-8.1-7.9c-.7-.7-2.2-.5-2.7-.3 0 0-1.4.4-3.7 1.1-.4-1.3-1-2.8-1.8-4.4-2.6-5-6.5-7.7-11.1-7.7-.3 0-.6 0-1 .1-.1-.2-.3-.3-.4-.5-2-2.2-4.6-3.2-7.7-3.1-6 .2-12 4.5-16.8 12.2-3.4 5.4-6 12.2-6.7 17.5-6.9 2.1-11.7 3.6-11.8 3.7-3.5 1.1-3.6 1.2-4 4.5-.3 2.5-9.5 73.1-9.5 73.1l75.6 13.1 32.7-8.2S96 24.5 95.9 23.9zM67.2 16.8l-5.6 1.7c0-1.5 0-3-.2-4.5 2.2.4 3.9.9 5.8 2.8zM59.8 19l-12.1 3.8c1.2-4.6 3.4-9.1 6.1-12.1 1-.8 2.5-2 4.2-2.6 1.6 3.1 1.9 7.6 1.8 10.9zM52 3.6c1.4 0 2.5.3 3.5.9-1.6.8-3.1 2.1-4.5 3.6-3.6 4-6.4 10.3-7.5 16.3l-10 3.1C35.4 17.9 43.2 3.8 52 3.6z"/>
                  <path fill="#5E8E3E" d="M94.8 22.9c-.5 0-9.3-.2-9.3-.2s-7.4-7.2-8.1-7.9c-.3-.3-.6-.4-1-.4l-4.6 94.1 32.7-8.2S96 24.5 95.9 23.9c-.1-.6-.6-1-1.1-1z"/>
                  <path fill="#fff" d="M58 39.9l-4.4 13.1s-3.8-2.1-8.5-2.1c-6.9 0-7.2 4.3-7.2 5.4 0 5.9 15.5 8.2 15.5 22.1 0 10.9-6.9 18-16.2 18-11.2 0-16.9-7-16.9-7l3-9.9s5.9 5.1 10.9 5.1c3.3 0 4.6-2.6 4.6-4.5 0-7.7-12.7-8.1-12.7-20.8 0-10.7 7.7-21.1 23.2-21.1 5.9.1 8.7 1.7 8.7 1.7z"/>
                </svg>
              </TabsTrigger>
            </TabsList>
          </div>

          <TabsContent value="rules" className="space-y-6">
            <div className="grid lg:grid-cols-3 gap-6">
              <div className="lg:col-span-2">
                <RulesList initialRules={userRules} />
              </div>
              <div className="space-y-6">
                <PublishControl
                  currentVersion={currentVersion}
                  hasUnpublishedChanges={hasUnpublishedChanges}
                  isDryRun={true}
                />
                <FeeCalculator profile={activeProfile} />
              </div>
            </div>
          </TabsContent>

          <TabsContent value="fees">
            <div className="grid lg:grid-cols-3 gap-6">
              <div className="lg:col-span-2">
                <FeeProfilesList initialProfiles={userFeeProfiles} />
              </div>
              <div>
                <FeeCalculator profile={activeProfile} />
              </div>
            </div>
          </TabsContent>

          <TabsContent value="ebay">
            <EbayAccordion />
          </TabsContent>

          <TabsContent value="shopify">
            <ShopifyInventory />
          </TabsContent>

          <TabsContent value="history">
            <AuditHistory
              initialLogs={recentLogs}
              onRefresh={getAuditLogs}
              onExport={exportAuditLogs}
            />
          </TabsContent>
        </Tabs>
      </main>
    </div>
  )
}
