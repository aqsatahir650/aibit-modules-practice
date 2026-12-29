import Fuse from 'fuse.js';
import * as LucideIcons from 'lucide-react';

/** Lucide v0.4xx+ exports icons as forwardRef objects, not plain functions. */
function isLucideIconComponent(candidate: unknown): boolean {
  if (!candidate) return false;
  if (typeof candidate === 'function') return true;
  if (typeof candidate === 'object') {
    const obj = candidate as Record<string, unknown>;
    // React forwardRef / memo components
    return (
      typeof (obj as { $$typeof?: unknown }).$$typeof !== 'undefined' ||
      typeof obj.render === 'function' ||
      typeof (obj as { type?: unknown }).type === 'function' ||
      // lucide createLucideIcon result is a plain object with displayName
      typeof obj.displayName === 'string'
    );
  }
  return false;
}

// Comprehensive icon mapping with keywords
export const iconKeywordMap = [
  // Parking & Transportation
  { keywords: ['parking', 'car park', 'garage', 'vehicle', 'car space'], icon: 'ParkingCircle' },
  { keywords: ['metro', 'subway', 'train', 'station', 'rail'], icon: 'Train' },
  { keywords: ['bus', 'bus stop', 'public transport'], icon: 'Bus' },
  { keywords: ['taxi', 'cab', 'uber', 'lyft'], icon: 'Car' },
  { keywords: ['bike', 'bicycle', 'cycling', 'bike rack'], icon: 'Bike' },

  // Connectivity & Tech
  { keywords: ['wifi', 'internet', 'wireless', 'wi-fi', 'broadband'], icon: 'Wifi' },
  { keywords: ['charging', 'charger', 'power', 'usb', 'electrical outlet'], icon: 'BatteryCharging' },
  { keywords: ['phone', 'telephone', 'call', 'landline'], icon: 'Phone' },
  { keywords: ['tv', 'television', 'screen', 'monitor'], icon: 'Tv' },

  // Accessibility
  { keywords: ['wheelchair', 'disabled', 'accessible', 'handicap', 'disability'], icon: 'Accessibility' },
  { keywords: ['elevator', 'lift', 'escalator'], icon: 'ArrowUpDown' },
  { keywords: ['ramp', 'wheelchair ramp', 'access ramp'], icon: 'TrendingUp' },

  // Payment Methods
  { keywords: ['card', 'credit card', 'debit card', 'payment card', 'visa', 'mastercard'], icon: 'CreditCard' },
  { keywords: ['cash', 'money', 'bills', 'coins'], icon: 'Banknote' },
  { keywords: ['contactless', 'tap', 'nfc', 'apple pay', 'google pay'], icon: 'Wallet' },
  { keywords: ['online payment', 'digital payment', 'e-payment'], icon: 'Smartphone' },

  // Amenities & Comfort
  { keywords: ['coffee', 'tea', 'refreshments', 'beverages', 'drinks', 'cafe', 'coffee shop', 'coffe'], icon: 'Coffee' },
  { keywords: ['water', 'drinking water', 'fountain', 'hydration'], icon: 'Droplet' },
  { keywords: ['air conditioning', 'ac', 'cooling', 'climate control', 'hvac'], icon: 'Wind' },
  { keywords: ['heating', 'heater', 'warm', 'temperature'], icon: 'Flame' },
  { keywords: ['music', 'audio', 'sound', 'entertainment', 'speakers'], icon: 'Music' },
  { keywords: ['restroom', 'toilet', 'bathroom', 'washroom', 'wc'], icon: 'Bath' },
  { keywords: ['waiting area', 'lounge', 'seating', 'waiting room'], icon: 'Armchair' },
  { keywords: ['magazine', 'reading', 'books', 'library', 'newspapers'], icon: 'Book' },

  // Services & Features
  { keywords: ['appointment', 'booking', 'schedule', 'reservation', 'online booking'], icon: 'Calendar' },
  { keywords: ['consultation', 'advice', 'guidance', 'expert'], icon: 'MessageSquare' },
  { keywords: ['product', 'retail', 'shop', 'store', 'merchandise'], icon: 'ShoppingBag' },
  { keywords: ['gift', 'gift card', 'voucher', 'present'], icon: 'Gift' },
  { keywords: ['loyalty', 'rewards', 'points', 'membership'], icon: 'Award' },

  // Safety & Security
  { keywords: ['security', 'safe', 'secure', 'protection', 'cctv'], icon: 'Shield' },
  { keywords: ['sanitized', 'clean', 'hygiene', 'sterilized', 'disinfected'], icon: 'Sparkles' },
  { keywords: ['mask', 'face mask', 'covid', 'protection'], icon: 'ShieldCheck' },
  { keywords: ['first aid', 'medical', 'emergency', 'health'], icon: 'Cross' },

  // Environment
  { keywords: ['eco', 'green', 'sustainable', 'environment', 'organic'], icon: 'Leaf' },
  { keywords: ['recycle', 'recycling', 'waste', 'eco-friendly'], icon: 'Recycle' },
  { keywords: ['garden', 'outdoor', 'terrace', 'patio'], icon: 'Trees' },
  { keywords: ['natural light', 'sunlight', 'daylight', 'bright'], icon: 'Sun' },

  // Family & Kids
  { keywords: ['kids', 'children', 'child', 'family', 'baby', 'toddler'], icon: 'Baby' },
  { keywords: ['toys', 'play area', 'playground', 'games'], icon: 'Gamepad2' },
  { keywords: ['stroller', 'pram', 'buggy', 'pushchair'], icon: 'Baby' },

  // Pets
  { keywords: ['pet', 'dog', 'cat', 'animal', 'pet-friendly'], icon: 'Dog' },

  // Special Features
  { keywords: ['vip', 'premium', 'luxury', 'exclusive', 'private'], icon: 'Crown' },
  { keywords: ['party', 'event', 'celebration', 'group'], icon: 'PartyPopper' },
  { keywords: ['photography', 'photo', 'camera', 'picture'], icon: 'Camera' },
  { keywords: ['massage', 'spa', 'relaxation', 'wellness'], icon: 'Waves' },
  { keywords: ['manicure', 'pedicure', 'nails', 'nail care'], icon: 'Hand' },
  { keywords: ['hair', 'hairstyle', 'haircut', 'salon'], icon: 'Scissors' },
  { keywords: ['makeup', 'cosmetics', 'beauty'], icon: 'Sparkles' },

  // Time & Availability
  { keywords: ['24/7', 'open', 'available', 'always open', 'round the clock'], icon: 'Clock' },
  { keywords: ['express', 'quick', 'fast', 'rapid', 'speedy'], icon: 'Zap' },
  { keywords: ['walk-in', 'no appointment', 'drop-in'], icon: 'UserCheck' },

  // Information
  { keywords: ['info', 'information', 'help', 'assistance', 'support'], icon: 'Info' },
  { keywords: ['rating', 'review', 'feedback', 'stars'], icon: 'Star' },
  { keywords: ['certified', 'licensed', 'qualified', 'professional'], icon: 'BadgeCheck' },

  // General
  { keywords: ['location', 'address', 'map', 'directions', 'gps'], icon: 'MapPin' },
  { keywords: ['parking meter', 'paid parking', 'parking fee'], icon: 'Coins' },
  { keywords: ['free', 'complimentary', 'no charge'], icon: 'BadgePercent' },
];

// Fuse.js configuration for fuzzy matching
const fuseOptions = {
  keys: ['keywords'],
  threshold: 0.4, // Lower = stricter matching
  distance: 100,
  includeScore: true,
};

// Create Fuse instance
const fuse = new Fuse(iconKeywordMap, fuseOptions);

/**
 * Get the best matching icon for a given text using fuzzy search
 */
export function getIconForText(text: string): string {
  if (!text || text.trim().length === 0) {
    return 'Info'; // Default icon
  }

  const searchText = text.toLowerCase().trim();
  const results = fuse.search(searchText);

  if (results.length > 0) {
    return results[0].item.icon;
  }

  const wordMatches = getIconsFromWordMatch(searchText);
  if (wordMatches.length > 0) {
    return wordMatches[0];
  }

  // Fallback to direct keyword matching
  for (const mapping of iconKeywordMap) {
    for (const keyword of mapping.keywords) {
      if (searchText.includes(keyword) || keyword.includes(searchText)) {
        return mapping.icon;
      }
    }
  }

  return 'Info'; // Default fallback icon
}

/**
 * Match icons by scanning individual words (handles typos like "Coffe Shop").
 */
function getIconsFromWordMatch(searchText: string): string[] {
  const words = searchText.split(/[\s/_-]+/).filter(Boolean);
  const matched: string[] = [];

  for (const mapping of iconKeywordMap) {
    for (const keyword of mapping.keywords) {
      const keywordWords = keyword.split(/[\s/_-]+/);
      const hit = words.some((word) => {
        if (word.length < 3) return keyword === word || keyword.includes(word);
        return (
          keyword === word ||
          keyword.includes(word) ||
          word.includes(keyword) ||
          // Allow 1-char typo for short amenity words (coffe → coffee)
          (Math.abs(keyword.length - word.length) <= 1 &&
            keywordWords.some((kw) => kw.startsWith(word.slice(0, 3)) || word.startsWith(kw.slice(0, 3))))
        );
      });
      if (hit && !matched.includes(mapping.icon)) {
        matched.push(mapping.icon);
      }
    }
  }

  return matched;
}

/**
 * Get suggested icons for a given text (top 4 matches)
 */
export function getSuggestedIcons(text: string): string[] {
  if (!text || text.trim().length === 0) {
    // Return popular icons for empty text
    return ['Info', 'Wifi', 'ParkingCircle', 'Coffee'];
  }

  const searchText = text.toLowerCase().trim();
  const results = fuse.search(searchText);

  // Prefer fuzzy results, then word-level keyword matches
  const icons = [
    ...results.map((r: any) => r.item.icon as string),
    ...getIconsFromWordMatch(searchText),
  ].filter((icon: string, index: number, self: string[]) => self.indexOf(icon) === index)
    .slice(0, 4);

  // Ensure we always have 4 suggestions
  const defaultSuggestions = ['Wifi', 'Sparkles', 'Star', 'Award', 'Coffee'];
  while (icons.length < 4) {
    const nextDefault = defaultSuggestions.find(d => !icons.includes(d));
    if (nextDefault) {
      icons.push(nextDefault);
    } else {
      break;
    }
  }

  return icons;
}

/**
 * Get all available Lucide icons for the icon picker
 */
export function getAllAvailableIcons(): string[] {
  return Object.keys(LucideIcons).filter((key) => {
    if (
      key.startsWith('create') ||
      key.startsWith('default') ||
      key === 'LucideIcon' ||
      key === 'Icon' ||
      key === 'icons'
    ) {
      return false;
    }
    return isLucideIconComponent(LucideIcons[key as keyof typeof LucideIcons]);
  });
}

/**
 * Get icon component by name
 */
export function getIconComponent(iconName: string): any {
  const candidate = LucideIcons[iconName as keyof typeof LucideIcons];
  if (isLucideIconComponent(candidate)) {
    return candidate;
  }
  return LucideIcons.Info;
}

/**
 * Popular/common icons for quick access
 */
export const popularIcons = [
  'Wifi',
  'ParkingCircle',
  'Coffee',
  'CreditCard',
  'Accessibility',
  'Clock',
  'Star',
  'Gift',
  'ShoppingBag',
  'Scissors',
  'Sparkles',
  'Calendar',
  'MapPin',
  'Shield',
  'Leaf',
  'Baby',
  'Dog',
];

