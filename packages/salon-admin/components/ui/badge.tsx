import * as React from 'react';
import { cva, type VariantProps } from 'class-variance-authority';

import { cn } from '@/lib/utils';

const badgeVariants = cva(
  // Inset overlay darkens whatever background the badge has (custom colors included),
  // instead of swapping to primary/secondary gray on hover.
  'inline-flex items-center rounded-full border px-2.5 py-0.5 text-xs font-semibold transition-shadow focus:outline-none focus:ring-2 focus:ring-ring focus:ring-offset-2 hover:shadow-[inset_0_0_0_9999px_rgba(0,0,0,0.06)]',
  {
    variants: {
      variant: {
        default:
          'border-transparent bg-primary text-primary-foreground',
        secondary:
          'border-transparent bg-secondary text-secondary-foreground',
        destructive:
          'border-transparent bg-destructive text-destructive-foreground',
        outline: 'text-foreground',
      },
    },
    defaultVariants: {
      variant: 'default',
    },
  }
);

export interface BadgeProps
  extends React.HTMLAttributes<HTMLDivElement>,
    VariantProps<typeof badgeVariants> {}

function Badge({ className, variant, ...props }: BadgeProps) {
  return (
    <div className={cn(badgeVariants({ variant }), className)} {...props} />
  );
}

export { Badge, badgeVariants };
