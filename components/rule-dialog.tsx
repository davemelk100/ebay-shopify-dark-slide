'use client'

import { useState, useEffect } from 'react'
import {
  Dialog,
  DialogContent,
  DialogHeader,
  DialogTitle,
  DialogFooter,
} from '@/components/ui/dialog'
import { Button } from '@/components/ui/button'
import { Input } from '@/components/ui/input'
import { Label } from '@/components/ui/label'
import {
  Select,
  SelectContent,
  SelectItem,
  SelectTrigger,
  SelectValue,
} from '@/components/ui/select'
import { createRule, updateRule } from '@/app/actions/rules'
import type { Rule } from '@/lib/db/schema'

interface RuleDialogProps {
  open: boolean
  onOpenChange: (open: boolean) => void
  rule: Rule | null
  onSave: (rule: Rule) => void
  nextPriority: number
}

export function RuleDialog({
  open,
  onOpenChange,
  rule,
  onSave,
  nextPriority,
}: RuleDialogProps) {
  const [loading, setLoading] = useState(false)
  const [error, setError] = useState<string | null>(null)

  const [name, setName] = useState('')
  const [conditionType, setConditionType] = useState('gross_percent')
  const [conditionOperator, setConditionOperator] = useState('gte')
  const [conditionValue, setConditionValue] = useState('')
  const [actionType, setActionType] = useState('accept')
  const [counterFormula, setCounterFormula] = useState('gross_percent')
  const [counterValue, setCounterValue] = useState('')

  useEffect(() => {
    if (rule) {
      setName(rule.name)
      setConditionType(rule.conditionType)
      setConditionOperator(rule.conditionOperator)
      setConditionValue(rule.conditionValue)
      setActionType(rule.actionType)
      setCounterFormula(rule.counterFormula || 'gross_percent')
      setCounterValue(rule.counterValue || '')
    } else {
      setName('')
      setConditionType('gross_percent')
      setConditionOperator('gte')
      setConditionValue('')
      setActionType('accept')
      setCounterFormula('gross_percent')
      setCounterValue('')
    }
    setError(null)
  }, [rule, open])

  const handleSubmit = async (e: React.FormEvent) => {
    e.preventDefault()
    setLoading(true)
    setError(null)

    const formData = new FormData()
    if (rule) formData.append('id', rule.id.toString())
    formData.append('name', name)
    formData.append('priority', (rule?.priority ?? nextPriority).toString())
    formData.append('isActive', 'true')
    formData.append('conditionType', conditionType)
    formData.append('conditionOperator', conditionOperator)
    formData.append('conditionValue', conditionValue)
    formData.append('actionType', actionType)
    if (actionType === 'counter') {
      formData.append('counterFormula', counterFormula)
      formData.append('counterValue', counterValue)
    }

    const result = rule
      ? await updateRule(formData)
      : await createRule(formData)

    setLoading(false)

    if (result.success && result.rule) {
      onSave(result.rule)
    } else {
      setError(result.error || 'An error occurred')
    }
  }

  return (
    <Dialog open={open} onOpenChange={onOpenChange}>
      <DialogContent className="sm:max-w-[500px]">
        <DialogHeader>
          <DialogTitle>{rule ? 'Edit Rule' : 'Add Rule'}</DialogTitle>
        </DialogHeader>

        <form onSubmit={handleSubmit} className="space-y-4">
          <div className="space-y-2">
            <Label htmlFor="name">Rule Name</Label>
            <Input
              id="name"
              value={name}
              onChange={(e) => setName(e.target.value)}
              placeholder="e.g., Auto-accept 95%+ offers"
              required
            />
          </div>

          <div className="space-y-2">
            <Label>Condition</Label>
            <div className="grid grid-cols-1 sm:grid-cols-3 gap-2">
              <Select value={conditionType} onValueChange={setConditionType}>
                <SelectTrigger className="w-full">
                  <SelectValue />
                </SelectTrigger>
                <SelectContent>
                  <SelectItem value="gross_percent">Gross % of BIN</SelectItem>
                  <SelectItem value="net_percent">Net % of BIN</SelectItem>
                  <SelectItem value="gross_floor">Gross Amount</SelectItem>
                  <SelectItem value="net_floor">Net Amount</SelectItem>
                  <SelectItem value="margin_percent">Margin % (requires Shopify cost)</SelectItem>
                  <SelectItem value="min_profit">Min Profit $ (requires Shopify cost)</SelectItem>
                </SelectContent>
              </Select>

              <Select value={conditionOperator} onValueChange={setConditionOperator}>
                <SelectTrigger className="w-full">
                  <SelectValue />
                </SelectTrigger>
                <SelectContent>
                  <SelectItem value="gte">{'>='}</SelectItem>
                  <SelectItem value="lte">{'<='}</SelectItem>
                  <SelectItem value="gt">{'>'}</SelectItem>
                  <SelectItem value="lt">{'<'}</SelectItem>
                  <SelectItem value="eq">{'='}</SelectItem>
                </SelectContent>
              </Select>

              <Input
                type="number"
                step="0.01"
                value={conditionValue}
                onChange={(e) => setConditionValue(e.target.value)}
                placeholder={conditionType.includes('percent') ? '95' : '100.00'}
                required
              />
            </div>
            <p className="text-xs text-muted-foreground">
              {conditionType === 'margin_percent'
                ? 'Enter margin % (e.g., 20 means offer must yield 20% profit over cost)'
                : conditionType === 'min_profit'
                ? 'Enter minimum profit in dollars after cost and fees'
                : conditionType.includes('percent')
                ? 'Enter percentage (e.g., 95 for 95%)'
                : 'Enter dollar amount'}
            </p>
          </div>

          <div className="space-y-2">
            <Label>Action</Label>
            <Select value={actionType} onValueChange={setActionType}>
              <SelectTrigger className="w-full">
                <SelectValue />
              </SelectTrigger>
              <SelectContent>
                <SelectItem value="accept">Accept Offer</SelectItem>
                <SelectItem value="decline">Decline Offer</SelectItem>
                <SelectItem value="counter">Counter Offer</SelectItem>
              </SelectContent>
            </Select>
          </div>

          {actionType === 'counter' && (
            <div className="space-y-2">
              <Label>Counter Formula</Label>
              <div className="grid grid-cols-2 gap-2">
                <Select value={counterFormula} onValueChange={setCounterFormula}>
                  <SelectTrigger>
                    <SelectValue />
                  </SelectTrigger>
                  <SelectContent>
                    <SelectItem value="gross_percent">% of BIN Price</SelectItem>
                    <SelectItem value="net_target">Target Net Amount</SelectItem>
                    <SelectItem value="fixed">Fixed Price</SelectItem>
                  </SelectContent>
                </Select>

                <Input
                  type="number"
                  step="0.01"
                  value={counterValue}
                  onChange={(e) => setCounterValue(e.target.value)}
                  placeholder={counterFormula === 'gross_percent' ? '90' : '100.00'}
                  required
                />
              </div>
              <p className="text-xs text-muted-foreground">
                {counterFormula === 'gross_percent'
                  ? 'Counter at this % of the BIN price'
                  : counterFormula === 'net_target'
                  ? 'Counter to achieve this net amount after fees'
                  : 'Counter at this fixed price'}
              </p>
            </div>
          )}

          {error && (
            <p className="text-sm text-red-600">{error}</p>
          )}

          <DialogFooter>
            <Button
              type="button"
              variant="outline"
              onClick={() => onOpenChange(false)}
            >
              Cancel
            </Button>
            <Button type="submit" disabled={loading}>
              {loading ? 'Saving...' : rule ? 'Update Rule' : 'Add Rule'}
            </Button>
          </DialogFooter>
        </form>
      </DialogContent>
    </Dialog>
  )
}
