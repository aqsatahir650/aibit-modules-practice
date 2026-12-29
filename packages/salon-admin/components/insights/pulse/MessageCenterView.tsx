'use client';

import { useCallback, useEffect, useMemo, useState } from 'react';
import { PULSE, PulseKpi, PulsePill, pulseRow, pulseTableHead } from '@/components/insights/pulse/theme';
import {
  RecordIntelligenceDialog,
  targetFromAlert,
  targetFromCustomer,
  type RecordIntelligenceTarget,
} from '@/components/insights/RecordIntelligenceDialog';
import { useCurrency } from '@/lib/currency-context';
import { useSalon } from '@/lib/salon-context';
import { useToast } from '@/hooks/use-toast';
import { api, asList } from '@/lib/api-client';
import type { InsightsComputed, InsightsViewKey } from '@/lib/insights/types';
import { cn } from '@/lib/utils';
import { InsightsTablePagination, matchesQuery, useInsightsPagination } from '@/components/insights/shared';

type LedgerTab = 'ledger' | 'suggested';

type MessageRow = {
  id: string;
  kind: 'campaign' | 'suggested';
  sent: string;
  customer: string;
  source: 'Individual' | 'Promotion';
  channel: string;
  channelKey: string;
  nature: string;
  natureKey: string;
  message: string;
  delivery: string;
  revenueLabel: string;
  revenueValue: number;
  campaignId?: string;
  target: RecordIntelligenceTarget | null;
};

function channelFromApi(raw: unknown): { label: string; key: string } {
  const v = String(raw || '')
    .trim()
    .toLowerCase()
    .replace(/[\s-]+/g, '_');
  if (v === 'in_app' || v === 'inapp') return { label: 'In-App', key: 'in-app' };
  if (v === 'whatsapp') return { label: 'WhatsApp', key: 'whatsapp' };
  if (v === 'sms') return { label: 'SMS', key: 'sms' };
  return { label: 'Email', key: 'email' };
}

function mapCampaignStatus(status: string): string {
  const s = String(status || '').toLowerCase();
  if (s === 'draft') return 'Draft';
  if (s === 'scheduled') return 'Scheduled';
  if (s === 'sending') return 'Sending';
  if (s === 'sent') return 'Sent';
  if (s === 'failed') return 'Failed';
  if (s === 'cancelled') return 'Cancelled';
  return status || 'Draft';
}

function natureKeyOf(nature: string): string {
  const n = nature.toLowerCase();
  if (n.includes('birthday')) return 'birthday';
  if (n.includes('unpaid') || n.includes('payment')) return 'unpaid';
  if (n.includes('rating') || n.includes('review') || n.includes('experience')) return 'low-rating';
  if (
    n.includes('risk') ||
    n.includes('win-back') ||
    n.includes('win back') ||
    n.includes('needs-you') ||
    n.includes('return') ||
    n.includes('retention')
  ) {
    return 'win-back';
  }
  return 'general';
}

function natureFromAudienceKey(audienceKey: string): string {
  const key = String(audienceKey || '').toLowerCase();
  if (key === 'at-risk' || key === 'at_risk') return 'Win-back';
  if (key === 'vip') return 'VIP offer';
  if (key === 'new') return 'Welcome offer';
  if (key === 'loyal') return 'Loyalty offer';
  if (key === 'customer') return 'Individual message';
  if (key === 'service_favorites') return 'Favorites offer';
  if (key.includes('birthday')) return 'Birthday offer';
  return 'Promotion blast';
}

function sourceFromAudienceKey(audienceKey: string): 'Individual' | 'Promotion' {
  const key = String(audienceKey || '').toLowerCase();
  if (key === 'customer' || key === 'at-risk' || key === 'at_risk') return 'Individual';
  return 'Promotion';
}

export function PulseMessageCenterView({
  data,
  onOpen,
}: {
  data: InsightsComputed;
  onOpen?: (key: InsightsViewKey, segment?: string) => void;
}) {
  const { convertFromUSD, formatCurrency } = useCurrency();
  const { salonId } = useSalon();
  const { toast } = useToast();
  const money = (amount: number) => formatCurrency(convertFromUSD(amount));

  const [tab, setTab] = useState<LedgerTab>('ledger');
  const [source, setSource] = useState('all');
  const [channel, setChannel] = useState('all');
  const [nature, setNature] = useState('all');
  const [query, setQuery] = useState('');
  const [target, setTarget] = useState<RecordIntelligenceTarget | null>(null);
  const [open, setOpen] = useState(false);
  const [campaigns, setCampaigns] = useState<Record<string, unknown>[]>([]);
  const [campaignsLoading, setCampaignsLoading] = useState(false);

  const refreshCampaigns = useCallback(async () => {
    setCampaignsLoading(true);
    try {
      const rows = asList<Record<string, unknown>>(await api.insightCampaigns(salonId || undefined));
      setCampaigns(rows);
    } catch {
      // Keep last good ledger if API briefly unavailable.
    } finally {
      setCampaignsLoading(false);
    }
  }, [salonId]);

  useEffect(() => {
    void refreshCampaigns();
  }, [refreshCampaigns]);

  const ledgerRows = useMemo<MessageRow[]>(() => {
    return campaigns.map((raw) => {
      const ch = channelFromApi(raw.channel);
      const audienceKey = String(raw.audienceKey || raw.audience_key || 'all');
      const status = mapCampaignStatus(String(raw.status || 'draft'));
      const sentCount = Number(raw.sentCount ?? raw.sent_count) || 0;
      const failedCount = Number(raw.failedCount ?? raw.failed_count) || 0;
      const skippedCount = Number(raw.skippedCount ?? raw.skipped_count) || 0;
      const audienceCount = Number(raw.audienceCount ?? raw.audience_count) || 0;
      const predicted = Number(raw.predictedRevenue ?? raw.predicted_revenue) || 0;
      const nature = natureFromAudienceKey(audienceKey);
      const sentAt = raw.sentAt || raw.sent_at || raw.createdAt || raw.created_at;
      const sentLabel =
        status === 'Sent' && sentAt
          ? String(sentAt).slice(0, 10)
          : status;
      let delivery = '—';
      if (status === 'Sent' || status === 'Failed' || status === 'Sending') {
        delivery = `${sentCount} sent${failedCount ? ` · ${failedCount} failed` : ''}${
          skippedCount ? ` · ${skippedCount} skipped` : ''
        }`;
      } else if (status === 'Draft') delivery = 'Not sent';
      else if (status === 'Scheduled') delivery = 'Queued';
      else if (status === 'Cancelled') delivery = 'Cancelled';

      return {
        id: `c-${String(raw.id)}`,
        kind: 'campaign' as const,
        sent: sentLabel,
        customer:
          audienceCount > 0
            ? `${audienceCount} recipient${audienceCount === 1 ? '' : 's'} · ${audienceKey}`
            : String(raw.title || 'Campaign'),
        source: sourceFromAudienceKey(audienceKey),
        channel: ch.label,
        channelKey: ch.key,
        nature,
        natureKey: natureKeyOf(nature),
        message: String(raw.message || raw.title || ''),
        delivery,
        revenueLabel: predicted > 0 ? 'predicted' : '—',
        revenueValue: predicted,
        campaignId: String(raw.id),
        target: null,
      };
    });
  }, [campaigns]);

  const suggestedRows = useMemo<MessageRow[]>(() => {
    const customerAlerts = data.alerts.filter(
      (row) =>
        row.entityType === 'customer' ||
        (row.entityType === 'appointment' && Boolean(row.customerName)) ||
        (row.entityType === 'support' && Boolean(row.customerName))
    );

    const fromAlerts: MessageRow[] = customerAlerts.map((row) => {
      const customer = data.customers.find(
        (item) =>
          item.id === row.entityId ||
          item.name === row.customerName ||
          (row.userId && (item.userId === row.userId || item.profileId === row.userId)) ||
          (row.profileId && (item.profileId === row.profileId || item.userId === row.profileId))
      );
      const nature =
        row.type === 'Customer Risk'
          ? 'Win-back'
          : row.type === 'Payments'
            ? 'Unpaid follow-up'
            : row.type === 'Support'
              ? 'Support reply'
              : 'General check-in';
      return {
        id: `a-${row.id}`,
        kind: 'suggested' as const,
        sent: 'Suggested',
        customer: row.customerName || customer?.name || 'Customer',
        source: 'Individual' as const,
        channel: 'In-App',
        channelKey: 'in-app',
        nature,
        natureKey: natureKeyOf(nature),
        message: row.reason,
        delivery: 'Not sent',
        revenueLabel: '—',
        revenueValue: 0,
        target: customer ? targetFromCustomer(customer) : targetFromAlert(row),
      };
    });

    const fromEvents: MessageRow[] = data.lifeEvents.map((row) => {
      const customer = data.customers.find((item) => item.id === row.customerId);
      const nature = row.event === 'Birthday' ? 'Birthday offer' : 'Win-back';
      return {
        id: `e-${row.id}`,
        kind: 'suggested' as const,
        sent: 'Suggested',
        customer: row.customerName,
        source: 'Individual' as const,
        channel: 'In-App',
        channelKey: 'in-app',
        nature,
        natureKey: natureKeyOf(nature),
        message: row.detail,
        delivery: 'Not sent',
        revenueLabel: '—',
        revenueValue: 0,
        target: customer
          ? targetFromCustomer(customer)
          : {
              entityType: 'customer' as const,
              entityId: row.customerId,
              customerName: row.customerName,
              userId: row.userId,
              profileId: row.profileId,
              titleHint: row.customerName,
            },
      };
    });

    return [...fromAlerts, ...fromEvents];
  }, [data.alerts, data.customers, data.lifeEvents]);

  const activeRows = tab === 'ledger' ? ledgerRows : suggestedRows;

  const visible = useMemo(
    () =>
      activeRows.filter((row) => {
        if (source !== 'all' && row.source.toLowerCase() !== source) return false;
        if (channel !== 'all' && row.channelKey !== channel) return false;
        if (nature !== 'all' && row.natureKey !== nature) return false;
        return matchesQuery(
          [row.customer, row.message, row.nature, row.channel, row.sent, row.delivery],
          query
        );
      }),
    [activeRows, source, channel, nature, query]
  );

  const paging = useInsightsPagination(
    visible,
    `${tab}|${source}|${channel}|${nature}|${query}|${visible.length}|${campaigns.length}`
  );

  const sentCampaigns = ledgerRows.filter((row) => /sent/i.test(row.sent) || row.sent.match(/^\d{4}-\d{2}-\d{2}/));
  const draftCampaigns = ledgerRows.filter((row) => row.sent === 'Draft');
  const scheduledCampaigns = ledgerRows.filter((row) => row.sent === 'Scheduled');
  const deliveredRecipients = campaigns.reduce(
    (sum, raw) => sum + (Number(raw.sentCount ?? raw.sent_count) || 0),
    0
  );
  const predictedOnSent = sentCampaigns.reduce((sum, row) => sum + row.revenueValue, 0);
  const riskSuggested = suggestedRows.filter((row) => row.natureKey === 'win-back').length;
  const unpaidSuggested = suggestedRows.filter((row) => row.natureKey === 'unpaid').length;
  const atRiskCustomers = data.customers.filter(
    (row) => row.health === 'at_risk' || row.health === 'critical'
  ).length;

  async function openCampaignRow(row: MessageRow) {
    if (!row.campaignId) return;
    try {
      const detail = (await api.getInsightCampaign(row.campaignId, salonId || undefined)) as Record<
        string,
        unknown
      >;
      const recipients = Array.isArray(detail.recipients) ? detail.recipients : [];
      const ids = recipients
        .map((r) => {
          const rec = r as Record<string, unknown>;
          return String(rec.user_id || rec.userId || '').trim();
        })
        .filter(Boolean);

      if (ids.length === 1) {
        const customer =
          data.customers.find(
            (item) => item.userId === ids[0] || item.profileId === ids[0] || item.id === ids[0]
          ) || null;
        if (customer) {
          setTarget(targetFromCustomer(customer));
          setOpen(true);
          return;
        }
        setTarget({
          entityType: 'customer',
          entityId: ids[0],
          userId: ids[0],
          profileId: ids[0],
          customerName: String(detail.title || 'Customer'),
          titleHint: String(detail.title || 'Customer'),
        });
        setOpen(true);
        return;
      }

      toast({
        title: 'Campaign blast',
        description:
          ids.length > 1
            ? `This message went to ${ids.length} recipients. Open Promotions to review or resend the campaign.`
            : 'Open Promotions to review this campaign.',
      });
      onOpen?.('inventory');
    } catch (error: unknown) {
      const errMessage = error instanceof Error ? error.message : 'Could not open this campaign.';
      toast({ title: 'Open failed', description: errMessage, variant: 'destructive' });
    }
  }

  function openRow(row: MessageRow) {
    if (row.kind === 'campaign') {
      void openCampaignRow(row);
      return;
    }
    if (row.target) {
      setTarget(row.target);
      setOpen(true);
    }
  }

  return (
    <div className="space-y-4">
      <div className={cn(PULSE.card, 'border-[var(--admin-blue)]/25 bg-[var(--admin-blue-soft)]/40 p-4')}>
        <p className="text-[12px] font-semibold text-[#0f172a]">How Message Center works</p>
        <p className="mt-1 text-[12px] text-[var(--admin-muted)]">
          <span className="font-medium text-[#0f172a]">Ledger</span> shows real Email / In-App campaigns (and
          WhatsApp / SMS drafts) from Promotions and Record Message.{" "}
          <span className="font-medium text-[#0f172a]">Suggested</span> lists customer-only outreach ideas from
          risk, unpaid, support, and life-event signals — not staff utilization alerts. Reply tracking / recovered
          revenue is not connected yet; delivery counts and predicted revenue come from campaigns.
        </p>
      </div>

      <div className="flex flex-wrap gap-2 border-b border-[var(--admin-border)] pb-2">
        <PulsePill active={tab === 'ledger'} onClick={() => setTab('ledger')}>
          Ledger · {ledgerRows.length}
          {campaignsLoading ? '…' : ''}
        </PulsePill>
        <PulsePill active={tab === 'suggested'} onClick={() => setTab('suggested')}>
          Suggested · {suggestedRows.length}
        </PulsePill>
        <button
          type="button"
          onClick={() => void refreshCampaigns()}
          className="ml-auto rounded-full border border-[var(--admin-border)] px-3 py-1 text-[12px] text-[var(--admin-muted)] hover:text-[#0f172a]"
        >
          Refresh ledger
        </button>
      </div>

      <div className="grid grid-cols-1 gap-3 sm:grid-cols-2 xl:grid-cols-3">
        {tab === 'ledger' ? (
          <>
            <PulseKpi
              label="Sent campaigns"
              tip="Campaigns with status Sent in the Insights campaign ledger."
              value={String(sentCampaigns.length)}
              hint={`${deliveredRecipients} recipient deliveries`}
            />
            <PulseKpi
              label="Drafts & scheduled"
              tip="Saved drafts plus campaigns waiting for send time."
              value={String(draftCampaigns.length + scheduledCampaigns.length)}
              hint={`${draftCampaigns.length} draft · ${scheduledCampaigns.length} scheduled`}
            />
            <PulseKpi
              label="Predicted revenue (sent)"
              tip="Sum of predicted revenue stored on sent campaigns — planning figure, not recovered cash."
              value={money(predictedOnSent)}
              hint="From campaign estimates"
            />
          </>
        ) : (
          <>
            <PulseKpi
              label="Suggested outreach"
              tip="Customer-only signals (risk, unpaid, support, life events)."
              value={String(suggestedRows.length)}
              hint="Not sent until you Message"
            />
            <PulseKpi
              label="Win-back ideas"
              tip="At-risk / return-window suggestions."
              value={String(riskSuggested)}
              hint="Risk & return signals"
            />
            <PulseKpi
              label="Unpaid follow-ups"
              tip="NOT_COLLECTED visit suggestions."
              value={String(unpaidSuggested)}
              hint="Payment signals"
            />
          </>
        )}
        <PulseKpi
          label="At-risk customers"
          tip="Customers currently At-Risk or Critical under Insights filters."
          value={String(atRiskCustomers)}
          hint="Still need outreach"
          tone="danger"
        />
        <PulseKpi
          label="Reply tracking"
          tip="Inbound reply capture is not connected yet — Message Center does not invent reply counts."
          value="—"
          hint="Not connected yet"
        />
        <PulseKpi
          label="Recovered revenue"
          tip="Attributed post-message visit revenue requires reply/redeem tracking (roadmap)."
          value="—"
          hint="Not connected yet"
        />
      </div>

      <div className={cn(PULSE.card, 'space-y-3 p-3')}>
        <div className="flex flex-wrap items-center gap-2">
          <span className="text-[10px] font-semibold uppercase tracking-[0.14em] text-[var(--admin-muted)]">Source</span>
          {['all', 'individual', 'promotion'].map((item) => (
            <PulsePill key={item} active={source === item} onClick={() => setSource(item)}>
              {item === 'all' ? 'All' : item[0].toUpperCase() + item.slice(1)}
            </PulsePill>
          ))}
        </div>
        <div className="flex flex-wrap items-center gap-2">
          <span className="text-[10px] font-semibold uppercase tracking-[0.14em] text-[var(--admin-muted)]">Channel</span>
          {['all', 'whatsapp', 'sms', 'in-app', 'email'].map((item) => (
            <PulsePill key={item} active={channel === item} onClick={() => setChannel(item)}>
              {item === 'all'
                ? 'All'
                : item === 'sms'
                  ? 'SMS'
                  : item === 'in-app'
                    ? 'In-app'
                    : item === 'whatsapp'
                      ? 'Whatsapp'
                      : item[0].toUpperCase() + item.slice(1)}
            </PulsePill>
          ))}
        </div>
        {/* Nature of note filter hidden — tags are auto-inferred and confusing as filter chips.
        <div className="flex flex-wrap items-center gap-2">
          <span className="text-[10px] font-semibold uppercase tracking-[0.14em] text-[var(--admin-muted)]">
            Nature of note
          </span>
          {['all', 'low-rating', 'general', 'win-back', 'birthday', 'unpaid'].map((item) => (
            <PulsePill key={item} active={nature === item} onClick={() => setNature(item)}>
              {item === 'all' ? 'All' : item}
            </PulsePill>
          ))}
        </div>
        */}
        <input
          value={query}
          onChange={(event) => setQuery(event.target.value)}
          placeholder="Search customer name..."
          className="h-9 w-full max-w-sm rounded-full border border-[var(--admin-border)] px-4 text-sm"
        />
      </div>

      <div className={cn(PULSE.card, 'overflow-x-auto')}>
        <table className="w-full min-w-[1100px] text-left">
          <thead>
            <tr className="border-b border-[var(--admin-border)]">
              {['Status', 'Customer / Audience', 'Source', 'Channel', 'Nature', 'Message', 'Delivery', 'Revenue'].map(
                (label) => (
                  <th key={label} className={cn('px-3 py-3', pulseTableHead)}>
                    {label}
                  </th>
                )
              )}
            </tr>
          </thead>
          <tbody>
            {paging.pageItems.length === 0 ? (
              <tr>
                <td colSpan={8} className="px-3 py-10 text-center text-[13px] text-[var(--admin-muted)]">
                  {tab === 'ledger'
                    ? campaignsLoading
                      ? 'Loading campaign ledger…'
                      : 'No campaigns yet — send from Promotions or a customer Message tab.'
                    : 'No customer suggestions for the current Insights filters.'}
                </td>
              </tr>
            ) : (
              paging.pageItems.map((row) => (
                <tr
                  key={row.id}
                  className={cn(pulseRow, 'cursor-pointer hover:bg-[var(--admin-canvas)]')}
                  onClick={() => openRow(row)}
                >
                  <td className="px-3 py-3 text-[var(--admin-muted)]">{row.sent}</td>
                  <td className="px-3 py-3 font-medium">{row.customer}</td>
                  <td className="px-3 py-3">
                    <span className="rounded-full bg-[var(--admin-blue-soft)] px-2 py-0.5 text-[11px]">
                      {row.source}
                    </span>
                  </td>
                  <td className="px-3 py-3">{row.channel}</td>
                  <td className="px-3 py-3 text-[var(--admin-muted)]">{row.nature}</td>
                  <td className="max-w-xs truncate px-3 py-3 text-[var(--admin-muted)]">{row.message}</td>
                  <td className="px-3 py-3 text-[var(--admin-muted)]">{row.delivery}</td>
                  <td className="px-3 py-3">
                    {row.revenueValue > 0 ? money(row.revenueValue) : row.revenueLabel}
                  </td>
                </tr>
              ))
            )}
          </tbody>
        </table>
      </div>
      <InsightsTablePagination
        page={paging.page}
        pageCount={paging.pageCount}
        total={paging.total}
        onPageChange={paging.setPage}
        label={tab === 'ledger' ? 'campaigns' : 'suggestions'}
      />
      <RecordIntelligenceDialog
        open={open}
        onOpenChange={(next) => {
          setOpen(next);
          if (!next) void refreshCampaigns();
        }}
        target={target}
        data={data}
        initialTab="message"
      />
    </div>
  );
}
