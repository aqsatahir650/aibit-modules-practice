/** Shared Timeless purple defaults — must match mobile built-in theme. */

export type BrandThemeMode = "default" | "custom";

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

export type BrandThemePayload = {
  mode: BrandThemeMode;
  colors: BrandThemeColors | null;
  /** Resolved colors always present for clients that want ready-to-use values */
  resolved: BrandThemeColors;
};

export const DEFAULT_BRAND_COLORS: BrandThemeColors = {
  primary: "#8B5CF6",
  primaryDark: "#6D28D9",
  primaryDarkAlt: "#7C3AED",
  primarySoft: "#F3E8FF",
  primaryMuted: "#EDE9FE",
  onPrimary: "#FFFFFF",
  tabActive: "#8B5CF6",
  tabInactive: "#6B7280",
  tabInactiveMain: "#000000",
  tabBarBackground: "#FFFFFF",
  appointmentAccent: "#8B5CF6",
  link: "#8B5CF6",
  loader: "#8B5CF6",
  chipSelectedBg: "#F3E8FF",
  chipSelectedText: "#6D28D9",
  focusBorder: "#8B5CF6",
  cartBackground: "#F5F3FF",
  cartBorder: "#EDE9FE",
};

const COLOR_KEYS = Object.keys(DEFAULT_BRAND_COLORS) as Array<keyof BrandThemeColors>;

const HEX_RE = /^#([0-9a-fA-F]{3}|[0-9a-fA-F]{6})$/;

export function normalizeHex(value: unknown): string | null {
  if (typeof value !== "string") return null;
  const raw = value.trim();
  if (!HEX_RE.test(raw)) return null;
  if (raw.length === 4) {
    const [, r, g, b] = raw;
    return `#${r}${r}${g}${g}${b}${b}`.toUpperCase();
  }
  return raw.toUpperCase();
}

/** Expand minimal primary/primaryDark/primarySoft into the full token set. */
export function expandFromCore(input: {
  primary?: string | null;
  primaryDark?: string | null;
  primarySoft?: string | null;
}): BrandThemeColors {
  const primary = normalizeHex(input.primary) || DEFAULT_BRAND_COLORS.primary;
  const primaryDark = normalizeHex(input.primaryDark) || DEFAULT_BRAND_COLORS.primaryDark;
  const primarySoft = normalizeHex(input.primarySoft) || DEFAULT_BRAND_COLORS.primarySoft;
  return {
    ...DEFAULT_BRAND_COLORS,
    primary,
    primaryDark,
    primaryDarkAlt: primaryDark,
    primarySoft,
    primaryMuted: primarySoft,
    onPrimary: "#FFFFFF",
    tabActive: primary,
    appointmentAccent: primary,
    link: primary,
    loader: primary,
    chipSelectedBg: primarySoft,
    chipSelectedText: primaryDark,
    focusBorder: primary,
  };
}

export function sanitizeCustomColors(raw: unknown): BrandThemeColors {
  const obj = raw && typeof raw === "object" ? (raw as Record<string, unknown>) : {};
  const core = expandFromCore({
    primary: typeof obj.primary === "string" ? obj.primary : null,
    primaryDark: typeof obj.primaryDark === "string" ? obj.primaryDark : null,
    primarySoft: typeof obj.primarySoft === "string" ? obj.primarySoft : null,
  });

  const out: BrandThemeColors = { ...core };
  for (const key of COLOR_KEYS) {
    const normalized = normalizeHex(obj[key]);
    if (normalized) out[key] = normalized;
  }
  return out;
}

export function toThemePayload(mode: BrandThemeMode, colors: unknown): BrandThemePayload {
  if (mode !== "custom") {
    return { mode: "default", colors: null, resolved: { ...DEFAULT_BRAND_COLORS } };
  }
  const sanitized = sanitizeCustomColors(colors);
  return { mode: "custom", colors: sanitized, resolved: sanitized };
}
