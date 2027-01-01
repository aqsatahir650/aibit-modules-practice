'use client';

import React, { useEffect, useRef, useState } from 'react';
import { AlertCircle, CheckCircle2, CreditCard, Printer, Receipt } from 'lucide-react';
import common from '../../booking/styles/common.module.css';
import adminStyles from '../styles/admin.module.css';
import { formatDateTime, formatMoney, paymentMethodDisplay, statusDisplay } from '../../booking/utils/formatters.js';
import { Modal } from '../../booking/components/ui/Modal.jsx';

function makeIdemKey(prefix) {
  return `${prefix}_${Date.now()}_${Math.random().toString(36).slice(2, 10)}`;
}

/**
 * Reusable Walk-in intake form shared across Front Desk / POS Workspace
 * and AdminBookings. Always distinct from checking in an existing booking.
 * Uses synchronous savingRef + Idempotency-Key to prevent duplicate tickets.
 */
export function WalkInQuickForm({
  branches = [],
  defaultBranchId = '',
  services = [],
  staff = [],
  resources = [],
  canStaff = true,
  canResource = false,
  terms = {},
  currency = 'USD',
  submitLabel = 'Create Walk-in & Issue Ticket',
  onCancel = null,
  onSubmit,
}) {
  const staffSingular = terms.staffSingular || 'Provider';
  const serviceSingular = terms.serviceSingular || 'Service';
  const resourceSingular = terms.resourceSingular || 'Resource';

  const [form, setForm] = useState({
    branchId: String(defaultBranchId || branches[0]?.id || ''),
    serviceId: String(services[0]?.id || ''),
    staffId: '',
    resourceId: '',
    assignMode: 'auto',
    estimatedWaitMinutes: 15,
    firstName: '',
    lastName: '',
    phone: '',
    email: '',
    notes: '',
  });
  const [submitting, setSubmitting] = useState(false);
  const [error, setError] = useState('');
  const savingRef = useRef(false);
  const idemKeyRef = useRef(makeIdemKey('walkin'));

  useEffect(() => {
    if (defaultBranchId && !form.branchId) {
      setForm((p) => ({ ...p, branchId: String(defaultBranchId) }));
    }
  }, [defaultBranchId, form.branchId]);

  useEffect(() => {
    if (services.length > 0 && !form.serviceId) {
      setForm((p) => ({ ...p, serviceId: String(services[0].id) }));
    }
  }, [services, form.serviceId]);

  const handleSubmit = async (e) => {
    e.preventDefault();
    if (savingRef.current) return;
    setError('');
    if (!form.branchId) {
      setError('Select a location before adding a walk-in guest.');
      return;
    }
    if (!form.serviceId) {
      setError(`Select a ${serviceSingular.toLowerCase()} for this walk-in.`);
      return;
    }
    if (!form.firstName.trim()) {
      setError('Guest first name is required.');
      return;
    }

    savingRef.current = true;
    setSubmitting(true);
    try {
      const safeEmail = form.email.trim() || `walkin-${idemKeyRef.current}@guest.local`;
      const payload = {
        branchId: Number(form.branchId),
        isWalkIn: true,
        bookingSource: 'walk_in',
        assignMode: form.staffId ? 'manual' : 'auto',
        estimatedWaitMinutes: Math.max(0, Number(form.estimatedWaitMinutes || 0)),
        items: [
          {
            serviceId: Number(form.serviceId),
            staffId: canStaff && form.staffId ? Number(form.staffId) : null,
            resourceIds: canResource && form.resourceId ? [Number(form.resourceId)] : [],
            startAt: new Date().toISOString(),
          },
        ],
        customer: {
          firstName: form.firstName.trim(),
          lastName: form.lastName.trim(),
          email: safeEmail,
          phone: form.phone.trim(),
          notes: form.notes.trim(),
          consentAccepted: true,
        },
      };
      const result = await onSubmit(payload, idemKeyRef.current);
      if (result !== false) {
        idemKeyRef.current = makeIdemKey('walkin');
        setForm((p) => ({
          ...p,
          firstName: '',
          lastName: '',
          phone: '',
          email: '',
          notes: '',
        }));
      }
    } catch (err) {
      setError(err.message || 'Could not create walk-in.');
    } finally {
      savingRef.current = false;
      setSubmitting(false);
    }
  };

  return (
    <form onSubmit={handleSubmit} style={{ display: 'flex', flexDirection: 'column', gap: 16 }}>
      {error && (
        <div
          role="alert"
          style={{
            display: 'flex',
            alignItems: 'center',
            gap: 8,
            padding: '10px 12px',
            borderRadius: 'var(--ub-radius-sm)',
            border: '1px solid var(--ub-danger)',
            color: 'var(--ub-danger)',
            fontSize: '0.84rem',
          }}
        >
          <AlertCircle size={15} />
          <span>{error}</span>
        </div>
      )}

      <div className={adminStyles.formGrid}>
        <div className={common.fieldGroup}>
          <label className={common.label} htmlFor="ub-wi-branch">Location <span className={common.requiredMark}>*</span></label>
          <select
            id="ub-wi-branch"
            className={common.select}
            value={form.branchId}
            onChange={(e) => setForm((p) => ({ ...p, branchId: e.target.value }))}
            required
          >
            <option value="">Select location...</option>
            {branches.map((b) => (
              <option key={b.id} value={b.id}>{b.name}</option>
            ))}
          </select>
        </div>

        <div className={common.fieldGroup}>
          <label className={common.label} htmlFor="ub-wi-service">{serviceSingular} <span className={common.requiredMark}>*</span></label>
          <select
            id="ub-wi-service"
            className={common.select}
            value={form.serviceId}
            onChange={(e) => setForm((p) => ({ ...p, serviceId: e.target.value }))}
            required
          >
            {services
              .filter((s) => s.status !== 'archived' && s.status !== 'inactive')
              .map((s) => (
                <option key={s.id} value={s.id}>
                  {s.name} ({s.duration_minutes} min · {formatMoney(s.price_minor, s.currency || currency)})
                </option>
              ))}
          </select>
        </div>

        {canStaff && (
          <div className={common.fieldGroup}>
            <label className={common.label} htmlFor="ub-wi-staff">Preferred {staffSingular}</label>
            <select
              id="ub-wi-staff"
              className={common.select}
              value={form.staffId}
              onChange={(e) => setForm((p) => ({ ...p, staffId: e.target.value }))}
            >
              <option value="">First available</option>
              {staff.filter((st) => st.is_active !== 0).map((st) => (
                <option key={st.id} value={st.id}>{st.display_name}</option>
              ))}
            </select>
          </div>
        )}

        {canResource && resources.length > 0 && (
          <div className={common.fieldGroup}>
            <label className={common.label} htmlFor="ub-wi-res">{resourceSingular}</label>
            <select
              id="ub-wi-res"
              className={common.select}
              value={form.resourceId}
              onChange={(e) => setForm((p) => ({ ...p, resourceId: e.target.value }))}
            >
              <option value="">Auto-assign</option>
              {resources.filter((r) => r.status !== 'inactive').map((r) => (
                <option key={r.id} value={r.id}>{r.name}</option>
              ))}
            </select>
          </div>
        )}

        <div className={common.fieldGroup}>
          <label className={common.label} htmlFor="ub-wi-wait">Estimated Wait (min)</label>
          <input
            id="ub-wi-wait"
            type="number"
            min="0"
            step="5"
            className={common.input}
            value={form.estimatedWaitMinutes}
            onChange={(e) => setForm((p) => ({ ...p, estimatedWaitMinutes: e.target.value }))}
          />
        </div>

        <div className={common.fieldGroup}>
          <label className={common.label} htmlFor="ub-wi-fn">Guest First Name <span className={common.requiredMark}>*</span></label>
          <input
            id="ub-wi-fn"
            className={common.input}
            placeholder="e.g., Alex"
            value={form.firstName}
            onChange={(e) => setForm((p) => ({ ...p, firstName: e.target.value }))}
            required
          />
        </div>

        <div className={common.fieldGroup}>
          <label className={common.label} htmlFor="ub-wi-ln">Last Name (Optional)</label>
          <input
            id="ub-wi-ln"
            className={common.input}
            placeholder="e.g., Rivera"
            value={form.lastName}
            onChange={(e) => setForm((p) => ({ ...p, lastName: e.target.value }))}
          />
        </div>

        <div className={common.fieldGroup}>
          <label className={common.label} htmlFor="ub-wi-ph">Phone (Recommended)</label>
          <input
            id="ub-wi-ph"
            type="tel"
            className={common.input}
            placeholder="+1 555-0199"
            value={form.phone}
            onChange={(e) => setForm((p) => ({ ...p, phone: e.target.value }))}
          />
        </div>

        <div className={common.fieldGroup}>
          <label className={common.label} htmlFor="ub-wi-em">Email (Optional)</label>
          <input
            id="ub-wi-em"
            type="email"
            className={common.input}
            placeholder="Auto guest placeholder if blank"
            value={form.email}
            onChange={(e) => setForm((p) => ({ ...p, email: e.target.value }))}
          />
        </div>

        <div className={common.fieldGroup} style={{ gridColumn: '1 / -1' }}>
          <label className={common.label} htmlFor="ub-wi-notes">Quick Note</label>
          <input
            id="ub-wi-notes"
            className={common.input}
            placeholder="Special request, vehicle/room details, or desk note..."
            value={form.notes}
            onChange={(e) => setForm((p) => ({ ...p, notes: e.target.value }))}
          />
        </div>
      </div>

      <div style={{ display: 'flex', justifyContent: 'flex-end', gap: 10 }}>
        {onCancel && (
          <button type="button" className={common.btnSecondary} onClick={onCancel} disabled={submitting}>
            Cancel
          </button>
        )}
        <button type="submit" className={common.btnPrimary} disabled={submitting}>
          {submitting ? 'Adding Walk-in...' : submitLabel}
        </button>
      </div>
    </form>
  );
}

/**
 * Shared POS payment collection modal with idempotency key and overpayment guard.
 */
export function CollectPaymentModal({
  open,
  booking,
  onClose,
  onSubmit,
}) {
  const [amountMajor, setAmountMajor] = useState('');
  const [paymentMethod, setPaymentMethod] = useState('cash');
  const [reference, setReference] = useState('');
  const [notes, setNotes] = useState('');
  const [submitting, setSubmitting] = useState(false);
  const [error, setError] = useState('');
  const savingRef = useRef(false);
  const idemKeyRef = useRef('');

  const totalMinor = Math.max(0, Number(booking?.total_minor || 0));
  const paidMinor = Math.max(0, Number(booking?.paid_minor || 0));
  const waivedMinor = Math.max(0, Number(booking?.waived_fee_minor || 0));
  const remainingMinor = Math.max(0, totalMinor - paidMinor - waivedMinor);

  useEffect(() => {
    if (!open || !booking) return;
    idemKeyRef.current = makeIdemKey(`pay_${booking.id}`);
    setAmountMajor(remainingMinor > 0 ? (remainingMinor / 100).toFixed(2) : '');
    setPaymentMethod('cash');
    setReference('');
    setNotes('');
    setError('');
    savingRef.current = false;
  }, [open, booking, remainingMinor]);

  if (!open || !booking) return null;

  const handleSubmit = async (e) => {
    e.preventDefault();
    if (savingRef.current) return;
    setError('');
    const amountMinor = Math.round(Number(amountMajor || 0) * 100);
    if (!Number.isFinite(amountMinor) || amountMinor <= 0) {
      setError('Enter a valid positive payment amount.');
      return;
    }
    if (totalMinor > 0 && amountMinor > remainingMinor) {
      setError(`Amount cannot exceed the remaining balance (${formatMoney(remainingMinor, booking.currency)}).`);
      return;
    }

    savingRef.current = true;
    setSubmitting(true);
    try {
      await onSubmit(
        booking.id,
        {
          amountMinor,
          paymentMethod,
          reference: reference.trim() || undefined,
          notes: notes.trim() || undefined,
        },
        idemKeyRef.current
      );
      onClose();
    } catch (err) {
      setError(err.message || 'Could not record payment.');
    } finally {
      savingRef.current = false;
      setSubmitting(false);
    }
  };

  return (
    <Modal
      open={open}
      onClose={onClose}
      closeDisabled={submitting}
      title={`Collect Payment — ${booking.reference_code}`}
      subtitle={`Total ${formatMoney(totalMinor, booking.currency)} · Paid ${formatMoney(paidMinor, booking.currency)} · Balance Due ${formatMoney(remainingMinor, booking.currency)}`}
      size="sm"
      footer={
        <>
          <button type="button" className={common.btnSecondary} onClick={onClose} disabled={submitting}>
            Cancel
          </button>
          <button type="submit" form="ub-collect-pay-form" className={common.btnPrimary} disabled={submitting || remainingMinor === 0}>
            <CreditCard size={15} />
            {submitting ? 'Recording...' : 'Record Payment'}
          </button>
        </>
      }
    >
      <form id="ub-collect-pay-form" onSubmit={handleSubmit} style={{ display: 'flex', flexDirection: 'column', gap: 14 }}>
        {remainingMinor === 0 && (
          <div style={{ display: 'flex', alignItems: 'center', gap: 8, padding: '10px 12px', borderRadius: 'var(--ub-radius-sm)', border: '1px solid var(--ub-success)', color: 'var(--ub-success)', fontSize: '0.84rem' }}>
            <CheckCircle2 size={16} />
            <span>This booking is already paid in full.</span>
          </div>
        )}
        {error && (
          <div role="alert" style={{ padding: '10px 12px', borderRadius: 'var(--ub-radius-sm)', border: '1px solid var(--ub-danger)', color: 'var(--ub-danger)', fontSize: '0.84rem' }}>
            {error}
          </div>
        )}
        <div className={adminStyles.formGrid}>
          <div className={common.fieldGroup}>
            <label className={common.label} htmlFor="ub-pos-pay-amt">
              Amount ({booking.currency || 'USD'}) <span className={common.requiredMark}>*</span>
            </label>
            <input
              id="ub-pos-pay-amt"
              type="number"
              step="0.01"
              min="0.01"
              max={totalMinor > 0 ? (remainingMinor / 100).toFixed(2) : undefined}
              className={common.input}
              value={amountMajor}
              onChange={(e) => setAmountMajor(e.target.value)}
              disabled={remainingMinor === 0}
              required
            />
          </div>
          <div className={common.fieldGroup}>
            <label className={common.label} htmlFor="ub-pos-pay-method">Payment Method</label>
            <select
              id="ub-pos-pay-method"
              className={common.select}
              value={paymentMethod}
              onChange={(e) => setPaymentMethod(e.target.value)}
            >
              {['cash', 'card', 'bank_transfer', 'deposit'].map((m) => (
                <option key={m} value={m}>{paymentMethodDisplay(m)}</option>
              ))}
            </select>
          </div>
          <div className={common.fieldGroup}>
            <label className={common.label} htmlFor="ub-pos-pay-ref">Receipt / Reference (Optional)</label>
            <input
              id="ub-pos-pay-ref"
              className={common.input}
              placeholder="e.g., POS-4821"
              value={reference}
              onChange={(e) => setReference(e.target.value)}
            />
          </div>
          <div className={common.fieldGroup}>
            <label className={common.label} htmlFor="ub-pos-pay-note">Notes (Optional)</label>
            <input
              id="ub-pos-pay-note"
              className={common.input}
              placeholder="Front desk settlement"
              value={notes}
              onChange={(e) => setNotes(e.target.value)}
            />
          </div>
        </div>
      </form>
    </Modal>
  );
}

/**
 * Shared professional / resource assignment modal for front desk check-in & dispatch.
 */
export function AssignBookingModal({
  open,
  booking,
  staff = [],
  resources = [],
  canStaff = true,
  canResource = false,
  terms = {},
  onClose,
  onSubmit,
}) {
  const staffSingular = terms.staffSingular || 'Provider';
  const resourceSingular = terms.resourceSingular || 'Resource';

  const [staffId, setStaffId] = useState('');
  const [resourceId, setResourceId] = useState('');
  const [reason, setReason] = useState('');
  const [submitting, setSubmitting] = useState(false);
  const [error, setError] = useState('');

  useEffect(() => {
    if (!open || !booking) return;
    const firstItem = booking.items?.[0];
    setStaffId(firstItem?.staff_id ? String(firstItem.staff_id) : '');
    setResourceId(firstItem?.resources?.[0]?.resource_id ? String(firstItem.resources[0].resource_id) : '');
    setReason('');
    setError('');
  }, [open, booking]);

  if (!open || !booking) return null;

  const handleSubmit = async (e) => {
    e.preventDefault();
    setError('');
    setSubmitting(true);
    try {
      await onSubmit(booking.id, {
        itemId: booking.items?.[0]?.id || null,
        staffId: canStaff ? (staffId ? Number(staffId) : null) : undefined,
        resourceIds: canResource ? (resourceId ? [Number(resourceId)] : []) : undefined,
        reason: reason.trim() || 'Assigned at front desk',
      });
      onClose();
    } catch (err) {
      setError(err.message || 'Could not update assignment.');
    } finally {
      setSubmitting(false);
    }
  };

  return (
    <Modal
      open={open}
      onClose={onClose}
      closeDisabled={submitting}
      title={`Assign — ${booking.reference_code}`}
      subtitle={`${booking.customer_first_name || ''} ${booking.customer_last_name || ''}`.trim()}
      size="sm"
      footer={
        <>
          <button type="button" className={common.btnSecondary} onClick={onClose} disabled={submitting}>Cancel</button>
          <button type="submit" form="ub-assign-form" className={common.btnPrimary} disabled={submitting}>
            {submitting ? 'Saving...' : 'Save Assignment'}
          </button>
        </>
      }
    >
      <form id="ub-assign-form" onSubmit={handleSubmit} style={{ display: 'flex', flexDirection: 'column', gap: 14 }}>
        {error && (
          <div role="alert" style={{ padding: '10px 12px', borderRadius: 'var(--ub-radius-sm)', border: '1px solid var(--ub-danger)', color: 'var(--ub-danger)', fontSize: '0.84rem' }}>
            {error}
          </div>
        )}
        {canStaff && (
          <div className={common.fieldGroup}>
            <label className={common.label} htmlFor="ub-assign-staff">{staffSingular}</label>
            <select id="ub-assign-staff" className={common.select} value={staffId} onChange={(e) => setStaffId(e.target.value)}>
              <option value="">Unassigned</option>
              {staff.filter((s) => s.is_active !== 0).map((st) => (
                <option key={st.id} value={st.id}>{st.display_name}</option>
              ))}
            </select>
          </div>
        )}
        {canResource && (
          <div className={common.fieldGroup}>
            <label className={common.label} htmlFor="ub-assign-res">{resourceSingular}</label>
            <select id="ub-assign-res" className={common.select} value={resourceId} onChange={(e) => setResourceId(e.target.value)}>
              <option value="">None / Unassigned</option>
              {resources.filter((r) => r.status !== 'inactive').map((r) => (
                <option key={r.id} value={r.id}>{r.name}</option>
              ))}
            </select>
          </div>
        )}
        <div className={common.fieldGroup}>
          <label className={common.label} htmlFor="ub-assign-reason">Reason / Desk Note</label>
          <input
            id="ub-assign-reason"
            className={common.input}
            placeholder="e.g., Guest requested specialist"
            value={reason}
            onChange={(e) => setReason(e.target.value)}
          />
        </div>
      </form>
    </Modal>
  );
}

/**
 * Shared printable Receipt / Invoice modal backed by authoritative backend invoice data.
 */
export function ReceiptModal({
  open,
  booking,
  onGetInvoice = null,
  onClose,
}) {
  const [invoice, setInvoice] = useState(null);
  const [loading, setLoading] = useState(false);

  useEffect(() => {
    if (!open || !booking) {
      setInvoice(null);
      return;
    }
    if (!onGetInvoice) return;
    let cancelled = false;
    setLoading(true);
    onGetInvoice(booking.id)
      .then((res) => {
        if (!cancelled) setInvoice(res || null);
      })
      .catch(() => {
        if (!cancelled) setInvoice(null);
      })
      .finally(() => {
        if (!cancelled) setLoading(false);
      });
    return () => {
      cancelled = true;
    };
  }, [open, booking, onGetInvoice]);

  if (!open || !booking) return null;

  const currency = invoice?.currency || booking.currency || 'USD';
  const totals = invoice?.totals || {
    subtotalMinor: Number(booking.subtotal_minor ?? booking.total_minor ?? 0),
    discountMinor: Number(booking.discount_minor || 0),
    feeMinor: Number(booking.fee_minor || 0),
    taxMinor: Number(booking.tax_minor || 0),
    tipMinor: Number(booking.tip_minor || 0),
    totalMinor: Number(booking.total_minor || 0),
    paidMinor: Number(booking.paid_minor || 0),
    refundedMinor: Number(booking.refunded_minor || 0),
    waivedMinor: Number(booking.waived_fee_minor || 0),
    outstandingDueMinor: Math.max(0, Number(booking.total_minor || 0) - Number(booking.paid_minor || 0) - Number(booking.waived_fee_minor || 0)),
  };
  const items = invoice?.items || (booking.items || []).map((it) => ({
    id: it.id,
    serviceName: it.service_name_snapshot || it.service_name || 'Service',
    durationMinutes: it.duration_minutes,
    quantity: it.quantity || 1,
    lineTotalMinor: Number(it.line_total_minor ?? it.unit_price_minor ?? 0),
  }));

  return (
    <Modal
      open={open}
      onClose={onClose}
      title={invoice?.invoiceNumber ? `Receipt ${invoice.invoiceNumber}` : `Receipt — ${booking.reference_code}`}
      subtitle={`Issued ${formatDateTime(invoice?.issuedAt || booking.created_at, booking.timezone)}`}
      size="md"
      footer={
        <>
          <button type="button" className={common.btnSecondary} onClick={onClose}>Close</button>
          <button type="button" className={common.btnPrimary} onClick={() => window.print()}>
            <Printer size={15} />
            Print Receipt
          </button>
        </>
      }
    >
      {loading ? (
        <div className={common.skeleton} style={{ height: 180 }} />
      ) : (
        <div style={{ display: 'flex', flexDirection: 'column', gap: 16 }}>
          <div style={{ display: 'flex', justifyContent: 'space-between', flexWrap: 'wrap', gap: 12, paddingBottom: 12, borderBottom: '1px solid var(--ub-border)' }}>
            <div>
              <div style={{ fontWeight: 700, fontSize: '0.95rem', display: 'flex', alignItems: 'center', gap: 6 }}>
                <Receipt size={16} />
                {invoice?.branch?.name || booking.branch_name || 'Service Location'}
              </div>
              {invoice?.branch?.address && (
                <div style={{ fontSize: '0.8rem', color: 'var(--ub-text-muted)', marginTop: 2 }}>{invoice.branch.address}</div>
              )}
              <div style={{ fontSize: '0.8rem', color: 'var(--ub-text-muted)', marginTop: 4 }}>
                Ref: <span className={common.mono}>{booking.reference_code}</span>
                {booking.queue_number ? ` · Ticket ${booking.queue_number}` : ''}
              </div>
            </div>
            <div style={{ textAlign: 'right', fontSize: '0.84rem' }}>
              <div style={{ fontWeight: 600 }}>
                {invoice?.customer?.name || `${booking.customer_first_name || ''} ${booking.customer_last_name || ''}`.trim() || 'Guest'}
              </div>
              <div style={{ color: 'var(--ub-text-muted)' }}>{invoice?.customer?.email || booking.customer_email || ''}</div>
              <div style={{ marginTop: 4, fontWeight: 600 }}>
                Status: {statusDisplay(invoice?.status || booking.status).label} · Payment: {String(invoice?.paymentStatus || booking.payment_status || 'unpaid').replace(/_/g, ' ')}
              </div>
            </div>
          </div>

          <div style={{ display: 'flex', flexDirection: 'column', gap: 8 }}>
            {items.map((it, idx) => (
              <div key={it.id || idx} style={{ display: 'flex', justifyContent: 'space-between', gap: 12, fontSize: '0.875rem', paddingBottom: 8, borderBottom: '1px dashed var(--ub-border)' }}>
                <div>
                  <div style={{ fontWeight: 600 }}>{it.serviceName}</div>
                  <div style={{ fontSize: '0.75rem', color: 'var(--ub-text-subtle)' }}>
                    Qty {it.quantity || 1}{it.durationMinutes ? ` · ${it.durationMinutes} min` : ''}
                  </div>
                </div>
                <span className={common.mono} style={{ fontWeight: 600 }}>{formatMoney(it.lineTotalMinor, currency)}</span>
              </div>
            ))}
          </div>

          <div style={{ display: 'flex', flexDirection: 'column', gap: 6, fontSize: '0.875rem' }}>
            <div style={{ display: 'flex', justifyContent: 'space-between' }}>
              <span style={{ color: 'var(--ub-text-muted)' }}>Subtotal</span>
              <span className={common.mono}>{formatMoney(totals.subtotalMinor, currency)}</span>
            </div>
            {totals.discountMinor > 0 && (
              <div style={{ display: 'flex', justifyContent: 'space-between', color: 'var(--ub-success)' }}>
                <span>Discount</span>
                <span className={common.mono}>-{formatMoney(totals.discountMinor, currency)}</span>
              </div>
            )}
            {totals.feeMinor > 0 && (
              <div style={{ display: 'flex', justifyContent: 'space-between' }}>
                <span style={{ color: 'var(--ub-text-muted)' }}>Fees</span>
                <span className={common.mono}>{formatMoney(totals.feeMinor, currency)}</span>
              </div>
            )}
            {totals.taxMinor > 0 && (
              <div style={{ display: 'flex', justifyContent: 'space-between' }}>
                <span style={{ color: 'var(--ub-text-muted)' }}>Tax</span>
                <span className={common.mono}>{formatMoney(totals.taxMinor, currency)}</span>
              </div>
            )}
            {totals.tipMinor > 0 && (
              <div style={{ display: 'flex', justifyContent: 'space-between' }}>
                <span style={{ color: 'var(--ub-text-muted)' }}>Tip</span>
                <span className={common.mono}>{formatMoney(totals.tipMinor, currency)}</span>
              </div>
            )}
            <div style={{ display: 'flex', justifyContent: 'space-between', fontWeight: 700, fontSize: '1rem', borderTop: '1px solid var(--ub-border)', paddingTop: 8, marginTop: 4 }}>
              <span>Total</span>
              <span className={common.mono}>{formatMoney(totals.totalMinor, currency)}</span>
            </div>
            <div style={{ display: 'flex', justifyContent: 'space-between', color: 'var(--ub-success)' }}>
              <span>Amount Paid</span>
              <span className={common.mono}>{formatMoney(totals.paidMinor, currency)}</span>
            </div>
            {totals.refundedMinor > 0 && (
              <div style={{ display: 'flex', justifyContent: 'space-between', color: 'var(--ub-text-muted)' }}>
                <span>Refunded</span>
                <span className={common.mono}>-{formatMoney(totals.refundedMinor, currency)}</span>
              </div>
            )}
            <div style={{ display: 'flex', justifyContent: 'space-between', fontWeight: 700 }}>
              <span>Balance Due</span>
              <span className={common.mono}>{formatMoney(totals.outstandingDueMinor, currency)}</span>
            </div>
          </div>
        </div>
      )}
    </Modal>
  );
}
