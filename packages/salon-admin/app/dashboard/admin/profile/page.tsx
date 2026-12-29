'use client';

import { useCallback, useEffect, useState } from 'react';
import { DashboardLayout } from '@/components/dashboard-layout';
import { Card, CardContent, CardHeader, CardTitle } from '@/components/ui/card';
import { useAuth } from '@/lib/auth-context';
import { api } from '@/lib/api-client';
import { useToast } from '@/hooks/use-toast';
import { useSignalPageReady } from '@/hooks/useSignalPageReady';
import { useDefaultPhoneCountry } from '@/hooks/useDefaultPhoneCountry';
import { Loader2 } from 'lucide-react';
import { formatDistanceToNow } from 'date-fns';
import { parsePhoneNumberFromString, CountryCode } from 'libphonenumber-js';
import { AdminProfileHero } from '@/components/admin/profile/AdminProfileHero';
import { AdminAccountForm } from '@/components/admin/profile/AdminAccountForm';
import { AdminQuickActionsCard } from '@/components/admin/profile/AdminQuickActionsCard';

type AdminType = 'super_admin' | 'admin' | 'moderator';

interface AdminRecord {
  id: string;
  user_id: string;
  admin_type: AdminType;
  permissions: Record<string, boolean> | null;
  is_active: boolean | null;
  last_login: string | null;
  created_by: string | null;
  created_at: string | null;
  updated_at: string | null;
  role: string;
  mobile?: string | null;
  country_code?: string | null;
  first_name?: string | null;
  last_name?: string | null;
  profile_image_url?: string | null;
}

export default function AdminProfilePage() {
  const { user, refreshProfile } = useAuth();
  const { toast } = useToast();
  const defaultPhoneCountry = useDefaultPhoneCountry();
  const [adminRecord, setAdminRecord] = useState<AdminRecord | null>(null);
  const [loading, setLoading] = useState(true);
  useSignalPageReady(!loading);
  const [savingSection, setSavingSection] = useState<'account' | null>(null);
  const [avatarUploading, setAvatarUploading] = useState(false);
  const [accountSnapshot, setAccountSnapshot] = useState<{
    fullName: string;
    phone: string;
    defaultCountry: CountryCode;
  }>({
    fullName: '',
    phone: '',
    defaultCountry: 'US',
  });
  const [avatarUrl, setAvatarUrl] = useState<string | null>(null);

  const fetchAdminProfile = useCallback(
    async (options?: { silent?: boolean }) => {
      if (!user?.id) return;
      const showLoader = !options?.silent;
      if (showLoader) setLoading(true);
      try {
        const payload = (await api.profile()) as { admin?: AdminRecord | null };
        const record = (payload.admin as AdminRecord | null) || null;
        setAdminRecord(record);
      } catch (error: any) {
        toast({
          title: 'Unable to load admin profile',
          description: error.message || 'Please try again.',
          variant: 'destructive',
        });
      } finally {
        if (showLoader) setLoading(false);
      }
    },
    [user?.id, toast]
  );

  useEffect(() => {
    if (!user) return;
    const fullName = user.user_metadata?.full_name || user.email?.split('@')[0] || 'Admin User';
    setAccountSnapshot((prev) => ({
      ...prev,
      fullName,
    }));
    setAvatarUrl(user.user_metadata?.avatar_url || null);
  }, [user]);

  useEffect(() => {
    if (!adminRecord || !user) return;
    // Get name from auth user metadata (not from admins table)
    const metadataFullName = user.user_metadata?.full_name || '';
    const metadataFirst = user.user_metadata?.first_name || '';
    const metadataLast = user.user_metadata?.last_name || '';
    const derivedFullName = metadataFullName || `${metadataFirst} ${metadataLast}`.trim();
    if (derivedFullName) {
      setAccountSnapshot((prev) => ({
        ...prev,
        fullName: derivedFullName,
      }));
    }
  }, [user?.user_metadata?.full_name, user?.user_metadata?.first_name, user?.user_metadata?.last_name, adminRecord]);

  useEffect(() => {
    if (adminRecord?.profile_image_url) {
      setAvatarUrl(adminRecord.profile_image_url);
    }
  }, [adminRecord?.profile_image_url]);

  useEffect(() => {
    if (!adminRecord && !user?.phone) return;
    const phoneSource = adminRecord?.mobile || user?.phone || '';
    const parsed = phoneSource ? parsePhoneNumberFromString(phoneSource) : null;
    const countryFromRecord = (adminRecord?.country_code as CountryCode | null) || null;
    setAccountSnapshot((prev) => ({
      ...prev,
      phone: phoneSource || '',
      defaultCountry: countryFromRecord || parsed?.country || prev.defaultCountry,
    }));
  }, [adminRecord, user?.phone]);

  // Empty phone default follows Settings currency (USD → US, etc.).
  useEffect(() => {
    if (accountSnapshot.phone.trim()) return;
    setAccountSnapshot((prev) =>
      prev.defaultCountry === defaultPhoneCountry
        ? prev
        : { ...prev, defaultCountry: defaultPhoneCountry }
    );
  }, [defaultPhoneCountry, accountSnapshot.phone]);

  useEffect(() => {
    if (!user?.id) return;
    fetchAdminProfile();
  }, [user?.id, fetchAdminProfile]);

  async function handleAccountUpdate(values: { fullName: string; phone: string; defaultCountry: CountryCode }) {
    if (!user) return;
    setSavingSection('account');
    try {
      // Normalize phone number - PhoneInput returns international format (e.g., +923001234567)
      const phoneValue = values.phone?.trim() || null;
      const trimmedName = values.fullName.trim();
      const [firstName, ...rest] = trimmedName.split(/\s+/).filter(Boolean);
      const lastName = rest.length ? rest.join(' ') : null;
      
      await api.updateProfile({
        first_name: firstName || null,
        last_name: lastName,
        mobile: phoneValue,
        country_code: values.defaultCountry || null,
      });

      if (adminRecord) {
        try {
          await api.updateAdmin(adminRecord.id, {
            mobile: phoneValue,
            countryCode: values.defaultCountry || null,
            displayName: trimmedName,
          });
        } catch {
          // Branch admins cannot patch the admins table; profile update is enough.
        }
      }

      // Update local state optimistically
      setAccountSnapshot({
        fullName: values.fullName,
        phone: phoneValue || '',
        defaultCountry: values.defaultCountry || accountSnapshot.defaultCountry,
      });
      
      // Update adminRecord locally
      setAdminRecord((prev) => prev ? {
        ...prev,
        mobile: phoneValue,
        country_code: values.defaultCountry || null,
        updated_at: new Date().toISOString(),
      } : null);
      
      toast({ 
        title: 'Account updated',
        description: phoneValue ? `Phone number updated to ${phoneValue}` : 'Phone number cleared',
      });
      
      // Refresh profile to get latest data from server
      await refreshProfile();
    } catch (error: any) {
      console.error('Account update error:', error);
      toast({
        title: 'Update failed',
        description: error.message || 'Unable to update account. Please try again.',
        variant: 'destructive',
      });
    } finally {
      setSavingSection(null);
    }
  }

  async function handleAvatarUpload(file: File) {
    if (!user?.id) return;
    setAvatarUploading(true);
    try {
      const uploaded = (await api.upload(file, 'admin-profile-img')) as { publicUrl?: string; public_url?: string };
      const publicUrl = String(uploaded.publicUrl || uploaded.public_url || '').replace(/\/+$/, '');
      if (!publicUrl) throw new Error('Upload did not return a public URL');

      await api.updateProfile({ profile_image_url: publicUrl });

      if (adminRecord) {
        setAdminRecord({ ...adminRecord, profile_image_url: publicUrl });
      }

      setAvatarUrl(publicUrl);
      await refreshProfile();
      toast({ title: 'Avatar updated' });
    } catch (error: any) {
      toast({
        title: 'Upload failed',
        description: error.message || 'Unable to upload avatar.',
        variant: 'destructive',
      });
    } finally {
      setAvatarUploading(false);
    }
  }
  const lastLogin = adminRecord?.last_login || (user as { last_sign_in_at?: string | null } | null)?.last_sign_in_at || null;
  const fullName = accountSnapshot.fullName || 'Admin User';
  const phone = accountSnapshot.phone || '';
  const defaultCountry = accountSnapshot.defaultCountry;
  const email = user?.email || '—';

  return (
    <DashboardLayout>
      <div className="mx-auto w-full max-w-[1600px] space-y-4 sm:space-y-5">
        <div className="flex flex-col gap-3 sm:flex-row sm:items-start sm:justify-between">
          <div className="min-w-0">
            <h1 className="text-2xl sm:text-[1.75rem] font-bold tracking-tight text-slate-900 leading-tight">
              Admin Profile
            </h1>
            <p className="text-sm text-slate-500 mt-1">
              Centralize your admin identity, workspace access, and daily workflows.
            </p>
          </div>
        </div>

        {loading || !adminRecord ? (
          <Card className="border-[var(--admin-border)] shadow-sm">
            <CardContent className="py-16 flex flex-col sm:flex-row items-center justify-center gap-3">
              <Loader2 className="h-6 w-6 animate-spin text-[var(--admin-blue)]" />
              <span className="text-sm text-slate-500">Loading admin profile…</span>
            </CardContent>
          </Card>
        ) : (
          <>
            <AdminProfileHero
              fullName={fullName}
              email={email}
              adminType={adminRecord.admin_type}
              role={adminRecord.role || 'admin'}
              isActive={Boolean(adminRecord.is_active ?? true)}
              lastLogin={lastLogin}
              avatarUrl={avatarUrl}
              uploading={avatarUploading}
              onAvatarUpload={handleAvatarUpload}
            />

            <div className="grid grid-cols-1 lg:grid-cols-2 gap-4 sm:gap-5 items-stretch">
              <AdminAccountForm
                initialFullName={fullName}
                email={email}
                phone={phone}
                defaultCountry={defaultCountry}
                saving={savingSection === 'account'}
                onSubmit={handleAccountUpdate}
              />
              <AdminQuickActionsCard />
            </div>

            <Card className="border-[var(--admin-border)] shadow-sm overflow-hidden">
              <CardHeader className="px-4 sm:px-5 pt-4 sm:pt-5 pb-3 border-b border-[var(--admin-border)] bg-gradient-to-r from-[var(--admin-blue-soft)]/50 to-white">
                <CardTitle className="text-base sm:text-lg font-bold text-slate-900 tracking-tight">
                  Activity & Metadata
                </CardTitle>
                <p className="text-xs text-slate-500 mt-1">
                  Account timeline and access provenance.
                </p>
              </CardHeader>
              <CardContent className="px-4 sm:px-5 py-4 sm:py-5">
                <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-4 gap-2.5 sm:gap-3">
                  {[
                    {
                      label: 'Last Login',
                      value: lastLogin
                        ? new Date(lastLogin).toLocaleString()
                        : 'No record',
                      hint: lastLogin
                        ? formatDistanceToNow(new Date(lastLogin), { addSuffix: true })
                        : null,
                    },
                    {
                      label: 'Created',
                      value: adminRecord.created_at
                        ? new Date(adminRecord.created_at).toLocaleDateString()
                        : '—',
                      hint: null,
                    },
                    {
                      label: 'Updated',
                      value: adminRecord.updated_at
                        ? new Date(adminRecord.updated_at).toLocaleDateString()
                        : '—',
                      hint: null,
                    },
                    {
                      label: 'Created By',
                      value: adminRecord.created_by ? 'HQ Admin' : 'Self',
                      hint: null,
                    },
                  ].map((item) => (
                    <div
                      key={item.label}
                      className="rounded-xl border border-[var(--admin-border)] bg-white px-3.5 py-3 shadow-sm"
                    >
                      <p className="text-[10px] font-semibold uppercase tracking-wide text-slate-400">
                        {item.label}
                      </p>
                      <p className="font-semibold text-sm text-slate-800 mt-1.5 break-words">
                        {item.value}
                      </p>
                      {item.hint ? (
                        <p className="text-[11px] text-slate-500 mt-0.5">{item.hint}</p>
                      ) : null}
                    </div>
                  ))}
                </div>
              </CardContent>
            </Card>
          </>
        )}
      </div>
    </DashboardLayout>
  );
}


