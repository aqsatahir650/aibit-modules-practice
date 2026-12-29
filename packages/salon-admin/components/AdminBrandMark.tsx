import { cn } from '@/lib/utils';

export function AdminBrandMark({
  className,
  size = 32,
}: {
  className?: string;
  size?: number;
}) {
  return (
    <img
      src="/brand-mark.png?v=20261217"
      alt=""
      width={size}
      height={size}
      className={cn('h-8 w-8 flex-shrink-0 rounded-md bg-white object-contain', className)}
    />
  );
}
