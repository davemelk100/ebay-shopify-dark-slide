import { redirect } from 'next/navigation'
import { headers } from 'next/headers'
import { auth } from '@/lib/auth'
import { db } from '@/lib/db'
import { rules, feeProfiles, auditLog, rulesetVersions } from '@/lib/db/schema'
import { eq, desc } from 'drizzle-orm'
import { SHARED_RULES_OWNER_ID } from '@/lib/shared-rules'
import { RulesList } from '@/components/rules-list'
import { FeeProfilesList } from '@/components/fee-profiles-list'
import { FeeCalculator } from '@/components/fee-calculator'
import { AuditHistory } from '@/components/audit-history'
import { PublishControl } from '@/components/publish-control'
import { DashboardHeader } from '@/components/dashboard-header'
import { EbayAccordion } from '@/components/ebay-accordion'
import { EbayApiUsage } from '@/components/ebay-api-usage'
import { ShopifyInventory } from '@/components/shopify-inventory'
import { SkuMatches } from '@/components/sku-matches'
import { AllowlistManager } from '@/components/allowlist-manager'
import { TabsContent } from '@/components/ui/tabs'
import { DashboardTabs } from '@/components/dashboard-tabs'
import { getAuditLogs, exportAuditLogs, getRulePermissions, getRuleAdmins } from '@/app/actions/rules'
import { getAllowedEmails } from '@/app/actions/allowlist'
import { RuleAdminsManager } from '@/components/rule-admins-manager'

export default async function DashboardPage() {
  const session = await auth.api.getSession({ headers: await headers() })
  if (!session?.user) redirect('/sign-in')

  const userId = session.user.id
  // Rules and fee profiles are a single shared set across all accounts; audit
  // logs remain per-user. Sam (the primary owner) or any backup admin Sam
  // designates may edit the one shared ruleset.
  const rulesOwnerId = SHARED_RULES_OWNER_ID
  const { canEdit: canEditRules, isPrimaryOwner } = await getRulePermissions()

  // Fetch all data in parallel
  const [userRules, userFeeProfiles, recentLogs, latestVersion, allowedEmails, ruleAdmins] = await Promise.all([
    db.select().from(rules).where(eq(rules.userId, rulesOwnerId)).orderBy(rules.priority),
    db.select().from(feeProfiles).where(eq(feeProfiles.userId, rulesOwnerId)),
    db.select().from(auditLog).where(eq(auditLog.userId, userId)).orderBy(desc(auditLog.createdAt)).limit(100),
    db.select().from(rulesetVersions).where(eq(rulesetVersions.userId, rulesOwnerId)).orderBy(desc(rulesetVersions.version)).limit(1),
    getAllowedEmails(),
    isPrimaryOwner ? getRuleAdmins() : Promise.resolve([]),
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
        <DashboardTabs>
          <TabsContent value="rules" className="space-y-6">
            <div className="grid lg:grid-cols-3 gap-6">
              <div className="lg:col-span-2">
                <RulesList initialRules={userRules} canEdit={canEditRules} />
              </div>
              <div className="space-y-6">
                <PublishControl
                  currentVersion={currentVersion}
                  hasUnpublishedChanges={hasUnpublishedChanges}
                  isDryRun={true}
                  canEdit={canEditRules}
                />
                <FeeCalculator profile={activeProfile} />
              </div>
            </div>
          </TabsContent>

          <TabsContent value="fees">
            <div className="grid lg:grid-cols-3 gap-6">
              <div className="lg:col-span-2">
                <FeeProfilesList initialProfiles={userFeeProfiles} canEdit={canEditRules} />
              </div>
              <div>
                <FeeCalculator profile={activeProfile} />
              </div>
            </div>
          </TabsContent>

          <TabsContent value="ebay" className="space-y-6">
            <EbayApiUsage />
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
            <div className="max-w-2xl space-y-6">
              {isPrimaryOwner && <RuleAdminsManager initialAdmins={ruleAdmins} />}
              <AllowlistManager initialEntries={allowedEmails} />
            </div>
          </TabsContent>
        </DashboardTabs>
      </main>
    </div>
  )
}
