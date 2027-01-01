'use client';

import { getIconComponent } from '@/lib/icon-mapper';

interface Amenity {
  id: string;
  title: string;
  icon: string;
  description?: string;
  order: number;
}

interface AmenitiesListProps {
  amenities: Amenity[];
  variant?: 'default' | 'compact' | 'grid';
  showDescription?: boolean;
  className?: string;
}

export default function AmenitiesList({
  amenities,
  variant = 'default',
  showDescription = true,
  className = '',
}: AmenitiesListProps) {
  if (!amenities || amenities.length === 0) {
    return null;
  }

  const sortedAmenities = [...amenities].sort((a, b) => a.order - b.order);

  const IconPreview = ({ iconName, size = 20 }: { iconName: string; size?: number }) => {
    const IconComponent = getIconComponent(iconName);
    return <IconComponent size={size} />;
  };

  // Default variant - vertical list with full details
  if (variant === 'default') {
    return (
      <div className={`space-y-3 ${className}`}>
        {sortedAmenities.map((amenity) => (
          <div
            key={amenity.id}
            className="flex items-start gap-3 p-3 rounded-lg bg-slate-50 hover:bg-slate-100 transition-colors"
          >
            <div className="flex items-center justify-center w-10 h-10 rounded-lg bg-[var(--admin-blue-soft)] text-[var(--admin-blue)] flex-shrink-0">
              <IconPreview iconName={amenity.icon} size={20} />
            </div>
            <div className="flex-1 min-w-0">
              <h4 className="font-medium text-slate-900">{amenity.title}</h4>
              {showDescription && amenity.description && (
                <p className="text-sm text-slate-600 mt-1">{amenity.description}</p>
              )}
            </div>
          </div>
        ))}
      </div>
    );
  }

  // Compact variant - smaller, more condensed
  if (variant === 'compact') {
    return (
      <div className={`space-y-2 ${className}`}>
        {sortedAmenities.map((amenity) => (
          <div key={amenity.id} className="flex items-center gap-2">
            <div className="flex items-center justify-center w-6 h-6 rounded text-[var(--admin-blue)]">
              <IconPreview iconName={amenity.icon} size={16} />
            </div>
            <span className="text-sm text-slate-700">{amenity.title}</span>
          </div>
        ))}
      </div>
    );
  }

  // Grid variant - grid layout with icons
  if (variant === 'grid') {
    return (
      <div className={`grid grid-cols-2 sm:grid-cols-3 md:grid-cols-4 gap-3 ${className}`}>
        {sortedAmenities.map((amenity) => (
          <div
            key={amenity.id}
            className="flex flex-col items-center text-center gap-2 p-3 rounded-lg bg-slate-50 hover:bg-slate-100 transition-colors"
          >
            <div className="flex items-center justify-center w-10 h-10 rounded-lg bg-[var(--admin-blue-soft)] text-[var(--admin-blue)]">
              <IconPreview iconName={amenity.icon} size={20} />
            </div>
            <div className="flex-1 min-w-0">
              <h4 className="text-sm font-medium text-slate-900 line-clamp-2">{amenity.title}</h4>
              {showDescription && amenity.description && (
                <p className="text-xs text-slate-600 mt-1 line-clamp-2">{amenity.description}</p>
              )}
            </div>
          </div>
        ))}
      </div>
    );
  }

  return null;
}

// Export a hook for easy data fetching
export function useAmenities(additionalInfo?: { amenities: Amenity[] }) {
  return additionalInfo?.amenities || [];
}


