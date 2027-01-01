export type BrandThemeMode = 'default' | 'custom';

export type BrandThemeColors = {
  primary: string;
  primaryDark: string;
  primaryDarkAlt?: string;
  primarySoft: string;
  primaryMuted: string;
  onPrimary: string;
  tabActive: string;
  tabInactive: string;
  tabInactiveMain: string;
  tabBarBackground: string;
  appointmentAccent: string;
  link: string;
  loader: string;
  chipSelectedBg: string;
  chipSelectedText: string;
  focusBorder: string;
  cartBackground?: string;
  cartBorder?: string;
};

export type BrandThemeResponse = {
  mode: BrandThemeMode;
  colors: BrandThemeColors | null;
  resolved?: BrandThemeColors;
};

export type BrandTokenKey = keyof BrandThemeColors;

/** Current Timeless mobile purple — admin Default must restore this. */
export const DEFAULT_BRAND_COLORS: BrandThemeColors = {
  primary: '#8B5CF6',
  primaryDark: '#6D28D9',
  primaryDarkAlt: '#7C3AED',
  primarySoft: '#F3E8FF',
  primaryMuted: '#EDE9FE',
  onPrimary: '#FFFFFF',
  tabActive: '#8B5CF6',
  tabInactive: '#6B7280',
  tabInactiveMain: '#000000',
  tabBarBackground: '#FFFFFF',
  appointmentAccent: '#8B5CF6',
  link: '#8B5CF6',
  loader: '#8B5CF6',
  chipSelectedBg: '#F3E8FF',
  chipSelectedText: '#6D28D9',
  focusBorder: '#8B5CF6',
  cartBackground: '#F5F3FF',
  cartBorder: '#EDE9FE',
};

/**
 * Editable tokens grouped for admin UI.
 * One token = one system-wide meaning (buttons / links / chips / …).
 */
/**
 * Each token key appears ONCE in the editor.
 * Core primary / onPrimary / primaryDark ARE the button fill / text / pressed colors —
 * they are not separate values (that was confusing when both sections updated together).
 */
export const TOKEN_GROUPS: Array<{
  id: string;
  title: string;
  badge: string;
  description: string;
  tokens: Array<{ key: BrandTokenKey; label: string; hint: string }>;
}> = [
  {
    id: 'core',
    title: '1. Primary Brand & Main Action Buttons',
    badge: 'Web & Mobile App',
    description:
      'Defines the main identity color and every filled primary button (Book Now, Continue, Confirm Booking, Sign In, Modal OK) across both website and mobile app.',
    tokens: [
      {
        key: 'primary',
        label: 'Main Button Fill & Brand Color',
        hint: 'Fills all major action buttons (Book Now, Continue, Confirm Booking, Sign In, Alert OK)',
      },
      {
        key: 'onPrimary',
        label: 'Button Text & Icons',
        hint: 'Text and icon color inside filled buttons (usually #FFFFFF)',
      },
      {
        key: 'primaryDark',
        label: 'Button Hover / Pressed Shade',
        hint: 'Darker tone shown on mouse hover, mobile button press, and header gradient end',
      },
      {
        key: 'primarySoft',
        label: 'Light Tinted Backgrounds',
        hint: 'Gentle 10% tint for active specialist cards, confirmation modal icon badge, and today’s calendar date',
      },
      {
        key: 'primaryMuted',
        label: 'Secondary Subtle Fill',
        hint: 'Soft fill for avatar placeholder circles and secondary selected items',
      },
    ],
  },
  {
    id: 'chips',
    title: '2. Category Filter Pills & Selection Tabs',
    badge: 'Web & Mobile App',
    description:
      'Controls the appearance of category filters (e.g. Hair, Nails, Massage, Skin) when a customer taps or selects a service category.',
    tokens: [
      {
        key: 'chipSelectedBg',
        label: 'Active Category Pill Background',
        hint: 'Background fill when a category pill is active/selected',
      },
      {
        key: 'chipSelectedText',
        label: 'Active Category Pill Text',
        hint: 'Text label color inside the selected category pill',
      },
    ],
  },
  {
    id: 'buttons',
    title: '3. Selection Outlines & Focus Borders',
    badge: 'Web & Mobile App',
    description:
      'Controls outlines on interactive selection items, such as time slot cards, calendar dates, and form inputs.',
    tokens: [
      {
        key: 'focusBorder',
        label: 'Active Selection Border',
        hint: 'Border on selected time slots, calendar date circles, and active text input focus rings',
      },
    ],
  },
  {
    id: 'tabs',
    title: '4. Navigation & Bottom Mobile Tabs',
    badge: 'Web & Mobile App',
    description:
      'Controls the mobile app bottom navigation bar and active tab underline indicators on the customer website.',
    tokens: [
      {
        key: 'tabActive',
        label: 'Active Tab Accent',
        hint: 'Color of the active tab in mobile bottom bar, and active tab indicator on website',
      },
      {
        key: 'tabInactiveMain',
        label: 'Inactive Tab Icon & Text (Main)',
        hint: 'Color of unselected navigation icons in mobile bottom bar (usually #000000 or #6B7280)',
      },
      {
        key: 'tabInactive',
        label: 'Secondary Inactive Tab Text',
        hint: 'Color of secondary unselected tabs like Past or Cancelled appointments',
      },
      {
        key: 'tabBarBackground',
        label: 'Bottom Bar Background',
        hint: 'Background surface color of mobile bottom navigation bar (usually #FFFFFF)',
      },
    ],
  },
  {
    id: 'links',
    title: '5. Hyperlinks & Loading Spinners',
    badge: 'Web & Mobile App',
    description:
      'Controls text links (like Forgot Password and See All) and animated loading spinners.',
    tokens: [
      {
        key: 'link',
        label: 'Hyperlink Text Color',
        hint: 'Clickable links like Forgot Password?, See all, Terms of Service, and Privacy Policy',
      },
      {
        key: 'loader',
        label: 'Loading Spinner Color',
        hint: 'Color of animated loading spinners and mobile pull-to-refresh indicators',
      },
    ],
  },
  {
    id: 'appointments',
    title: '6. Appointment Cards & Dashboards',
    badge: 'Web & Mobile App',
    description:
      'Controls card accents on customer appointments, booking summaries, and history lists.',
    tokens: [
      {
        key: 'appointmentAccent',
        label: 'Appointment Card Left Stripe',
        hint: 'Vertical accent line on the left border of every customer appointment card',
      },
    ],
  },
  {
    id: 'cart',
    title: '7. Sticky Booking Cart & Bottom Bar',
    badge: 'Mobile App & Web',
    description:
      'Controls the sticky booking cart panel and mobile bottom sheet (completely separate from category chips).',
    tokens: [
      {
        key: 'cartBackground',
        label: 'Cart background',
        hint: 'Sticky booking cart / bottom sheet background on mobile and web cart panel (default: #F5F3FF)',
      },
      {
        key: 'cartBorder',
        label: 'Cart border',
        hint: 'Cart top border / divider line (default: #EDE9FE)',
      },
    ],
  },
];

export type ThemePresetId =
  | 'default'
  | 'ocean'
  | 'emerald'
  | 'rose'
  | 'amber'
  | 'slate'
  | 'custom';

export type ThemePreset = {
  id: ThemePresetId;
  label: string;
  description: string;
  mode: BrandThemeMode;
  colors: BrandThemeColors | null;
};

export function buildPalette(primary: string, primaryDark: string, primarySoft: string): BrandThemeColors {
  return {
    ...DEFAULT_BRAND_COLORS,
    primary,
    primaryDark,
    primaryDarkAlt: primaryDark,
    primarySoft,
    primaryMuted: primarySoft,
    onPrimary: '#FFFFFF',
    tabActive: primary,
    appointmentAccent: primary,
    link: primary,
    loader: primary,
    chipSelectedBg: primarySoft,
    chipSelectedText: primaryDark,
    focusBorder: primary,
  };
}

/** Expand core 3 → full token set (keeps system consistent). */
export function expandFromCore(input: {
  primary: string;
  primaryDark: string;
  primarySoft: string;
}): BrandThemeColors {
  return buildPalette(input.primary, input.primaryDark, input.primarySoft);
}

/** Sync related tokens from current primary/primaryDark/primarySoft without wiping onPrimary if custom white/black. */
export function syncRelatedFromCore(colors: BrandThemeColors): BrandThemeColors {
  const next = expandFromCore({
    primary: colors.primary,
    primaryDark: colors.primaryDark,
    primarySoft: colors.primarySoft,
  });
  return {
    ...next,
    onPrimary: colors.onPrimary || next.onPrimary,
    tabInactive: colors.tabInactive || next.tabInactive,
    tabInactiveMain: colors.tabInactiveMain || next.tabInactiveMain,
    tabBarBackground: colors.tabBarBackground || next.tabBarBackground,
    cartBackground: colors.cartBackground || next.cartBackground || '#F5F3FF',
    cartBorder: colors.cartBorder || next.cartBorder || '#EDE9FE',
  };
}

export const THEME_PRESETS: ThemePreset[] = [
  {
    id: 'default',
    label: 'Default (Glam Appoint purple)',
    description: 'Current live app look. All branches.',
    mode: 'default',
    colors: null,
  },
  {
    id: 'ocean',
    label: 'Ocean blue',
    description: 'Cool blue brand accents',
    mode: 'custom',
    colors: buildPalette('#0EA5E9', '#0284C7', '#E0F2FE'),
  },
  {
    id: 'emerald',
    label: 'Emerald',
    description: 'Fresh green accents',
    mode: 'custom',
    colors: buildPalette('#10B981', '#047857', '#D1FAE5'),
  },
  {
    id: 'rose',
    label: 'Rose',
    description: 'Warm pink accents',
    mode: 'custom',
    colors: buildPalette('#F43F5E', '#BE123C', '#FFE4E6'),
  },
  {
    id: 'amber',
    label: 'Amber',
    description: 'Gold / warm accents',
    mode: 'custom',
    colors: buildPalette('#F59E0B', '#B45309', '#FEF3C7'),
  },
  {
    id: 'slate',
    label: 'Slate',
    description: 'Neutral dark accents',
    mode: 'custom',
    colors: buildPalette('#475569', '#1E293B', '#E2E8F0'),
  },
  {
    id: 'custom',
    label: 'Customize',
    description: 'Edit every token (buttons, links, chips, tabs…)',
    mode: 'custom',
    colors: { ...DEFAULT_BRAND_COLORS },
  },
];

export function matchPresetId(theme: BrandThemeResponse | null): ThemePresetId {
  if (!theme || theme.mode === 'default' || !theme.colors) return 'default';
  const c = theme.colors;
  for (const preset of THEME_PRESETS) {
    if (preset.id === 'default' || preset.id === 'custom' || !preset.colors) continue;
    if (
      preset.colors.primary.toUpperCase() === c.primary.toUpperCase() &&
      preset.colors.primaryDark.toUpperCase() === c.primaryDark.toUpperCase() &&
      preset.colors.link.toUpperCase() === (c.link || '').toUpperCase()
    ) {
      return preset.id;
    }
  }
  return 'custom';
}

export function resolvedColors(theme: BrandThemeResponse | null): BrandThemeColors {
  if (theme?.resolved) return { ...DEFAULT_BRAND_COLORS, ...theme.resolved };
  if (theme?.mode === 'custom' && theme.colors) {
    return { ...DEFAULT_BRAND_COLORS, ...theme.colors };
  }
  return { ...DEFAULT_BRAND_COLORS };
}

const HEX_RE = /^#([0-9a-fA-F]{3}|[0-9a-fA-F]{6})$/;

export function normalizeHex(value: string, fallback: string): string {
  const raw = String(value || '').trim();
  if (!HEX_RE.test(raw)) return fallback;
  if (raw.length === 4) {
    const r = raw[1];
    const g = raw[2];
    const b = raw[3];
    return `#${r}${r}${g}${g}${b}${b}`.toUpperCase();
  }
  return raw.toUpperCase();
}

export function sanitizeDraftColors(colors: BrandThemeColors): BrandThemeColors {
  const out = { ...DEFAULT_BRAND_COLORS };
  (Object.keys(DEFAULT_BRAND_COLORS) as BrandTokenKey[]).forEach((key) => {
    out[key] = normalizeHex(String(colors[key] || ''), DEFAULT_BRAND_COLORS[key] || '#000000');
  });
  return out;
}
