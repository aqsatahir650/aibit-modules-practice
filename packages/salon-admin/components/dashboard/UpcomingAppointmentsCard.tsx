'use client';

import { Card, CardContent, CardHeader, CardTitle } from '@/components/ui/card';
import { Button } from '@/components/ui/button';
import { ArrowRight } from 'lucide-react';
import Link from 'next/link';
import { format } from 'date-fns';
import { useCurrency } from '@/lib/currency-context';

interface UpcomingAppointment {
  id: string;
  appointment_date: string;
  appointment_time: string | null;
  total_amount: number | null;
  professional_name: string | null;
  services: any;
  professional_data?: any;
  profiles: {
    first_name: string | null;
    last_name: string | null;
  } | null;
}

interface UpcomingAppointmentsCardProps {
  appointments: UpcomingAppointment[];
  loading?: boolean;
}

export function UpcomingAppointmentsCard({
  appointments,
  loading = false,
}: UpcomingAppointmentsCardProps) {
  const { convertFromUSD, formatCurrency } = useCurrency();
  
  const parseJson = (value: any) => {
    if (typeof value !== 'string') return value;
    try {
      return JSON.parse(value);
    } catch {
      return value;
    }
  };

  const getServicesArray = (services: any) => {
    if (!services) return [];
    const parsed = parseJson(services);
    if (Array.isArray(parsed)) return parsed;
    if (parsed && typeof parsed === 'object') {
      if (Array.isArray(parsed.items)) return parsed.items;
      if (Array.isArray(parsed.data)) return parsed.data;
      if (Array.isArray(parsed.services)) return parsed.services;
    }
    return [];
  };

  const getProfessionalNames = (appt: UpcomingAppointment, services: any[]) => {
    const names = new Set<string>();
    if (appt.professional_name) names.add(appt.professional_name);
    const professionalData = appt.professional_data ? parseJson(appt.professional_data) : null;
    if (professionalData?.primary?.name) names.add(professionalData.primary.name);
    if (Array.isArray(professionalData?.professionals)) {
      professionalData.professionals.forEach((pro: any) => {
        if (pro?.name) names.add(pro.name);
      });
    }
    services.forEach((service) => {
      const servicePro =
        service?.professional_name ||
        service?.professional?.name ||
        service?.selectedProfessional?.name ||
        service?.assigned_professional_name;
      if (servicePro) names.add(servicePro);
    });
    if (names.size === 0) names.add('Unassigned Professional');
    return Array.from(names);
  };

  const getServiceLabel = (services: any[]) => {
    if (services.length === 0) return 'No services selected yet';
    if (services.length === 1) {
      return services[0]?.service_name || services[0]?.name || 'Service';
    }
    const primary = services[0]?.service_name || services[0]?.name || 'Service';
    return `${primary} +${services.length - 1} more`;
  };

  return (
    <Card className="overflow-hidden">
      <CardHeader className="flex flex-row items-center justify-between gap-2">
        <CardTitle className="text-base sm:text-lg">Upcoming Appointments</CardTitle>
        <Button variant="ghost" size="sm" asChild className="flex-shrink-0">
          <Link href="/dashboard/appointments?tab=upcoming">
            View All
            <ArrowRight className="ml-1 h-4 w-4" />
          </Link>
        </Button>
      </CardHeader>
      <CardContent className="overflow-hidden">
        {loading ? (
          <div className="text-center py-8 text-slate-500">Loading...</div>
        ) : appointments.length === 0 ? (
          <div className="text-center py-8 text-slate-500">No upcoming appointments</div>
        ) : (
          <div className="space-y-4">
            {appointments.map((appt) => {
              const profile = appt.profiles;
              const customerName = profile
                ? `${profile.first_name || ''} ${profile.last_name || ''}`.trim() || 'Customer'
                : 'Walk-in Customer';
              const timeDisplay = appt.appointment_time
                ? format(new Date(`2000-01-01T${appt.appointment_time}`), 'h:mm a')
                : '';
              const services = getServicesArray(appt.services);
              const serviceLabel = getServiceLabel(services);
              const professionalNames = getProfessionalNames(appt, services);
              return (
                <div key={appt.id} className="flex items-center justify-between gap-2 p-3 bg-slate-50 rounded-lg">
                  <div className="flex-1 min-w-0">
                    <p className="font-medium text-slate-900 truncate">{customerName}</p>
                    <p className="text-xs sm:text-sm text-slate-600 truncate">{serviceLabel}</p>
                    <p className="text-[11px] text-slate-500 truncate">
                      {professionalNames.join(', ')} • {formatCurrency(convertFromUSD(Number(appt.total_amount || 0)))}
                    </p>
                  </div>
                  <div className="text-right flex-shrink-0">
                    <p className="text-xs sm:text-sm font-medium text-slate-900 whitespace-nowrap">
                      {format(new Date(appt.appointment_date), 'MMM d')}
                    </p>
                    <p className="text-xs text-slate-500 whitespace-nowrap">{timeDisplay}</p>
                  </div>
                </div>
              );
            })}
          </div>
        )}
      </CardContent>
    </Card>
  );
}

