import { useEffect, useState } from 'react';
import { Card, CardContent, CardHeader, CardTitle } from '@/components/ui/card';
import { Label } from '@/components/ui/label';
import { Button } from '@/components/ui/button';
import { Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from '@/components/ui/select';
import { Switch } from '@/components/ui/switch';

interface AdminRoleCardProps {
  adminType: 'super_admin' | 'admin' | 'moderator';
  isActive: boolean;
  role: string;
  createdAt: string | null;
  updatedAt: string | null;
  saving?: boolean;
  onSave: (payload: { adminType: AdminRoleCardProps['adminType']; isActive: boolean }) => Promise<void>;
}

const ADMIN_TYPE_OPTIONS: { value: AdminRoleCardProps['adminType']; label: string; description: string }[] = [
  { value: 'super_admin', label: 'Super Admin', description: 'Full access to every module' },
  { value: 'admin', label: 'Admin', description: 'Manage day-to-day operations' },
  { value: 'moderator', label: 'Moderator', description: 'Assist with limited privileges' },
];

export function AdminRoleCard({
  adminType,
  isActive,
  role,
  createdAt,
  updatedAt,
  saving = false,
  onSave,
}: AdminRoleCardProps) {
  const [typeValue, setTypeValue] = useState(adminType);
  const [activeValue, setActiveValue] = useState(isActive);

  useEffect(() => setTypeValue(adminType), [adminType]);
  useEffect(() => setActiveValue(isActive), [isActive]);

  const hasChanges = typeValue !== adminType || activeValue !== isActive;
  const description = ADMIN_TYPE_OPTIONS.find((opt) => opt.value === typeValue)?.description;

  async function handleSave() {
    if (!hasChanges) return;
    await onSave({ adminType: typeValue, isActive: activeValue });
  }

  return (
    <Card>
      <CardHeader>
        <div className="flex items-center justify-between">
          <div>
            <CardTitle>Admin Role</CardTitle>
            <p className="text-sm text-slate-500 mt-1">Control the responsibility level for this admin.</p>
          </div>
          <Button size="sm" variant="outline" onClick={handleSave} disabled={saving || !hasChanges}>
            {saving ? 'Saving...' : hasChanges ? 'Update' : 'Saved'}
          </Button>
        </div>
      </CardHeader>
      <CardContent className="space-y-5">
        <div className="space-y-2">
          <Label>Role Type</Label>
          <Select
            value={typeValue}
            onValueChange={(value) => setTypeValue(value as AdminRoleCardProps['adminType'])}
          >
            <SelectTrigger>
              <SelectValue placeholder="Select role" />
            </SelectTrigger>
            <SelectContent>
              {ADMIN_TYPE_OPTIONS.map((option) => (
                <SelectItem key={option.value} value={option.value}>
                  <div className="flex flex-col">
                    <span className="font-medium">{option.label}</span>
                    <span className="text-xs text-slate-500">{option.description}</span>
                  </div>
                </SelectItem>
              ))}
            </SelectContent>
          </Select>
          {description && <p className="text-xs text-slate-500 mt-1">{description}</p>}
        </div>

        <div className="flex items-center justify-between rounded-lg border border-slate-200 px-4 py-3">
          <div>
            <Label className="text-sm">Account Status</Label>
            <p className="text-xs text-slate-500">Disable access without deleting the admin.</p>
          </div>
          <Switch checked={activeValue} onCheckedChange={setActiveValue} />
        </div>

        <div className="grid grid-cols-2 gap-4 text-sm text-slate-500">
          <div>
            <p className="text-xs uppercase tracking-wide text-slate-400">Created</p>
            <p className="font-medium text-slate-700">{createdAt ? new Date(createdAt).toLocaleString() : '—'}</p>
          </div>
          <div>
            <p className="text-xs uppercase tracking-wide text-slate-400">Updated</p>
            <p className="font-medium text-slate-700">{updatedAt ? new Date(updatedAt).toLocaleString() : '—'}</p>
          </div>
          <div>
            <p className="text-xs uppercase tracking-wide text-slate-400">Platform Role</p>
            <p className="font-medium text-slate-700 capitalize">{role}</p>
          </div>
        </div>
      </CardContent>
    </Card>
  );
}

