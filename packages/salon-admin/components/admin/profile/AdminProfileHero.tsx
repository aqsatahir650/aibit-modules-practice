import { useRef } from 'react';
import { Card, CardContent } from '@/components/ui/card';
import { Badge } from '@/components/ui/badge';
import { Button } from '@/components/ui/button';
import { UploadCloud, Shield, User } from 'lucide-react';

interface AdminProfileHeroProps {
  fullName: string;
  email: string;
  adminType: string;
  role: string;
  isActive: boolean;
  lastLogin: string | null;
  avatarUrl?: string | null;
  uploading?: boolean;
  onAvatarUpload?: (file: File) => Promise<void>;
}

export function AdminProfileHero({
  fullName,
  email,
  adminType,
  role,
  isActive,
  lastLogin,
  avatarUrl,
  uploading = false,
  onAvatarUpload,
}: AdminProfileHeroProps) {
  const fileRef = useRef<HTMLInputElement | null>(null);

  function handleSelectFile() {
    if (uploading) return;
    fileRef.current?.click();
  }

  async function handleFileChange(event: React.ChangeEvent<HTMLInputElement>) {
    if (!event.target.files?.length || !onAvatarUpload) return;
    const file = event.target.files[0];
    await onAvatarUpload(file);
    event.target.value = '';
  }

  return (
    <Card className="border-[var(--admin-border)] shadow-sm overflow-hidden">
      <CardContent className="p-0">
        <div className="bg-gradient-to-r from-[var(--admin-blue-soft)] via-white to-white px-4 sm:px-6 py-5 sm:py-6">
          <div className="flex flex-col gap-4 sm:gap-5 sm:flex-row sm:items-center sm:justify-between">
            <div className="flex items-center gap-3 sm:gap-4 flex-1 min-w-0">
              <div className="relative flex-shrink-0">
                <div className="h-16 w-16 sm:h-20 sm:w-20 rounded-full bg-[var(--admin-blue-soft)] flex items-center justify-center overflow-hidden border border-[var(--admin-border)] ring-2 ring-[var(--admin-blue)]/15">
                  {avatarUrl ? (
                    // eslint-disable-next-line @next/next/no-img-element
                    <img src={avatarUrl} alt={fullName} className="h-full w-full object-cover" />
                  ) : (
                    <User className="h-8 w-8 sm:h-10 sm:w-10 text-[var(--admin-blue)]" />
                  )}
                </div>
                <input
                  type="file"
                  ref={fileRef}
                  onChange={handleFileChange}
                  accept="image/*"
                  className="hidden"
                />
              </div>
              <div className="flex-1 min-w-0">
                <div className="flex items-center gap-2 flex-wrap">
                  <h2 className="text-xl sm:text-2xl font-bold tracking-tight text-slate-900 truncate">
                    {fullName}
                  </h2>
                  <Badge
                    variant="secondary"
                    className={`text-[10px] font-semibold ${
                      isActive
                        ? 'bg-emerald-50 text-emerald-700 border border-emerald-200'
                        : 'bg-slate-100 text-slate-600 border border-slate-200'
                    }`}
                  >
                    {isActive ? 'Active' : 'Inactive'}
                  </Badge>
                </div>
                <p className="text-xs sm:text-sm text-slate-500 mt-1 truncate">{email}</p>
                <div className="mt-2.5 flex flex-wrap gap-2 sm:gap-3 text-[11px] sm:text-xs text-slate-500">
                  <Badge
                    variant="secondary"
                    className="text-[10px] font-medium bg-white border border-[var(--admin-border)] text-[var(--admin-blue-strong)] inline-flex items-center gap-1"
                  >
                    <Shield className="h-3 w-3" />
                    <span className="capitalize">{role || adminType.replace('_', ' ')}</span>
                  </Badge>
                  {lastLogin && (
                    <span className="inline-flex items-center text-slate-500">
                      Last login:{' '}
                      <span className="ml-1 font-semibold text-slate-700">
                        {new Date(lastLogin).toLocaleString()}
                      </span>
                    </span>
                  )}
                </div>
              </div>
            </div>
            {onAvatarUpload && (
              <Button
                onClick={handleSelectFile}
                disabled={uploading}
                variant="outline"
                size="sm"
                className="w-full sm:w-auto h-9 rounded-lg border-[var(--admin-border)] bg-white hover:bg-[var(--admin-blue-soft)] hover:text-[var(--admin-blue-strong)] hover:border-[var(--admin-blue)]/35"
              >
                <UploadCloud className="h-4 w-4 mr-1.5" />
                {uploading ? 'Uploading…' : 'Update Avatar'}
              </Button>
            )}
          </div>
        </div>
      </CardContent>
    </Card>
  );
}
