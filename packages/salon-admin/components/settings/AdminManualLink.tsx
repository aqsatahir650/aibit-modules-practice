'use client';

import { Button } from '@/components/ui/button';
import { BookOpen, ExternalLink } from 'lucide-react';
import Link from 'next/link';

interface AdminManualLinkProps {
  className?: string;
}

export function AdminManualLink({ className }: AdminManualLinkProps) {
  return (
    <Link href="/dashboard/admin-manual" target="_blank" rel="noreferrer">
      <Button
        variant="outline"
        className={`flex items-center gap-2 ${className || ''}`}
      >
        <BookOpen className="h-4 w-4" />
        <span>Admin Manual</span>
        <ExternalLink className="h-3 w-3 opacity-50" />
      </Button>
    </Link>
  );
}

