import {
  AlertTriangle,
  Calendar,
  CreditCard,
  Heart,
  HelpCircle,
  LayoutDashboard,
  MessageSquare,
  Package,
  Scale,
  Scissors,
  Sparkles,
  Star,
  Users,
  type LucideIcon,
} from 'lucide-react';
import type { InsightsViewKey } from './types';

export const INSIGHT_VIEWS: Array<{
  key: InsightsViewKey;
  title: string;
  description: string;
  icon: LucideIcon;
}> = [
  {
    key: 'appointments',
    title: 'Appointment Intelligence',
    description: 'Every booking linked to the customer, professional, service, payment and risk.',
    icon: Calendar,
  },
  {
    key: 'customers',
    title: 'Customer Intelligence',
    description: 'Visit frequency, lifetime value, churn risk and relationship health.',
    icon: Users,
  },
  {
    key: 'professionals',
    title: 'Professional Intelligence',
    description: 'Utilization, occupancy, revenue and rating signals by staff member.',
    icon: Sparkles,
  },
  {
    key: 'services',
    title: 'Services Intelligence',
    description: 'Demand, pricing, favorites and professional coverage for the catalogue.',
    icon: Scissors,
  },
  {
    key: 'revenue',
    title: 'Revenue & Payments',
    description: 'Collected, outstanding, refunded and unpaid money across appointments.',
    icon: CreditCard,
  },
  {
    key: 'reviews',
    title: 'Reviews & Experience',
    description: 'Verified ratings, hidden reviews and repeat-customer experience.',
    icon: Star,
  },
  {
    key: 'inventory',
    title: 'Promotion Center',
    description: 'Editable promotion simulator with audience, margin and send planning.',
    icon: Package,
  },
  {
    key: 'alerts',
    title: 'Alerts & Risks',
    description: 'Customers, staff, payments and reviews that need action now.',
    icon: AlertTriangle,
  },
  {
    key: 'life-events',
    title: 'Customer Life Events',
    description: 'Birthdays, return windows and first-visit milestones.',
    icon: Heart,
  },
  {
    key: 'load-balancing',
    title: 'Auto Load Balancing',
    description: 'Same-salon recommendations from overloaded to underutilized staff.',
    icon: Scale,
  },
  {
    key: 'communication',
    title: 'Communication Center',
    description:
      'Campaign ledger (Email / In-App sent & drafts) plus customer-only suggested outreach from risk and life events.',
    icon: MessageSquare,
  },
  {
    key: 'help',
    title: 'Help & Guide',
    description: 'How to read every Insights screen and take action from the numbers.',
    icon: HelpCircle,
  },
];

export const INSIGHT_VIEW_TITLES: Record<InsightsViewKey, string> = {
  appointments: 'Booking Intelligence',
  customers: 'Customers',
  professionals: 'Professionals',
  services: 'Services',
  revenue: 'Revenue & Payments Intelligence',
  reviews: 'Reviews & Experience',
  inventory: 'Promotions & Communications',
  alerts: 'Alerts & Risks',
  'life-events': 'Customer Life Events',
  'load-balancing': 'Auto Load Balancing',
  communication: 'Message Center',
  formulas: 'System Blueprint',
  help: 'Help & Guide',
};

export const INSIGHT_VIEW_SUBTITLES: Record<InsightsViewKey | 'dashboard', string> = {
  dashboard: 'Your salon, understood at a glance',
  appointments: 'Your calendar, your work stats, and what to do about them',
  customers: 'Every client — who they are, and what they need next',
  professionals: 'Performance, utilization and client chemistry',
  services: 'What sells, what earns, what people want',
  revenue: 'Where the money comes from, where it waits, and what sits idle',
  reviews: 'Performance and customer experience signals by professional',
  inventory: 'Guided flow: pick an audience → estimate impact → write message → blast, schedule, or save',
  alerts: 'Customers, staff, payments and reviews that need action now',
  'life-events': 'Birthdays, return windows and first-visit milestones',
  'load-balancing': 'Live same-salon recommendations based on utilization',
  communication:
    'Campaign ledger for what you sent, plus suggested customer outreach still waiting for a message',
  formulas: 'Fields, formulas, and the roadmap for you. Built to think for this app',
  help: 'How to use Insights — filters, risk, and the action behind every number',
};

export const INSIGHTS_SIDEBAR = [
  { name: 'Overview', view: null, icon: LayoutDashboard },
  { name: 'Customers', view: 'customers' as InsightsViewKey, icon: Users },
  { name: 'Professionals', view: 'professionals' as InsightsViewKey, icon: Sparkles },
  { name: 'Services', view: 'services' as InsightsViewKey, icon: Scissors },
  { name: 'Revenue & Payments', view: 'revenue' as InsightsViewKey, icon: CreditCard },
  { name: 'Promotions', view: 'inventory' as InsightsViewKey, icon: Package },
  { name: 'Booking Intelligence', view: 'appointments' as InsightsViewKey, icon: Calendar },
  { name: 'Message Center', view: 'communication' as InsightsViewKey, icon: MessageSquare },
  { name: 'Help & Guide', view: 'help' as InsightsViewKey, icon: HelpCircle },
];

export function isInsightsViewKey(value: string | null): value is InsightsViewKey {
  if (!value) return false;
  return value in INSIGHT_VIEW_TITLES;
}
