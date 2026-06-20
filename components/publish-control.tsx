'use client'

import { useState } from 'react'
import { Card, CardContent, CardHeader, CardTitle } from '@/components/ui/card'
import { Button } from '@/components/ui/button'
import { Badge } from '@/components/ui/badge'
import { AlertTriangle, CheckCircle2, Play, Pause } from 'lucide-react'
import { publishRuleset, toggleDryRun } from '@/app/actions/rules'

interface PublishControlProps {
  currentVersion: number
  hasUnpublishedChanges: boolean
  isDryRun: boolean
  canEdit?: boolean
}

export function PublishControl({
  currentVersion,
  hasUnpublishedChanges,
  isDryRun: initialDryRun,
  canEdit = false,
}: PublishControlProps) {
  const [isPublishing, setIsPublishing] = useState(false)
  const [isDryRun, setIsDryRun] = useState(initialDryRun)
  const [version, setVersion] = useState(currentVersion)
  const [hasChanges, setHasChanges] = useState(hasUnpublishedChanges)

  const handlePublish = async () => {
    setIsPublishing(true)
    const result = await publishRuleset()
    if (result.success) {
      setVersion(result.version!)
      setHasChanges(false)
    }
    setIsPublishing(false)
  }

  const handleToggleDryRun = async () => {
    const result = await toggleDryRun(!isDryRun)
    if (result.success) {
      setIsDryRun(!isDryRun)
    }
  }

  return (
    <Card>
      <CardHeader>
        <CardTitle className="text-lg">Publish & Mode</CardTitle>
      </CardHeader>
      <CardContent className="space-y-4">
        <div className="flex items-center justify-between">
          <div>
            <p className="font-medium">Current Version</p>
            <p className="text-sm text-muted-foreground">
              Published ruleset version
            </p>
          </div>
          <Badge variant="outline" className="text-lg px-3 py-1">
            v{version}
          </Badge>
        </div>

        {hasChanges && (
          <div className="flex items-start gap-2 p-3 rounded-lg bg-amber-500/10 border border-amber-500/20">
            <AlertTriangle className="h-5 w-5 text-amber-600 flex-shrink-0 mt-0.5" />
            <div>
              <p className="text-sm font-medium text-amber-600">
                Unpublished Changes
              </p>
              <p className="text-sm text-amber-600/80">
                Your rules or fee profiles have changed since the last publish.
              </p>
            </div>
          </div>
        )}

        {!hasChanges && (
          <div className="flex items-start gap-2 p-3 rounded-lg bg-emerald-500/10 border border-emerald-500/20">
            <CheckCircle2 className="h-5 w-5 text-emerald-600 flex-shrink-0 mt-0.5" />
            <div>
              <p className="text-sm font-medium text-emerald-600">
                Up to Date
              </p>
              <p className="text-sm text-emerald-600/80">
                All changes have been published.
              </p>
            </div>
          </div>
        )}

        {canEdit && (
          <Button
            className="w-full"
            onClick={handlePublish}
            disabled={isPublishing || !hasChanges}
          >
            {isPublishing ? 'Publishing...' : 'Publish Changes'}
          </Button>
        )}

        <div className="border-t pt-4">
          <div className="flex items-center justify-between">
            <div>
              <p className="font-medium">Processing Mode</p>
              <p className="text-sm text-muted-foreground">
                {isDryRun
                  ? 'Dry run - offers are logged but not actioned'
                  : 'Live - offers will be automatically processed'}
              </p>
            </div>
            <Button
              variant={isDryRun ? 'outline' : 'default'}
              size="sm"
              onClick={handleToggleDryRun}
            >
              {isDryRun ? (
                <>
                  <Play className="mr-2 h-4 w-4" />
                  Go Live
                </>
              ) : (
                <>
                  <Pause className="mr-2 h-4 w-4" />
                  Pause
                </>
              )}
            </Button>
          </div>

          {!isDryRun && (
            <div className="mt-3 p-3 rounded-lg bg-emerald-500/10 border border-emerald-500/20">
              <p className="text-sm font-medium text-emerald-600 flex items-center gap-2">
                <span className="relative flex h-2 w-2">
                  <span className="animate-ping absolute inline-flex h-full w-full rounded-full bg-emerald-400 opacity-75"></span>
                  <span className="relative inline-flex rounded-full h-2 w-2 bg-emerald-500"></span>
                </span>
                Automation is LIVE
              </p>
            </div>
          )}
        </div>
      </CardContent>
    </Card>
  )
}
