'use client';

import { Card, CardContent, CardHeader, CardTitle } from '@/components/ui/card';
import { Button } from '@/components/ui/button';
import { ArrowRight, Users } from 'lucide-react';
import Link from 'next/link';

interface TopProfessional {
  id: string;
  name: string;
  completed: number;
  rating: number;
}

interface TopProfessionalsCardProps {
  professionals: TopProfessional[];
  loading?: boolean;
}

export function TopProfessionalsCard({
  professionals,
  loading = false,
}: TopProfessionalsCardProps) {
  return (
    <Card className="overflow-hidden">
      <CardHeader className="flex flex-row items-center justify-between gap-2">
        <CardTitle className="text-base sm:text-lg">Top Professionals</CardTitle>
        <Button variant="ghost" size="sm" asChild className="flex-shrink-0">
          <Link href="/dashboard/professionals">
            View All
            <ArrowRight className="ml-1 h-4 w-4" />
          </Link>
        </Button>
      </CardHeader>
      <CardContent className="overflow-hidden">
        {loading ? (
          <div className="text-center py-8 text-slate-500">Loading...</div>
        ) : professionals.length === 0 ? (
          <div className="text-center py-8 text-slate-500">No data available</div>
        ) : (
          <div className="space-y-4">
            {professionals.map((staff) => (
              <div key={staff.id} className="flex items-center justify-between gap-2 p-3 bg-slate-50 rounded-lg">
                <div className="flex items-center space-x-2 sm:space-x-3 min-w-0 flex-1">
                  <div className="h-8 w-8 sm:h-10 sm:w-10 rounded-full bg-slate-900 flex items-center justify-center flex-shrink-0">
                    <span className="text-xs sm:text-sm font-medium text-white">
                      {staff.name.charAt(0).toUpperCase()}
                    </span>
                  </div>
                  <div className="min-w-0 flex-1">
                    <p className="font-medium text-slate-900 truncate text-sm sm:text-base">{staff.name}</p>
                    <p className="text-xs sm:text-sm text-slate-600 truncate">
                      {staff.completed} completed
                      {staff.rating > 0 && ` • ${staff.rating.toFixed(1)}★`}
                    </p>
                  </div>
                </div>
                <Users className="h-4 w-4 sm:h-5 sm:w-5 text-slate-400 flex-shrink-0" />
              </div>
            ))}
          </div>
        )}
      </CardContent>
    </Card>
  );
}

