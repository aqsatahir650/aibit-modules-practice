'use client';

import { PulseBookingView } from '@/components/insights/pulse/BookingView';
import { PulseCustomersView, PulseProfessionalsView, PulseServicesView } from '@/components/insights/pulse/EntityViews';
import { PulseHelpGuide } from '@/components/insights/pulse/HelpGuide';
import { PulseMessageCenterView } from '@/components/insights/pulse/MessageCenterView';
import { PulsePromotionsView } from '@/components/insights/pulse/PromotionsView';
import { PulseRevenueView } from '@/components/insights/pulse/RevenueView';
import type { InsightsComputed, InsightsViewKey } from '@/lib/insights/types';

export function InsightDetailView({
  view,
  segment,
  data,
  onOpen,
}: {
  view: InsightsViewKey;
  segment?: string;
  data: InsightsComputed;
  onOpen: (key: InsightsViewKey, nextSegment?: string) => void;
}) {
  switch (view) {
    case 'appointments':
      return <PulseBookingView data={data} />;
    case 'customers':
      return <PulseCustomersView data={data} segment={segment} />;
    case 'professionals':
      return <PulseProfessionalsView data={data} segment={segment} />;
    case 'services':
      return <PulseServicesView data={data} onOpenCustomers={() => onOpen('customers')} />;
    case 'revenue':
      return <PulseRevenueView data={data} onOpen={onOpen} />;
    case 'inventory':
      return <PulsePromotionsView data={data} />;
    case 'communication':
      return <PulseMessageCenterView data={data} onOpen={onOpen} />;
    case 'help':
      return <PulseHelpGuide />;
    case 'reviews':
      return <PulseProfessionalsView data={data} />;
    case 'alerts':
      return <PulseCustomersView data={data} segment={segment || 'at_risk'} />;
    case 'life-events':
      return <PulseMessageCenterView data={data} onOpen={onOpen} />;
    case 'load-balancing':
      return <PulseProfessionalsView data={data} />;
    case 'formulas':
    default:
      return <PulseHelpGuide />;
  }
}
