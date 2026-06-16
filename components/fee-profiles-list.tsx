'use client'

import { useState } from 'react'
import { Button } from '@/components/ui/button'
import { Card, CardContent, CardHeader, CardTitle } from '@/components/ui/card'
import { Input } from '@/components/ui/input'
import { Label } from '@/components/ui/label'
import { Badge } from '@/components/ui/badge'
import { Pencil, Check, X, Plus, Trash2 } from 'lucide-react'
import {
  createFeeProfile,
  updateFeeProfile,
  deleteFeeProfile,
  setActiveFeeProfile,
  deactivateFeeProfile,
} from '@/app/actions/rules'
import type { FeeProfile } from '@/lib/db/schema'

interface FeeProfilesListProps {
  initialProfiles: FeeProfile[]
  canEdit?: boolean
}

export function FeeProfilesList({ initialProfiles, canEdit = false }: FeeProfilesListProps) {
  const [profiles, setProfiles] = useState<FeeProfile[]>(initialProfiles)
  const [editingId, setEditingId] = useState<number | null>(null)
  const [isAdding, setIsAdding] = useState(false)

  const [formData, setFormData] = useState({
    name: '',
    fixedPerTransaction: '0.40',
    tier1Rate: '0.1235',
    tier1Cap: '2500.00',
    tier2Rate: '0.0235',
    trsFvfDiscount: '0.10',
  })

  const resetForm = () => {
    setFormData({
      name: '',
      fixedPerTransaction: '0.40',
      tier1Rate: '0.1235',
      tier1Cap: '2500.00',
      tier2Rate: '0.0235',
      trsFvfDiscount: '0.10',
    })
  }

  const startEdit = (profile: FeeProfile) => {
    setEditingId(profile.id)
    setFormData({
      name: profile.name,
      fixedPerTransaction: profile.fixedPerTransaction,
      tier1Rate: profile.tier1Rate,
      tier1Cap: profile.tier1Cap,
      tier2Rate: profile.tier2Rate,
      trsFvfDiscount: profile.trsFvfDiscount,
    })
  }

  const handleSave = async (id?: number) => {
    const fd = new FormData()
    if (id) fd.append('id', id.toString())
    fd.append('name', formData.name)
    fd.append('fixedPerTransaction', formData.fixedPerTransaction)
    fd.append('tier1Rate', formData.tier1Rate)
    fd.append('tier1Cap', formData.tier1Cap)
    fd.append('tier2Rate', formData.tier2Rate)
    fd.append('trsFvfDiscount', formData.trsFvfDiscount)

    const result = id
      ? await updateFeeProfile(fd)
      : await createFeeProfile(fd)

    if (result.success && result.profile) {
      if (id) {
        setProfiles((prev) =>
          prev.map((p) => (p.id === id ? result.profile! : p))
        )
      } else {
        setProfiles((prev) => [...prev, result.profile!])
      }
      setEditingId(null)
      setIsAdding(false)
      resetForm()
    }
  }

  const handleDelete = async (id: number) => {
    if (!confirm('Delete this fee profile?')) return
    const result = await deleteFeeProfile(id)
    if (result.success) {
      setProfiles((prev) => prev.filter((p) => p.id !== id))
    }
  }

  const handleSetActive = async (id: number) => {
    const result = await setActiveFeeProfile(id)
    if (result.success) {
      setProfiles((prev) =>
        prev.map((p) => ({ ...p, isActive: p.id === id }))
      )
    }
  }

  const handleDeactivate = async (id: number) => {
    const result = await deactivateFeeProfile(id)
    if (result.success) {
      setProfiles((prev) =>
        prev.map((p) => (p.id === id ? { ...p, isActive: false } : p))
      )
    }
  }

  const formatPercent = (value: string) => {
    return `${(parseFloat(value) * 100).toFixed(2)}%`
  }

  const ProfileForm = ({ id }: { id?: number }) => (
    <div className="space-y-4 p-4 border rounded-lg bg-muted/30">
      <div className="grid grid-cols-1 sm:grid-cols-2 gap-4">
        <div className="sm:col-span-2">
          <Label>Profile Name</Label>
          <Input
            value={formData.name}
            onChange={(e) =>
              setFormData((prev) => ({ ...prev, name: e.target.value }))
            }
            placeholder="e.g., Standard eBay Fees"
          />
        </div>

        <div>
          <Label>Fixed Fee per Transaction</Label>
          <div className="relative">
            <span className="absolute left-3 top-1/2 -translate-y-1/2 text-muted-foreground">
              $
            </span>
            <Input
              type="number"
              step="0.01"
              className="pl-6"
              value={formData.fixedPerTransaction}
              onChange={(e) =>
                setFormData((prev) => ({
                  ...prev,
                  fixedPerTransaction: e.target.value,
                }))
              }
            />
          </div>
        </div>

        <div>
          <Label>TRS FVF Discount</Label>
          <div className="relative">
            <Input
              type="number"
              step="0.01"
              value={(parseFloat(formData.trsFvfDiscount) * 100).toString()}
              onChange={(e) =>
                setFormData((prev) => ({
                  ...prev,
                  trsFvfDiscount: (parseFloat(e.target.value) / 100).toString(),
                }))
              }
            />
            <span className="absolute right-3 top-1/2 -translate-y-1/2 text-muted-foreground">
              %
            </span>
          </div>
        </div>

        <div>
          <Label>Tier 1 Rate (up to cap)</Label>
          <div className="relative">
            <Input
              type="number"
              step="0.01"
              value={(parseFloat(formData.tier1Rate) * 100).toString()}
              onChange={(e) =>
                setFormData((prev) => ({
                  ...prev,
                  tier1Rate: (parseFloat(e.target.value) / 100).toString(),
                }))
              }
            />
            <span className="absolute right-3 top-1/2 -translate-y-1/2 text-muted-foreground">
              %
            </span>
          </div>
        </div>

        <div>
          <Label>Tier 1 Cap</Label>
          <div className="relative">
            <span className="absolute left-3 top-1/2 -translate-y-1/2 text-muted-foreground">
              $
            </span>
            <Input
              type="number"
              step="0.01"
              className="pl-6"
              value={formData.tier1Cap}
              onChange={(e) =>
                setFormData((prev) => ({ ...prev, tier1Cap: e.target.value }))
              }
            />
          </div>
        </div>

        <div>
          <Label>Tier 2 Rate (above cap)</Label>
          <div className="relative">
            <Input
              type="number"
              step="0.01"
              value={(parseFloat(formData.tier2Rate) * 100).toString()}
              onChange={(e) =>
                setFormData((prev) => ({
                  ...prev,
                  tier2Rate: (parseFloat(e.target.value) / 100).toString(),
                }))
              }
            />
            <span className="absolute right-3 top-1/2 -translate-y-1/2 text-muted-foreground">
              %
            </span>
          </div>
        </div>
      </div>

      <div className="flex justify-end gap-2">
        <Button
          variant="outline"
          size="sm"
          onClick={() => {
            setEditingId(null)
            setIsAdding(false)
            resetForm()
          }}
        >
          <X className="mr-1 h-4 w-4" />
          Cancel
        </Button>
        <Button size="sm" onClick={() => handleSave(id)}>
          <Check className="mr-1 h-4 w-4" />
          Save
        </Button>
      </div>
    </div>
  )

  return (
    <Card>
      <CardHeader className="flex flex-row items-center justify-between">
        <div className="flex items-center gap-2">
          <CardTitle className="text-lg">Fee Profiles</CardTitle>
          {!canEdit && (
            <Badge variant="outline" className="text-muted-foreground">
              Read-only
            </Badge>
          )}
        </div>
        {canEdit && !isAdding && (
          <Button
            size="sm"
            variant="outline"
            onClick={() => {
              resetForm()
              setIsAdding(true)
            }}
          >
            <Plus className="h-4 w-4 sm:mr-2" />
            <span className="hidden sm:inline">Add Profile</span>
          </Button>
        )}
      </CardHeader>
      <CardContent className="space-y-4">
        {isAdding && <ProfileForm />}

        {profiles.length === 0 && !isAdding ? (
          <div className="py-8 text-center text-muted-foreground">
            No fee profiles configured. Add a profile to estimate net proceeds.
          </div>
        ) : (
          profiles.map((profile) =>
            editingId === profile.id ? (
              <ProfileForm key={profile.id} id={profile.id} />
            ) : (
              <div
                key={profile.id}
                className="p-4 rounded-lg space-y-4 bg-white"
              >
                <div className="flex items-center justify-between gap-2">
                  <div className="flex items-center gap-2 min-w-0">
                    <span className="font-medium truncate">{profile.name}</span>
                    {profile.isActive && <Badge variant="default">Active</Badge>}
                  </div>
                  <div className="flex items-center gap-1 shrink-0">
                    {canEdit && (
                      <>
                        {profile.isActive ? (
                          <Button
                            variant="ghost"
                            size="sm"
                            onClick={() => handleDeactivate(profile.id)}
                          >
                            Deactivate
                          </Button>
                        ) : (
                          <Button
                            variant="ghost"
                            size="sm"
                            onClick={() => handleSetActive(profile.id)}
                          >
                            Set Active
                          </Button>
                        )}
                        <Button
                          variant="ghost"
                          size="icon"
                          aria-label="Edit profile"
                          onClick={() => startEdit(profile)}
                        >
                          <Pencil className="h-4 w-4" />
                        </Button>
                        <Button
                          variant="ghost"
                          size="icon"
                          aria-label="Delete profile"
                          onClick={() => handleDelete(profile.id)}
                        >
                          <Trash2 className="h-4 w-4" />
                        </Button>
                      </>
                    )}
                  </div>
                </div>

                <div className="grid grid-cols-1 sm:grid-cols-2 gap-4">
                  <div className="space-y-1.5">
                    <Label className="text-foreground">Fixed Fee per Transaction</Label>
                    <div className="py-1 text-sm">
                      ${profile.fixedPerTransaction}
                    </div>
                  </div>
                  <div className="space-y-1.5">
                    <Label className="text-foreground">TRS FVF Discount</Label>
                    <div className="py-1 text-sm">
                      {formatPercent(profile.trsFvfDiscount)}
                    </div>
                  </div>
                  <div className="space-y-1.5">
                    <Label className="text-foreground">Tier 1 Rate (up to cap)</Label>
                    <div className="py-1 text-sm">
                      {formatPercent(profile.tier1Rate)}
                    </div>
                  </div>
                  <div className="space-y-1.5">
                    <Label className="text-foreground">Tier 1 Cap</Label>
                    <div className="py-1 text-sm">
                      ${profile.tier1Cap}
                    </div>
                  </div>
                  <div className="space-y-1.5">
                    <Label className="text-foreground">Tier 2 Rate (above cap)</Label>
                    <div className="py-1 text-sm">
                      {formatPercent(profile.tier2Rate)}
                    </div>
                  </div>
                </div>
              </div>
            )
          )
        )}
      </CardContent>
    </Card>
  )
}
