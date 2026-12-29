'use client';

import { DashboardLayout } from '@/components/dashboard-layout';
import { Card, CardContent, CardDescription, CardHeader, CardTitle } from '@/components/ui/card';
import { Badge } from '@/components/ui/badge';
import { 
  BookOpen, 
  LayoutDashboard, 
  Calendar, 
  DollarSign, 
  Users, 
  Scissors, 
  Settings, 
  BarChart3,
  Lightbulb,
  CheckCircle2,
  AlertCircle,
  Info,
  CreditCard,
  Banknote,
  Lock,
  UserCheck,
  Globe,
  Phone,
  Clock,
  TrendingUp,
  RefreshCw,
  ShieldAlert,
  Image as ImageIcon,
  Hash,
  Sparkles
} from 'lucide-react';
import { useEffect, useRef, useState } from 'react';
import { useSignalPageReady } from '@/hooks/useSignalPageReady';

export default function AdminManualPage() {
  useSignalPageReady(true);
  const sectionOrder = [
    { id: 'getting-started', label: 'Getting Started' },
    { id: 'dashboard', label: 'Dashboard' },
    { id: 'insights', label: 'Insights' },
    { id: 'appointments', label: 'Appointments Management' },
    { id: 'payments', label: 'Payments & Refunds' },
    { id: 'professionals', label: 'Professionals' },
    { id: 'customers', label: 'Customer Management' },
    { id: 'services', label: 'Services & Categories' },
    { id: 'settings', label: 'Settings' },
    { id: 'reports', label: 'Reports & Analytics' },
    { id: 'tips', label: 'Tips & Best Practices' },
  ] as const;

  const [activeSectionIndex, setActiveSectionIndex] = useState(0);
  const sectionRefs = useRef<Record<string, HTMLElement | null>>({});

  useEffect(() => {
    function updateActiveSection() {
      const entries = sectionOrder.map((s, index) => {
        const el = sectionRefs.current[s.id];
        if (!el) return { index, distance: Number.POSITIVE_INFINITY };
        const rect = el.getBoundingClientRect();
        const offset = 120;
        const distance = Math.abs(rect.top - offset);
        return { index, distance };
      });

      const best = entries.reduce(
        (acc, curr) => (curr.distance < acc.distance ? curr : acc),
        { index: 0, distance: Number.POSITIVE_INFINITY }
      );

      setActiveSectionIndex(best.index);
    }

    updateActiveSection();
    window.addEventListener('scroll', updateActiveSection);
    window.addEventListener('resize', updateActiveSection);
    return () => {
      window.removeEventListener('scroll', updateActiveSection);
      window.removeEventListener('resize', updateActiveSection);
    };
  }, []);

  return (
    <DashboardLayout>
      <div className="mx-auto w-full max-w-[1600px] space-y-4 sm:space-y-5">
        {/* Breadcrumbs / section trail */}
        <div className="sticky top-0 z-20 bg-white/90 backdrop-blur border-b border-[var(--admin-border)] -mx-1 px-1 mb-1 demo-sticky-below-banner">
          <div className="py-2">
            <nav className="text-[11px] sm:text-xs text-slate-500 flex flex-wrap items-center gap-1">
              {sectionOrder.slice(0, activeSectionIndex + 1).map((item, idx, arr) => {
                const isLast = idx === arr.length - 1;
                return (
                  <span key={item.id} className="flex items-center gap-1">
                    <button
                      type="button"
                      className={`transition-colors rounded-md px-1.5 py-0.5 ${
                        isLast
                          ? 'font-semibold text-[var(--admin-blue-strong)] bg-[var(--admin-blue-soft)]'
                          : 'hover:text-[var(--admin-blue)] hover:bg-[var(--admin-blue-soft)]/60'
                      }`}
                      onClick={() => {
                        const el = sectionRefs.current[item.id];
                        if (el) {
                          const yOffset = 100;
                          const rect = el.getBoundingClientRect();
                          const scrollTop = window.pageYOffset || document.documentElement.scrollTop;
                          const targetY = rect.top + scrollTop - yOffset;
                          window.scrollTo({ top: targetY, behavior: 'smooth' });
                        }
                      }}
                    >
                      {item.label}
                    </button>
                    {!isLast && <span className="text-slate-300">›</span>}
                  </span>
                );
              })}
            </nav>
          </div>
        </div>

        {/* Header */}
        <div className="flex flex-col sm:flex-row sm:items-start sm:justify-between gap-3">
          <div className="flex items-start gap-3 min-w-0">
            <div className="flex h-11 w-11 items-center justify-center rounded-full bg-[var(--admin-blue-soft)] text-[var(--admin-blue)] flex-shrink-0">
              <BookOpen className="h-5 w-5" />
            </div>
            <div className="min-w-0 space-y-1">
              <h1 className="text-2xl sm:text-[1.75rem] font-bold tracking-tight text-slate-900 leading-tight">
                Admin Manual
              </h1>
              <p className="text-sm text-slate-500">
                Comprehensive guide to using the Salon Admin Dashboard system
              </p>
            </div>
          </div>
        </div>

        {/* Section jump links */}
        <div className="flex flex-wrap gap-1.5 sm:gap-2">
          {sectionOrder.map((item, idx) => {
            const active = idx === activeSectionIndex;
            return (
              <button
                key={item.id}
                type="button"
                onClick={() => {
                  const el = sectionRefs.current[item.id];
                  if (el) {
                    const yOffset = 100;
                    const rect = el.getBoundingClientRect();
                    const scrollTop = window.pageYOffset || document.documentElement.scrollTop;
                    const targetY = rect.top + scrollTop - yOffset;
                    window.scrollTo({ top: targetY, behavior: 'smooth' });
                  }
                }}
                className={`inline-flex items-center rounded-lg border px-2.5 py-1 text-[11px] sm:text-xs font-medium transition-colors ${
                  active
                    ? 'border-[var(--admin-blue)] bg-[var(--admin-blue)] text-white shadow-sm'
                    : 'border-[var(--admin-border)] bg-white text-slate-600 hover:border-[var(--admin-blue)]/35 hover:bg-[var(--admin-blue-soft)] hover:text-[var(--admin-blue-strong)]'
                }`}
              >
                {item.label}
              </button>
            );
          })}
        </div>

        {/* ── Getting Started ─────────────────────────────────── */}
        <section
          id="getting-started"
          ref={(el) => { sectionRefs.current['getting-started'] = el; }}
        >
          <Card className="border-[var(--admin-border)] border-l-4 border-l-[var(--admin-blue)] shadow-sm overflow-hidden">
            <CardHeader className="px-4 sm:px-5 pt-4 sm:pt-5 pb-3 border-b border-[var(--admin-border)] bg-gradient-to-r from-[var(--admin-blue-soft)]/50 to-white">
              <div className="flex items-center gap-3">
                <div className="flex h-9 w-9 items-center justify-center rounded-full bg-[var(--admin-blue-soft)] text-[var(--admin-blue)] flex-shrink-0">
                  <Info className="h-4 w-4" />
                </div>
                <div>
                  <CardTitle className="text-base sm:text-lg font-bold tracking-tight text-slate-900">Getting Started</CardTitle>
                  <CardDescription className="text-xs text-slate-500 mt-0.5">
                    Welcome to the Salon Admin Dashboard. This manual will help you understand and navigate the system.
                  </CardDescription>
                </div>
              </div>
            </CardHeader>
            <CardContent className="space-y-4 px-4 sm:px-5 py-4 sm:py-5">
              <div className="bg-[var(--admin-blue-soft)]/55 rounded-xl p-4 border border-[var(--admin-blue)]/20">
                <h3 className="text-lg font-semibold text-[var(--admin-blue-strong)] mb-2 flex items-center gap-2">
                  <Info className="h-5 w-5" />
                  Overview
                </h3>
                <p className="text-slate-700 leading-relaxed">
                  The Salon Admin Dashboard is a comprehensive management system designed to help you manage appointments,
                  customers, services, payments, and staff efficiently. This manual covers all the key features and
                  functionalities of the system, including Insights (operational intelligence), Together / By-service
                  multi-service scheduling, Adjust appointment with per-service times, three-column payment/status tables,
                  clickable reschedule links, status updates on any date, payment transparency, professional management,
                  and salon-wide currency settings.
                </p>
              </div>
            </CardContent>
          </Card>
        </section>

        {/* ── Dashboard ───────────────────────────────────────── */}
        <section
          id="dashboard"
          ref={(el) => { sectionRefs.current['dashboard'] = el; }}
        >
          <Card className="border-[var(--admin-border)] border-l-4 border-l-[var(--admin-blue)] shadow-sm overflow-hidden">
            <CardHeader className="px-4 sm:px-5 pt-4 sm:pt-5 pb-3 border-b border-[var(--admin-border)] bg-gradient-to-r from-[var(--admin-blue-soft)]/50 to-white">
              <div className="flex items-center gap-3">
                <div className="flex h-9 w-9 items-center justify-center rounded-full bg-[var(--admin-blue-soft)] text-[var(--admin-blue)] flex-shrink-0">
                  <LayoutDashboard className="h-4 w-4" />
                </div>
                <div>
                  <CardTitle className="text-base sm:text-lg font-bold tracking-tight text-slate-900">Dashboard</CardTitle>
                  <CardDescription className="text-xs text-slate-500 mt-0.5">
                    Your central hub for viewing key metrics and recent activity
                  </CardDescription>
                </div>
              </div>
            </CardHeader>
            <CardContent className="space-y-5 sm:space-y-6 px-4 sm:px-5 py-4 sm:py-5">
              <div className="grid md:grid-cols-2 gap-4">
                <div className="bg-[var(--admin-blue-soft)]/55 rounded-xl p-4 border border-[var(--admin-blue)]/20">
                  <h3 className="text-lg font-semibold text-[var(--admin-blue-strong)] mb-3 flex items-center gap-2">
                    <CheckCircle2 className="h-5 w-5" />
                    Key Features
                  </h3>
                  <ul className="space-y-2.5">
                    <li className="flex items-start gap-2 text-slate-700">
                      <span className="text-[var(--admin-blue)] mt-1">•</span>
                      <span><strong className="text-[var(--admin-blue-strong)]">Today's Bookings:</strong> View all appointments scheduled for today</span>
                    </li>
                    <li className="flex items-start gap-2 text-slate-700">
                      <span className="text-[var(--admin-blue)] mt-1">•</span>
                      <span><strong className="text-[var(--admin-blue-strong)]">Weekly & Monthly Overview:</strong> Track appointments across different time periods</span>
                    </li>
                    <li className="flex items-start gap-2 text-slate-700">
                      <span className="text-[var(--admin-blue)] mt-1">•</span>
                      <span><strong className="text-[var(--admin-blue-strong)]">Revenue Trends:</strong> Monitor revenue with interactive charts</span>
                    </li>
                    <li className="flex items-start gap-2 text-slate-700">
                      <span className="text-[var(--admin-blue)] mt-1">•</span>
                      <span><strong className="text-[var(--admin-blue-strong)]">Status Snapshots:</strong> Quick view of confirmed, completed, cancelled, and missed appointments</span>
                    </li>
                    <li className="flex items-start gap-2 text-slate-700">
                      <span className="text-[var(--admin-blue)] mt-1">•</span>
                      <span><strong className="text-[var(--admin-blue-strong)]">Appointments table:</strong> Same layout as the Appointments page — Payment Method, Payment Status, and Appointment Status as three separate columns, linked reschedule IDs, Multiple time slots for By-service bookings, and search by name / APT ID / date</span>
                    </li>
                  </ul>
                </div>
                <div className="bg-[var(--admin-blue-soft)]/55 rounded-xl p-4 border border-[var(--admin-blue)]/20">
                  <h3 className="text-lg font-semibold text-[var(--admin-blue-strong)] mb-3 flex items-center gap-2">
                    <Info className="h-5 w-5" />
                    How to Use
                  </h3>
                  <p className="text-slate-700 leading-relaxed">
                    Click on any card to view detailed information. Use the status buttons within cards to filter
                    appointments by status. The revenue chart shows trends over time, and you can switch between
                    different time periods (Today, Week, Month, Year). Clicking the Appointment Trend or Revenue
                    chart on the Dashboard opens <strong>Insights</strong> with the matching records.
                  </p>
                </div>
              </div>

              {/* Revenue & Loss Accuracy */}
              <div className="bg-green-50 rounded-lg p-4 border border-green-200">
                <h3 className="text-lg font-semibold text-green-900 mb-3 flex items-center gap-2">
                  <TrendingUp className="h-5 w-5" />
                  Revenue & Loss Cards — How Numbers Are Calculated
                </h3>
                <p className="text-green-800 text-sm mb-3 leading-relaxed">
                  All four stat cards (Today, Upcoming, This Month, Total Revenue) show a small <strong>sparkline chart</strong> in place of an icon.
                  Hovering over the chart enlarges it so you can see the trend at a glance.
                </p>
                <p className="text-green-800 text-sm mb-3 leading-relaxed">
                  The <strong>Total Revenue</strong> card uses real transaction records (not just the appointment's
                  stored amount) to compute the exact net amount the salon retains.
                </p>
                <div className="space-y-2 mb-3">
                  <div className="flex items-start gap-3 p-3 bg-white rounded border border-green-200">
                    <CheckCircle2 className="h-4 w-4 text-green-600 mt-0.5 flex-shrink-0" />
                    <div className="text-green-800 text-sm">
                      <strong>Total Revenue</strong> — net money the salon keeps across all transactions.
                      Includes: completed bookings, reschedule fees, and the <em>retained portion</em> of partially-refunded cancellations.
                      <br /><em className="text-xs">Example: Appointment charged $110 → $55 refunded by policy → salon keeps $55 → revenue counts $55, not $110 or $0.</em>
                    </div>
                  </div>
                  <div className="flex items-start gap-3 p-3 bg-white rounded border border-green-200">
                    <AlertCircle className="h-4 w-4 text-[var(--admin-blue)] mt-0.5 flex-shrink-0" />
                    <div className="text-green-800 text-sm">
                      <strong>Refunds (Card)</strong> <span className="text-[var(--admin-blue)] text-xs font-semibold">rose badge</span> — the actual money the salon paid back to card customers.
                      Only real refund transactions are counted here.
                    </div>
                  </div>
                  <div className="flex items-start gap-3 p-3 bg-white rounded border border-green-200">
                    <AlertCircle className="h-4 w-4 text-[var(--admin-blue)] mt-0.5 flex-shrink-0" />
                    <div className="text-green-800 text-sm">
                      <strong>Lost Sales (Cash)</strong> <span className="text-[var(--admin-blue)] text-xs font-semibold">orange badge</span> — opportunity loss from cash appointments that were cancelled or no-showed.
                      No actual money was collected or refunded; this is simply revenue that was never earned.
                    </div>
                  </div>
                </div>

                {/* Revenue Details Panel */}
                <div className="mt-4 border-t border-green-200 pt-4">
                  <p className="text-xs font-semibold uppercase tracking-wide text-green-700 mb-2">Revenue Details Panel (click any revenue card row)</p>
                  <div className="space-y-2">
                    <div className="flex items-start gap-3 p-3 bg-white rounded border border-green-200">
                      <Info className="h-4 w-4 text-[var(--admin-blue)] mt-0.5 flex-shrink-0" />
                      <div className="text-green-800 text-sm">
                        <strong>Filter tabs: All / Revenue / Loss</strong> — switch between viewing all transactions,
                        only revenue-generating ones, or only loss events.
                      </div>
                    </div>
                    <div className="flex items-start gap-3 p-3 bg-white rounded border border-green-200">
                      <Info className="h-4 w-4 text-[var(--admin-blue)] mt-0.5 flex-shrink-0" />
                      <div className="text-green-800 text-sm">
                        <strong>"All" filter</strong> shows <strong>4 summary cards:</strong> All Time Revenue, All Time Total Loss, All Time Refunds (Card), All Time Lost Sales (Cash).
                      </div>
                    </div>
                    <div className="flex items-start gap-3 p-3 bg-white rounded border border-green-200">
                      <Info className="h-4 w-4 text-[var(--admin-blue)] mt-0.5 flex-shrink-0" />
                      <div className="text-green-800 text-sm">
                        <strong>"Loss" filter</strong> shows <strong>3 summary cards:</strong> All Time Loss (Total), All Time Refunds (Card), All Time Lost Sales (Cash).
                      </div>
                    </div>
                    <div className="flex items-start gap-3 p-3 bg-white rounded border border-green-200">
                      <Info className="h-4 w-4 text-green-600 mt-0.5 flex-shrink-0" />
                      <div className="text-green-800 text-sm">
                        Each <strong>per-day row</strong> shows colour-coded category tags
                        (e.g. <span className="bg-green-100 text-green-800 text-xs px-1.5 py-0.5 rounded font-medium">Card Paid ×2</span>&nbsp;
                        <span className="bg-[var(--admin-blue-soft)] text-slate-700 text-xs px-1.5 py-0.5 rounded font-medium">Cash Collected ×1</span>&nbsp;
                        <span className="bg-red-100 text-red-800 text-xs px-1.5 py-0.5 rounded font-medium">Card Refunded ×1</span>&nbsp;
                        <span className="bg-[var(--admin-blue-soft)] text-slate-700 text-xs px-1.5 py-0.5 rounded font-medium">Cash Cancelled ×1</span>)
                        alongside the day's revenue, refund, and cash-loss totals.
                      </div>
                    </div>
                  </div>
                </div>
              </div>
            </CardContent>
          </Card>
        </section>

        {/* ── Insights ────────────────────────────────────────── */}
        <section
          id="insights"
          ref={(el) => { sectionRefs.current['insights'] = el; }}
        >
          <Card className="border-[var(--admin-border)] border-l-4 border-l-[var(--admin-blue)] shadow-sm overflow-hidden">
            <CardHeader className="px-4 sm:px-5 pt-4 sm:pt-5 pb-3 border-b border-[var(--admin-border)] bg-gradient-to-r from-[var(--admin-blue-soft)]/50 to-white">
              <div className="flex items-center gap-3">
                <div className="flex h-9 w-9 items-center justify-center rounded-full bg-[var(--admin-blue-soft)] text-[var(--admin-blue)] flex-shrink-0">
                  <Sparkles className="h-4 w-4" />
                </div>
                <div>
                  <CardTitle className="text-base sm:text-lg font-bold tracking-tight text-slate-900">Insights</CardTitle>
                  <CardDescription className="text-xs text-slate-500 mt-0.5">
                    Operational intelligence for appointments, customers, staff, revenue, and risk
                  </CardDescription>
                </div>
              </div>
            </CardHeader>
            <CardContent className="space-y-5 sm:space-y-6 px-4 sm:px-5 py-4 sm:py-5">

              <div className="bg-[var(--admin-blue-soft)]/55 rounded-xl p-4 border border-[var(--admin-blue)]/20">
                <h3 className="text-lg font-semibold text-[var(--admin-blue-strong)] mb-3 flex items-center gap-2">
                  <Info className="h-5 w-5" />
                  What Insights Is For
                </h3>
                <p className="text-slate-700 text-sm leading-relaxed mb-3">
                  Open <strong>Insights</strong> from the sidebar (sparkles icon), directly under Dashboard.
                  This is the live intelligence page — it is not the same as Reports.
                  Insights shows risk, utilization, customer health, alerts, and recommended next actions.
                  Reports (when enabled) is for historical totals and breakdowns.
                </p>
                <div className="space-y-2">
                  {[
                    ['Live data', 'Figures update from current salon records. Use Refresh after you change appointments, payments, or reviews.'],
                    ['Branch scope', 'HQ can switch All Salons or one branch from the filter bar. Branch admins see their salon only.'],
                    ['From Dashboard', 'Click the Appointment Trend or Revenue chart on the Dashboard to jump into Insights with appointment records already open.'],
                  ].map(([title, desc]) => (
                    <div key={title} className="flex items-start gap-2 text-slate-700">
                      <span className="text-[var(--admin-blue)] mt-1">•</span>
                      <span><strong className="text-[var(--admin-blue-strong)]">{title}:</strong> {desc}</span>
                    </div>
                  ))}
                </div>
              </div>

              <div className="bg-[var(--admin-blue-soft)]/55 rounded-xl p-4 border border-[var(--admin-blue)]/20">
                <h3 className="text-lg font-semibold text-[var(--admin-blue-strong)] mb-3 flex items-center gap-2">
                  <CheckCircle2 className="h-5 w-5" />
                  Executive Dashboard
                </h3>
                <p className="text-slate-700 text-sm mb-3 leading-relaxed">
                  The first screen is the Executive Dashboard. KPI cards, charts, and Priority Alerts are clickable.
                  Each one opens a detail view with the matching records.
                </p>
                <div className="space-y-2">
                  <div className="p-3 bg-white rounded-xl border border-[var(--admin-border)] text-sm text-slate-700">
                    <strong className="text-[var(--admin-blue-strong)]">KPI cards</strong> show a value, a trend vs the previous period, and a risk badge
                    (Healthy, Watch, At Risk, Critical, or Opportunity). Click <em>Open data →</em> to drill in.
                  </div>
                  <div className="p-3 bg-white rounded-xl border border-[var(--admin-border)] text-sm text-slate-700">
                    <strong className="text-[var(--admin-blue-strong)]">Charts</strong> include Appointments &amp; Revenue Trend, Customer Risk,
                    Professional Utilization, Customer Inactivity, and Promotion Opportunities. Hover for numbers; click to open the related view.
                  </div>
                  <div className="p-3 bg-white rounded-xl border border-[var(--admin-border)] text-sm text-slate-700">
                    <strong className="text-[var(--admin-blue-strong)]">Priority Alerts</strong> lists the most urgent items. Click a row to open
                    Record Intelligence (overview, history, and message). Use <em>View all alerts →</em> for the full Alerts &amp; Risks list.
                  </div>
                </div>
              </div>

              <div className="bg-[var(--admin-blue-soft)]/55 rounded-xl p-4 border border-[var(--admin-blue)]/20">
                <h3 className="text-lg font-semibold text-[var(--admin-blue-strong)] mb-3 flex items-center gap-2">
                  <TrendingUp className="h-5 w-5" />
                  Filters, Refresh, and Export
                </h3>
                <div className="grid md:grid-cols-2 gap-3">
                  {[
                    ['Period', 'This Month, Quarter, Year, or All. KPIs and tables follow this window.'],
                    ['Risk', 'All, Healthy, Watch, At Risk, or Critical — narrows cards and lists to that health band.'],
                    ['Professional / Service', 'Limit the snapshot to one staff member or one service.'],
                    ['Search', 'Find a customer, professional, or service by name in the current view.'],
                    ['Refresh', 'Reload live data after you make changes elsewhere in the dashboard.'],
                    ['Export Data', 'Downloads a JSON snapshot of KPIs, counts, summary, and top alerts for the current filters.'],
                  ].map(([title, desc]) => (
                    <div key={title} className="p-3 bg-white rounded-xl border border-[var(--admin-border)] text-sm text-slate-700">
                      <strong className="text-[var(--admin-blue-strong)]">{title}:</strong> {desc}
                    </div>
                  ))}
                </div>
                <p className="text-slate-700 text-xs mt-3">
                  Use <strong>Back to Executive Dashboard</strong> whenever you are inside a detail view.
                </p>
              </div>

              <div className="bg-[var(--admin-blue-soft)]/55 rounded-xl p-4 border border-[var(--admin-blue)]/20">
                <h3 className="text-lg font-semibold text-[var(--admin-blue-strong)] mb-3 flex items-center gap-2">
                  <BarChart3 className="h-5 w-5" />
                  Intelligence Views
                </h3>
                <p className="text-slate-700 text-sm mb-3 leading-relaxed">
                  Click a KPI or chart, or open a view from the modules on the Executive Dashboard. Each view is a live table you can search and filter.
                </p>
                <div className="grid md:grid-cols-2 gap-3">
                  {[
                    ['Appointment Intelligence', 'Every booking linked to customer, professional, service, payment, and risk.'],
                    ['Customer Intelligence', 'Visit frequency, lifetime value, churn risk, and relationship health.'],
                    ['Professional Intelligence', 'Utilization, occupancy, revenue, and rating signals by staff member.'],
                    ['Services Intelligence', 'Demand, pricing, favorites, and professional coverage for the catalogue.'],
                    ['Revenue & Payments', 'Collected, outstanding, refunded, and unpaid money across appointments.'],
                    ['Reviews & Experience', 'Verified ratings, hidden reviews, and repeat-customer experience.'],
                    ['Promotion Center', 'Promotion simulator — test audience, margin, and send planning before you run an offer.'],
                    ['Alerts & Risks', 'Customers, staff, payments, and reviews that need action now.'],
                    ['Customer Life Events', 'Birthdays, return windows, and first-visit milestones.'],
                    ['Auto Load Balancing', 'Same-salon recommendations from overloaded staff to underutilized staff.'],
                    ['Communication Center', 'Send in-app messages from live risk, alert, and life-event signals.'],
                    ['Formulas & Definitions', 'How utilization, risk, cancellation rate, and related metrics are calculated.'],
                  ].map(([title, desc]) => (
                    <div key={title} className="p-3 bg-white rounded-xl border border-[var(--admin-border)]">
                      <strong className="text-[var(--admin-blue-strong)]">{title}</strong>
                      <p className="text-slate-700 text-sm mt-1">{desc}</p>
                    </div>
                  ))}
                </div>
              </div>

              <div className="bg-[var(--admin-blue-soft)]/55 rounded-xl p-4 border border-[var(--admin-blue)]/25">
                <h3 className="text-lg font-semibold text-[var(--admin-blue-strong)] mb-3 flex items-center gap-2">
                  <Users className="h-5 w-5" />
                  Record Intelligence &amp; Messaging
                </h3>
                <p className="text-slate-700 text-sm mb-3 leading-relaxed">
                  Clicking an alert, customer, appointment, or similar row opens a side panel for that record.
                </p>
                <div className="space-y-2">
                  {[
                    'Overview — health, risk reason, and the recommended next step for that person or booking.',
                    'History and trend tabs — past visits and related activity for the selected customer or professional.',
                    'Message — send an in-app update to the customer (subject and body are pre-filled from the insight). Use this from Alerts, Customer Intelligence, Life Events, or the Communication Center.',
                    'Promotion Center — simulate an offer locally for this Insights session; it does not automatically publish a live offer until you save it through Offers.',
                  ].map((text, i) => (
                    <div key={i} className="flex items-start gap-2 text-slate-700">
                      <CheckCircle2 className="h-4 w-4 text-[var(--admin-blue)] mt-0.5 flex-shrink-0" />
                      <span className="text-sm">{text}</span>
                    </div>
                  ))}
                </div>
              </div>

              <div className="p-3 bg-amber-50 rounded-lg border border-amber-200">
                <p className="text-amber-800 text-sm leading-relaxed">
                  <strong>Risk badges:</strong> Healthy (on track), Watch (needs attention soon), At Risk, Critical (act now),
                  and Opportunity (life event or promotion window). These badges appear on KPI cards and inside every intelligence table.
                </p>
              </div>
            </CardContent>
          </Card>
        </section>

        {/* ── Appointments ────────────────────────────────────── */}
        <section
          id="appointments"
          ref={(el) => { sectionRefs.current['appointments'] = el; }}
        >
          <Card className="border-[var(--admin-border)] border-l-4 border-l-[var(--admin-blue)] shadow-sm overflow-hidden">
            <CardHeader className="px-4 sm:px-5 pt-4 sm:pt-5 pb-3 border-b border-[var(--admin-border)] bg-gradient-to-r from-[var(--admin-blue-soft)]/50 to-white">
              <div className="flex items-center gap-3">
                <div className="flex h-9 w-9 items-center justify-center rounded-full bg-[var(--admin-blue-soft)] text-[var(--admin-blue)] flex-shrink-0">
                  <Calendar className="h-4 w-4" />
                </div>
                <div>
                  <CardTitle className="text-base sm:text-lg font-bold tracking-tight text-slate-900">Appointments Management</CardTitle>
                  <CardDescription className="text-xs text-slate-500 mt-0.5">
                    Create, view, and manage all appointments — including Together / By-service timing and Adjust
                  </CardDescription>
                </div>
              </div>
            </CardHeader>
            <CardContent className="space-y-5 sm:space-y-6 px-4 sm:px-5 py-4 sm:py-5">

              {/* Creating */}
              <div className="bg-[var(--admin-blue-soft)]/55 rounded-xl p-4 border border-[var(--admin-blue)]/20">
                <h3 className="text-lg font-semibold text-[var(--admin-blue-strong)] mb-3 flex items-center gap-2">
                  <CheckCircle2 className="h-5 w-5" />
                  Creating Appointments
                </h3>
                <div className="grid md:grid-cols-2 gap-3">
                  {[
                    'Click the "Create Appointment" button on the appointments page',
                    'Select customer type (Registered or Walk-in) and enter contact details',
                    'Choose one or more services and assign a professional to each',
                    'Pick an available date on the calendar (green days have shared availability for the selected staff)',
                  ].map((step, i) => (
                    <div key={i} className="flex items-start gap-2 text-slate-700">
                      <Badge variant="outline" className="bg-white border-[var(--admin-blue)]/25 text-slate-700">{i + 1}</Badge>
                      <span>{step}</span>
                    </div>
                  ))}
                  <div className="flex items-start gap-2 text-slate-700 md:col-span-2">
                    <Badge variant="outline" className="bg-white border-[var(--admin-blue)]/25 text-slate-700">5</Badge>
                    <span>
                      Choose how to schedule time (see <strong>Together vs By service</strong> below), then pick slot(s)
                    </span>
                  </div>
                  <div className="flex items-start gap-2 text-slate-700 md:col-span-2">
                    <Badge variant="outline" className="bg-white border-[var(--admin-blue)]/25 text-slate-700">6</Badge>
                    <span>Select payment method (Cash or Card) and create the booking</span>
                  </div>
                </div>
                <div className="mt-3 p-3 bg-amber-50 rounded-lg border border-amber-200">
                  <p className="text-amber-800 text-sm leading-relaxed">
                    <strong>Offers / packages:</strong> Bookings created from an offer stay on the continuous
                    <strong> Together</strong> schedule. The By service option is for multi-service walk-in / admin
                    bookings only.
                  </p>
                </div>
              </div>

              {/* Together vs By service */}
              <div className="bg-[var(--admin-blue-soft)]/55 rounded-xl p-4 border border-[var(--admin-blue)]/25">
                <h3 className="text-lg font-semibold text-[var(--admin-blue-strong)] mb-3 flex items-center gap-2">
                  <Clock className="h-5 w-5" />
                  Together vs By service (time scheduling)
                </h3>
                <p className="text-slate-700 text-sm mb-3 leading-relaxed">
                  When a booking has <strong>more than one service</strong>, the create dialog shows a toggle:
                  <strong> Together</strong> or <strong> By service</strong>. This controls whether services share one
                  continuous visit or keep their own start times (gaps allowed).
                </p>
                <div className="space-y-3">
                  <div className="p-3 bg-white rounded-xl border border-[var(--admin-border)] text-sm text-slate-700">
                    <strong className="text-[var(--admin-blue-strong)]">Together:</strong> One shared start time for the whole visit.
                    Services run back-to-back for the combined duration. Slot lists show times that work for
                    <em> all</em> assigned staff for that full length.
                    <br />
                    <em className="text-xs">Example: 9:00 AM – 1:00 PM for two 120-minute services in a row.</em>
                  </div>
                  <div className="p-3 bg-white rounded-xl border border-[var(--admin-border)] text-sm text-slate-700">
                    <strong className="text-[var(--admin-blue-strong)]">By service:</strong> Each service gets its own time.
                    Select a service chip, then pick a Morning / Afternoon / Evening slot for that service&apos;s
                    duration only. Overlapping windows on the same booking are hidden. Click a selected slot again
                    to clear it.
                    <br />
                    <em className="text-xs">
                      Example: Anti-Aging Facial 9:00 AM – 11:00 AM, Brightening Facial 1:00 PM – 3:00 PM (gap in between).
                    </em>
                  </div>
                  <div className="p-3 bg-white rounded-xl border border-[var(--admin-border)] text-sm text-slate-700">
                    <strong className="text-[var(--admin-blue-strong)]">Where it shows later:</strong> Lists show
                    <strong> Multiple time slots</strong> when times are split. The appointment detail side panel lists
                    each booked chunk under <strong>Time</strong> (no extra helper text). Professionals still show
                    each service with its own clock range.
                  </div>
                </div>
              </div>

              {/* Navigating list */}
              <div className="bg-[var(--admin-blue-soft)]/55 rounded-xl p-4 border border-[var(--admin-blue)]/20">
                <h3 className="text-lg font-semibold text-[var(--admin-blue-strong)] mb-3 flex items-center gap-2">
                  <Calendar className="h-5 w-5" />
                  Navigating the Appointments page
                </h3>
                <div className="space-y-2.5">
                  {[
                    [
                      'Tabs (left to right)',
                      'All → Today → Upcoming → Calendar. All is the default list when you open the page.',
                    ],
                    [
                      'Toolbar',
                      'Title and “Showing…” sit on the same row as Rows, Search, and Filters (same pattern on Payments and the Dashboard appointment list).',
                    ],
                    [
                      'Search',
                      'Filter by customer name, appointment ID (e.g. APT-26-09-1041), or date — month names (Sep), day numbers (11), years (2026), or formats like 11/09/2026.',
                    ],
                    [
                      'Time column',
                      'Continuous bookings show a single range (e.g. 9:00 AM – 1:00 PM). By-service / gapped bookings show Multiple time slots — open the detail sheet to see each chunk.',
                    ],
                  ].map(([title, desc], i) => (
                    <div key={i} className="flex items-start gap-2 text-slate-700">
                      <span className="text-[var(--admin-blue)] mt-1">•</span>
                      <span>
                        <strong className="text-[var(--admin-blue-strong)]">{title}:</strong> {desc}
                      </span>
                    </div>
                  ))}
                </div>
              </div>

              {/* Managing */}
              <div className="bg-[var(--admin-blue-soft)]/55 rounded-xl p-4 border border-[var(--admin-blue)]/20">
                <h3 className="text-lg font-semibold text-[var(--admin-blue-strong)] mb-3 flex items-center gap-2">
                  <Info className="h-5 w-5" />
                  Managing Appointments
                </h3>
                <div className="space-y-2.5">
                  {[
                    ['Status Updates', 'Change appointment status from the dropdown on any row or in the detail sheet. You can update appointments on any date — today, upcoming, or past — as long as the status is not already locked.'],
                    ['Payment Method', 'Shown as its own column with a compact icon: a card icon for Card and a banknote icon for Cash.'],
                    ['Payment Status', 'Its own column: Paid, Pending, Refunded, or Collected. This is managed by the system and is separate from appointment status.'],
                    ['Appointment Status', 'Its own column: Confirmed, Rescheduled, Cancelled, Completed, or Missed. This is the only column that shows booking outcome.'],
                    ['Cash Payments', 'Automatically marked as Collected when appointment status changes to Completed'],
                    ['Refunds', 'Card payments automatically trigger a refund dialog when cancelled or marked as no-show'],
                    ['View Details', 'Click any appointment row to open the detail side panel: customer, Time as booked chunks (for By service) or a single range (Together), duration, services with professionals and their time windows, payment history, and actions.'],
                    ['Adjust appointment', 'From the detail panel, open Adjust appointment to change date, time, and/or staff, then Save & Notify so the customer gets an in-app message.'],
                    ['Appointment ID', 'Each row has a dedicated Appointment ID (e.g. APT-26-08-0801). Linked reschedules also show Rescheduled to / Rescheduled from IDs under it.'],
                  ].map(([title, desc], i) => (
                    <div key={i} className="flex items-start gap-2 text-slate-700">
                      <span className="text-[var(--admin-blue)] mt-1">•</span>
                      <span><strong className="text-[var(--admin-blue-strong)]">{title}:</strong> {desc}</span>
                    </div>
                  ))}
                </div>
              </div>

              {/* Adjust appointment */}
              <div className="bg-[var(--admin-blue-soft)]/55 rounded-xl p-4 border border-[var(--admin-blue)]/25">
                <h3 className="text-lg font-semibold text-[var(--admin-blue-strong)] mb-3 flex items-center gap-2">
                  <RefreshCw className="h-5 w-5" />
                  Adjust appointment (admin reschedule / reassign)
                </h3>
                <p className="text-slate-700 text-sm mb-3 leading-relaxed">
                  Use <strong>Adjust appointment</strong> when the salon needs to move a booking or change staff.
                  The dialog matches create booking: <strong>Together</strong> and <strong>By service</strong> for
                  multi-service appointments. A short message to the customer is required before Save &amp; Notify.
                </p>
                <div className="space-y-3">
                  <div className="p-3 bg-white rounded-xl border border-[var(--admin-border)] text-sm text-slate-700">
                    <strong className="text-[var(--admin-blue-strong)]">Together:</strong> One shared <strong>Start time</strong> for the
                    full visit. Services stay back-to-back. Pick staff for each service; available starts respect
                    every specialist&apos;s hours and conflicts.
                  </div>
                  <div className="p-3 bg-white rounded-xl border border-[var(--admin-border)] text-sm text-slate-700">
                    <strong className="text-[var(--admin-blue-strong)]">By service:</strong> Each service row has its own
                    <strong> time</strong> dropdown and <strong>staff</strong> dropdown. Gaps are allowed; overlapping
                    times on the same booking are blocked. Gapped bookings open in By service automatically.
                  </div>
                  <div className="p-3 bg-white rounded-xl border border-[var(--admin-border)] text-sm text-slate-700">
                    <strong className="text-[var(--admin-blue-strong)]">After save:</strong> Parent appointment date/time and
                    <code className="bg-[var(--admin-blue-soft)]/55 px-1 rounded text-xs">appointment_segments</code> update to match the
                    mode you chose. The customer receives a notification with the new time(s) and your message, and
                    can cancel for a full refund on card payments if the change does not work for them.
                  </div>
                  <div className="p-3 bg-amber-50 rounded border border-amber-200 text-sm text-amber-800">
                    <strong>Same-day lead:</strong> Starts must be at least 30 minutes from now, on a
                    {` `}15-minute grid, within staff working hours. Switch date or staff if no valid times appear.
                  </div>
                </div>
              </div>

              {/* Status Locking — new feature */}
              <div className="bg-red-50 rounded-lg p-4 border border-red-200">
                <h3 className="text-lg font-semibold text-red-900 mb-3 flex items-center gap-2">
                  <Lock className="h-5 w-5" />
                  Status Locking (Final States)
                </h3>
                <p className="text-red-800 text-sm mb-3 leading-relaxed">
                  Once an appointment reaches a <strong>final state</strong>, its status is permanently locked and
                  cannot be changed by the admin. This prevents accidental data corruption.
                </p>
                <div className="grid md:grid-cols-3 gap-3 mb-3">
                  <div className="flex items-center gap-2 p-2 bg-white rounded border border-red-200">
                    <Badge className="bg-red-100 text-red-800 border-red-200">Cancelled</Badge>
                    <span className="text-red-800 text-sm">Locked — cannot revert</span>
                  </div>
                  <div className="flex items-center gap-2 p-2 bg-white rounded border border-red-200">
                    <Badge className="bg-[var(--admin-canvas)] text-slate-800 border-[var(--admin-border)]">Missed</Badge>
                    <span className="text-red-800 text-sm">Locked — cannot revert</span>
                  </div>
                  <div className="flex items-center gap-2 p-2 bg-white rounded border border-red-200">
                    <Badge className="bg-green-100 text-green-800 border-green-200">Completed</Badge>
                    <span className="text-red-800 text-sm">Locked — cannot revert</span>
                  </div>
                </div>
                <div className="p-3 bg-amber-50 rounded-lg border border-amber-200">
                  <p className="text-amber-800 text-sm leading-relaxed">
                    <strong>How it works:</strong> When an appointment is in a final state, the status dropdown
                    options become <strong>unclickable (greyed out)</strong>. The dropdown itself is still visible
                    so you can see what the status was, but selecting another option has no effect.
                    This protection applies in the appointments table, the detail sheet, and the dashboard quick view.
                  </p>
                </div>
                <div className="mt-3 p-3 bg-white rounded-lg border border-[var(--admin-blue)]/25">
                  <p className="text-slate-700 text-sm leading-relaxed">
                    <strong>Any date:</strong> Admins can change status on <strong>today, upcoming, and past</strong> appointments.
                    You no longer have to wait until the appointment date. The only appointments you cannot change are
                    those already in a final state (Completed, Cancelled, Missed) or the original booking after a reschedule.
                  </p>
                </div>
              </div>

              {/* Amount Column Badge Reference */}
              <div className="bg-[var(--admin-blue-soft)]/55 rounded-xl p-4 border border-[var(--admin-blue)]/20">
                <h3 className="text-lg font-semibold text-[var(--admin-blue-strong)] mb-3 flex items-center gap-2">
                  <DollarSign className="h-5 w-5" />
                  Amount Column — Badge Reference
                </h3>
                <p className="text-slate-700 text-sm mb-3 leading-relaxed">
                  The <strong>Amount</strong> column in both the Appointments table and the Dashboard Details panel
                  uses smart badges to clearly communicate what happened with a payment:
                </p>
                <div className="space-y-3">
                  {/* Normal */}
                  <div className="flex items-start gap-3 p-3 bg-white rounded-xl border border-[var(--admin-border)]">
                    <span className="inline-flex items-center gap-1 mt-0.5 flex-shrink-0">
                      <Badge className="bg-[var(--admin-blue-soft)] text-slate-700 border-[var(--admin-blue)]/25 text-[11px] font-mono">$110.00</Badge>
                    </span>
                    <div className="text-slate-700 text-sm">
                      <strong>Single amount</strong> — normal completed or confirmed appointment. Shows the full booking amount.
                    </div>
                  </div>
                  {/* Fee + Refund */}
                  <div className="flex items-start gap-3 p-3 bg-white rounded-xl border border-[var(--admin-border)]">
                    <span className="inline-flex flex-col gap-1 mt-0.5 flex-shrink-0">
                      <Badge className="bg-[var(--admin-canvas)] text-slate-700 border-[var(--admin-border)] text-[11px]">Fee $55.00</Badge>
                      <Badge className="bg-[var(--admin-blue-soft)] text-slate-700 border-[var(--admin-blue)]/25 text-[11px]">Refund $55.00</Badge>
                    </span>
                    <div className="text-slate-700 text-sm">
                      <strong>Fee + Refund badges</strong> — cancelled card appointment where a partial refund was issued via policy.
                      <strong> Fee</strong> = amount the salon keeps; <strong>Refund</strong> = amount returned to the customer.
                      <br /><em className="text-xs">Example: $110 charged, 50% policy → Fee $55, Refund $55.</em>
                    </div>
                  </div>
                  {/* Reschedule target */}
                  <div className="flex items-start gap-3 p-3 bg-white rounded-xl border border-[var(--admin-border)]">
                    <span className="inline-flex flex-col gap-1 mt-0.5 flex-shrink-0">
                      <Badge className="bg-[var(--admin-blue-soft)] text-slate-700 border-[var(--admin-blue)]/25 text-[11px] font-mono">$110.00</Badge>
                      <Badge className="bg-[var(--admin-blue-soft)]/55 text-slate-700 border-[var(--admin-blue)]/25 text-[11px]">+$33.00 Reschedule Fee</Badge>
                    </span>
                    <div className="text-slate-700 text-sm">
                      <strong>Amount + Reschedule Fee badge</strong> — the <em>new</em> (target) appointment after a reschedule.
                      Shows the original booking charge plus the extra reschedule fee charged to the customer.
                      The total revenue from this appointment is $110 + $33 = $143.
                    </div>
                  </div>
                </div>
              </div>

              {/* Linked reschedule rows */}
              <div className="bg-[var(--admin-blue-soft)]/55 rounded-xl p-4 border border-[var(--admin-blue)]/25">
                <h3 className="text-lg font-semibold text-[var(--admin-blue-strong)] mb-3 flex items-center gap-2">
                  <RefreshCw className="h-5 w-5" />
                  Linked Reschedule Rows
                </h3>
                <p className="text-slate-700 text-sm mb-3 leading-relaxed">
                  When a customer reschedules, the original booking and the new booking stay in the table and are
                  linked by appointment ID. This works across <strong>All</strong>, <strong>Today</strong>, and{' '}
                  <strong>Upcoming</strong> (and you can still open either booking from Calendar).
                </p>
                <div className="space-y-3">
                  <div className="p-3 bg-white rounded-xl border border-[var(--admin-border)] text-sm text-slate-700">
                    <strong className="text-[var(--admin-blue-strong)]">When both rows are on the same list (usually All):</strong> they sit one
                    above the other with a thin vertical connector in the Appointment ID column.
                    The original shows <span className="font-mono text-xs">Rescheduled to APT-…</span> and the new one shows
                    <span className="font-mono text-xs"> Rescheduled from APT-…</span>.
                  </div>
                  <div className="p-3 bg-white rounded-xl border border-[var(--admin-border)] text-sm text-slate-700">
                    <strong className="text-[var(--admin-blue-strong)]">When they are on different dates (Today vs Upcoming):</strong> the
                    connector cannot span tabs, but the same labels still appear. The APT IDs are clickable links.
                  </div>
                  <div className="p-3 bg-white rounded-xl border border-[var(--admin-border)] text-sm text-slate-700">
                    <strong className="text-[var(--admin-blue-strong)]">Click a linked ID:</strong> the dashboard switches to the tab where
                    that appointment lives (All, Today, or Upcoming), highlights the row, and opens its detail sheet.
                    Example: on Today, click <em>Rescheduled from APT-26-08-0798</em> to jump to that original booking in Upcoming.
                  </div>
                </div>
              </div>

              {/* Appointment Statuses */}
              <div className="bg-[var(--admin-blue-soft)]/55 rounded-xl p-4 border border-[var(--admin-blue)]/20">
                <h3 className="text-lg font-semibold text-[var(--admin-blue-strong)] mb-3 flex items-center gap-2">
                  <AlertCircle className="h-5 w-5" />
                  Appointment Statuses
                </h3>

                <div className="grid md:grid-cols-2 gap-3">
                  {[
                    ['bg-[var(--admin-blue-soft)] text-slate-700 border-[var(--admin-blue)]/25', 'Confirmed', 'Appointment is confirmed and scheduled'],
                    ['bg-green-100 text-green-800 border-green-200', 'Completed', 'Service has been completed — status is locked'],
                    ['bg-red-100 text-red-800 border-red-200', 'Cancelled', 'Appointment was cancelled — status is locked'],
                    ['bg-[var(--admin-canvas)] text-slate-800 border-[var(--admin-border)]', 'Missed', 'Customer did not show up (No-show) — status is locked'],
                  ].map(([cls, label, desc]) => (
                    <div key={label} className="flex items-center gap-2 p-2 bg-white rounded border border-[var(--admin-blue)]/25">
                      <Badge className={cls}>{label}</Badge>
                      <span className="text-slate-700 text-sm">{desc}</span>
                    </div>
                  ))}
                </div>

                <div className="mt-4 space-y-3">
                  <p className="text-xs font-semibold uppercase tracking-wide text-[var(--admin-blue)]">
                    Rescheduled Appointment Badges
                  </p>

                  <div className="flex items-start gap-3 p-3 bg-white rounded border-2 border-[var(--admin-blue)]/25">
                    <Badge className="bg-[var(--admin-blue-soft)] text-slate-700 border border-[var(--admin-blue)]/30 mt-0.5 shrink-0">Rescheduled</Badge>
                    <div>
                      <p className="text-sm font-semibold text-slate-800">
                        Purple — Original appointment (before rescheduling)
                      </p>
                      <p className="text-sm text-slate-600 mt-0.5 leading-relaxed">
                        This is the <strong>original appointment</strong> that the customer rescheduled away from.
                        In the database it is stored as <code className="bg-[var(--admin-canvas)] px-1 rounded text-xs">cancelled</code>,
                        but the system detects a reschedule marker in the notes and shows <strong>"Rescheduled"</strong>
                        instead of "Cancelled" to avoid confusion.
                        The status is <strong>permanently locked</strong> — the admin cannot change it.
                      </p>
                    </div>
                  </div>

                  <div className="flex items-start gap-3 p-3 bg-white rounded border-2 border-[var(--admin-blue)]/25">
                    <Badge className="bg-[var(--admin-blue-soft)] text-slate-700 border border-[var(--admin-border)] mt-0.5 shrink-0">Rescheduled</Badge>
                    <div>
                      <p className="text-sm font-semibold text-slate-800">
                        Blue — New appointment (after rescheduling)
                      </p>
                      <p className="text-sm text-slate-600 mt-0.5 leading-relaxed">
                        This is the <strong>new appointment</strong> created when the customer rescheduled.
                        In the database it is stored as <code className="bg-[var(--admin-canvas)] px-1 rounded text-xs">confirmed</code>,
                        but the system detects a <em>"rescheduled from"</em> marker in the notes and shows
                        <strong> "Rescheduled"</strong> in blue while it is still awaiting an outcome.
                        The admin can only change its status to <strong>Completed</strong> or <strong>Missed</strong>.
                        Once finalised, the badge switches to the real status (green "Completed" or grey "Missed").
                      </p>
                    </div>
                  </div>
                </div>

                <div className="mt-4 p-3 bg-amber-50 rounded-lg border border-amber-200">
                  <p className="text-xs font-semibold text-amber-800 uppercase tracking-wide mb-1">
                    ℹ️ How this works behind the scenes
                  </p>
                  <p className="text-amber-800 text-sm leading-relaxed">
                    There is <strong>no "Rescheduled" column in the database</strong>. When a customer reschedules,
                    the system cancels the original appointment and creates a new one, stamping both with
                    special markers in their <em>notes</em> field. The admin panel reads those markers at runtime
                    and overrides the displayed badge label — keeping the database clean while showing
                    meaningful, context-aware statuses to the admin.
                  </p>
                </div>
              </div>
            </CardContent>
          </Card>
        </section>

        {/* ── Payments & Refunds ──────────────────────────────── */}
        <section
          id="payments"
          ref={(el) => { sectionRefs.current['payments'] = el; }}
        >
          <Card className="border-[var(--admin-border)] border-l-4 border-l-[var(--admin-blue)] shadow-sm overflow-hidden">
            <CardHeader className="px-4 sm:px-5 pt-4 sm:pt-5 pb-3 border-b border-[var(--admin-border)] bg-gradient-to-r from-[var(--admin-blue-soft)]/50 to-white">
              <div className="flex items-center gap-3">
                <div className="flex h-9 w-9 items-center justify-center rounded-full bg-[var(--admin-blue-soft)] text-[var(--admin-blue)] flex-shrink-0">
                  <DollarSign className="h-6 w-6 text-amber-600" />
                </div>
                <div>
                  <CardTitle className="text-base sm:text-lg font-bold tracking-tight text-slate-900">Payments & Refunds</CardTitle>
                  <CardDescription className="text-xs text-slate-500 mt-0.5">
                    Understanding payment processing, refund policies, and transaction history
                  </CardDescription>
                </div>
              </div>
            </CardHeader>
            <CardContent className="space-y-5 sm:space-y-6 px-4 sm:px-5 py-4 sm:py-5">

              {/* Payment Reference IDs */}
              <div className="bg-amber-50 rounded-lg p-4 border border-amber-100">
                <h3 className="text-lg font-semibold text-amber-900 mb-3 flex items-center gap-2">
                  <Hash className="h-5 w-5" />
                  Payment Reference IDs
                </h3>
                <p className="text-amber-800 text-sm mb-3 leading-relaxed">
                  Every payment transaction is automatically assigned a unique reference ID in the format
                  <code className="bg-amber-100 px-1.5 py-0.5 rounded text-xs font-mono ml-1">PAY-YY-MM-NNN</code>.
                </p>
                <div className="grid md:grid-cols-3 gap-3">
                  <div className="p-3 bg-white rounded border border-amber-200 text-center">
                    <code className="text-amber-900 font-mono font-semibold">PAY</code>
                    <p className="text-amber-800 text-xs mt-1">Fixed prefix</p>
                  </div>
                  <div className="p-3 bg-white rounded border border-amber-200 text-center">
                    <code className="text-amber-900 font-mono font-semibold">26-03</code>
                    <p className="text-amber-800 text-xs mt-1">Year-Month (2-digit each)</p>
                  </div>
                  <div className="p-3 bg-white rounded border border-amber-200 text-center">
                    <code className="text-amber-900 font-mono font-semibold">001</code>
                    <p className="text-amber-800 text-xs mt-1">Sequential number for the month</p>
                  </div>
                </div>
                <p className="text-amber-800 text-xs mt-3">
                  IDs are generated automatically by the database when a new payment record is created — no manual entry required.
                </p>
                <div className="mt-3 p-3 bg-white rounded border border-amber-200 text-sm text-amber-800">
                  <strong className="text-amber-900">Search:</strong> Filter Payments by customer name, appointment ID,
                  payment ID, or date (e.g. Sep, 11, 2026, or 11/09/2026). The toolbar keeps title / “Showing…” on the
                  same row as Rows, Search, and Filters.
                </div>
              </div>

              {/* Table columns */}
              <div className="bg-amber-50 rounded-lg p-4 border border-amber-100">
                <h3 className="text-lg font-semibold text-amber-900 mb-3 flex items-center gap-2">
                  <Info className="h-5 w-5" />
                  Payments Table — Three Status Columns
                </h3>
                <p className="text-amber-800 text-sm mb-4 leading-relaxed">
                  Payment method, payment status, and appointment status are no longer combined into one label.
                  The Payments table (and the Appointments table) shows them as three separate columns.
                </p>
                <div className="space-y-3">
                  <div className="flex items-start gap-3 p-3 bg-white rounded border border-amber-200">
                    <CreditCard className="h-5 w-5 text-amber-600 mt-0.5 flex-shrink-0" />
                    <div className="text-amber-800 text-sm">
                      <strong className="text-amber-900">Payment Method:</strong> Icon plus text — card icon + Card, or banknote icon + Cash.
                      This column never mixes in paid/pending wording.
                    </div>
                  </div>
                  <div className="flex items-start gap-3 p-3 bg-white rounded border border-amber-200">
                    <DollarSign className="h-5 w-5 text-amber-600 mt-0.5 flex-shrink-0" />
                    <div className="text-amber-800 text-sm">
                      <strong className="text-amber-900">Payment Status:</strong> Compact badge only — Paid, Pending, Refunded, Collected, or a dash when no payment applies.
                      This is managed by the system and cannot be edited by hand.
                    </div>
                  </div>
                  <div className="flex items-start gap-3 p-3 bg-white rounded border border-amber-200">
                    <Calendar className="h-5 w-5 text-amber-600 mt-0.5 flex-shrink-0" />
                    <div className="text-amber-800 text-sm">
                      <strong className="text-amber-900">Appointment Status:</strong> Confirmed, Rescheduled, Cancelled, Completed, or Missed.
                      This is the booking outcome, separate from whether money was collected.
                    </div>
                  </div>
                </div>
              </div>

              {/* Payment Status System */}
              <div className="bg-amber-50 rounded-lg p-4 border border-amber-100">
                <h3 className="text-lg font-semibold text-amber-900 mb-3 flex items-center gap-2">
                  <Info className="h-5 w-5" />
                  How Payment Status Is Set Automatically
                </h3>
                <p className="text-amber-800 text-sm mb-4 leading-relaxed">
                  The system sets Payment Status from appointment status and payment method.
                  You cannot change it manually, which keeps reports accurate.
                </p>
                <div className="space-y-3">
                  <div className="flex items-start gap-3 p-3 bg-white rounded border border-amber-200">
                    <Banknote className="h-5 w-5 text-amber-600 mt-0.5 flex-shrink-0" />
                    <div>
                      <strong className="text-amber-900">Cash:</strong>
                      <ul className="text-amber-800 text-sm mt-1 space-y-1 ml-4 list-disc">
                        <li><strong>Confirmed:</strong> Payment Method = Cash, Payment Status = Pending (not yet collected)</li>
                        <li><strong>Completed:</strong> Payment Status automatically becomes Collected</li>
                        <li><strong>Cancelled / Missed:</strong> Payment Status shows a dash (no money was collected). Appointment Status still shows Cancelled or Missed.</li>
                      </ul>
                    </div>
                  </div>
                  <div className="flex items-start gap-3 p-3 bg-white rounded border border-amber-200">
                    <CreditCard className="h-5 w-5 text-amber-600 mt-0.5 flex-shrink-0" />
                    <div>
                      <strong className="text-amber-900">Card:</strong>
                      <ul className="text-amber-800 text-sm mt-1 space-y-1 ml-4 list-disc">
                        <li><strong>Confirmed / Completed:</strong> Payment Method = Card, Payment Status = Paid</li>
                        <li><strong>Full or partial refund:</strong> Payment Status = Refunded. The Amount column still shows Fee vs Refund badges for the split.</li>
                      </ul>
                    </div>
                  </div>
                </div>
                <div className="mt-3 p-3 bg-white rounded border border-amber-200">
                  <p className="text-amber-800 text-xs leading-relaxed">
                    Reports and revenue detail tags may still use longer phrases such as Paid (Card) or Cash Collected.
                    Those are summaries. On the Appointments and Payments tables, method and status are always split into their own columns.
                  </p>
                </div>
              </div>

              {/* Payment History Display */}
              <div className="bg-[var(--admin-blue-soft)]/55 rounded-xl p-4 border border-[var(--admin-blue)]/25">
                <h3 className="text-lg font-semibold text-[var(--admin-blue-strong)] mb-3 flex items-center gap-2">
                  <TrendingUp className="h-5 w-5" />
                  Payment History — Colour Coding (Admin's Perspective)
                </h3>
                <p className="text-slate-700 text-sm mb-3 leading-relaxed">
                  All payment history items are displayed from <strong>the admin's perspective</strong> —
                  green means money coming in, red means money going out, and amber means a retained portion.
                </p>
                <div className="space-y-2">
                  <div className="flex items-start gap-3 p-3 bg-white rounded-xl border border-[var(--admin-border)]">
                    <span className="inline-block w-3 h-3 rounded-full bg-green-500 mt-1 flex-shrink-0" />
                    <div className="text-slate-700 text-sm">
                      <strong className="text-green-700">Green (+) — Booking Charge / Reschedule Fee:</strong> Money the admin received from the customer. Shown with a green badge and <code className="bg-green-50 px-1 rounded">+$X.XX</code>.
                    </div>
                  </div>
                  <div className="flex items-start gap-3 p-3 bg-white rounded-xl border border-[var(--admin-border)]">
                    <span className="inline-block w-3 h-3 rounded-full bg-red-500 mt-1 flex-shrink-0" />
                    <div className="text-slate-700 text-sm">
                      <strong className="text-red-700">Red (−) — Refund to Customer:</strong> Money the admin sent back to the customer. Shown with a red badge and <code className="bg-red-50 px-1 rounded">-$X.XX</code>.
                    </div>
                  </div>
                  <div className="flex items-start gap-3 p-3 bg-white rounded-xl border border-[var(--admin-border)]">
                    <span className="inline-block w-3 h-3 rounded-full bg-amber-500 mt-1 flex-shrink-0" />
                    <div className="text-slate-700 text-sm">
                      <strong className="text-amber-700">Amber — Cancellation Fee (Retained):</strong> The portion of the original booking that the salon <em>kept</em> according to the cancellation policy.
                      Displayed as <strong>"Cancellation Fee (Retained)"</strong> with the note
                      <em> "Portion kept from booking — not an extra charge"</em>.
                      This is <strong>not</strong> an additional charge; it is simply the part of the already-paid amount that was not refunded.
                    </div>
                  </div>
                </div>
                <div className="mt-3 p-3 bg-amber-50 rounded border border-amber-200">
                  <p className="text-amber-800 text-xs leading-relaxed">
                    <strong>Example:</strong> Customer pays $110 for a booking. Admin cancels with a 50% policy.
                    History shows: <span className="text-green-700 font-semibold">+$110</span> Booking Charge,
                    <span className="text-amber-700 font-semibold ml-1">$55</span> Cancellation Fee (Retained),
                    <span className="text-red-700 font-semibold ml-1">−$55</span> Refund to Customer.
                    Admin Keeps = $55.
                  </p>
                </div>
              </div>

              {/* Cancellation & Refund Policies */}
              <div className="bg-gradient-to-br from-amber-50 to-orange-50 rounded-lg p-5 border-2 border-amber-200">
                <h3 className="text-lg font-semibold text-amber-900 mb-4 flex items-center gap-2">
                  <AlertCircle className="h-5 w-5 text-amber-600" />
                  Cancellation & Refund Policies (Card Payments)
                </h3>
                <div className="space-y-3 text-sm text-amber-900">
                  <p>
                    Cancellation and refund rules for <strong>card payments</strong> are configurable from
                    <strong> Settings → Policies</strong>. Admins can:
                  </p>
                  <ul className="list-disc list-inside space-y-1 text-amber-800">
                    <li>Enable a <strong>late cancellation charge</strong> and set the fee window (hours before appointment) and the deduction percentage.</li>
                    <li>Define an <strong>allowed cancellation window</strong> — inside this window, cancellation is blocked entirely.</li>
                  </ul>
                </div>
                <div className="mt-4 p-3 bg-[var(--admin-blue-soft)]/55 rounded-lg border border-[var(--admin-blue)]/25">
                  <p className="text-slate-700 text-sm leading-relaxed">
                    <strong className="text-[var(--admin-blue-strong)]">Important:</strong> These policies apply only to
                    <strong> card payment</strong> appointments. Cash appointments do not require a refund if
                    cancelled or missed — they are simply marked as "No Payment Required".
                  </p>
                </div>
              </div>

              {/* Payments Table — Amount Column Badges */}
              <div className="bg-[var(--admin-blue-soft)]/55 rounded-xl p-4 border border-[var(--admin-blue)]/25">
                <h3 className="text-lg font-semibold text-[var(--admin-blue-strong)] mb-3 flex items-center gap-2">
                  <DollarSign className="h-5 w-5" />
                  Payments Table — Amount Column Badges
                </h3>
                <p className="text-slate-700 text-sm mb-3 leading-relaxed">
                  The <strong>Amount</strong> column in the Payments page uses badges to show exactly what happened with each transaction:
                </p>
                <div className="space-y-3">
                  <div className="flex items-start gap-3 p-3 bg-white rounded-xl border border-[var(--admin-border)]">
                    <span className="inline-flex items-center gap-1 mt-0.5 flex-shrink-0">
                      <Badge className="bg-[var(--admin-canvas)] text-slate-600 border-[var(--admin-border)] text-[11px] font-mono">$110.00</Badge>
                    </span>
                    <div className="text-slate-700 text-sm">
                      <strong>Single amount</strong> — normal paid or pending appointment.
                    </div>
                  </div>
                  <div className="flex items-start gap-3 p-3 bg-white rounded-xl border border-[var(--admin-border)]">
                    <span className="inline-flex flex-col gap-1 mt-0.5 flex-shrink-0">
                      <Badge className="bg-[var(--admin-canvas)] text-slate-600 border-[var(--admin-border)] text-[11px]">Fee $55.00</Badge>
                      <Badge className="bg-[var(--admin-blue-soft)] text-slate-700 border-[var(--admin-blue)]/25 text-[11px]">Refund $55.00</Badge>
                    </span>
                    <div className="text-slate-700 text-sm">
                      <strong>Fee + Refund</strong> — cancelled card appointment with partial refund.
                      Fee = what the salon retained; Refund = what was returned to the customer.
                    </div>
                  </div>
                  <div className="flex items-start gap-3 p-3 bg-white rounded-xl border border-[var(--admin-border)]">
                    <span className="inline-flex flex-col gap-1 mt-0.5 flex-shrink-0">
                      <Badge className="bg-[var(--admin-blue-soft)]/55 text-slate-700 border-[var(--admin-blue)]/25 text-[11px]">Booking $110.00</Badge>
                      <Badge className="bg-[var(--admin-blue-soft)]/55 text-slate-700 border-[var(--admin-blue)]/25 text-[11px]">Reschedule $33.00</Badge>
                    </span>
                    <div className="text-slate-700 text-sm">
                      <strong>Booking + Reschedule</strong> — the <em>new</em> (target) appointment after a reschedule.
                      Shows both the original booking charge and the reschedule fee separately for full transparency.
                    </div>
                  </div>
                  <div className="flex items-start gap-3 p-3 bg-white rounded-xl border border-[var(--admin-border)]">
                    <span className="inline-flex flex-col gap-1 mt-0.5 flex-shrink-0">
                      <Badge className="bg-[var(--admin-canvas)] text-slate-500 border-[var(--admin-border)] text-[11px] line-through">Moved</Badge>
                      <Badge className="bg-[var(--admin-blue-soft)]/55 text-slate-700 border-[var(--admin-blue)]/20 text-[11px] font-mono">→ PAY-26-03-128</Badge>
                    </span>
                    <div className="text-slate-700 text-sm">
                      <strong>Moved + Arrow</strong> — the <em>original</em> (source) appointment whose payment moved to a new booking.
                      The purple badge in Amount still shows the new Payment ID. This row contributes <strong>$0</strong> to all totals.
                    </div>
                  </div>
                </div>
              </div>

              {/* Linked moved payments */}
              <div className="bg-[var(--admin-blue-soft)]/55 rounded-xl p-4 border border-[var(--admin-blue)]/25">
                <h3 className="text-lg font-semibold text-[var(--admin-blue-strong)] mb-3 flex items-center gap-2">
                  <RefreshCw className="h-5 w-5" />
                  Linked Reschedule Payments
                </h3>
                <p className="text-slate-700 text-sm mb-3 leading-relaxed">
                  When a payment is moved because the customer rescheduled, the original and new payment rows stay in the table
                  and are linked by Payment ID — the same idea as appointment IDs on the Appointments page.
                </p>
                <div className="space-y-3">
                  <div className="p-3 bg-white rounded-xl border border-[var(--admin-border)] text-sm text-slate-700">
                    When both rows are visible, they sit one above the other with a thin vertical connector in the Payment ID column.
                    The original shows <span className="font-mono text-xs">Rescheduled to PAY-…</span> and the new one shows
                    <span className="font-mono text-xs"> Rescheduled from PAY-…</span>.
                  </div>
                  <div className="p-3 bg-white rounded-xl border border-[var(--admin-border)] text-sm text-slate-700">
                    The <strong>Amount</strong> column is unchanged: the new booking still shows Booking + Reschedule fee badges,
                    and the original still shows Moved. Relationship IDs also appear under Payment ID so you can follow the pair
                    without relying on Amount alone.
                  </div>
                </div>
              </div>

              {/* Payments Page — Summary Cards */}
              <div className="bg-green-50 rounded-lg p-4 border border-green-200">
                <h3 className="text-lg font-semibold text-green-900 mb-3 flex items-center gap-2">
                  <TrendingUp className="h-5 w-5" />
                  Payments Page — Summary Cards
                </h3>
                <div className="space-y-2">
                  {[
                    ['Total Revenue', 'green', 'Sum of all net amounts the salon retains — completed bookings + reschedule fees + portions kept from partial-refund cancellations. Rescheduled source rows and fully-refunded rows are excluded.'],
                    ['Unpaid Amount', 'amber', 'Total of all cash appointments whose Payment Status is still Pending (confirmed but not yet completed).'],
                    ['Refunded Amount', 'rose', 'Total money returned to card customers through actual refund transactions. Rescheduled source rows are excluded.'],
                  ].map(([label, color, desc]) => (
                    <div key={label as string} className="flex items-start gap-3 p-3 bg-white rounded border border-green-200">
                      <span className={`inline-block w-2.5 h-2.5 rounded-full mt-1 flex-shrink-0 ${
                        color === 'green' ? 'bg-green-500' : color === 'amber' ? 'bg-amber-500' : 'bg-[var(--admin-blue-soft)]/550'
                      }`} />
                      <div className="text-green-800 text-sm">
                        <strong>{label as string}:</strong> {desc as string}
                      </div>
                    </div>
                  ))}
                </div>
              </div>

              {/* Automatic Payment Status */}
              <div className="bg-[var(--admin-blue-soft)]/55 rounded-xl p-4 border border-[var(--admin-blue)]/25">
                <h3 className="text-lg font-semibold text-[var(--admin-blue-strong)] mb-3 flex items-center gap-2">
                  <CheckCircle2 className="h-5 w-5" />
                  Automatic Payment Status Management
                </h3>
                <div className="space-y-2.5">
                  {[
                    'Cash appointments are automatically marked as Collected when you change the status to Completed',
                    'If you change a completed cash appointment back to another status, Payment Status reverts to Pending',
                    'Payment Status cannot be manually changed — it is automatically managed by the system',
                    'All revenue calculations in reports use the derived payment status for accuracy',
                  ].map((text, i) => (
                    <div key={i} className="flex items-start gap-2 text-slate-700">
                      <CheckCircle2 className="h-4 w-4 text-[var(--admin-blue)] mt-0.5 flex-shrink-0" />
                      <span className="text-sm">{text}</span>
                    </div>
                  ))}
                </div>
              </div>
            </CardContent>
          </Card>

          {/* Tax Policy card */}
          <Card className="border-[var(--admin-border)] border-l-4 border-l-[var(--admin-blue)] shadow-sm overflow-hidden mt-4">
            <div className="bg-yellow-50 rounded-lg p-4 border border-yellow-200">
              <h3 className="text-lg font-semibold text-yellow-900 mb-3 flex items-center gap-2">
                <AlertCircle className="h-5 w-5" />
                Tax Policy
              </h3>
              <p className="text-yellow-800 text-sm leading-relaxed">
                Tax is configurable from <strong>Settings → Policies → Tax Policy</strong>. You can enable or
                disable tax and set the percentage that will be applied to new bookings.
                (Tax settings are stored per appointment at booking time and do not retroactively change past reports.)
              </p>
            </div>
          </Card>
        </section>

        {/* ── Professionals ───────────────────────────────────── */}
        <section
          id="professionals"
          ref={(el) => { sectionRefs.current['professionals'] = el; }}
        >
          <Card className="border-[var(--admin-border)] border-l-4 border-l-[var(--admin-blue)] shadow-sm overflow-hidden">
            <CardHeader className="px-4 sm:px-5 pt-4 sm:pt-5 pb-3 border-b border-[var(--admin-border)] bg-gradient-to-r from-[var(--admin-blue-soft)]/50 to-white">
              <div className="flex items-center gap-3">
                <div className="flex h-9 w-9 items-center justify-center rounded-full bg-[var(--admin-blue-soft)] text-[var(--admin-blue)] flex-shrink-0">
                  <UserCheck className="h-4 w-4" />
                </div>
                <div>
                  <CardTitle className="text-base sm:text-lg font-bold tracking-tight text-slate-900">Professionals</CardTitle>
                  <CardDescription className="text-xs text-slate-500 mt-0.5">
                    Add and manage your salon staff and their service specializations
                  </CardDescription>
                </div>
              </div>
            </CardHeader>
            <CardContent className="space-y-5 sm:space-y-6 px-4 sm:px-5 py-4 sm:py-5">

              {/* Profile layout */}
              <div className="bg-[var(--admin-blue-soft)]/55 rounded-xl p-4 border border-[var(--admin-blue)]/20">
                <h3 className="text-lg font-semibold text-[var(--admin-blue-strong)] mb-3 flex items-center gap-2">
                  <ImageIcon className="h-5 w-5" />
                  Adding / Editing a Professional — Profile Layout
                </h3>
                <p className="text-slate-700 text-sm mb-3 leading-relaxed">
                  The "Add New Professional" dialog uses the following layout:
                </p>
                <div className="font-mono text-xs bg-white rounded border border-[var(--admin-blue)]/25 p-3 text-slate-700 leading-relaxed">
                  (Profile Photo)&nbsp;&nbsp;[ Full Name ]&nbsp;&nbsp;[ Role ]<br />
                  [&nbsp;&nbsp;&nbsp;&nbsp;&nbsp;&nbsp;&nbsp;&nbsp;&nbsp;&nbsp;&nbsp;&nbsp;&nbsp;&nbsp;&nbsp;&nbsp;&nbsp;&nbsp;Bio&nbsp;&nbsp;&nbsp;&nbsp;&nbsp;&nbsp;&nbsp;&nbsp;&nbsp;&nbsp;&nbsp;&nbsp;&nbsp;&nbsp;&nbsp;&nbsp;&nbsp;&nbsp;]<br />
                  Specialization&nbsp;&nbsp;&nbsp;&nbsp;&nbsp;&nbsp;&nbsp;&nbsp;&nbsp;&nbsp;&nbsp;&nbsp;&nbsp;&nbsp;&nbsp;&nbsp;&nbsp;[ ↑ A→Z ]
                </div>
                <div className="mt-3 flex items-start gap-2 text-slate-700 text-sm">
                  <span className="text-[var(--admin-blue)] mt-1">•</span>
                  <span><strong>Profile Photo:</strong> Click the circular image to open the file picker and upload a profile photo directly.</span>
                </div>
              </div>

              {/* Specialization carousel */}
              <div className="bg-[var(--admin-blue-soft)]/55 rounded-xl p-4 border border-[var(--admin-blue)]/20">
                <h3 className="text-lg font-semibold text-[var(--admin-blue-strong)] mb-3 flex items-center gap-2">
                  <CheckCircle2 className="h-5 w-5" />
                  Specialization — Category Carousel with Per-Service Control
                </h3>
                <p className="text-slate-700 text-sm mb-3 leading-relaxed">
                  Instead of simply assigning a whole category, you can now select or deselect individual services
                  within each category for a professional.
                </p>
                <div className="font-mono text-xs bg-white rounded border border-[var(--admin-blue)]/25 p-3 text-slate-700 leading-relaxed mb-3">
                  &lt; ( Cat 1 ) ( Cat 2 ) ( Cat 3 ) &gt;&nbsp;&nbsp;← scroll<br />
                  [ Service A ✓ ] [ Service B ✓ ] [ Service C ]<br />
                  &nbsp;&nbsp;&nbsp;(services of the currently active category)
                </div>
                <div className="space-y-2">
                  {[
                    ['Selecting a category pill', 'Activates that category — the service grid below immediately refreshes to show only that category\'s services'],
                    ['Clicking a service chip (green)', 'Deselects that individual service — it will no longer be assigned to this professional'],
                    ['Clicking a service chip (grey)', 'Selects that individual service — it will be added to this professional\'s skill set'],
                    ['A→Z / Z→A toggle', 'Sorts the category pills alphabetically, consistent with other sort buttons in the system'],
                    ['Scroll arrows', 'If there are many categories, use the left/right arrows to scroll through the carousel'],
                  ].map(([action, desc]) => (
                    <div key={action as string} className="flex items-start gap-2 text-slate-700 text-sm">
                      <span className="text-[var(--admin-blue)] mt-1">•</span>
                      <span><strong className="text-[var(--admin-blue-strong)]">{action}:</strong> {desc}</span>
                    </div>
                  ))}
                </div>
                <div className="mt-3 p-3 bg-amber-50 rounded border border-amber-200">
                  <p className="text-amber-800 text-xs">
                    <strong>Important:</strong> Selecting a category assigns all its services by default.
                    You can then deselect individual services you do <em>not</em> want this professional to handle.
                    Deselected services are stored as "excluded" and are hidden from the professional's booking options.
                  </p>
                </div>
              </div>
            </CardContent>
          </Card>
        </section>

        {/* ── Customer Management ─────────────────────────────── */}
        <section
          id="customers"
          ref={(el) => { sectionRefs.current['customers'] = el; }}
        >
          <Card className="border-[var(--admin-border)] border-l-4 border-l-[var(--admin-blue)] shadow-sm overflow-hidden">
            <CardHeader className="px-4 sm:px-5 pt-4 sm:pt-5 pb-3 border-b border-[var(--admin-border)] bg-gradient-to-r from-[var(--admin-blue-soft)]/50 to-white">
              <div className="flex items-center gap-3">
                <div className="flex h-9 w-9 items-center justify-center rounded-full bg-[var(--admin-blue-soft)] text-[var(--admin-blue)] flex-shrink-0">
                  <Users className="h-4 w-4" />
                </div>
                <div>
                  <CardTitle className="text-base sm:text-lg font-bold tracking-tight text-slate-900">Customer Management</CardTitle>
                  <CardDescription className="text-xs text-slate-500 mt-0.5">
                    View, manage, and control customer account status
                  </CardDescription>
                </div>
              </div>
            </CardHeader>
            <CardContent className="space-y-5 sm:space-y-6 px-4 sm:px-5 py-4 sm:py-5">

              {/* Customer Types */}
              <div className="bg-[var(--admin-blue-soft)]/55 rounded-xl p-4 border border-[var(--admin-blue)]/20">
                <h3 className="text-lg font-semibold text-[var(--admin-blue-strong)] mb-3 flex items-center gap-2">
                  <Info className="h-5 w-5" />
                  Customer Types
                </h3>
                <div className="grid md:grid-cols-3 gap-3">
                  <div className="p-3 bg-white rounded-xl border border-[var(--admin-border)]">
                    <Badge className="bg-[var(--admin-blue-soft)] text-slate-700 border-[var(--admin-blue)]/25 mb-2">Registered</Badge>
                    <p className="text-slate-700 text-sm">Customers with user accounts who booked online.</p>
                  </div>
                  <div className="p-3 bg-white rounded-xl border border-[var(--admin-border)]">
                    <Badge className="bg-green-100 text-green-800 border-green-200 mb-2">Walk-In</Badge>
                    <p className="text-slate-700 text-sm">Customers added manually at the counter without an account.</p>
                  </div>
                  <div className="p-3 bg-white rounded-xl border border-[var(--admin-border)]">
                    <Badge className="bg-[var(--admin-canvas)] text-slate-800 border-[var(--admin-border)] mb-2">Un-Registered</Badge>
                    <p className="text-slate-700 text-sm">Appointments created without any customer information.</p>
                  </div>
                </div>
              </div>

              {/* Account Status Badges */}
              <div className="bg-[var(--admin-blue-soft)]/55 rounded-xl p-4 border border-[var(--admin-blue)]/20">
                <h3 className="text-lg font-semibold text-[var(--admin-blue-strong)] mb-3 flex items-center gap-2">
                  <CheckCircle2 className="h-5 w-5" />
                  Account Status
                </h3>
                <p className="text-slate-700 text-sm mb-3 leading-relaxed">
                  Every customer row shows an account status badge. Use the filter dropdown to view customers by status.
                </p>
                <div className="grid md:grid-cols-2 gap-3">
                  <div className="p-3 bg-white rounded-xl border border-[var(--admin-border)] flex items-start gap-3">
                    <Badge className="bg-slate-800 text-white border-slate-700 mt-0.5 shrink-0">active</Badge>
                    <p className="text-slate-700 text-sm">The customer account is active. They can book appointments and log in normally.</p>
                  </div>
                  <div className="p-3 bg-white rounded-xl border border-[var(--admin-border)] flex items-start gap-3">
                    <Badge variant="destructive" className="mt-0.5 shrink-0">deactivated</Badge>
                    <p className="text-slate-700 text-sm">The account has been deactivated by an admin. The customer cannot book or log in.</p>
                  </div>
                </div>
              </div>

              {/* Activate / Deactivate Flow */}
              <div className="bg-[var(--admin-blue-soft)]/55 rounded-xl p-4 border border-[var(--admin-blue)]/20">
                <h3 className="text-lg font-semibold text-[var(--admin-blue-strong)] mb-3 flex items-center gap-2">
                  <ShieldAlert className="h-5 w-5" />
                  Activating &amp; Deactivating Customers
                </h3>
                <p className="text-slate-700 text-sm mb-4 leading-relaxed">
                  Click the power icon (<span className="font-mono bg-white border border-[var(--admin-blue)]/25 px-1 rounded text-xs">⏻</span>) on any customer row to toggle their account status.
                  The system always asks for confirmation before applying any change.
                </p>

                {/* Flow diagram */}
                <div className="space-y-3">
                  {/* Activating */}
                  <div className="rounded-lg border border-green-200 bg-green-50 p-3">
                    <p className="text-sm font-semibold text-green-800 mb-1 flex items-center gap-1.5">
                      <UserCheck className="h-4 w-4" /> Activating a deactivated customer
                    </p>
                    <p className="text-xs text-green-700 leading-relaxed">
                      A confirmation dialog appears: <em>"Are you sure you want to activate [Name]?"</em><br />
                      Click <strong>Yes, Activate</strong> → account status is restored to <strong>active</strong>.
                      No appointments are affected.
                    </p>
                  </div>

                  {/* Deactivating — no appointments */}
                  <div className="rounded-lg border border-[var(--admin-blue)]/25 bg-[var(--admin-blue-soft)]/55 p-3">
                    <p className="text-sm font-semibold text-slate-700 mb-1 flex items-center gap-1.5">
                      <AlertCircle className="h-4 w-4" /> Deactivating — no upcoming appointments
                    </p>
                    <p className="text-xs text-slate-700 leading-relaxed">
                      A simple confirmation dialog appears: <em>"This customer has no upcoming appointments. Their account will be deactivated."</em><br />
                      Click <strong>Yes, Deactivate</strong> → account status is set to <strong>deactivated</strong> immediately.
                    </p>
                  </div>

                  {/* Deactivating — with active appointments */}
                  <div className="rounded-lg border border-red-200 bg-red-50 p-3">
                    <p className="text-sm font-semibold text-red-800 mb-2 flex items-center gap-1.5">
                      <AlertCircle className="h-4 w-4" /> Deactivating — customer has active appointments
                    </p>
                    <p className="text-xs text-red-700 leading-relaxed mb-3">
                      If the customer holds any future <strong>confirmed</strong>, <strong>pending</strong>, or <strong>no-show</strong> appointments,
                      the system automatically opens the <strong>Customer Deactivation Dialog</strong> instead of a simple confirm.
                    </p>
                    <div className="space-y-2 pl-2 border-l-2 border-red-200">
                      {[
                        ['Active Cancellation Policy banner', 'Shows the configured fee % and time window from your Cancellation Policy settings.'],
                        ['Override all policies toggle', 'Switch ON to issue full refunds on every appointment, ignoring any cancellation fees.'],
                        ['Per-appointment cards', 'Each upcoming appointment is listed with date, time, service, professional, payment method, and a three-column amount breakdown: Original / Fee Retained / Refund.'],
                        ['Per-appointment override', 'Each appointment has its own override toggle — useful when some appointments should follow policy and others should get a full refund.'],
                        ['Refund processing', 'Card-paid appointments are automatically refunded via Stripe. Cash appointments show "Cash — N/A" as no refund is issued.'],
                        ['Admin Note field', 'Optionally enter a reason for deactivation. This note is stored on every cancelled appointment.'],
                        ['Confirm button', 'Cancels all listed appointments (with refunds where applicable), sends a notification to the customer, then sets the account to deactivated.'],
                      ].map(([label, desc]) => (
                        <div key={label as string} className="flex items-start gap-2 text-xs text-red-800">
                          <span className="text-red-400 mt-0.5">•</span>
                          <span><strong className="text-red-900">{label}:</strong> {desc}</span>
                        </div>
                      ))}
                    </div>
                  </div>
                </div>
              </div>

              {/* Refund logic summary */}
              <div className="bg-[var(--admin-blue-soft)]/55 rounded-xl p-4 border border-[var(--admin-blue)]/20">
                <h3 className="text-lg font-semibold text-[var(--admin-blue-strong)] mb-3 flex items-center gap-2">
                  <CreditCard className="h-5 w-5" />
                  Refund Logic During Deactivation
                </h3>
                <p className="text-slate-700 text-sm mb-3 leading-relaxed">
                  The system applies your active cancellation policy to each appointment individually:
                </p>
                <div className="grid md:grid-cols-2 gap-3">
                  {[
                    ['Free cancellation window', 'Appointment is far enough in the future — full refund, no fee retained.'],
                    ['Within fee window', 'Configured fee % is retained by the salon; remainder is refunded to the customer.'],
                    ['Late / last-minute', 'Appointment is past the cutoff — the configured late-cancellation fee % is retained.'],
                    ['Policy override ON', 'Fee is waived entirely — the customer receives a full refund regardless of timing.'],
                    ['Cash appointment', 'No Stripe refund is processed. Cash is handled manually at the counter.'],
                    ['Unpaid appointment', 'No refund is issued. Appointment is simply cancelled.'],
                  ].map(([scenario, result]) => (
                    <div key={scenario as string} className="p-3 bg-white rounded-xl border border-[var(--admin-border)]">
                      <p className="text-xs font-semibold text-[var(--admin-blue-strong)] mb-0.5">{scenario}</p>
                      <p className="text-xs text-slate-700">{result}</p>
                    </div>
                  ))}
                </div>
              </div>

              {/* Viewing customer data */}
              <div className="bg-[var(--admin-blue-soft)]/55 rounded-xl p-4 border border-[var(--admin-blue)]/20">
                <h3 className="text-lg font-semibold text-[var(--admin-blue-strong)] mb-2 flex items-center gap-2">
                  <CheckCircle2 className="h-5 w-5" />
                  Viewing Customer Data
                </h3>
                <p className="text-slate-700 leading-relaxed text-sm">
                  The customer list shows contact details, appointment count, and account status for every customer.
                  Use the search bar to filter by name, email, or phone. Use the status filter to show only
                  <strong> active</strong> or <strong>deactivated</strong> accounts.
                  Customer profile data is read-only; editing is done via the customer's own account settings.
                </p>
              </div>

            </CardContent>
          </Card>
        </section>

        {/* ── Services & Categories ───────────────────────────── */}
        <section
          id="services"
          ref={(el) => { sectionRefs.current['services'] = el; }}
        >
          <Card className="border-[var(--admin-border)] border-l-4 border-l-[var(--admin-blue)] shadow-sm overflow-hidden">
            <CardHeader className="px-4 sm:px-5 pt-4 sm:pt-5 pb-3 border-b border-[var(--admin-border)] bg-gradient-to-r from-[var(--admin-blue-soft)]/50 to-white">
              <div className="flex items-center gap-3">
                <div className="flex h-9 w-9 items-center justify-center rounded-full bg-[var(--admin-blue-soft)] text-[var(--admin-blue)] flex-shrink-0">
                  <Scissors className="h-4 w-4" />
                </div>
                <div>
                  <CardTitle className="text-base sm:text-lg font-bold tracking-tight text-slate-900">Services & Categories</CardTitle>
                  <CardDescription className="text-xs text-slate-500 mt-0.5">
                    Manage your salon services and service categories
                  </CardDescription>
                </div>
              </div>
            </CardHeader>
            <CardContent className="space-y-5 sm:space-y-6 px-4 sm:px-5 py-4 sm:py-5">
              <div className="bg-[var(--admin-blue-soft)]/55 rounded-xl p-4 border border-[var(--admin-blue)]/20">
                <h3 className="text-lg font-semibold text-[var(--admin-blue-strong)] mb-3 flex items-center gap-2">
                  <Info className="h-5 w-5" />
                  Service Categories
                </h3>
                <p className="text-slate-700 leading-relaxed">
                  Organize your services into categories. Use the category filter buttons to view services
                  by category. Each category has its own icon for easy identification.
                </p>
              </div>

              <div className="bg-[var(--admin-blue-soft)]/55 rounded-xl p-4 border border-[var(--admin-blue)]/20">
                <h3 className="text-lg font-semibold text-[var(--admin-blue-strong)] mb-3 flex items-center gap-2">
                  <CheckCircle2 className="h-5 w-5" />
                  Add / Edit Service Dialog — Redesigned Layout
                </h3>
                <p className="text-slate-700 text-sm mb-3 leading-relaxed">
                  The service dialog now uses a consistent, structured layout:
                </p>
                <div className="font-mono text-xs bg-white rounded border border-[var(--admin-blue)]/25 p-3 text-slate-700 leading-relaxed mb-3">
                  Category&nbsp;&nbsp;&nbsp;&nbsp;&nbsp;&nbsp;&nbsp;&nbsp;&nbsp;&nbsp;&nbsp;&nbsp;[ ↑ A→Z ]&nbsp;[ + Add Category ]<br />
                  &lt; ( Cat 1 ) ( Cat 2 ) ( Cat 3 ) &gt;&nbsp;&nbsp;← selectable carousel<br /><br />
                  Service Name<br />
                  Description
                </div>
                <div className="space-y-2">
                  {[
                    ['Category carousel', 'Scroll through categories and click to select one for this service. Only one category can be active at a time'],
                    ['A→Z sort', 'Sort category pills alphabetically — consistent with the Professionals page style'],
                    ['+ Add Category button', 'Opens the "Add Category" dialog inline. The new category is automatically selected after creation'],
                    ['Service Name', 'Enter the name of the service'],
                    ['Description', 'Add a short description visible to customers during booking'],
                  ].map(([field, desc]) => (
                    <div key={field as string} className="flex items-start gap-2 text-slate-700 text-sm">
                      <span className="text-[var(--admin-blue)] mt-1">•</span>
                      <span><strong className="text-[var(--admin-blue-strong)]">{field}:</strong> {desc}</span>
                    </div>
                  ))}
                </div>
              </div>

              <div className="bg-[var(--admin-blue-soft)]/55 rounded-xl p-4 border border-[var(--admin-blue)]/20">
                <h3 className="text-lg font-semibold text-[var(--admin-blue-strong)] mb-3 flex items-center gap-2">
                  <CheckCircle2 className="h-5 w-5" />
                  Managing Services
                </h3>
                <div className="grid md:grid-cols-2 gap-3">
                  {[
                    'Add new services with pricing and duration',
                    'Assign services to categories',
                    'Set service availability and active status',
                    'Assign professionals to specific services',
                  ].map((item, i) => (
                    <div key={i} className="flex items-start gap-2 p-2 bg-white rounded border border-[var(--admin-blue)]/25">
                      <CheckCircle2 className="h-4 w-4 text-[var(--admin-blue)] mt-0.5 flex-shrink-0" />
                      <span className="text-slate-700 text-sm">{item}</span>
                    </div>
                  ))}
                </div>
              </div>
            </CardContent>
          </Card>
        </section>

        {/* ── Settings ────────────────────────────────────────── */}
        <section
          id="settings"
          ref={(el) => { sectionRefs.current['settings'] = el; }}
        >
          <Card className="border-[var(--admin-border)] border-l-4 border-l-[var(--admin-blue)] shadow-sm overflow-hidden">
            <CardHeader className="px-4 sm:px-5 pt-4 sm:pt-5 pb-3 border-b border-[var(--admin-border)] bg-gradient-to-r from-[var(--admin-blue-soft)]/50 to-white">
              <div className="flex items-center gap-3">
                <div className="flex h-9 w-9 items-center justify-center rounded-full bg-[var(--admin-blue-soft)] text-[var(--admin-blue)] flex-shrink-0">
                  <Settings className="h-4 w-4" />
                </div>
                <div>
                  <CardTitle className="text-base sm:text-lg font-bold tracking-tight text-slate-900">Settings</CardTitle>
                  <CardDescription className="text-xs text-slate-500 mt-0.5">
                    Configure your account, salon profile, and system preferences
                  </CardDescription>
                </div>
              </div>
            </CardHeader>
            <CardContent className="space-y-5 sm:space-y-6 px-4 sm:px-5 py-4 sm:py-5">

              {/* Currency — salon-wide */}
              <div className="bg-[var(--admin-blue-soft)]/55 rounded-xl p-4 border border-[var(--admin-blue)]/20">
                <h3 className="text-lg font-semibold text-[var(--admin-blue-strong)] mb-3 flex items-center gap-2">
                  <Globe className="h-5 w-5" />
                  Salon-Wide Currency Setting
                </h3>
                <p className="text-slate-700 text-sm mb-3 leading-relaxed">
                  Currency is now a <strong>salon-wide setting</strong> managed by the admin from the
                  <strong> Salon Profile</strong> page. Whatever currency the admin sets is automatically reflected
                  on the customer-facing (user) side as well.
                </p>
                <div className="space-y-2">
                  <div className="flex items-start gap-3 p-3 bg-white rounded-xl border border-[var(--admin-border)]">
                    <CheckCircle2 className="h-4 w-4 text-[var(--admin-blue)] mt-0.5 flex-shrink-0" />
                    <div className="text-slate-700 text-sm">
                      Prices are stored as a number. Changing currency only changes the <strong>sign</strong>
                      (for example 5000 stays 5000 PKR or 5000 USD). Amounts are not converted.
                    </div>
                  </div>
                  <div className="flex items-start gap-3 p-3 bg-white rounded-xl border border-[var(--admin-border)]">
                    <Info className="h-4 w-4 text-[var(--admin-blue)] mt-0.5 flex-shrink-0" />
                    <div className="text-slate-700 text-sm">
                      Changing the currency affects <strong>all price displays</strong> across both the admin dashboard and the booking flow — no per-user overrides.
                    </div>
                  </div>
                </div>
              </div>

              {/* Phone validation */}
              <div className="bg-[var(--admin-blue-soft)]/55 rounded-xl p-4 border border-[var(--admin-blue)]/20">
                <h3 className="text-lg font-semibold text-[var(--admin-blue-strong)] mb-3 flex items-center gap-2">
                  <Phone className="h-5 w-5" />
                  Phone Number Validation
                </h3>
                <p className="text-slate-700 text-sm mb-3 leading-relaxed">
                  Phone number fields in <strong>Admin Profile</strong> and <strong>Salon Profile</strong> now enforce
                  a strict format to prevent invalid numbers from being saved.
                </p>
                <div className="space-y-2">
                  <div className="flex items-start gap-3 p-3 bg-white rounded-xl border border-[var(--admin-border)]">
                    <CheckCircle2 className="h-4 w-4 text-green-600 mt-0.5 flex-shrink-0" />
                    <div className="text-slate-700 text-sm">
                      <strong>Valid format:</strong> Must start with <code className="bg-[var(--admin-canvas)] px-1 rounded text-xs">+</code> followed by 7–15 digits (e.g. <code className="bg-[var(--admin-canvas)] px-1 rounded text-xs">+92 321 1234567</code>)
                    </div>
                  </div>
                  <div className="flex items-start gap-3 p-3 bg-white rounded border border-red-100">
                    <AlertCircle className="h-4 w-4 text-red-500 mt-0.5 flex-shrink-0" />
                    <div className="text-slate-700 text-sm">
                      <strong>Invalid input:</strong> The field border turns <span className="text-red-600 font-semibold">red immediately</span> as you exceed the allowed length or enter an invalid format — saving is blocked until corrected.
                    </div>
                  </div>
                </div>
              </div>

              {/* Business hours validation */}
              <div className="bg-[var(--admin-blue-soft)]/55 rounded-xl p-4 border border-[var(--admin-blue)]/20">
                <h3 className="text-lg font-semibold text-[var(--admin-blue-strong)] mb-3 flex items-center gap-2">
                  <Clock className="h-5 w-5" />
                  Business Hours Validation (Salon Profile)
                </h3>
                <p className="text-slate-700 text-sm mb-3 leading-relaxed">
                  When setting business hours in the Salon Profile, the system enforces that the
                  <strong> opening time must be strictly before the closing time</strong> for each day.
                </p>
                <div className="space-y-2">
                  <div className="flex items-start gap-3 p-3 bg-white rounded-xl border border-[var(--admin-border)]">
                    <AlertCircle className="h-4 w-4 text-red-500 mt-0.5 flex-shrink-0" />
                    <span className="text-slate-700 text-sm">
                      Setting <strong>9:00 PM</strong> open and <strong>5:00 AM</strong> close (next day) will be rejected — both times must be on the same day with open &lt; close.
                    </span>
                  </div>
                  <div className="flex items-start gap-3 p-3 bg-white rounded-xl border border-[var(--admin-border)]">
                    <AlertCircle className="h-4 w-4 text-red-500 mt-0.5 flex-shrink-0" />
                    <span className="text-slate-700 text-sm">
                      Setting the same time for open and close (e.g. 9:00 AM–9:00 AM) will be rejected.
                    </span>
                  </div>
                  <div className="flex items-start gap-3 p-3 bg-white rounded-xl border border-[var(--admin-border)]">
                    <CheckCircle2 className="h-4 w-4 text-green-600 mt-0.5 flex-shrink-0" />
                    <span className="text-slate-700 text-sm">
                      Invalid hours show a specific error toast and prevent saving. Per-day auto-save also runs the same validation.
                    </span>
                  </div>
                </div>
              </div>

              {/* Password */}
              <div className="bg-[var(--admin-blue-soft)]/55 rounded-xl p-4 border border-[var(--admin-blue)]/20">
                <h3 className="text-lg font-semibold text-[var(--admin-blue-strong)] mb-3 flex items-center gap-2">
                  <Settings className="h-5 w-5" />
                  Password Management
                </h3>
                <p className="text-slate-700 leading-relaxed">
                  Update your account password securely. You'll need to enter your current password to
                  change it. Passwords must be at least 6 characters long.
                </p>
              </div>
            </CardContent>
          </Card>
        </section>

        {/* ── Reports & Analytics ─────────────────────────────── */}
        <section
          id="reports"
          ref={(el) => { sectionRefs.current['reports'] = el; }}
        >
          <Card className="border-[var(--admin-border)] border-l-4 border-l-[var(--admin-blue)] shadow-sm overflow-hidden">
            <CardHeader className="px-4 sm:px-5 pt-4 sm:pt-5 pb-3 border-b border-[var(--admin-border)] bg-gradient-to-r from-[var(--admin-blue-soft)]/50 to-white">
              <div className="flex items-center gap-3">
                <div className="flex h-9 w-9 items-center justify-center rounded-full bg-[var(--admin-blue-soft)] text-[var(--admin-blue)] flex-shrink-0">
                  <BarChart3 className="h-4 w-4" />
                </div>
                <div>
                  <CardTitle className="text-base sm:text-lg font-bold tracking-tight text-slate-900">Reports & Analytics</CardTitle>
                  <CardDescription className="text-xs text-slate-500 mt-0.5">
                    Access detailed reports and performance metrics
                  </CardDescription>
                </div>
              </div>
            </CardHeader>
            <CardContent className="space-y-5 sm:space-y-6 px-4 sm:px-5 py-4 sm:py-5">
              <div className="bg-[var(--admin-blue-soft)]/55 rounded-xl p-4 border border-[var(--admin-blue)]/20">
                <h3 className="text-lg font-semibold text-[var(--admin-blue-strong)] mb-3 flex items-center gap-2">
                  <Info className="h-5 w-5" />
                  Available Reports
                </h3>
                <div className="grid md:grid-cols-2 gap-3">
                  <div className="p-3 bg-white rounded-xl border border-[var(--admin-border)]">
                    <strong className="text-[var(--admin-blue-strong)]">Revenue Reports</strong>
                    <p className="text-slate-700 text-sm mt-1">Track net revenue using actual transaction records. Revenue is the sum of (charged − refunded) per appointment.</p>
                  </div>
                  <div className="p-3 bg-white rounded-xl border border-[var(--admin-border)]">
                    <strong className="text-[var(--admin-blue-strong)]">Appointment Reports</strong>
                    <p className="text-slate-700 text-sm mt-1">View appointment statistics and trends by date, status, and professional</p>
                  </div>
                  <div className="p-3 bg-white rounded-xl border border-[var(--admin-border)]">
                    <strong className="text-[var(--admin-blue-strong)]">Cancellation Loss</strong>
                    <p className="text-slate-700 text-sm mt-1">Shows only the actual refunded amount — not the full appointment price — as the loss figure</p>
                  </div>
                  <div className="p-3 bg-white rounded-xl border border-[var(--admin-border)]">
                    <strong className="text-[var(--admin-blue-strong)]">Average Ticket Value</strong>
                    <p className="text-slate-700 text-sm mt-1">Total net Revenue ÷ number of revenue-generating transactions</p>
                  </div>
                </div>
              </div>
              <div className="bg-[var(--admin-blue-soft)]/55 rounded-xl p-4 border border-[var(--admin-blue)]/20">
                <h3 className="text-lg font-semibold text-[var(--admin-blue-strong)] mb-3 flex items-center gap-2">
                  <Info className="h-5 w-5" />
                  Revenue Calculation — Exact Rules
                </h3>
                <p className="text-slate-700 text-sm mb-3 leading-relaxed">
                  Revenue figures are driven by actual <strong>payment transaction records</strong> (the
                  <code className="bg-[var(--admin-canvas)] px-1 rounded text-xs">appointment_payments</code> table), not the stored <code className="bg-[var(--admin-canvas)] px-1 rounded text-xs">total_amount</code>.
                  The shared calculation engine (<code className="bg-[var(--admin-canvas)] px-1 rounded text-xs">lib/revenue-metrics.ts</code>) ensures every page —
                  Dashboard, Payments, Revenue Details, and Reports — always shows <strong>identical numbers</strong>.
                </p>
                <div className="space-y-2">
                  <div className="flex items-start gap-2 p-2 bg-white rounded border border-[var(--admin-blue)]/25">
                    <CheckCircle2 className="h-4 w-4 text-green-600 mt-0.5 flex-shrink-0" />
                    <div className="text-slate-700 text-sm">
                      <strong className="text-[var(--admin-blue-strong)]">✓ Included in Revenue:</strong>
                      <ul className="mt-1 ml-3 space-y-0.5 list-disc text-xs">
                        <li>Completed cash appointments → <em>Cash Collected</em> (full amount)</li>
                        <li>Confirmed / Completed card appointments → <em>Paid (Card)</em> (charged − refunded)</li>
                        <li>Partially-refunded cancellations → salon's <em>retained portion</em> (charged − refunded). Example: $110 charged, $55 refunded → <strong>$55 counted as revenue</strong></li>
                        <li>Rescheduled <em>target</em> appointments → booking charge + reschedule fee combined</li>
                      </ul>
                    </div>
                  </div>
                  <div className="flex items-start gap-2 p-2 bg-white rounded border border-[var(--admin-blue)]/25">
                    <AlertCircle className="h-4 w-4 text-red-600 mt-0.5 flex-shrink-0" />
                    <div className="text-slate-700 text-sm">
                      <strong className="text-[var(--admin-blue-strong)]">✗ Excluded from Revenue:</strong>
                      <ul className="mt-1 ml-3 space-y-0.5 list-disc text-xs">
                        <li>Confirmed cash (Cash Pending) — not yet earned</li>
                        <li>Fully-refunded card cancellations — salon keeps $0</li>
                        <li>Cash cancelled / no-show — no money was ever collected</li>
                        <li>Rescheduled <em>source</em> appointments — payment moved to the new booking; counting them would double-count</li>
                      </ul>
                    </div>
                  </div>
                  <div className="flex items-start gap-2 p-2 bg-amber-50 rounded border border-amber-200">
                    <Info className="h-4 w-4 text-amber-600 mt-0.5 flex-shrink-0" />
                    <div className="text-slate-700 text-sm">
                      <strong className="text-amber-700">Cancellation Loss:</strong> The actual refunded amount only. A 50% cancellation policy on a $110 appointment shows <strong>$55 loss</strong>, not $110.
                      The other $55 is correctly counted as revenue (retained portion).
                    </div>
                  </div>
                  <div className="flex items-start gap-2 p-2 bg-[var(--admin-blue-soft)]/55 rounded border border-[var(--admin-blue)]/25">
                    <RefreshCw className="h-4 w-4 text-[var(--admin-blue)] mt-0.5 flex-shrink-0" />
                    <div className="text-slate-700 text-sm">
                      <strong className="text-slate-700">Rescheduled Appointments:</strong> Only the <em>new</em> (target) appointment contributes revenue (booking + fee).
                      The <em>original</em> (source) appointment is zero-valued in all calculations to avoid double-counting.
                    </div>
                  </div>
                </div>
              </div>

              {/* Reports consistency note */}
              <div className="bg-[var(--admin-blue-soft)]/55 rounded-xl p-4 border border-[var(--admin-blue)]/20">
                <h3 className="text-lg font-semibold text-[var(--admin-blue-strong)] mb-3 flex items-center gap-2">
                  <CheckCircle2 className="h-5 w-5" />
                  Reports Breakdown Views — Revenue Distribution
                </h3>
                <p className="text-slate-700 text-sm mb-3 leading-relaxed">
                  When a report is broken down <strong>by Professional</strong> or <strong>by Service</strong>,
                  the system distributes the appointment's total revenue proportionally across all services
                  (weighted by each service's base price).
                  For single-service appointments the proportion is always 100 %, so the full net revenue is attributed to that service and professional.
                </p>
                <div className="space-y-2">
                  <div className="flex items-start gap-2 p-2 bg-white rounded border border-[var(--admin-blue)]/25">
                    <Info className="h-4 w-4 text-[var(--admin-blue)] mt-0.5 flex-shrink-0" />
                    <div className="text-slate-700 text-sm">
                      <strong>By Customer:</strong> Revenue is the full net amount for each appointment — no distribution needed.
                    </div>
                  </div>
                  <div className="flex items-start gap-2 p-2 bg-white rounded border border-[var(--admin-blue)]/25">
                    <Info className="h-4 w-4 text-[var(--admin-blue)] mt-0.5 flex-shrink-0" />
                    <div className="text-slate-700 text-sm">
                      <strong>By Professional / By Service:</strong> Revenue is split across services proportionally
                      (each service price ÷ total service prices for that appointment × appointment net revenue).
                      This ensures the per-professional and per-service totals always sum up to the overall total.
                    </div>
                  </div>
                </div>
              </div>
            </CardContent>
          </Card>
        </section>

        {/* ── Tips & Best Practices ───────────────────────────── */}
        <section
          id="tips"
          ref={(el) => { sectionRefs.current['tips'] = el; }}
        >
          <Card className="border-[var(--admin-border)] border-l-4 border-l-[var(--admin-blue)] shadow-sm overflow-hidden">
            <CardHeader className="px-4 sm:px-5 pt-4 sm:pt-5 pb-3 border-b border-[var(--admin-border)] bg-gradient-to-r from-[var(--admin-blue-soft)]/50 to-white">
              <div className="flex items-center gap-3">
                <div className="flex h-9 w-9 items-center justify-center rounded-full bg-[var(--admin-blue-soft)] text-[var(--admin-blue)] flex-shrink-0">
                  <Lightbulb className="h-4 w-4" />
                </div>
                <div>
                  <CardTitle className="text-base sm:text-lg font-bold tracking-tight text-slate-900">Tips & Best Practices</CardTitle>
                  <CardDescription className="text-xs text-slate-500 mt-0.5">
                    Get the most out of your Salon Admin Dashboard
                  </CardDescription>
                </div>
              </div>
            </CardHeader>
            <CardContent className="space-y-5 sm:space-y-6 px-4 sm:px-5 py-4 sm:py-5">
              <div className="bg-yellow-50 rounded-lg p-4 border border-yellow-100">
                <h3 className="text-lg font-semibold text-yellow-900 mb-3 flex items-center gap-2">
                  <CheckCircle2 className="h-5 w-5" />
                  Best Practices
                </h3>
                <div className="space-y-2.5">
                  {[
                    'Update appointment statuses promptly — you can change status on any date, but once set to Completed, Cancelled, or Missed it is permanently locked',
                    'Review the dashboard daily to stay on top of today\'s appointments and check revenue accuracy',
                    'Use the Calendar tab for visual scheduling; use All / Today / Upcoming for list work (All is the default)',
                    'Search appointments by name, APT ID, or date (e.g. Sep, 11, or 11/09/2026). Payments search also accepts payment IDs and dates.',
                    'For multi-service bookings, choose Together (back-to-back) or By service (separate times with gaps). Use the same toggle when Adjusting an existing booking.',
                    'Open the detail panel to see By-service Time as separate chunks (e.g. 9:00 AM – 11:00 AM and 1:00 PM – 3:00 PM), not one merged range.',
                    'When adjusting time or staff, always leave a clear customer message — they are notified and can decline a change that does not work for them.',
                    'Regularly check reports to identify trends and opportunities',
                    'Keep customer information up to date for better service',
                    'Set your cancellation and refund policies carefully — they directly affect how much the salon retains when appointments are cancelled. A 50% policy on a $110 booking keeps $55 as revenue and refunds $55 to the customer.',
                    'Total Revenue on every page already accounts for partial refunds correctly — if you see a Refunded card appointment, its retained portion is included in revenue, not lost.',
                    'Rescheduled appointments are tracked automatically. The original (source) booking is always excluded from revenue totals — only the new (target) booking counts, including any reschedule fee.',
                    'Follow a reschedule using the labels under Appointment ID (Rescheduled to / Rescheduled from). Click the APT ID to jump to the matching row on the correct tab. Payments use the same pattern with Rescheduled to / Rescheduled from PAY IDs.',
                    'Use Insights daily for risk and follow-up, not just totals: open Priority Alerts, check Watch / At Risk customers, and send an in-app message from Record Intelligence when a return visit or cancellation pattern needs action.',
                    'Read Payment Method, Payment Status, and Appointment Status as three separate columns. Card/Cash is the method; Paid/Pending/Refunded/Collected is the money; Confirmed/Rescheduled/Cancelled/Completed/Missed is the booking outcome.',
                    'When adding a professional, use the category carousel to assign services granularly — deselect any services within a category that the professional doesn\'t perform',
                    'Ensure the salon currency is set correctly from Salon Profile before going live — all price displays on both admin and customer sides will reflect this choice',
                    'Always enter phone numbers in international format starting with + (e.g. +1 415 5551234) — the system will reject invalid formats immediately',
                    'Double-check business hours — opening time must always be earlier than closing time on the same day',
                  ].map((tip, i) => (
                    <div key={i} className="flex items-start gap-2 p-2 bg-white rounded border border-yellow-200">
                      <CheckCircle2 className="h-4 w-4 text-yellow-600 mt-0.5 flex-shrink-0" />
                      <span className="text-yellow-800 text-sm">{tip}</span>
                    </div>
                  ))}
                </div>
              </div>
              <div className="bg-yellow-50 rounded-lg p-4 border border-yellow-100">
                <h3 className="text-lg font-semibold text-yellow-900 mb-2 flex items-center gap-2">
                  <Info className="h-5 w-5" />
                  Quick Tips
                </h3>
                <p className="text-yellow-800 leading-relaxed">
                  Appointments tabs run <strong>All → Today → Upcoming → Calendar</strong>.
                  Search by name, APT ID, or date, then open a row to see time chunks and Adjust Together or By service.
                  Click a Rescheduled to / Rescheduled from ID to jump to its pair on the right tab.
                  In the Payments page, the Amount column shows <strong>Fee</strong> and <strong>Refund</strong> badges
                  stacked vertically for refunded appointments — giving you an at-a-glance split of what was kept and what was returned.
                </p>
              </div>
            </CardContent>
          </Card>
        </section>

        {/*
          ============================================================================ new admin creation ( admin/create/admin )
          HIDDEN NOTE: create new admin Add-New-Admin Link (for future documentation)
          ----------------------------------------------------------------------------
          Do NOT display this section in the UI yet.
          - URL pattern: https://your-domain.com/dashboard/admin/users/new
          - Access control: super admins only.
        */}
      </div>
    </DashboardLayout>
  );
}
