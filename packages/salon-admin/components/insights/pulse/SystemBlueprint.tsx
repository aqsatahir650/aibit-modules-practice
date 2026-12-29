'use client';

import { PULSE, pulseRow, pulseTableHead } from '@/components/insights/pulse/theme';
import { cn } from '@/lib/utils';

function Section({ title, children }: { title: string; children: React.ReactNode }) {
  return (
    <div className={cn(PULSE.card, 'p-5')}>
      <h2 className="text-[15px] font-semibold text-[#0f172a]">{title}</h2>
      <div className="mt-3">{children}</div>
    </div>
  );
}

function GridTable({ headers, rows }: { headers: string[]; rows: string[][] }) {
  return (
    <div className="overflow-x-auto">
      <table className="w-full min-w-[720px] text-left text-[12px]">
        <thead>
          <tr className="border-b border-[var(--admin-border)]">
            {headers.map((header) => (
              <th key={header} className={cn('py-2 pr-4', pulseTableHead)}>
                {header}
              </th>
            ))}
          </tr>
        </thead>
        <tbody>
          {rows.map((row, index) => (
            <tr key={index} className={pulseRow}>
              {row.map((cell, cellIndex) => (
                <td key={cellIndex} className="py-2.5 pr-4 align-top text-[#475569]">
                  {cellIndex === 0 ? <span className="font-medium text-[#0f172a]">{cell}</span> : cell}
                </td>
              ))}
            </tr>
          ))}
        </tbody>
      </table>
    </div>
  );
}

export function PulseSystemBlueprint() {
  return (
    <div className="space-y-4 text-[13px] leading-6 text-[#475569]">
      <p>
        This page is written for operators building the production version. It maps every number this Insights layer
        currently reads, every new table a real checkout / messaging stack will need, and how the formulas behind
        utilization, risk, idle-time and campaign lift are calculated.
      </p>

      <Section title="1. New tables required">
        <GridTable
          headers={['Table', 'Purpose', 'Key fields']}
          rows={[
            ['appointments', 'Single source of truth for schedule + payment + risk', 'id, customer_id, professional_id, service_id, status, payment_status, total_amount, appointment_date, start_time'],
            ['reviews', 'Customer ratings against a professional and appointment', 'id, professional_id, user_id, rating, review_text, is_verified, is_hidden'],
            ['professional_risk_scores', 'Cached staff health used by Professionals', 'professional_id, utilization, occupancy, risk, idle_time_loss'],
            ['customer_promotions', 'Who was offered a campaign and whether they redeemed', 'customer_id, campaign_id, channel, sent_at, replied_at, revenue'],
            ['campaign_targets', 'Audience snapshot for a blast', 'campaign_id, customer_id, segment, predicted_ticket'],
            ['messages', 'Every outbound / inbound note in Message Center', 'id, customer_id, channel, nature, body, replied, staff_noted, revenue'],
            ['promo_schedules', 'Queued WhatsApp / SMS / email / in-app sends', 'id, campaign_id, send_at, channel, status'],
          ]}
        />
      </Section>

      <Section title="2. Message Center — data flow">
        <p>
          <strong>Ledger (live today):</strong> rows come from <code>insight_campaigns</code> (Promotions blasts and
          Record/Customer Message sends). Status, channel, delivery counts, and predicted revenue are real campaign
          fields. <strong>Suggested:</strong> customer-only alerts + life events (not staff occupancy).{' '}
          <strong>Roadmap:</strong> reply rate = replied ÷ sent and recovered revenue = attributed completed visits
          after the message — those stay “—” until a messages/reply table is wired. Unreached at-risk = customers whose
          health is at_risk / critical under current Insights filters.
        </p>
      </Section>

      <Section title="3. Life-events & recurring promotions">
        <p>
          Birthday and anniversary audiences are computed by matching customers.date_of_birth (or anniversary) against
          a sliding day window from today. For a live calendar this production stack needs a scheduled job that
          evaluates promotion_recurrence rows each morning and queues messages for anyone newly in-window.
        </p>
      </Section>

      <Section title="4. Behavior tag formulas">
        <GridTable
          headers={['Tag', 'Rule', 'What this is based on']}
          rows={[
            ['Price-sensitive', 'Discounted spend ≥ 40% of visits', 'appointments.discount, applied'],
            ['Loyalist', '≥ 4 visits to the same named stylist', 'appointments.professional_id'],
            ['Trend seeker', 'Tried 3+ distinct service types in 90 days', 'services.category'],
            ['Convenience-seeker', '≥ 70% bookings same-day / walk-in', 'appointments.created_at vs start'],
            ['Occasion-only', '≥ 2 visits/year, 90+ days between visits', 'appointments.appointment_date'],
            ['Referred others', 'Brought ≥ 1 guest OR referred_code used', 'customers.referred_by'],
            ['Locally connected', 'Neighborhood / zip in-common', 'customers.city / salon.city'],
            ['Weekend preferred', '≥ 70% of visits on Sat/Sun', 'appointments.appointment_date'],
          ]}
        />
      </Section>

      <Section title="5. Fidelity-field formula map">
        <GridTable
          headers={['Table or screen', 'Field', 'Business purpose', 'Formula / source']}
          rows={[
            ['customers', 'riskLevel', 'Healthy / Watch / At-Risk / Critical', 'Days-since-last-visit 30% + frequency decline 20% + spend decline 15% + cancellations 10% + switching 10% + rating 10%'],
            ['customers', 'avgTicket', 'Average collected spend per completed visit', 'serviceLifetimeValue ÷ visits'],
            ['customers', 'lifetimeValue', 'All collected/retained cash (cancelled-but-paid + prepaid included)', 'SUM(getRevenueAmountForAppointment)'],
            ['customers', 'serviceLifetimeValue', 'Collected/retained on completed visits only', 'SUM(revenue) where status=completed'],
            ['customers', 'gender', 'Personal attribute used for segmentation', 'profiles.gender'],
            ['customers', 'category', 'New / Loyal / VIP / At-risk (exclusive)', 'Priority At-risk > VIP > Loyal > New. VIP = top ~10% of paying (LTV>0) customers with ≥3 visits; New = ≤1 completed visit; Loyal = remaining'],
            ['professionals', 'band', 'Underutilized / Balanced / High / Overloaded / At-risk (exclusive)', 'Priority At-risk > Overloaded > Underutilized > High > Balanced'],
            ['professionals', 'service filter', 'Staff who can perform the selected service', 'Specialization category match minus excluded_service_ids; KPIs from that service’s appointments'],
            ['professionals', 'utilization', 'Booked working minutes actually used', 'booked ÷ available minutes in the same capacity window (period ∩ ≤ today) × 100'],
            ['professionals', 'revenuePerHour', 'Earning intensity when booked', 'capacity-window revenue ÷ booked hours (same window)'],
            ['professionals', 'idleTimeLoss', 'Estimated opportunity if idle hours sold at $/hr', '(available − booked hours) × revenue/hr — same capacity window; active pros only'],
            ['services', 'revenuePerHour', 'Earning intensity', 'realized revenue ÷ booked hours (catalogue fallback)'],
            ['services', 'savedNotBooked', 'Cancelled demand', 'cancelled appointments for that service'],
            ['campaigns', 'predictedRevenue', 'Forecast for a blast', 'deliverable audience × response rate × ticket after discount'],
            ['campaigns', 'audience', 'Who receives the message', 'Exclusive category chips (same as Customers); send IDs = linked profile UUIDs only'],
            ['campaigns', 'channels', 'Email / In-app live; WA/SMS draft only', 'Schedule and blast blocked for non-live channels'],
            ['appointments', 'paymentStatus', 'Paid / unpaid / refunded', 'derivePaymentState(status, payment_status, method)'],
            ['appointments', 'leadTime', 'How many days before the appointment starts', 'appointment_date − created_at'],
          ]}
        />
      </Section>

      <Section title="6. Roadmap">
        <p>
          <strong>Phase 1 — Schema.</strong> Add the tables above; persist risk scores; store commission / idle-time
          fields on professionals.
        </p>
        <p className="mt-2">
          <strong>Phase 2 — Post-visit jobs.</strong> Nightly jobs that populate reviews, risk scores, and
          customer_promotions using the formulas on Help & Guide.
        </p>
        <p className="mt-2">
          <strong>Phase 3 — Real messaging.</strong> Connect Message Center to WhatsApp Business API / SMS gateway;
          persist every send.
        </p>
        <p className="mt-2">
          <strong>Phase 4 — Booking + payment integration.</strong> Live checkout so discounts apply automatically and
          campaign ROI becomes proven instead of predicted.
        </p>
      </Section>

      <Section title="7. Traceability to the original schema">
        <p>
          This Insights layer reads your existing appointments, customers, professionals, services, reviews, offers and
          payments. It does not invent a second booking system. New tables above are additive — they store derived
          scores, campaign history and messages so the UI does not recompute everything on every click.
        </p>
      </Section>

      <Section title="8. Revenue & Payments — formulas">
        <GridTable
          headers={['Metric', 'Formula']}
          rows={[
            ['Total revenue', 'SUM(net collected / retained) for appointments in the selected window, excluding reschedule sources — same idea as Payments Total Revenue'],
            ['Completed revenue', 'Same collected math as Total revenue, but only appointments with status=completed'],
            ['Service LTV', 'Per-customer completed revenue (lifetime) — excludes cancelled-but-paid and unfinished prepaid'],
            ['Customers at risk', 'COUNT(customers) where health ∈ {at_risk, critical}'],
            ['Avg. stylist utilization', 'AVG(professional.utilization)'],
            ['Idle-time opportunity', 'SUM((available hours − booked hours) × revenue/hr) — same capacity window; active pros only'],
            ['At-risk customer LTV', 'SUM(lifetimeValue) for customers with health ∈ {at_risk, critical} — win-back pool, not recovery %'],
            ['Cancellation rate', 'cancelled ÷ (appointments − reschedule sources) × 100'],
            ['Refunds (not completed)', 'SUM(refund ledger) on non-completed, non-reschedule-source visits'],
            ['Unpaid outstanding', 'FX-aware SUM(total_amount) for Unpaid payment-status rows (NOT_COLLECTED labels)'],
            ['Unpaid aging', 'Same unpaid rows bucketed 0–7 / 8–14 / 15–30 / 30+ days; values sum to Unpaid outstanding'],
            ['Payment status value', 'Paid = collected/retained net (incl. partial refunds); Unpaid = owed gross; Refunded = full refund amount; else $0 — Paid equals Total revenue / method total'],
          ]}
        />
      </Section>

      <Section title="9. Booking Intelligence — fields & heatmap">
        <GridTable
          headers={['Field', 'Purpose']}
          rows={[
            ['status', 'Confirmed / Completed / Cancelled / Missed / Upcoming — Upcoming = today/future confirmed-class visits; reschedule sources excluded like pulse cards'],
            ['calendar count', 'COUNT appointments whose date falls on that cell'],
            ['dot intensity', 'min(count, 4) blue dots; ring = today'],
            ['heatmap cell', 'COUNT appointments whose weekday + start hour land in that bucket'],
            ['lead time vs same-day', 'appointment.leadDays = appointment_date − created_at (shown on visit Overview when created_at is present)'],
          ]}
        />
        <p className="mt-3 font-semibold text-[#0f172a]">Heatmap & calendar formulas</p>
        <GridTable
          headers={['Metric', 'Formula']}
          rows={[
            ['Heatmap cell count', 'COUNT appointments WHERE weekday = row AND hour(start_time) = column'],
            ['Heatmap cell intensity', 'cell count ÷ max(cell count in the grid)'],
            ['Calendar day dots', 'COUNT appointments on that date, capped at 4 markers'],
            ['Lead-time bucket rate', 'COUNT(lead_time in bucket) ÷ COUNT(all appointments)'],
          ]}
        />
      </Section>

      <Section title="Insight-specific notices">
        <GridTable
          headers={['Insight', 'Trigger / compute']}
          rows={[
            ['Branded cancellation alert', 'If 3+ cancellations among visits with a professional, surface a staffing / client-pattern notice'],
            ['Professional in review', 'If rating &lt; 4.0 OR 3 consecutive 1–2★ ratings, raise Watch/Critical'],
            ['Same-day vs. advance comparison', 'Split bookings into lead_time = 0 vs lead_time ≥ 2 and compare fill %'],
          ]}
        />
      </Section>
    </div>
  );
}
