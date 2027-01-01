import { Card, CardContent, CardFooter, CardHeader, CardTitle } from '@/components/ui/card';
import { Switch } from '@/components/ui/switch';
import { Button } from '@/components/ui/button';
import { Label } from '@/components/ui/label';

export type PermissionKey =
  | 'appointments'
  | 'customers'
  | 'staff'
  | 'services'
  | 'payments'
  | 'reports'
  | 'settings'
  | 'marketing';

export type AdminPermissions = Record<PermissionKey, boolean>;

interface AdminPermissionsCardProps {
  permissions: AdminPermissions;
  saving?: boolean;
  dirty?: boolean;
  onChange: (key: PermissionKey, value: boolean) => void;
  onSave: () => Promise<void>;
}

const PERMISSION_CONFIG: { key: PermissionKey; label: string; description: string }[] = [
  { key: 'appointments', label: 'Appointments', description: 'Manage bookings, status, and calendar' },
  { key: 'customers', label: 'Customers', description: 'Access customer profiles and notes' },
  { key: 'staff', label: 'Staff', description: 'Manage professionals and schedules' },
  { key: 'services', label: 'Services', description: 'Create or update service catalog' },
  { key: 'payments', label: 'Payments', description: 'View payment history and update statuses' },
  { key: 'reports', label: 'Reports', description: 'Access analytics and performance insights' },
  { key: 'settings', label: 'Settings', description: 'Update salon settings and integrations' },
  { key: 'marketing', label: 'Marketing', description: 'Send campaigns or manage promotions' },
];

export function AdminPermissionsCard({
  permissions,
  saving = false,
  dirty = false,
  onChange,
  onSave,
}: AdminPermissionsCardProps) {
  return (
    <Card>
      <CardHeader>
        <div className="flex items-center justify-between">
          <CardTitle>Permissions</CardTitle>
          <Button variant="secondary" size="sm" onClick={onSave} disabled={!dirty || saving}>
            {saving ? 'Saving…' : dirty ? 'Save changes' : 'Up to date'}
          </Button>
        </div>
        <p className="text-sm text-slate-500">Decide which modules this admin can access.</p>
      </CardHeader>
      <CardContent className="space-y-4">
        {PERMISSION_CONFIG.map((permission) => (
          <div
            key={permission.key}
            className="flex items-start justify-between rounded-lg border border-slate-200 px-4 py-3"
          >
            <div>
              <Label className="text-sm font-medium">{permission.label}</Label>
              <p className="text-xs text-slate-500">{permission.description}</p>
            </div>
            <Switch
              checked={permissions[permission.key]}
              onCheckedChange={(checked) => onChange(permission.key, checked)}
            />
          </div>
        ))}
      </CardContent>
      <CardFooter>
        <div className="text-xs text-slate-500">
          Permissions are stored as JSON in the `admins.permissions` column. Changes take effect immediately after
          saving.
        </div>
      </CardFooter>
    </Card>
  );
}

