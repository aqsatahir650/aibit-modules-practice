'use client';

import { useEffect, useState } from 'react';
import { User } from 'lucide-react';
import { resolvePublicAssetUrl } from '@/lib/public-asset-url';
import { cn } from '@/lib/utils';

/** Customer profile image with API-host rewrite + fallback on load failure. */
export function CustomerAvatar({
  src,
  alt,
  className,
  iconClassName,
}: {
  src?: string | null;
  alt: string;
  className?: string;
  iconClassName?: string;
}) {
  const resolved = resolvePublicAssetUrl(src);
  const [failed, setFailed] = useState(false);

  useEffect(() => {
    setFailed(false);
  }, [resolved]);

  return (
    <div
      className={cn(
        'rounded-full bg-slate-200 flex items-center justify-center flex-shrink-0 overflow-hidden',
        className
      )}
    >
      {resolved && !failed ? (
        // eslint-disable-next-line @next/next/no-img-element
        <img
          src={resolved}
          alt={alt}
          className="h-full w-full object-cover"
          onError={() => setFailed(true)}
        />
      ) : (
        <User className={cn('text-slate-500', iconClassName)} />
      )}
    </div>
  );
}
