'use client';

import { PULSE } from '@/components/insights/pulse/theme';
import { cn } from '@/lib/utils';

const SECTIONS = [
  {
    title: 'How to read Insights',
    body: 'Data screens share the same filter bar (Salon, Period, Year, Professional, Service). All History is the default so you can see the full book; switch to Today / Week / Month when you want an operating view. This Help & Guide page has no filters — it is reference only.',
  },
  {
    title: 'Overview',
    body: 'Headline KPIs include total revenue (collected/retained net in the selected window; All History is all-time — same idea as Payments Total Revenue) and completed revenue (collected on completed visits only — excludes cancelled-but-paid and unfinished prepaid). Also: customers at risk (At-Risk / Critical), average stylist utilization (one decimal), and idle-time opportunity (same capacity window — estimated fill value, not cash lost). Today / This Week / This Month cards are live-calendar ops snapshots (salon/pro/service/year still apply). Trends follow Period. Click a professional row to open their record.',
  },
  {
    title: 'Customers',
    body: 'Category chips (New, Loyal, VIP, At-risk) are mutually exclusive — At-risk overrides VIP / Loyal / New — and must sum to All. Risk (Healthy / Watch / At-Risk / Critical) is a separate churn score. Professional and Service filters are hidden here so they cannot skew the list. Open a customer for lifetime Overview / History / Trend / Ratings, and Message with the branded Email editor, In-App push notifications, plus WhatsApp / SMS (Upcoming) drafts.',
  },
  {
    title: 'Professionals',
    body: 'Band chips (Underutilized, Balanced, High, Overloaded, At-risk) are mutually exclusive — At-risk overrides occupancy — and must sum to All. Professional and Service filters stay active: Service keeps staff who offer that service (by specialization), and KPIs use that service’s bookings. Utilization is booked ÷ available minutes in the same capacity window. Open a professional for Overview / Clients / Ratings, plus Message with branded Email, In-App push drafts, and WhatsApp / SMS (Upcoming).',
  },
  {
    title: 'Services',
    body: 'Catalogue is the live menu; Trend adds booking share. Professional filter keeps services that stylist can perform. Revenue/hr prefers realized booking revenue when available. Cancelled is cancelled demand; Favorites are real customer saves. Open a service to Message favorites with branded Email or In-App push (WhatsApp / SMS Upcoming).',
  },
  {
    title: 'Revenue & Payments',
    body: 'Payment status, Unpaid outstanding, and Unpaid aging share one FX-aware owed amount for NOT_COLLECTED visits. Paid value is collected/retained net (partial refunds stay in Paid) and matches Total revenue + payment methods. Completed revenue / Service LTV use the same collected math but only on completed visits. Refunded status is full refunds; the Refunds KPI is refund ledger on non-completed visits. Cancellation rate excludes reschedule-source rows. At-risk customer LTV is the full collected lifetime-value pool for At-Risk / Critical clients (win-back pool, not a recovery %).',
  },
  {
    title: 'Promotions & Communications',
    body: 'Audience chips match Customers (New / Loyal / VIP / At-risk are exclusive and sum to All). Blast and Schedule work for Email and In-app; WhatsApp / SMS are draft only. Recipients must have a linked profile id (walk-ins without accounts are listed in the segment but not messaged — same rule as Customer Message). Optional email CTA requires both label and link, or leave both blank. Drafts / Scheduled / History are persisted; Cancel moves a draft or scheduled campaign to History as Cancelled. Impact math is planning only: deliverable audience × response rate × ticket after discount.',
  },
  {
    title: 'Message Center',
    body: 'Ledger tab lists real Insight campaigns (Email / In-App sent, drafts, scheduled; WhatsApp / SMS drafts). Suggested tab is customer-only outreach ideas from risk, unpaid, support, and life events — staff utilization alerts are excluded. Channel and Nature filters match those labels. Reply tracking and recovered revenue are not connected yet (shown as —). After you Message a customer, Refresh ledger or close the drawer to see the new campaign row.',
  },
  {
    title: 'Booking Intelligence',
    body: 'Filter the calendar by status (Upcoming = today/future Confirmed/Pending/Rescheduled), service category and customer risk. Reschedule-source rows are hidden — same as Dashboard status cards. Multi-booking days open a visit picker. Search matches name and SING / BUN / APT. Heatmap is weekday × hour for the calendar month/week. Visit drawers show parent BUN when present, lifetime customer metrics, lead time when known, and Message (Email / In-App live; WhatsApp / SMS Upcoming drafts).',
  },
];

export function PulseHelpGuide() {
  return (
    <div className="grid grid-cols-1 gap-3 md:grid-cols-2">
      {SECTIONS.map((section) => (
        <div key={section.title} className={cn(PULSE.card, 'p-5')}>
          <h3 className="text-[15px] font-semibold text-[#0f172a]">{section.title}</h3>
          <p className="mt-2 text-[13px] leading-6 text-[#475569]">{section.body}</p>
        </div>
      ))}
    </div>
  );
}
