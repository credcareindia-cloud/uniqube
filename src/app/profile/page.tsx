import { useEffect, useState } from 'react'
import { Building, Calendar, Loader, Mail, MapPin, Phone, Save } from 'lucide-react'
import { Button } from '@/components/ui/button'
import { Input } from '@/components/ui/input'
import { Label } from '@/components/ui/label'
import { authenticatedFetch } from '@/utils/authenticatedFetch'
import { useAuth } from '@/contexts/AuthContext'
import { getApiUrl } from '@/config/api'
import { ROLE_LABELS, type WorkspaceRole } from '@/auth/permissions'
import { Skeleton } from '@/components/ui/skeleton'

type ProfileForm = {
  name: string
  email: string
  phone: string
  location: string
  company: string
  role: string
  joinDate: string
}

const EMPTY: ProfileForm = {
  name: '',
  email: '',
  phone: '',
  location: '',
  company: '',
  role: '',
  joinDate: '',
}

function roleLabel(role: string) {
  return ROLE_LABELS[role as WorkspaceRole] ?? role
}

function initials(name: string) {
  const parts = name.trim().split(/\s+/).filter(Boolean)
  if (parts.length === 0) return 'U'
  if (parts.length === 1) return parts[0].slice(0, 2).toUpperCase()
  return (parts[0][0] + parts[parts.length - 1][0]).toUpperCase()
}

function ContactRow({ icon: Icon, value, empty }: { icon: typeof Mail; value: string; empty: string }) {
  return (
    <div className="flex items-center gap-3 rounded-2xl bg-white px-3 py-2.5 border border-black/5">
      <Icon className="h-4 w-4 shrink-0 text-[var(--uq-icon)]" />
      <span className={`min-w-0 truncate text-sm ${value ? 'text-[var(--uq-ink)]' : 'text-[var(--uq-muted)]'}`}>
        {value || empty}
      </span>
    </div>
  )
}

export default function ProfilePage() {
  const { user } = useAuth()
  const [isEditing, setIsEditing] = useState(false)
  const [loading, setLoading] = useState(true)
  const [saving, setSaving] = useState(false)
  const [error, setError] = useState<string | null>(null)
  const [formData, setFormData] = useState<ProfileForm>({
    ...EMPTY,
    name: user?.name || '',
    email: user?.email || '',
  })
  const [saved, setSaved] = useState<ProfileForm>(formData)

  useEffect(() => {
    void loadUserProfile()
  }, [user])

  const loadUserProfile = async () => {
    try {
      setLoading(true)
      setError(null)
      const response = await authenticatedFetch(getApiUrl('user/profile'))
      if (!response.ok) throw new Error('Could not load your profile')
      const data = await response.json()
      const next: ProfileForm = {
        name: data.name || user?.name || '',
        email: data.email || user?.email || '',
        phone: data.phone || '',
        location: data.location || '',
        company: data.company || '',
        role: data.userRole || data.role || '',
        joinDate: data.createdAt
          ? new Date(data.createdAt).toLocaleDateString('en-GB', { month: 'long', year: 'numeric' })
          : '',
      }
      setFormData(next)
      setSaved(next)
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Could not load your profile')
    } finally {
      setLoading(false)
    }
  }

  const handleSave = async () => {
    try {
      setSaving(true)
      setError(null)
      const response = await authenticatedFetch(getApiUrl('user/profile'), {
        method: 'PUT',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          name: formData.name,
          phone: formData.phone,
          location: formData.location,
          company: formData.company,
        }),
      })
      if (!response.ok) throw new Error('Could not save your profile')
      setSaved(formData)
      setIsEditing(false)
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Could not save your profile')
    } finally {
      setSaving(false)
    }
  }

  const handleInputChange = (field: keyof ProfileForm, value: string) => {
    setFormData((prev) => ({ ...prev, [field]: value }))
  }

  if (loading) {
    return (
      <div className="grid grid-cols-1 gap-4 lg:grid-cols-[280px_minmax(0,1fr)]" role="status" aria-label="Loading profile">
        <div className="rounded-3xl border border-black/5 bg-[var(--uq-offwhite)] p-5 space-y-4">
          <Skeleton className="mx-auto h-20 w-20 rounded-full" />
          <Skeleton className="mx-auto h-5 w-28" />
          <Skeleton className="h-10 w-full rounded-2xl" />
          <Skeleton className="h-10 w-full rounded-2xl" />
        </div>
        <div className="rounded-3xl border border-black/5 bg-white p-5 space-y-4">
          <Skeleton className="h-6 w-48" />
          <div className="grid grid-cols-1 gap-4 sm:grid-cols-2">
            {Array.from({ length: 6 }, (_, i) => (
              <Skeleton key={i} className="h-16 w-full rounded-xl" />
            ))}
          </div>
        </div>
      </div>
    )
  }

  return (
    <div className="grid grid-cols-1 gap-4 lg:grid-cols-[280px_minmax(0,1fr)]">
      <aside className="rounded-3xl border border-black/5 bg-[var(--uq-offwhite)] p-5 sm:p-6">
        <div className="flex flex-col items-center text-center">
          <div className="flex h-20 w-20 items-center justify-center rounded-full bg-[var(--uq-navy)] text-xl font-semibold text-white">
            {initials(formData.name)}
          </div>
          <h2 className="mt-4 text-lg font-semibold text-[var(--uq-ink)]">{formData.name || 'Your account'}</h2>
          <p className="mt-1 text-sm text-[var(--uq-muted)]">{roleLabel(formData.role) || 'Member'}</p>
          {formData.joinDate && (
            <p className="mt-2 inline-flex items-center gap-1.5 text-xs text-[var(--uq-muted)]">
              <Calendar className="h-3.5 w-3.5" />
              Joined {formData.joinDate}
            </p>
          )}
        </div>
        <div className="mt-5 space-y-2">
          <ContactRow icon={Mail} value={formData.email} empty="No email" />
          <ContactRow icon={Phone} value={formData.phone} empty="No phone number" />
          <ContactRow icon={MapPin} value={formData.location} empty="No location" />
          <ContactRow icon={Building} value={formData.company} empty="No company" />
        </div>
      </aside>

      <section className="rounded-3xl border border-black/5 bg-white p-5 sm:p-6">
        <div className="flex flex-col gap-3 sm:flex-row sm:items-start sm:justify-between">
          <div>
            <h3 className="text-lg font-semibold text-[var(--uq-ink)]">Personal information</h3>
            <p className="mt-1 text-sm text-[var(--uq-muted)]">Name, contact details and company. Email and role stay locked.</p>
          </div>
          {!isEditing ? (
            <Button onClick={() => setIsEditing(true)} className="w-full sm:w-auto">
              Edit profile
            </Button>
          ) : (
            <div className="flex w-full flex-col gap-2 sm:w-auto sm:flex-row">
              <Button
                variant="secondary"
                className="flex-1 sm:flex-none"
                disabled={saving}
                onClick={() => {
                  setFormData(saved)
                  setIsEditing(false)
                  setError(null)
                }}
              >
                Cancel
              </Button>
              <Button onClick={() => void handleSave()} className="flex-1 sm:flex-none" disabled={saving}>
                {saving ? (
                  <>
                    <Loader className="h-4 w-4 animate-spin" />
                    Saving…
                  </>
                ) : (
                  <>
                    <Save className="h-4 w-4" />
                    Save changes
                  </>
                )}
              </Button>
            </div>
          )}
        </div>

        {error && (
          <p className="mt-4 rounded-xl border border-red-200 bg-red-50 px-3 py-2 text-sm text-red-700">{error}</p>
        )}

        <div className="mt-6 grid grid-cols-1 gap-4 sm:grid-cols-2">
          <div className="space-y-1.5">
            <Label htmlFor="name" className="text-[var(--uq-ink)]">Full name</Label>
            <Input id="name" value={formData.name} onChange={(e) => handleInputChange('name', e.target.value)} disabled={!isEditing} />
          </div>
          <div className="space-y-1.5">
            <Label htmlFor="email" className="text-[var(--uq-ink)]">Email address</Label>
            <Input id="email" type="email" value={formData.email} disabled />
          </div>
          <div className="space-y-1.5">
            <Label htmlFor="phone" className="text-[var(--uq-ink)]">Phone number</Label>
            <Input
              id="phone"
              value={formData.phone}
              onChange={(e) => handleInputChange('phone', e.target.value)}
              disabled={!isEditing}
              placeholder={isEditing ? 'Add a phone number' : ''}
            />
          </div>
          <div className="space-y-1.5">
            <Label htmlFor="location" className="text-[var(--uq-ink)]">Location</Label>
            <Input
              id="location"
              value={formData.location}
              onChange={(e) => handleInputChange('location', e.target.value)}
              disabled={!isEditing}
              placeholder={isEditing ? 'City or site' : ''}
            />
          </div>
          <div className="space-y-1.5">
            <Label htmlFor="company" className="text-[var(--uq-ink)]">Company</Label>
            <Input
              id="company"
              value={formData.company}
              onChange={(e) => handleInputChange('company', e.target.value)}
              disabled={!isEditing}
              placeholder={isEditing ? 'Company name' : ''}
            />
          </div>
          <div className="space-y-1.5">
            <Label htmlFor="role" className="text-[var(--uq-ink)]">Role</Label>
            <Input id="role" value={roleLabel(formData.role)} disabled />
          </div>
        </div>
      </section>
    </div>
  )
}
