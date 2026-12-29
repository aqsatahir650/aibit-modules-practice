'use client';

import { useState, useEffect, forwardRef } from 'react';
import { useRouter } from 'next/navigation';
import { api, tokenStore } from '@/lib/api-client';
import { useAuth } from '@/lib/auth-context';
import { useSalon } from '@/lib/salon-context';
import { Card, CardContent, CardHeader, CardTitle } from '@/components/ui/card';
import { Input } from '@/components/ui/input';
import { Label } from '@/components/ui/label';
import { Button } from '@/components/ui/button';
import { Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from '@/components/ui/select';
import { useToast } from '@/hooks/use-toast';
import { useSignalPageReady } from '@/hooks/useSignalPageReady';
import { User, Upload, Loader2, ArrowLeft } from 'lucide-react';
import PhoneInput from 'react-phone-number-input';
import type { CountryCode } from 'libphonenumber-js';
import 'react-phone-number-input/style.css';
import {
  FORM_LIMITS,
  clampText,
  lettersNameError,
  emailError as emailLimitError,
  passwordError as passwordLimitError,
} from '@/lib/form-limits';
import { useDefaultPhoneCountry } from '@/hooks/useDefaultPhoneCountry';
import { CurrencyPhoneMismatchNotice } from '@/components/phone/CurrencyPhoneMismatchNotice';

const PhoneInputField = forwardRef<HTMLInputElement, React.InputHTMLAttributes<HTMLInputElement>>(
  ({ className, ...props }, ref) => (
    <Input
      ref={ref}
      className={`pl-4 text-sm sm:text-base ${className || ''}`}
      {...props}
    />
  )
);
PhoneInputField.displayName = 'PhoneInputField';

export default function CreateAdminPage() {
  const router = useRouter();
  const { user } = useAuth();
  const { toast } = useToast();
  const defaultPhoneCountry = useDefaultPhoneCountry();
  const [loading, setLoading] = useState(true);
  useSignalPageReady(!loading);
  const [isSuperAdmin, setIsSuperAdmin] = useState(false);
  const [submitting, setSubmitting] = useState(false);
  const [navigating, setNavigating] = useState(false);

  // Form state
  const [imageFile, setImageFile] = useState<File | null>(null);
  const [imagePreview, setImagePreview] = useState<string | null>(null);
  const [imageError, setImageError] = useState<string | null>(null);
  const [displayName, setDisplayName] = useState('');
  const [displayNameError, setDisplayNameError] = useState<string | null>(null);
  const [email, setEmail] = useState('');
  const [emailError, setEmailError] = useState<string | null>(null);
  const [password, setPassword] = useState('');
  const [passwordError, setPasswordError] = useState<string | null>(null);
  const [phone, setPhone] = useState('');
  const [countryCode, setCountryCode] = useState<CountryCode>('US');
  const [adminType, setAdminType] = useState<'super_admin' | 'admin' | 'moderator'>('admin');
  const [assignedSalonId, setAssignedSalonId] = useState<string>('');
  const [permissions, setPermissions] = useState<Record<string, boolean>>({});
  const { salons } = useSalon();

  useEffect(() => {
    if (phone.trim() || countryCode === defaultPhoneCountry) return;
    setCountryCode(defaultPhoneCountry);
  }, [defaultPhoneCountry, phone, countryCode]);

  // Check if user is super_admin
  useEffect(() => {
    async function checkSuperAdmin() {
      if (!user?.id) {
        router.push('/login');
        return;
      }

      try {
        const me = (await api.me()) as { adminType?: string };
        if (me?.adminType === 'super_admin') {
          setIsSuperAdmin(true);
        } else {
          toast({
            title: 'Access Denied',
            description: 'Only super admins can create new admins.',
            variant: 'destructive',
          });
          router.push('/dashboard');
        }
      } catch (error: any) {
        toast({
          title: 'Error',
          description: error.message || 'Failed to verify permissions.',
          variant: 'destructive',
        });
        router.push('/dashboard');
      } finally {
        setLoading(false);
      }
    }

    checkSuperAdmin();
  }, [user, router, toast]);

  const handleImageChange = (e: React.ChangeEvent<HTMLInputElement>) => {
    const file = e.target.files?.[0] || null;
    setImageError(null);
    if (file) {
      const maxSizeMB = 1.5;
      const maxSize = maxSizeMB * 1024 * 1024;
      if (file.size > maxSize) {
        const fileSizeMB = (file.size / (1024 * 1024)).toFixed(2);
        setImageError(`Image is ${fileSizeMB}MB. Maximum size is ${maxSizeMB}MB.`);
        toast({
          title: 'Image too large',
          description: `Please choose an image smaller than ${maxSizeMB}MB. Current size: ${fileSizeMB}MB`,
          variant: 'destructive',
        });
        e.target.value = '';
        setImageFile(null);
        setImagePreview(null);
        return;
      }
      const url = URL.createObjectURL(file);
      setImageFile(file);
      setImagePreview(url);
    } else {
      setImageFile(null);
      setImagePreview(null);
    }
  };

  async function handleSubmit(e: React.FormEvent) {
    e.preventDefault();
    
    // Validation
    let hasError = false;

    if (!displayName.trim()) {
      setDisplayNameError('Display Name is required');
      hasError = true;
    } else if (/[0-9]/.test(displayName.trim())) {
      setDisplayNameError('Display Name cannot contain numbers');
      hasError = true;
    } else {
      const nameLimitErr = lettersNameError(displayName, { required: true, ...FORM_LIMITS.name, label: 'Display Name' });
      setDisplayNameError(nameLimitErr ?? null);
      if (nameLimitErr) hasError = true;
    }

    if (!email.trim()) {
      setEmailError('Email is required');
      hasError = true;
    } else {
      const emailRegex = /^[^\s@]+@[^\s@]+\.[^\s@]+$/;
      const emailLimitErr = emailLimitError(email, { required: true });
      if (!emailRegex.test(email.trim()) || emailLimitErr) {
        setEmailError(emailLimitErr ?? 'Please enter a valid email address');
        hasError = true;
      } else {
        setEmailError(null);
      }
    }

    if (!password.trim()) {
      setPasswordError('Password is required');
      hasError = true;
    } else {
      const passwordLimitErr = passwordLimitError(password, { required: true });
      setPasswordError(passwordLimitErr ?? null);
      if (passwordLimitErr) hasError = true;
    }

    if (hasError) return;

    if (adminType !== 'super_admin' && !assignedSalonId) {
      toast({
        title: 'Branch required',
        description: 'Assign branch admins and moderators to a branch. Super admins can manage every branch.',
        variant: 'destructive',
      });
      return;
    }

    // Demo mode: apiRequest intercepts writes into session JSON (no MySQL).

    setSubmitting(true);
    try {
      if (!tokenStore.getAccessToken()) {
        toast({
          title: 'Error',
          description: 'Your session has expired. Please log in again.',
          variant: 'destructive',
        });
        router.push('/login');
        return;
      }

      const created = await api.createAdmin({
        email: email.trim(),
        password,
        displayName: displayName.trim(),
        adminType,
        salonId: adminType === 'super_admin' ? null : assignedSalonId || null,
        mobile: phone.trim() || undefined,
        countryCode,
      });

      if (imageFile) {
        await api.upload(imageFile, 'admin-profile-img');
      }

      toast({
        title: 'Success',
        description: `Admin user created successfully. They can now log in with email: ${email.trim()}`,
      });

      // Reset form
      setDisplayName('');
      setEmail('');
      setPassword('');
      setPhone('');
      setCountryCode(defaultPhoneCountry);
      setAdminType('admin');
      setAssignedSalonId('');
      setPermissions({});
      setImageFile(null);
      setImagePreview(null);
      setImageError(null);

      // Optionally redirect or stay on page
      // router.push('/dashboard/admin/users');
    } catch (error: any) {
      toast({
        title: 'Error',
        description: error.message || 'Failed to create admin user.',
        variant: 'destructive',
      });
    } finally {
      setSubmitting(false);
    }
  }

  if (loading) {
    return (
      <div className="min-h-screen flex items-center justify-center bg-slate-50">
        <Loader2 className="h-8 w-8 animate-spin text-slate-500" />
      </div>
    );
  }

  if (!isSuperAdmin) {
    return null;
  }

  return (
    <div className="min-h-screen bg-slate-50 p-4 sm:p-6">
      <div className="max-w-2xl mx-auto">
        <div className="mb-6">
          <Button
            variant="ghost"
            onClick={() => {
              setNavigating(true);
              // Use router.back() for faster navigation if coming from dashboard
              // Falls back to /dashboard if no history
              if (window.history.length > 1) {
                router.back();
              } else {
                router.push('/dashboard');
              }
            }}
            disabled={navigating}
            className="mb-4 text-sm"
          >
            {navigating ? (
              <>
                <Loader2 className="h-4 w-4 mr-2 animate-spin" />
                Loading...
              </>
            ) : (
              <>
                <ArrowLeft className="h-4 w-4 mr-2" />
                Back to Dashboard
              </>
            )}
          </Button>
          <h1 className="text-2xl sm:text-3xl font-bold text-slate-900">Create New Admin</h1>
          <p className="text-sm text-slate-600 mt-1">
            Super admins can manage every branch. Branch admins are locked to one salon.
          </p>
        </div>

        <Card>
          <CardHeader className="px-4 sm:px-6 pt-4 sm:pt-6 pb-3 sm:pb-4">
            <CardTitle className="text-lg sm:text-xl">Admin Details</CardTitle>
          </CardHeader>
          <CardContent className="px-4 sm:px-6 pb-4 sm:pb-6">
            <form onSubmit={handleSubmit} className="space-y-3 sm:space-y-4">
              {/* Profile Image */}
              <div className="space-y-1.5 sm:space-y-2">
                <div className="flex items-center justify-between text-xs text-slate-600">
                  <Label className="text-xs sm:text-sm md:text-base">Profile Image</Label>
                  <span className="text-[10px] text-slate-400">Optional</span>
                </div>
                <div className="flex items-center gap-2 sm:gap-3">
                  <div className="h-10 w-10 sm:h-12 sm:w-12 rounded-full bg-slate-200 flex items-center justify-center overflow-hidden flex-shrink-0 border-2 border-slate-300">
                    {imagePreview ? (
                      <img src={imagePreview} alt="Preview" className="h-10 w-10 sm:h-12 sm:w-12 object-cover" />
                    ) : (
                      <User className="h-5 w-5 sm:h-6 sm:w-6 text-slate-500" />
                    )}
                  </div>
                  <div className="flex-1">
                    <Input
                      id="image"
                      type="file"
                      accept="image/*"
                      disabled={submitting}
                      className="hidden"
                      onChange={handleImageChange}
                    />
                    <Button
                      type="button"
                      variant="outline"
                      size="default"
                      onClick={() => document.getElementById('image')?.click()}
                      disabled={submitting}
                      className="text-xs sm:text-sm h-10 sm:h-11 w-full"
                    >
                      <Upload className="h-4 w-4 sm:h-5 sm:w-5 mr-2" />
                      {imagePreview ? 'Change Image' : 'Choose Image'}
                    </Button>
                  </div>
                </div>
                {imageError && (
                  <p className="text-[10px] sm:text-xs md:text-sm text-red-600 mt-1">{imageError}</p>
                )}
              </div>

              {/* Display Name */}
              <div className="space-y-1.5 sm:space-y-2">
                <div className="flex items-center justify-between text-xs text-slate-600">
                  <Label htmlFor="displayName" className="text-xs sm:text-sm md:text-base">Display Name</Label>
                  <span className="text-[10px] text-slate-400">Required</span>
                </div>
                <Input
                  id="displayName"
                  value={displayName}
                  maxLength={FORM_LIMITS.name.max}
                  onChange={(e) => {
                    const raw = e.target.value;
                    const cleaned = clampText(raw.replace(/[^a-zA-Z\s\-']/g, ''), FORM_LIMITS.name.max);
                    setDisplayName(cleaned);
                    if (raw !== cleaned) {
                      setDisplayNameError('Please enter letters only (no numbers or special characters)');
                    } else if (displayNameError) {
                      setDisplayNameError(null);
                    }
                  }}
                  onBlur={() => {
                    const value = displayName.trim();
                    const hasNumbers = /[0-9]/.test(value);
                    if (hasNumbers) {
                      setDisplayNameError('Please enter letters only (no numbers or special characters)');
                    } else if (displayNameError) {
                      setDisplayNameError(null);
                    }
                  }}
                  placeholder="Enter full name"
                  required
                  disabled={submitting}
                  className={`text-sm sm:text-base h-9 sm:h-10 ${displayNameError ? 'border-red-500 focus-visible:ring-red-500' : ''}`}
                  aria-invalid={!!displayNameError}
                />
                {displayNameError && <p className="text-xs text-red-600">{displayNameError}</p>}
              </div>

              {/* Email */}
              <div className="space-y-1.5 sm:space-y-2">
                <div className="flex items-center justify-between text-xs text-slate-600">
                  <Label htmlFor="email" className="text-xs sm:text-sm md:text-base">Email</Label>
                  <span className="text-[10px] text-slate-400">Required</span>
                </div>
                <Input
                  id="email"
                  type="email"
                  value={email}
                  maxLength={FORM_LIMITS.email.max}
                  onChange={(e) => {
                    const value = clampText(e.target.value, FORM_LIMITS.email.max);
                    setEmail(value);
                    if (emailError) {
                      const emailRegex = /^[^\s@]+@[^\s@]+\.[^\s@]+$/;
                      setEmailError(value && !emailRegex.test(value) ? 'Please enter a valid email address' : null);
                    }
                  }}
                  onBlur={() => {
                    const value = email.trim();
                    const emailRegex = /^[^\s@]+@[^\s@]+\.[^\s@]+$/;
                    setEmailError(value && (!emailRegex.test(value) || emailLimitError(value)) ? 'Please enter a valid email address' : null);
                  }}
                  placeholder="admin@example.com"
                  required
                  disabled={submitting}
                  className={`text-sm sm:text-base h-9 sm:h-10 ${emailError ? 'border-red-500 focus-visible:ring-red-500' : ''}`}
                  aria-invalid={!!emailError}
                />
                {emailError && <p className="text-xs text-red-600">{emailError}</p>}
              </div>

              {/* Password */}
              <div className="space-y-1.5 sm:space-y-2">
                <div className="flex items-center justify-between text-xs text-slate-600">
                  <Label htmlFor="password" className="text-xs sm:text-sm md:text-base">Password</Label>
                  <span className="text-[10px] text-slate-400">Required</span>
                </div>
                <Input
                  id="password"
                  type="password"
                  value={password}
                  maxLength={FORM_LIMITS.password.max}
                  onChange={(e) => {
                    const value = clampText(e.target.value, FORM_LIMITS.password.max);
                    setPassword(value);
                    if (passwordError) {
                      setPasswordError(passwordLimitError(value, { required: true }) ?? null);
                    }
                  }}
                  onBlur={() => {
                    if (password && passwordLimitError(password, { required: true })) {
                      setPasswordError(passwordLimitError(password, { required: true }) ?? null);
                    } else if (passwordError) {
                      setPasswordError(null);
                    }
                  }}
                  placeholder={`Enter password (min ${FORM_LIMITS.password.min} characters)`}
                  required
                  disabled={submitting}
                  className={`text-sm sm:text-base h-9 sm:h-10 ${passwordError ? 'border-red-500 focus-visible:ring-red-500' : ''}`}
                  aria-invalid={!!passwordError}
                />
                {passwordError && <p className="text-xs text-red-600">{passwordError}</p>}
              </div>

              {/* Phone */}
              <div className="space-y-1.5 sm:space-y-2">
                <div className="flex items-center justify-between text-xs text-slate-600">
                  <Label htmlFor="phone" className="text-xs sm:text-sm md:text-base">Phone</Label>
                  <span className="text-[10px] text-slate-400">Optional</span>
                </div>
                <div className="rounded-md border border-input px-2 py-1 sm:py-1.5 shadow-sm focus-within:ring-2 focus-within:ring-ring focus-within:ring-offset-2">
                  <PhoneInput
                    international
                    withCountryCallingCode
                    defaultCountry={countryCode}
                    value={phone || undefined}
                    onCountryChange={(nextCountry) => {
                      if (nextCountry) setCountryCode(nextCountry);
                    }}
                    onChange={(value) => setPhone(value || '')}
                    inputComponent={PhoneInputField}
                    countrySelectProps={{
                      className: 'text-xs sm:text-sm font-medium text-slate-700',
                    }}
                    numberInputProps={{
                      name: 'phone',
                      id: 'phone',
                      className: 'text-sm sm:text-base',
                    }}
                  />
                </div>
                <CurrencyPhoneMismatchNotice phone={phone} phoneCountry={countryCode} />
              </div>

              {/* Admin Type */}
              <div className="space-y-1.5 sm:space-y-2">
                <div className="flex items-center justify-between text-xs text-slate-600">
                  <Label htmlFor="adminType" className="text-xs sm:text-sm md:text-base">Admin Type</Label>
                  <span className="text-[10px] text-slate-400">Optional</span>
                </div>
                <Select
                  value={adminType}
                  onValueChange={(value: 'super_admin' | 'admin' | 'moderator') => {
                    setAdminType(value);
                    if (value === 'super_admin') setAssignedSalonId('');
                  }}
                  disabled={submitting}
                >
                  <SelectTrigger className="text-sm sm:text-base h-9 sm:h-10">
                    <SelectValue />
                  </SelectTrigger>
                  <SelectContent>
                    <SelectItem value="super_admin">Super Admin</SelectItem>
                    <SelectItem value="admin">Admin</SelectItem>
                    <SelectItem value="moderator">Moderator</SelectItem>
                  </SelectContent>
                </Select>
              </div>

              {adminType !== 'super_admin' && (
                <div className="space-y-1.5 sm:space-y-2">
                  <div className="flex items-center justify-between text-xs text-slate-600">
                    <Label className="text-xs sm:text-sm md:text-base">Branch</Label>
                    <span className="text-[10px] text-slate-400">Required for branch admins</span>
                  </div>
                  <Select value={assignedSalonId} onValueChange={setAssignedSalonId} disabled={submitting}>
                    <SelectTrigger className="text-sm sm:text-base h-9 sm:h-10">
                      <SelectValue placeholder="Select a branch" />
                    </SelectTrigger>
                    <SelectContent>
                      {salons.map((salon) => (
                        <SelectItem key={salon.id} value={salon.id}>
                          {salon.name}{salon.city ? ` · ${salon.city}` : ''}
                        </SelectItem>
                      ))}
                    </SelectContent>
                  </Select>
                  <p className="text-[11px] text-slate-500">
                    This admin can only see bookings, staff, and settings for the selected branch.
                  </p>
                </div>
              )}

              {/* Submit Button */}
              <div className="flex flex-col-reverse sm:flex-row justify-end gap-2 sm:gap-2 pt-2">
                <Button
                  type="button"
                  variant="outline"
                  onClick={() => {
                    setNavigating(true);
                    // Use router.back() for faster navigation
                    if (window.history.length > 1) {
                      router.back();
                    } else {
                      router.push('/dashboard');
                    }
                  }}
                  disabled={submitting || navigating}
                  className="w-full sm:w-auto text-xs sm:text-sm h-9 sm:h-10"
                >
                  {navigating ? (
                    <>
                      <Loader2 className="h-3 w-3 sm:h-4 sm:w-4 mr-1 sm:mr-2 animate-spin" />
                      Loading...
                    </>
                  ) : (
                    'Cancel'
                  )}
                </Button>
                <Button
                  type="submit"
                  disabled={submitting}
                  className="w-full sm:w-auto text-xs sm:text-sm h-9 sm:h-10"
                >
                  {submitting ? (
                    <>
                      <Loader2 className="h-3 w-3 sm:h-4 sm:w-4 mr-1 sm:mr-2 animate-spin" />
                      Creating...
                    </>
                  ) : (
                    'Create Admin'
                  )}
                </Button>
              </div>
            </form>
          </CardContent>
        </Card>
      </div>
      <style jsx global>{`
        .PhoneInput {
          display: flex;
          align-items: center;
          gap: 0.5rem;
        }
        .PhoneInputCountryIcon {
          border-radius: 9999px;
          overflow: hidden;
        }
        .PhoneInputInternationalIconPhone {
          display: none;
        }
        .PhoneInputCountryIcon--international {
          display: none;
        }
      `}</style>
    </div>
  );
}

