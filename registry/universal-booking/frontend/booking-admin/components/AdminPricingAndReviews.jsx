'use client';

import React, { useState } from 'react';
import { Eye } from 'lucide-react';
import common from '../../booking/styles/common.module.css';
import adminStyles from '../styles/admin.module.css';
import { formatDateTime, humanizeToken } from '../../booking/utils/formatters.js';
import { ActionMenu } from '../../booking/components/ui/ActionMenu.jsx';
import { ConfirmDialog } from '../../booking/components/ui/ConfirmDialog.jsx';
import { BranchBadge } from '../../booking/components/ui/BranchBadge.jsx';
import { Drawer } from '../../booking/components/ui/Drawer.jsx';

const EMPTY_PRICING_RULE = {
  id: null,
  name: '',
  rule_type: 'peak',
  adjustment_type: 'percentage',
  adjustment_value: 10,
  service_id: '',
  start_time: '',
  end_time: '',
  priority: 10,
  is_active: true,
};

export function AdminPricingRulesSection({ pricingRules = [], services = [], branches = [], showBranchColumn = false, onSave, onDelete, notify }) {
  const [form, setForm] = useState(EMPTY_PRICING_RULE);
  const [saving, setSaving] = useState(false);
  const [deleteTarget, setDeleteTarget] = useState(null);
  const [detailTarget, setDetailTarget] = useState(null);

  const handleSubmit = async (e) => {
    e.preventDefault();
    if (!form.name.trim()) {
      notify('Please enter a rule name.', 'error');
      return;
    }
    setSaving(true);
    try {
      await onSave({
        id: form.id || undefined,
        name: form.name.trim(),
        rule_type: form.rule_type,
        adjustment_type: form.adjustment_type,
        adjustment_value: Number(form.adjustment_value || 0),
        service_id: form.service_id ? Number(form.service_id) : null,
        start_time: form.start_time || null,
        end_time: form.end_time || null,
        priority: Number(form.priority || 0),
        is_active: Boolean(form.is_active),
      });
      setForm(EMPTY_PRICING_RULE);
      notify(form.id ? 'Pricing rule updated.' : 'Pricing rule saved.', 'success');
    } catch (err) {
      notify(err.message, 'error');
    } finally {
      setSaving(false);
    }
  };

  const startEdit = (rule) => {
    setForm({
      id: rule.id,
      name: rule.name || '',
      rule_type: rule.rule_type || 'peak',
      adjustment_type: rule.adjustment_type || 'percentage',
      adjustment_value: rule.adjustment_value ?? 0,
      service_id: rule.service_id ? String(rule.service_id) : '',
      start_time: rule.start_time ? String(rule.start_time).slice(0, 5) : '',
      end_time: rule.end_time ? String(rule.end_time).slice(0, 5) : '',
      priority: rule.priority ?? 10,
      is_active: Boolean(rule.is_active),
    });
  };

  const toggleRuleActive = async (rule) => {
    try {
      await onSave({
        ...rule,
        id: rule.id,
        is_active: !rule.is_active,
      });
      notify(`Rule "${rule.name}" ${rule.is_active ? 'deactivated' : 'activated'}.`, 'success');
    } catch (err) {
      notify(err.message, 'error');
    }
  };

  return (
    <div style={{ display: 'flex', flexDirection: 'column', gap: 18 }}>
      <div>
        <h2 className={common.title} style={{ marginBottom: 6 }}>Dynamic Pricing Rules</h2>
        <p className={common.subtitle}>
          Configure peak-hour surcharges, off-peak discounts, or seasonal adjustments applied automatically during quote calculation.
        </p>
      </div>

      <form onSubmit={handleSubmit} className={common.card} style={{ padding: 20 }}>
        <div className={adminStyles.formGrid}>
          <div className={common.fieldGroup}>
            <label className={common.label} htmlFor="pr-name">Rule Name</label>
            <input
              id="pr-name"
              className={common.input}
              value={form.name}
              onChange={(e) => setForm((p) => ({ ...p, name: e.target.value }))}
              placeholder="e.g. Weekend Peak +15%"
            />
          </div>
          <div className={common.fieldGroup}>
            <label className={common.label} htmlFor="pr-type">Rule Type</label>
            <select
              id="pr-type"
              className={common.select}
              value={form.rule_type}
              onChange={(e) => setForm((p) => ({ ...p, rule_type: e.target.value }))}
            >
              <option value="peak">Peak Surcharge</option>
              <option value="off_peak">Off-Peak Discount</option>
              <option value="seasonal">Seasonal</option>
              <option value="last_minute">Last-Minute</option>
            </select>
          </div>
          <div className={common.fieldGroup}>
            <label className={common.label} htmlFor="pr-adj">Adjustment Type</label>
            <select
              id="pr-adj"
              className={common.select}
              value={form.adjustment_type}
              onChange={(e) => setForm((p) => ({ ...p, adjustment_type: e.target.value }))}
            >
              <option value="percentage">Percentage (%)</option>
              <option value="fixed_minor">Fixed Amount (Minor Units)</option>
            </select>
          </div>
          <div className={common.fieldGroup}>
            <label className={common.label} htmlFor="pr-val">Adjustment Value</label>
            <input
              id="pr-val"
              type="number"
              className={common.input}
              value={form.adjustment_value}
              onChange={(e) => setForm((p) => ({ ...p, adjustment_value: e.target.value }))}
              placeholder="e.g. 15 or -10"
            />
          </div>
          <div className={common.fieldGroup}>
            <label className={common.label} htmlFor="pr-svc">Service Scope (Optional)</label>
            <select
              id="pr-svc"
              className={common.select}
              value={form.service_id}
              onChange={(e) => setForm((p) => ({ ...p, service_id: e.target.value }))}
            >
              <option value="">All Services</option>
              {services.map((s) => (
                <option key={s.id} value={s.id}>{s.name}</option>
              ))}
            </select>
          </div>
          <div className={common.fieldGroup}>
            <label className={common.label} htmlFor="pr-prio">Priority</label>
            <input
              id="pr-prio"
              type="number"
              className={common.input}
              value={form.priority}
              onChange={(e) => setForm((p) => ({ ...p, priority: e.target.value }))}
            />
          </div>
          <div className={common.fieldGroup}>
            <label className={common.label} htmlFor="pr-start">Start Time (Optional)</label>
            <input
              id="pr-start"
              type="time"
              className={common.input}
              value={form.start_time}
              onChange={(e) => setForm((p) => ({ ...p, start_time: e.target.value }))}
            />
          </div>
          <div className={common.fieldGroup}>
            <label className={common.label} htmlFor="pr-end">End Time (Optional)</label>
            <input
              id="pr-end"
              type="time"
              className={common.input}
              value={form.end_time}
              onChange={(e) => setForm((p) => ({ ...p, end_time: e.target.value }))}
            />
          </div>
        </div>
        <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', marginTop: 14, flexWrap: 'wrap', gap: 10 }}>
          <label style={{ display: 'flex', alignItems: 'center', gap: 8, fontSize: '0.875rem' }}>
            <input
              type="checkbox"
              checked={form.is_active}
              onChange={(e) => setForm((p) => ({ ...p, is_active: e.target.checked }))}
            />
            Active rule
          </label>
          <div style={{ display: 'flex', gap: 8 }}>
            {form.id && (
              <button type="button" className={common.btnSecondary} onClick={() => setForm(EMPTY_PRICING_RULE)}>
                Cancel Edit
              </button>
            )}
            <button type="submit" className={common.btnPrimary} disabled={saving}>
              {saving ? 'Saving...' : form.id ? 'Update Pricing Rule' : 'Add Pricing Rule'}
            </button>
          </div>
        </div>
      </form>

      <div className={common.tableWrap}>
        <table className={common.table}>
          <thead>
            <tr>
              <th>Rule</th>
              {showBranchColumn && <th>Branch</th>}
              <th>Type</th>
              <th>Adjustment</th>
              <th>Window</th>
              <th>Status</th>
              <th>Action</th>
            </tr>
          </thead>
          <tbody>
            {pricingRules.length === 0 ? (
              <tr>
                <td colSpan={showBranchColumn ? 7 : 6} style={{ color: 'var(--ub-text-subtle)' }}>No dynamic pricing rules configured yet.</td>
              </tr>
            ) : (
              pricingRules.map((rule) => (
                <tr key={rule.id}>
                  <td><strong>{rule.name}</strong></td>
                  {showBranchColumn && (
                    <td>
                      {rule.branch_id ? (
                        <BranchBadge branchId={rule.branch_id} branches={branches} />
                      ) : (
                        <span className={`${common.branchChip} ${common.branchChipGlobal}`}>All Branches</span>
                      )}
                    </td>
                  )}
                  <td>{humanizeToken(rule.rule_type || 'peak')}</td>
                  <td className={common.mono}>
                    {rule.adjustment_type === 'fixed_minor'
                      ? `${Number(rule.adjustment_value || 0)} minor`
                      : `${Number(rule.adjustment_value || 0)}%`}
                  </td>
                  <td className={common.mono}>
                    {rule.start_time || rule.end_time
                      ? `${String(rule.start_time || '').slice(0, 5)}–${String(rule.end_time || '').slice(0, 5)}`
                      : 'All day'}
                  </td>
                  <td>{rule.is_active ? 'Active' : 'Inactive'}</td>
                  <td style={{ textAlign: 'right', whiteSpace: 'nowrap' }}>
                    <div style={{ display: 'inline-flex', alignItems: 'center', gap: 4 }}>
                      <button
                        type="button"
                        className={common.btnSecondary}
                        style={{ minHeight: 30, padding: '4px 10px', fontSize: '0.78rem' }}
                        onClick={() => setDetailTarget(rule)}
                      >
                        <Eye size={13} /> Details
                      </button>
                      <ActionMenu
                        ariaLabel={`Actions for ${rule.name}`}
                        items={[
                          { label: 'Edit Rule', onClick: () => startEdit(rule) },
                          { label: rule.is_active ? 'Deactivate' : 'Activate', onClick: () => toggleRuleActive(rule) },
                          { label: 'Delete Rule', destructive: true, onClick: () => setDeleteTarget(rule) },
                        ]}
                      />
                    </div>
                  </td>
                </tr>
              ))
            )}
          </tbody>
        </table>
      </div>

      <Drawer
        open={Boolean(detailTarget)}
        onClose={() => setDetailTarget(null)}
        title={detailTarget?.name || 'Pricing Rule'}
        subtitle="Dynamic Pricing Rule Details"
        size="md"
        footer={
          detailTarget && (
            <button
              type="button"
              className={common.btnPrimary}
              onClick={() => {
                startEdit(detailTarget);
                setDetailTarget(null);
              }}
            >
              Edit Rule
            </button>
          )
        }
      >
        {detailTarget && (
          <div style={{ display: 'flex', flexDirection: 'column', gap: 10, fontSize: '0.85rem' }}>
            <div><strong>Type:</strong> {humanizeToken(detailTarget.rule_type || 'peak')}</div>
            <div><strong>Adjustment:</strong> <span className={common.mono}>{detailTarget.adjustment_type === 'fixed_minor' ? `${Number(detailTarget.adjustment_value || 0)} minor units` : `${Number(detailTarget.adjustment_value || 0)}%`}</span></div>
            <div><strong>Scope:</strong> {detailTarget.service_id ? (services.find((s) => Number(s.id) === Number(detailTarget.service_id))?.name || `Service #${detailTarget.service_id}`) : 'All Services'}</div>
            <div><strong>Time Window:</strong> {detailTarget.start_time || detailTarget.end_time ? `${String(detailTarget.start_time || '').slice(0, 5)}–${String(detailTarget.end_time || '').slice(0, 5)}` : 'All day'}</div>
            <div><strong>Priority:</strong> {detailTarget.priority ?? 0}</div>
            <div><strong>Status:</strong> {detailTarget.is_active ? 'Active' : 'Inactive'}</div>
          </div>
        )}
      </Drawer>

      <ConfirmDialog
        open={Boolean(deleteTarget)}
        title={`Delete pricing rule "${deleteTarget?.name || ''}"?`}
        message="Future booking quotes will no longer apply this adjustment."
        confirmLabel="Delete Rule"
        destructive
        onConfirm={async () => {
          try {
            await onDelete(deleteTarget.id);
            notify('Pricing rule deleted.', 'success');
          } catch (err) {
            notify(err.message, 'error');
          } finally {
            setDeleteTarget(null);
          }
        }}
        onCancel={() => setDeleteTarget(null)}
      />
    </div>
  );
}

export function AdminReviewsModeration({ reviews = [], branches = [], showBranchColumn = false, onModerate, notify }) {
  const [replyTarget, setReplyTarget] = useState(null);
  const [replyText, setReplyText] = useState('');
  const [detailReview, setDetailReview] = useState(null);

  const handleAction = async (review, status, adminReply = undefined) => {
    try {
      await onModerate(review.id, { status, ...(adminReply !== undefined ? { adminReply } : {}) });
      notify(`Review marked ${status}.`, 'success');
    } catch (err) {
      notify(err.message, 'error');
    }
  };

  return (
    <div style={{ display: 'flex', flexDirection: 'column', gap: 18 }}>
      <div>
        <h2 className={common.title} style={{ marginBottom: 6 }}>Verified Booking Reviews</h2>
        <p className={common.subtitle}>
          Only customers with completed bookings can submit reviews. Approve, reject, or post an official response.
        </p>
      </div>

      <div className={common.tableWrap}>
        <table className={common.table}>
          <thead>
            <tr>
              <th>Booking</th>
              {showBranchColumn && <th>Branch</th>}
              <th>Rating</th>
              <th>Comment</th>
              <th>Status</th>
              <th>Submitted</th>
              <th>Actions</th>
            </tr>
          </thead>
          <tbody>
            {reviews.length === 0 ? (
              <tr>
                <td colSpan={showBranchColumn ? 7 : 6} style={{ color: 'var(--ub-text-subtle)' }}>No customer reviews submitted yet.</td>
              </tr>
            ) : (
              reviews.map((rev) => (
                <tr key={rev.id}>
                  <td className={common.mono}>#{rev.booking_id}</td>
                  {showBranchColumn && (
                    <td>
                      <BranchBadge branchId={rev.branch_id} branches={branches} />
                    </td>
                  )}
                  <td className={common.tabular}>{rev.rating} / 5</td>
                  <td>
                    <div>{rev.comment || '—'}</div>
                    {rev.admin_reply && (
                      <div style={{ fontSize: '0.8125rem', color: 'var(--ub-text-muted)', marginTop: 4 }}>
                        Reply: {rev.admin_reply}
                      </div>
                    )}
                  </td>
                  <td>{humanizeToken(rev.status || 'pending')}</td>
                  <td>{rev.created_at ? formatDateTime(rev.created_at) : '—'}</td>
                  <td>
                    <div style={{ display: 'flex', gap: 6, flexWrap: 'wrap', alignItems: 'center' }}>
                      <button
                        type="button"
                        className={common.btnSecondary}
                        style={{ minHeight: 30, padding: '4px 10px', fontSize: '0.78rem' }}
                        onClick={() => setDetailReview(rev)}
                      >
                        <Eye size={13} /> Details
                      </button>
                      <ActionMenu
                        ariaLabel={`Actions for review #${rev.id}`}
                        items={[
                          ...(rev.status !== 'approved' ? [{ label: 'Approve', onClick: () => handleAction(rev, 'approved') }] : []),
                          ...(rev.status !== 'rejected' ? [{ label: 'Reject', destructive: true, onClick: () => handleAction(rev, 'rejected') }] : []),
                          {
                            label: rev.admin_reply ? 'Edit Reply' : 'Post Reply',
                            onClick: () => {
                              setReplyTarget(rev);
                              setReplyText(rev.admin_reply || '');
                            },
                          },
                        ]}
                      />
                    </div>
                  </td>
                </tr>
              ))
            )}
          </tbody>
        </table>
      </div>

      <Drawer
        open={Boolean(detailReview)}
        onClose={() => setDetailReview(null)}
        title={`Review for Booking #${detailReview?.booking_id || ''}`}
        subtitle={`Submitted ${detailReview?.created_at ? formatDateTime(detailReview.created_at) : ''}`}
        size="md"
      >
        {detailReview && (
          <div style={{ display: 'flex', flexDirection: 'column', gap: 12, fontSize: '0.85rem' }}>
            <div><strong>Rating:</strong> {detailReview.rating} / 5</div>
            <div><strong>Status:</strong> {humanizeToken(detailReview.status || 'pending')}</div>
            <div><strong>Customer Comment:</strong><p style={{ margin: '4px 0 0', color: 'var(--ub-text-muted)' }}>{detailReview.comment || 'No comment provided.'}</p></div>
            {detailReview.admin_reply && (
              <div><strong>Official Reply:</strong><p style={{ margin: '4px 0 0', color: 'var(--ub-text-muted)' }}>{detailReview.admin_reply}</p></div>
            )}
          </div>
        )}
      </Drawer>

      {replyTarget && (
        <div className={common.modalBackdrop} role="dialog" aria-modal="true">
          <div className={common.modalPanel}>
            <h3 className={common.title} style={{ fontSize: '1.125rem', marginBottom: 10 }}>
              Reply to Review (Booking #{replyTarget.booking_id})
            </h3>
            <textarea
              className={common.textarea}
              value={replyText}
              onChange={(e) => setReplyText(e.target.value)}
              placeholder="Write a helpful response..."
            />
            <div style={{ display: 'flex', justifyContent: 'flex-end', gap: 10, marginTop: 14 }}>
              <button type="button" className={common.btnSecondary} onClick={() => setReplyTarget(null)}>Cancel</button>
              <button
                type="button"
                className={common.btnPrimary}
                onClick={async () => {
                  await handleAction(replyTarget, replyTarget.status || 'approved', replyText);
                  setReplyTarget(null);
                }}
              >
                Save Reply
              </button>
            </div>
          </div>
        </div>
      )}
    </div>
  );
}

export function AdminIntegrationEventsSection({ events = [] }) {
  const [detailEvent, setDetailEvent] = useState(null);
  return (
    <div style={{ display: 'flex', flexDirection: 'column', gap: 12, marginTop: 20 }}>
      <div>
        <h3 style={{ margin: '0 0 6px' }}>Integration Event Outbox</h3>
        <p style={{ margin: 0, fontSize: '0.875rem', color: 'var(--ub-text-muted)' }}>
          Durable domain events emitted for optional downstream modules (inventory, accounting, CRM, HR/payroll).
        </p>
      </div>
      <div className={common.tableWrap}>
        <table className={common.table}>
          <thead>
            <tr>
              <th>Event</th>
              <th>Aggregate</th>
              <th>Status</th>
              <th className={common.numCol}>Attempts</th>
              <th>Created</th>
              <th style={{ textAlign: 'right' }}>Action</th>
            </tr>
          </thead>
          <tbody>
            {events.length === 0 ? (
              <tr>
                <td colSpan={6} style={{ color: 'var(--ub-text-subtle)' }}>No integration events recorded yet.</td>
              </tr>
            ) : (
              events.map((ev) => (
                <tr key={ev.id}>
                  <td className={common.mono}>{ev.event_type}</td>
                  <td className={common.mono}>{ev.aggregate_type} #{ev.aggregate_id}</td>
                  <td>{humanizeToken(ev.status || 'pending')}</td>
                  <td className={`${common.numCol} ${common.tabular}`}>{ev.attempts || 0}</td>
                  <td>{ev.created_at ? formatDateTime(ev.created_at) : '—'}</td>
                  <td style={{ textAlign: 'right' }}>
                    <button
                      type="button"
                      className={common.btnSecondary}
                      style={{ minHeight: 30, padding: '4px 10px', fontSize: '0.78rem' }}
                      onClick={() => setDetailEvent(ev)}
                    >
                      <Eye size={13} /> Inspect
                    </button>
                  </td>
                </tr>
              ))
            )}
          </tbody>
        </table>
      </div>
      <Drawer
        open={Boolean(detailEvent)}
        onClose={() => setDetailEvent(null)}
        title={detailEvent?.event_type || 'Integration Event'}
        subtitle="Read-only Audit Outbox Record"
        size="md"
      >
        {detailEvent && (
          <div style={{ display: 'flex', flexDirection: 'column', gap: 10, fontSize: '0.85rem' }}>
            <div><strong>Aggregate:</strong> <span className={common.mono}>{detailEvent.aggregate_type} #{detailEvent.aggregate_id}</span></div>
            <div><strong>Status:</strong> {humanizeToken(detailEvent.status || 'pending')}</div>
            <div><strong>Attempts:</strong> {detailEvent.attempts || 0}</div>
            <div><strong>Created:</strong> {detailEvent.created_at ? formatDateTime(detailEvent.created_at) : '—'}</div>
            {detailEvent.payload_json && (
              <div>
                <strong>Payload:</strong>
                <pre className={common.mono} style={{ marginTop: 6, padding: 10, background: 'var(--ub-surface-subtle)', borderRadius: 8, overflowX: 'auto', fontSize: '0.75rem' }}>
                  {typeof detailEvent.payload_json === 'string' ? detailEvent.payload_json : JSON.stringify(detailEvent.payload_json, null, 2)}
                </pre>
              </div>
            )}
          </div>
        )}
      </Drawer>
    </div>
  );
}
