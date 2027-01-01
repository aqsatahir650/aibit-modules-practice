import { DEFAULT_THEME_TOKENS } from '../utils/themeTokens.js';

export const BRANCH_OVERRIDABLE_SETTING_KEYS = Object.freeze([
  'businessProfile',
  'taxRules',
  'feeRules',
  'paymentPolicy',
  'duesPolicy',
  'savedThemeDesigns',
]);

export const DEFAULT_BRANCH_CONFIG_POLICY = Object.freeze({
  allowBranchProfileOverrides: true,
  allowBranchTaxOverrides: true,
  allowBranchFeeOverrides: true,
  allowBranchPaymentOverrides: true,
  allowBranchDuesOverrides: true,
  allowBranchThemeOverrides: true,
  lockedKeys: [],
});

const KEY_PERMISSION_FLAG = {
  businessProfile: 'allowBranchProfileOverrides',
  taxRules: 'allowBranchTaxOverrides',
  feeRules: 'allowBranchFeeOverrides',
  paymentPolicy: 'allowBranchPaymentOverrides',
  duesPolicy: 'allowBranchDuesOverrides',
  savedThemeDesigns: 'allowBranchThemeOverrides',
};

export function normalizeBranchConfigPolicy(raw) {
  const src = raw && typeof raw === 'object' ? raw : {};
  const lockedKeys = Array.isArray(src.lockedKeys)
    ? [...new Set(src.lockedKeys.map((k) => String(k)).filter((k) => BRANCH_OVERRIDABLE_SETTING_KEYS.includes(k)))]
    : [];
  return {
    allowBranchProfileOverrides: src.allowBranchProfileOverrides !== false,
    allowBranchTaxOverrides: src.allowBranchTaxOverrides !== false,
    allowBranchFeeOverrides: src.allowBranchFeeOverrides !== false,
    allowBranchPaymentOverrides: src.allowBranchPaymentOverrides !== false,
    allowBranchDuesOverrides: src.allowBranchDuesOverrides !== false,
    allowBranchThemeOverrides: src.allowBranchThemeOverrides !== false,
    lockedKeys,
  };
}

export function isBranchOverrideAllowed(policy, key) {
  const normalized = normalizeBranchConfigPolicy(policy);
  if (!BRANCH_OVERRIDABLE_SETTING_KEYS.includes(key)) return false;
  if (normalized.lockedKeys.includes(key)) return false;
  const flag = KEY_PERMISSION_FLAG[key];
  return flag ? normalized[flag] !== false : false;
}

function unwrapSetting(entry) {
  if (entry && typeof entry === 'object' && Object.prototype.hasOwnProperty.call(entry, 'value')) {
    return entry.value;
  }
  return entry;
}

export function readBranchConfigPolicy(settingsMap = {}) {
  return normalizeBranchConfigPolicy(unwrapSetting(settingsMap.branchConfigPolicy) || DEFAULT_BRANCH_CONFIG_POLICY);
}

export async function getEffectiveSettingsMap(repos, tenantId, branchId = null, conn = null) {
  const hq = (await repos.core.getSettings(tenantId, conn)) || {};
  if (!branchId || !repos.core.getBranchSettings) return hq;
  const overrides = (await repos.core.getBranchSettings(tenantId, Number(branchId), conn).catch(() => ({}))) || {};
  const policy = readBranchConfigPolicy(hq);
  const effective = { ...hq };
  for (const [key, entry] of Object.entries(overrides)) {
    if (!isBranchOverrideAllowed(policy, key)) continue;
    effective[key] = entry;
  }
  return effective;
}

export function mergePublicSettings(baseSettings, settingsMap) {
  const merged = { ...baseSettings };
  for (const [k, obj] of Object.entries(settingsMap || {})) {
    if (obj && typeof obj === 'object' && Object.prototype.hasOwnProperty.call(obj, 'value')) {
      if (obj.isPublic) merged[k] = obj.value;
    } else if (obj !== undefined) {
      merged[k] = obj;
    }
  }
  const profile = merged.businessProfile && typeof merged.businessProfile === 'object' ? merged.businessProfile : null;
  if (profile?.businessName) merged.businessName = profile.businessName;
  return merged;
}

export function resolveEffectiveTheme(savedThemes = [], { branchId = null, surface = 'customer_booking' } = {}) {
  const themes = Array.isArray(savedThemes) ? savedThemes : [];
  const bid = branchId != null && branchId !== '' ? Number(branchId) : null;
  const pick = (scope, branch) =>
    themes.find((t) => t.scope === scope && (branch == null ? t.branch_id == null : Number(t.branch_id) === Number(branch)));

  const match =
    (bid ? pick(surface, bid) : null) ||
    (bid ? pick('global', bid) : null) ||
    pick(surface, null) ||
    pick('global', null);

  return match?.tokens_json || match?.tokens || DEFAULT_THEME_TOKENS;
}

export function createBranchConfigService({ repos }) {
  return {
    BRANCH_OVERRIDABLE_SETTING_KEYS,
    DEFAULT_BRANCH_CONFIG_POLICY,
    normalizeBranchConfigPolicy,
    isBranchOverrideAllowed,
    readBranchConfigPolicy,
    getEffectiveSettingsMap: (tenantId, branchId, conn) => getEffectiveSettingsMap(repos, tenantId, branchId, conn),
    mergePublicSettings,
    resolveEffectiveTheme,
  };
}
