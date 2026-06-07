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
import { SkuMatches } from '@/components/sku-matches'
import { AllowlistManager } from '@/components/allowlist-manager'
import { Tabs, TabsContent, TabsList, TabsTrigger } from '@/components/ui/tabs'
import { getAuditLogs, exportAuditLogs } from '@/app/actions/rules'
import { getAllowedEmails } from '@/app/actions/allowlist'

export default async function DashboardPage() {
  const session = await auth.api.getSession({ headers: await headers() })
  if (!session?.user) redirect('/sign-in')

  const userId = session.user.id

  // Fetch all data in parallel
  const [userRules, userFeeProfiles, recentLogs, latestVersion, allowedEmails] = await Promise.all([
    db.select().from(rules).where(eq(rules.userId, userId)).orderBy(rules.priority),
    db.select().from(feeProfiles).where(eq(feeProfiles.userId, userId)),
    db.select().from(auditLog).where(eq(auditLog.userId, userId)).orderBy(desc(auditLog.createdAt)).limit(100),
    db.select().from(rulesetVersions).where(eq(rulesetVersions.userId, userId)).orderBy(desc(rulesetVersions.version)).limit(1),
    getAllowedEmails(),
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
        <Tabs defaultValue="matches" className="space-y-6">
          <div className="flex flex-wrap items-center gap-2">
            <TabsList className="flex flex-wrap h-auto">
              <TabsTrigger value="matches">Active Bids</TabsTrigger>
              <TabsTrigger value="ebay">eBay Inventory</TabsTrigger>
              <TabsTrigger value="shopify">Shopify Inventory</TabsTrigger>
              <TabsTrigger value="rules">Rules</TabsTrigger>
              <TabsTrigger value="fees">Fee Profiles</TabsTrigger>
              <TabsTrigger value="history">Audit History</TabsTrigger>
              <TabsTrigger value="access">Access</TabsTrigger>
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

          <TabsContent value="matches" forceMount className="data-[state=inactive]:hidden">
            <SkuMatches />
          </TabsContent>

          <TabsContent value="history">
            <AuditHistory
              initialLogs={recentLogs}
              onRefresh={getAuditLogs}
              onExport={exportAuditLogs}
            />
          </TabsContent>

          <TabsContent value="access">
            <div className="max-w-2xl">
              <AllowlistManager initialEntries={allowedEmails} />
            </div>
          </TabsContent>
        </Tabs>
      </main>
    </div>
  )
}
