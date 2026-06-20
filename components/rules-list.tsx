'use client'

import { useState } from 'react'
import { Button } from '@/components/ui/button'
import { Card, CardContent, CardHeader, CardTitle } from '@/components/ui/card'
import { Badge } from '@/components/ui/badge'
import { Switch } from '@/components/ui/switch'
import {
  GripVertical,
  Pencil,
  Trash2,
  Plus,
  ChevronUp,
  ChevronDown,
  FlaskConical,
} from 'lucide-react'
import { RuleDialog } from './rule-dialog'
import { RulesTestDialog } from './rules-test-dialog'
import {
  updateRule,
  deleteRule,
  reorderRules,
} from '@/app/actions/rules'
import type { Rule } from '@/lib/db/schema'

interface RulesListProps {
  initialRules: Rule[]
  canEdit?: boolean
}

const CONDITION_LABELS: Record<string, string> = {
  gross_percent: 'Offer % of BIN (Gross)',
  net_percent: 'Offer % of BIN (Net)',
  gross_floor: 'Gross Floor',
  net_floor: 'Net Floor',
}

const OPERATOR_LABELS: Record<string, string> = {
  gte: '>=',
  lte: '<=',
  gt: '>',
  lt: '<',
  eq: '=',
}

const ACTION_COLORS: Record<string, string> = {
  accept: 'bg-emerald-500/10 text-emerald-600 border-emerald-500/20',
  decline: 'bg-red-500/10 text-red-600 border-red-500/20',
  counter: 'bg-amber-500/10 text-amber-600 border-amber-500/20',
}

export function RulesList({ initialRules, canEdit = false }: RulesListProps) {
  const [rules, setRules] = useState<Rule[]>(initialRules)
  const [dialogOpen, setDialogOpen] = useState(false)
  const [testDialogOpen, setTestDialogOpen] = useState(false)
  const [editingRule, setEditingRule] = useState<Rule | null>(null)
  const [isReordering, setIsReordering] = useState(false)

  const handleToggleActive = async (rule: Rule) => {
    const formData = new FormData()
    formData.append('id', rule.id.toString())
    formData.append('name', rule.name)
    formData.append('priority', rule.priority.toString())
    formData.append('isActive', (!rule.isActive).toString())
    formData.append('conditionType', rule.conditionType)
    formData.append('conditionOperator', rule.conditionOperator)
    formData.append('conditionValue', rule.conditionValue)
    formData.append('actionType', rule.actionType)
    if (rule.counterFormula) formData.append('counterFormula', rule.counterFormula)
    if (rule.counterValue) formData.append('counterValue', rule.counterValue)

    const result = await updateRule(formData)
    if (result.success && result.rule) {
      setRules((prev) =>
        prev.map((r) => (r.id === rule.id ? result.rule! : r))
      )
    }
  }

  const handleDelete = async (id: number) => {
    if (!confirm('Are you sure you want to delete this rule?')) return
    const result = await deleteRule(id)
    if (result.success) {
      setRules((prev) => prev.filter((r) => r.id !== id))
    }
  }

  const handleMoveUp = async (index: number) => {
    if (index === 0 || isReordering) return
    setIsReordering(true)
    
    const newRules = [...rules]
    const temp = newRules[index]
    newRules[index] = newRules[index - 1]
    newRules[index - 1] = temp
    
    // Update priorities
    const reorderedIds = newRules.map((r) => r.id)
    const result = await reorderRules(reorderedIds)
    
    if (result.success) {
      setRules(newRules.map((r, i) => ({ ...r, priority: i })))
    }
    setIsReordering(false)
  }

  const handleMoveDown = async (index: number) => {
    if (index === rules.length - 1 || isReordering) return
    setIsReordering(true)
    
    const newRules = [...rules]
    const temp = newRules[index]
    newRules[index] = newRules[index + 1]
    newRules[index + 1] = temp
    
    const reorderedIds = newRules.map((r) => r.id)
    const result = await reorderRules(reorderedIds)
    
    if (result.success) {
      setRules(newRules.map((r, i) => ({ ...r, priority: i })))
    }
    setIsReordering(false)
  }

  const handleSaveRule = (savedRule: Rule) => {
    if (editingRule) {
      setRules((prev) =>
        prev.map((r) => (r.id === savedRule.id ? savedRule : r))
      )
    } else {
      setRules((prev) => [...prev, savedRule])
    }
    setDialogOpen(false)
    setEditingRule(null)
  }

  const formatCondition = (rule: Rule) => {
    const label = CONDITION_LABELS[rule.conditionType] || rule.conditionType
    const op = OPERATOR_LABELS[rule.conditionOperator] || rule.conditionOperator
    const value = rule.conditionType.includes('percent')
      ? `${rule.conditionValue}%`
      : `$${rule.conditionValue}`
    return `${label} ${op} ${value}`
  }

  const formatActionType = (rule: Rule) =>
    rule.actionType.charAt(0).toUpperCase() + rule.actionType.slice(1)

  const formatCounterFormula = (rule: Rule) => {
    if (!rule.counterFormula || !rule.counterValue) return null
    return rule.counterFormula === 'gross_percent'
      ? `${rule.counterValue}% of BIN Price`
      : rule.counterFormula === 'net_target'
      ? `Target net $${rule.counterValue}`
      : `Fixed $${rule.counterValue}`
  }

  return (
    <Card>
      <CardHeader className="flex flex-col items-stretch gap-3 sm:flex-row sm:items-center sm:justify-between sm:gap-2">
        <div className="flex items-center gap-2">
          <CardTitle className="text-lg">Automation Rules</CardTitle>
          {!canEdit && (
            <Badge variant="outline" className="text-muted-foreground">
              Read-only
            </Badge>
          )}
        </div>
        <div className="flex flex-col items-stretch gap-2 sm:flex-row sm:items-center">
          <Button
            variant="outline"
            size="sm"
            className="w-full sm:w-auto"
            onClick={() => setTestDialogOpen(true)}
          >
            <FlaskConical className="h-4 w-4 mr-2" />
            Test Rules
          </Button>
          {canEdit && (
            <Button
              size="icon"
              aria-label="Add Rule"
              className="w-full sm:w-9"
              onClick={() => {
                setEditingRule(null)
                setDialogOpen(true)
              }}
            >
              <Plus className="h-4 w-4" />
              <span className="sr-only">Add Rule</span>
            </Button>
          )}
        </div>
      </CardHeader>
      <CardContent>
        {rules.length === 0 ? (
          <div className="py-8 text-center text-muted-foreground">
            No rules configured. Add a rule to get started.
          </div>
        ) : (
          <div className="space-y-2">
            {rules
              .sort((a, b) => a.priority - b.priority)
              .map((rule, index) => (
                <div
                  key={rule.id}
                  className={`flex items-start gap-2 sm:gap-3 rounded-lg border p-3 transition-colors ${
                    rule.isActive ? 'bg-card' : 'bg-muted/50 opacity-60'
                  }`}
                >
                  <div className="flex flex-col gap-0.5 shrink-0">
                    {canEdit ? (
                      <>
                        <Button
                          variant="ghost"
                          size="icon"
                          className="h-5 w-5"
                          onClick={() => handleMoveUp(index)}
                          disabled={index === 0 || isReordering}
                        >
                          <ChevronUp className="h-3 w-3" />
                        </Button>
                        <GripVertical className="h-4 w-4 text-muted-foreground" />
                        <Button
                          variant="ghost"
                          size="icon"
                          className="h-5 w-5"
                          onClick={() => handleMoveDown(index)}
                          disabled={index === rules.length - 1 || isReordering}
                        >
                          <ChevronDown className="h-3 w-3" />
                        </Button>
                      </>
                    ) : (
                      <GripVertical className="h-4 w-4 text-muted-foreground" />
                    )}
                  </div>

                  <div className="flex-1 min-w-0 flex flex-col gap-3">
                    <div className="flex items-start justify-between gap-2">
                      <div className="min-w-0 space-y-1">
                        <p className="text-sm font-medium text-muted-foreground">Rule Name</p>
                        <span className="font-medium break-words">{rule.name}</span>
                      </div>

                      <div className="flex items-center gap-1 sm:gap-2 shrink-0">
                        {canEdit ? (
                          <>
                            <Switch
                              checked={rule.isActive}
                              onCheckedChange={() => handleToggleActive(rule)}
                            />
                            <Button
                              variant="ghost"
                              size="icon"
                              onClick={() => {
                                setEditingRule(rule)
                                setDialogOpen(true)
                              }}
                            >
                              <Pencil className="h-4 w-4" />
                            </Button>
                            <Button
                              variant="ghost"
                              size="icon"
                              onClick={() => handleDelete(rule.id)}
                            >
                              <Trash2 className="h-4 w-4" />
                            </Button>
                          </>
                        ) : (
                          <Badge
                            variant="outline"
                            className={
                              rule.isActive
                                ? 'bg-emerald-500/10 text-emerald-600 border-emerald-500/20'
                                : 'text-muted-foreground'
                            }
                          >
                            {rule.isActive ? 'Active' : 'Inactive'}
                          </Badge>
                        )}
                      </div>
                    </div>

                    <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
                      <div className="space-y-1">
                        <p className="text-sm font-medium text-muted-foreground">Condition</p>
                        <p className="text-sm break-words">If {formatCondition(rule)}</p>
                      </div>

                      <div className="space-y-1">
                        <p className="text-sm font-medium text-muted-foreground">Action</p>
                        <Badge
                          variant="outline"
                          className={ACTION_COLORS[rule.actionType]}
                        >
                          {formatActionType(rule)}
                        </Badge>
                      </div>

                      {rule.actionType === 'counter' && formatCounterFormula(rule) && (
                        <div className="space-y-1">
                          <p className="text-sm font-medium text-muted-foreground">Counter Formula</p>
                          <p className="text-sm break-words">{formatCounterFormula(rule)}</p>
                        </div>
                      )}
                    </div>
                  </div>
                </div>
              ))}
          </div>
        )}

        <RuleDialog
          open={dialogOpen}
          onOpenChange={setDialogOpen}
          rule={editingRule}
          onSave={handleSaveRule}
          nextPriority={rules.length}
        />

        <RulesTestDialog
          open={testDialogOpen}
          onOpenChange={setTestDialogOpen}
          rules={rules}
        />
      </CardContent>
    </Card>
  )
}
