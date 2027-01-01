export type SocialLink = {
  id: string;
  platform: string;
  label: string;
  url: string;
};

export const DEFAULT_SOCIAL_LINKS: SocialLink[] = [
  { id: 'facebook', platform: 'facebook', label: 'Facebook', url: '' },
  { id: 'instagram', platform: 'instagram', label: 'Instagram', url: '' },
  { id: 'twitter', platform: 'twitter', label: 'Twitter', url: '' },
  { id: 'youtube', platform: 'youtube', label: 'YouTube', url: '' },
];

export const SOCIAL_LINK_LIMIT = 12;
export const SOCIAL_URL_MAX = 300;

export function slugPlatform(value: string) {
  return value
    .trim()
    .toLowerCase()
    .replace(/[^a-z0-9]+/g, '-')
    .replace(/^-+|-+$/g, '')
    .slice(0, 40);
}

export function normalizeSocialLinks(value: unknown): SocialLink[] {
  let list: unknown = value;
  if (typeof value === 'string') {
    try {
      list = JSON.parse(value);
    } catch {
      list = [];
    }
  }
  const saved = Array.isArray(list) ? list : [];
  const byPlatform = new Map<string, SocialLink>();
  for (const item of saved) {
    if (!item || typeof item !== 'object') continue;
    const row = item as Record<string, unknown>;
    const label = String(row.label || row.platform || '').trim();
    const platform = slugPlatform(String(row.platform || label));
    if (!platform) continue;
    byPlatform.set(platform, {
      id: String(row.id || platform),
      platform,
      label: label || platform,
      url: String(row.url || '').trim(),
    });
  }

  const merged = DEFAULT_SOCIAL_LINKS.map((item) => byPlatform.get(item.platform) || { ...item });
  for (const item of byPlatform.values()) {
    if (!DEFAULT_SOCIAL_LINKS.some((base) => base.platform === item.platform)) merged.push(item);
  }
  return merged;
}

export function socialLinksError(links: SocialLink[]) {
  if (links.length > SOCIAL_LINK_LIMIT) return `You can save up to ${SOCIAL_LINK_LIMIT} social media links.`;
  const seen = new Set<string>();
  for (const link of links) {
    const label = link.label.trim();
    const platform = slugPlatform(link.platform || label);
    const url = link.url.trim();
    if (!label || !platform) return 'Each social media link needs a name.';
    if (seen.has(platform)) return `${label} is already added.`;
    seen.add(platform);
    if (!url) continue;
    if (url.length > SOCIAL_URL_MAX) return `${label} link must be at most ${SOCIAL_URL_MAX} characters.`;
    try {
      const parsed = new URL(url);
      if (parsed.protocol !== 'https:' && parsed.protocol !== 'http:') {
        return `${label} link must start with https://.`;
      }
    } catch {
      return `${label} link must be a full URL starting with https://.`;
    }
  }
  return null;
}
