'use client';

import { Plus, Trash2 } from 'lucide-react';
import { Button } from '@/components/ui/button';
import { Input } from '@/components/ui/input';
import { Label } from '@/components/ui/label';
import {
  DEFAULT_SOCIAL_LINKS,
  SOCIAL_LINK_LIMIT,
  SOCIAL_URL_MAX,
  slugPlatform,
  type SocialLink,
} from '@/lib/social-links';

const DEFAULT_PLATFORMS = new Set(DEFAULT_SOCIAL_LINKS.map((item) => item.platform));

export function SalonSocialLinksFields({
  links,
  disabled,
  onChange,
}: {
  links: SocialLink[];
  disabled?: boolean;
  onChange: (links: SocialLink[]) => void;
}) {
  const update = (id: string, patch: Partial<SocialLink>) => {
    onChange(links.map((link) => (link.id === id ? { ...link, ...patch } : link)));
  };

  const addLink = () => {
    if (links.length >= SOCIAL_LINK_LIMIT) return;
    const id = `custom-${Date.now()}`;
    onChange([...links, { id, platform: id, label: '', url: '' }]);
  };

  return (
    <div className="space-y-3">
      <div>
        <Label className="text-xs sm:text-sm font-medium text-slate-700">Follow Us links</Label>
        <p className="mt-1 text-[10px] text-slate-400">
          These links appear in the website footer. Leave a link empty to hide that icon.
        </p>
      </div>
      <div className="space-y-2.5">
        {links.map((link) => {
          const custom = !DEFAULT_PLATFORMS.has(link.platform);
          return (
            <div key={link.id} className="grid grid-cols-1 gap-2 sm:grid-cols-[140px_minmax(0,1fr)_auto] sm:items-center">
              {custom ? (
                <Input
                  value={link.label}
                  onChange={(e) => {
                    const label = e.target.value.slice(0, 30);
                    update(link.id, { label, platform: slugPlatform(label) || link.id });
                  }}
                  placeholder="TikTok"
                  disabled={disabled}
                  className="h-10 rounded-lg border-[var(--admin-border)] text-xs sm:text-sm"
                />
              ) : (
                <span className="text-xs sm:text-sm font-medium text-slate-700">{link.label}</span>
              )}
              <Input
                value={link.url}
                onChange={(e) => update(link.id, { url: e.target.value.slice(0, SOCIAL_URL_MAX) })}
                placeholder="https://"
                inputMode="url"
                disabled={disabled}
                className="h-10 rounded-lg border-[var(--admin-border)] text-xs sm:text-sm"
              />
              {custom ? (
                <Button
                  type="button"
                  variant="ghost"
                  size="icon"
                  disabled={disabled}
                  onClick={() => onChange(links.filter((item) => item.id !== link.id))}
                  className="h-10 w-10 text-slate-500 hover:text-red-600"
                  aria-label={`Remove ${link.label || 'social'} link`}
                >
                  <Trash2 className="h-4 w-4" />
                </Button>
              ) : (
                <span className="hidden sm:block" />
              )}
            </div>
          );
        })}
      </div>
      <Button
        type="button"
        variant="outline"
        size="sm"
        disabled={disabled || links.length >= SOCIAL_LINK_LIMIT}
        onClick={addLink}
        className="h-9 rounded-lg border-[var(--admin-border)] text-xs"
      >
        <Plus className="mr-1.5 h-3.5 w-3.5" />
        Add social media link
      </Button>
    </div>
  );
}
