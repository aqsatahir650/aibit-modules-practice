'use client';

import React, { useCallback, useEffect, useMemo, useState } from 'react';
import common from '../../booking/styles/common.module.css';
import staffStyles from '../styles/staff.module.css';
import { useBookingContext } from '../../booking/context/BookingProvider.jsx';
import { formatDateTime, formatMoney, statusDisplay } from '../../booking/utils/formatters.js';
import { EmptyState } from '../../booking/components/ui/MediaFrame.jsx';
import { ConfirmDialog } from '../../booking/components/ui/ConfirmDialog.jsx';
import { PageHeader } from '../../booking/components/ui/PageHeader.jsx';
import { createStaffApiClient } from '../services/staffApiClient.js';

const STAFF_PORTAL_ROLES = ['staff', 'admin', 'super_admin', 'branch_admin', 'branch_manager'];

function canAccessStaffPortal(userAccess) {
  if (!userAccess) return false;
  const permissions = Array.isArray(userAccess.permissions) ? userAccess.permissions : [];
  const roles = Array.isArray(userAccess.roles) ? userAccess.roles : [];
  return Boolean(
    userAccess.isSuperAdmin ||
      permissions.includes('*') ||
      permissions.includes('booking:staff') ||
      roles.some((role) => STAFF_PORTAL_ROLES.includes(role))
  );
}

export function StaffPortal() {
  const { api, notify, config, loadingConfig, configError } = useBookingContext();
  const staffApi = useMemo(() => createStaffApiClient(api), [api]);
  const userAccess = config?.userAccess || null;
  const staffAccessGranted = canAccessStaffPortal(userAccess);

  const [tab, setTab] = useState('today'); // today | upcoming | completed | timeoff | profile
  const [staffProfile, setStaffProfile] = useState(null);
  const [appointments, setAppointments] = useState([]);
  const [summary, setSummary] = useState(null);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState(null);

  const [noteTarget, setNoteTarget] = useState(null);
  const [noteText, setNoteText] = useState('');
  const [timeOffForm, setTimeOffForm] = useState({
    start_date: new Date(Date.now() + 7 * 86400000).toISOString().slice(0, 10),
    end_date: new Date(Date.now() + 7 * 86400000).toISOString().slice(0, 10),
    reason: '',
  });
  const [noShowTarget, setNoShowTarget] = useState(null);
  const [confirmTarget, setConfirmTarget] = useState(null);

  const loadSchedule = useCallback(async () => {
    if (!staffAccessGranted) {
      setLoading(false);
      return;
    }
    setLoading(true);
    setError(null);
    try {
      const [data, sum] = await Promise.all([
        staffApi.getSchedule(),
        staffApi.getSummary().catch(() => null),
      ]);
      setStaffProfile(data.staff);
      setAppointments(data.appointments || []);
      setSummary(sum);
    } catch (err) {
      setError(err.message);
    } finally {
      setLoading(false);
    }
  }, [staffApi, staffAccessGranted]);

  useEffect(() => {
    if (loadingConfig) {
      setLoading(true);
      return;
    }
    if (configError) {
      setLoading(false);
      setError(configError);
      return;
    }
    if (!userAccess) {
      setLoading(false);
      setError('Authentication required.');
      return;
    }
    if (!staffAccessGranted) {
      setLoading(false);
      setError('Missing required permission: booking:staff');
      return;
    }
    loadSchedule();
  }, [loadSchedule, loadingConfig, configError, userAccess, staffAccessGranted]);

  const handleStatusChange = async (bookingId, status) => {
    try {
      await staffApi.updateStatus(bookingId, status);
      notify(`Appointment updated to ${status.replace('_', ' ')}.`, 'success');
      loadSchedule();
    } catch (err) {
      notify(err.message, 'error');
    }
  };

  const handleItemStatusChange = async (bookingId, itemId, status) => {
    try {
      await staffApi.updateItemStatus(bookingId, itemId, { status });
      notify(`Visit item marked ${status.replace('_', ' ')}.`, 'success');
      loadSchedule();
    } catch (err) {
      notify(err.message, 'error');
    }
  };

  const todayStr = new Date().toISOString().slice(0, 10);
  const todaysAppts = appointments.filter((a) => String(a.start_at).slice(0, 10) === todayStr);
  const upcomingAppts = appointments.filter((a) => !['cancelled', 'completed', 'no_show', 'rejected'].includes(a.status));
  const completedAppts = appointments.filter((a) => a.status === 'completed');

  if (loading) {
    return (
      <div className={staffStyles.staffShell}>
        <div className={common.skeleton} style={{ height: 100, marginBottom: 20 }} />
        <div className={common.skeleton} style={{ height: 240 }} />
      </div>
    );
  }

  if (error) {
    return (
      <div className={staffStyles.staffShell}>
        <EmptyState title="Staff portal access required" description={error} actionLabel="Retry" onAction={loadSchedule} />
      </div>
    );
  }

  const displayed = tab === 'today' ? todaysAppts : tab === 'completed' ? completedAppts : upcomingAppts;

  return (
    <div className={staffStyles.staffShell}>
      <PageHeader
        headingTag="h1"
        title={staffProfile ? `${staffProfile.display_name} · Staff Workspace` : 'Staff Workspace'}
        description={staffProfile?.title || 'Manage assigned appointments, check-ins, notes, and schedule availability.'}
        actions={
          <div className={common.segmented}>
            <button type="button" className={`${common.segmentBtn} ${tab === 'today' ? common.segmentBtnActive : ''}`} onClick={() => setTab('today')}>
              Today ({todaysAppts.length})
            </button>
            <button type="button" className={`${common.segmentBtn} ${tab === 'upcoming' ? common.segmentBtnActive : ''}`} onClick={() => setTab('upcoming')}>
              Upcoming ({upcomingAppts.length})
            </button>
            <button type="button" className={`${common.segmentBtn} ${tab === 'completed' ? common.segmentBtnActive : ''}`} onClick={() => setTab('completed')}>
              Completed ({completedAppts.length})
            </button>
            <button type="button" className={`${common.segmentBtn} ${tab === 'timeoff' ? common.segmentBtnActive : ''}`} onClick={() => setTab('timeoff')}>
              Leave &amp; Availability
            </button>
            <button type="button" className={`${common.segmentBtn} ${tab === 'profile' ? common.segmentBtnActive : ''}`} onClick={() => setTab('profile')}>
              Schedule &amp; Profile
            </button>
          </div>
        }
      />

      <div className={staffStyles.kpiStrip}>
        <div className={staffStyles.kpiCard}>
          <div className={staffStyles.kpiLabel}>Upcoming</div>
          <div className={staffStyles.kpiValue}>{summary?.upcoming ?? summary?.upcomingCount ?? upcomingAppts.length}</div>
        </div>
        <div className={staffStyles.kpiCard}>
          <div className={staffStyles.kpiLabel}>Waiting / Checked In</div>
          <div className={staffStyles.kpiValue}>
            {summary?.waiting ??
              (summary?.waitingCount !== undefined || summary?.checkedInCount !== undefined
                ? (summary?.waitingCount || 0) + (summary?.checkedInCount || 0)
                : appointments.filter((a) => ['waiting', 'checked_in'].includes(a.status)).length)}
          </div>
        </div>
        <div className={staffStyles.kpiCard}>
          <div className={staffStyles.kpiLabel}>In Progress</div>
          <div className={staffStyles.kpiValue}>
            {summary?.inProgress ?? summary?.inProgressCount ?? appointments.filter((a) => a.status === 'in_progress').length}
          </div>
        </div>
        <div className={staffStyles.kpiCard}>
          <div className={staffStyles.kpiLabel}>Completed</div>
          <div className={staffStyles.kpiValue}>
            {summary?.completed ?? summary?.completedCount ?? appointments.filter((a) => a.status === 'completed').length}
          </div>
        </div>
        {summary?.commissionEnabled && (
          <div className={staffStyles.kpiCard}>
            <div className={staffStyles.kpiLabel}>
              Est. Commission ({((Number(summary.commissionBps || 0)) / 100).toFixed(1).replace(/\.0$/, '')}%)
            </div>
            <div className={staffStyles.kpiValue}>
              {formatMoney(summary.estimatedCommissionMinor || 0, appointments[0]?.currency || 'USD')}
            </div>
          </div>
        )}
      </div>

      {tab === 'timeoff' ? (
        <div style={{ display: 'grid', gridTemplateColumns: 'repeat(auto-fit, minmax(300px, 1fr))', gap: 20 }}>
          <form
            className={common.card}
            style={{ padding: 24 }}
            onSubmit={async (e) => {
              e.preventDefault();
              try {
                await staffApi.requestTimeOff(timeOffForm);
                notify('Availability change / time-off request submitted.', 'success');
                setTimeOffForm((p) => ({ ...p, reason: '' }));
                loadSchedule();
              } catch (err) {
                notify(err.message, 'error');
              }
            }}
          >
            <h2 className={common.title} style={{ fontSize: '1.125rem', marginBottom: 14 }}>Request Time Off</h2>
            <div style={{ display: 'grid', gridTemplateColumns: '1fr 1fr', gap: 12, marginBottom: 12 }}>
              <div className={common.fieldGroup}>
                <label className={common.label} htmlFor="st-from">Start Date</label>
                <input
                  id="st-from"
                  type="date"
                  className={common.input}
                  value={timeOffForm.start_date}
                  onChange={(e) => setTimeOffForm((p) => ({ ...p, start_date: e.target.value }))}
                />
              </div>
              <div className={common.fieldGroup}>
                <label className={common.label} htmlFor="st-to">End Date</label>
                <input
                  id="st-to"
                  type="date"
                  className={common.input}
                  value={timeOffForm.end_date}
                  onChange={(e) => setTimeOffForm((p) => ({ ...p, end_date: e.target.value }))}
                />
              </div>
            </div>
            <div className={common.fieldGroup} style={{ marginBottom: 16 }}>
              <label className={common.label} htmlFor="st-reason">Reason</label>
              <input
                id="st-reason"
                className={common.input}
                value={timeOffForm.reason}
                onChange={(e) => setTimeOffForm((p) => ({ ...p, reason: e.target.value }))}
                placeholder="Personal leave / training..."
              />
            </div>
            <button type="submit" className={common.btnPrimary}>Submit Request</button>
          </form>

          <div className={common.card} style={{ padding: 24 }}>
            <h2 className={common.title} style={{ fontSize: '1.125rem', marginBottom: 14 }}>Time-Off Requests & Approval Status</h2>
            {(staffProfile?.timeOff || []).length === 0 ? (
              <p className={common.subtitle}>No leave or time-off requests on record.</p>
            ) : (
              <div style={{ display: 'flex', flexDirection: 'column', gap: 10 }}>
                {(staffProfile.timeOff || []).map((to, idx) => (
                  <div
                    key={to.id || idx}
                    style={{
                      display: 'flex',
                      justifyContent: 'space-between',
                      alignItems: 'center',
                      gap: 10,
                      padding: '8px 0',
                      borderBottom: '1px solid var(--ub-border)',
                      fontSize: '0.875rem',
                    }}
                  >
                    <div>
                      <div className={common.mono} style={{ fontSize: '0.8125rem' }}>
                        {String(to.start_date || to.start_at || '').slice(0, 10)} → {String(to.end_date || to.end_at || '').slice(0, 10)}
                      </div>
                      {to.reason && <div style={{ color: 'var(--ub-text-muted)', fontSize: '0.8125rem' }}>{to.reason}</div>}
                    </div>
                    <span className={common.statusText}>{String(to.status || 'pending').replace(/_/g, ' ')}</span>
                  </div>
                ))}
              </div>
            )}
          </div>
        </div>
      ) : tab === 'profile' ? (
        <div style={{ display: 'grid', gridTemplateColumns: 'repeat(auto-fit, minmax(300px, 1fr))', gap: 20 }}>
          <div className={common.card} style={{ padding: 24 }}>
            <h2 className={common.title} style={{ fontSize: '1.125rem', marginBottom: 14 }}>Provider Profile</h2>
            <div style={{ display: 'flex', flexDirection: 'column', gap: 10, fontSize: '0.875rem' }}>
              <div><strong>Name:</strong> {staffProfile?.display_name || '—'}</div>
              <div><strong>Title / Role:</strong> {staffProfile?.title || '—'}</div>
              <div><strong>Email:</strong> {staffProfile?.email || '—'}</div>
              {staffProfile?.phone && <div><strong>Phone:</strong> {staffProfile.phone}</div>}
              <div><strong>Status:</strong> {staffProfile?.is_active ? 'Active' : 'Inactive'}</div>
              {summary?.commissionEnabled && (
                <div>
                  <strong>Commission Rate:</strong>{' '}
                  {((Number(summary.commissionBps || 0)) / 100).toFixed(1).replace(/\.0$/, '')}%
                </div>
              )}
              {staffProfile?.bio && (
                <p style={{ margin: '6px 0 0', color: 'var(--ub-text-muted)' }}>{staffProfile.bio}</p>
              )}
            </div>
          </div>

          <div className={common.card} style={{ padding: 24 }}>
            <h2 className={common.title} style={{ fontSize: '1.125rem', marginBottom: 14 }}>Assigned Weekly Shifts & Breaks</h2>
            {(staffProfile?.shifts || []).length === 0 ? (
              <p className={common.subtitle}>No shift schedule assigned yet.</p>
            ) : (
              <div style={{ display: 'flex', flexDirection: 'column', gap: 8 }}>
                {(staffProfile.shifts || []).map((sh, idx) => {
                  const dayNames = ['Sun', 'Mon', 'Tue', 'Wed', 'Thu', 'Fri', 'Sat'];
                  return (
                    <div
                      key={sh.id || idx}
                      style={{
                        display: 'flex',
                        justifyContent: 'space-between',
                        padding: '8px 0',
                        borderBottom: '1px solid var(--ub-border)',
                        fontSize: '0.875rem',
                      }}
                    >
                      <span style={{ fontWeight: 600 }}>{dayNames[Number(sh.day_of_week)] || `Day ${sh.day_of_week}`}</span>
                      <span className={common.mono}>
                        {String(sh.start_time || '').slice(0, 5)} – {String(sh.end_time || '').slice(0, 5)}
                      </span>
                    </div>
                  );
                })}
              </div>
            )}
            {(staffProfile?.breaks || []).length > 0 && (
              <div style={{ marginTop: 18 }}>
                <h3 style={{ margin: '0 0 8px', fontSize: '0.9375rem' }}>Scheduled Breaks</h3>
                {(staffProfile.breaks || []).map((br, idx) => (
                  <div
                    key={br.id || idx}
                    style={{
                      display: 'flex',
                      justifyContent: 'space-between',
                      padding: '6px 0',
                      borderBottom: '1px solid var(--ub-border)',
                      fontSize: '0.8125rem',
                    }}
                  >
                    <span>{br.label || 'Break'}</span>
                    <span className={common.mono}>
                      {String(br.start_time || '').slice(0, 5)} – {String(br.end_time || '').slice(0, 5)}
                    </span>
                  </div>
                ))}
              </div>
            )}
          </div>
        </div>
      ) : displayed.length === 0 ? (
        <EmptyState
          title={
            tab === 'today'
              ? 'No appointments scheduled today'
              : tab === 'completed'
              ? 'No completed assignments yet'
              : 'No upcoming appointments'
          }
          description="Your assigned bookings will appear here automatically."
        />
      ) : (
        <div className={staffStyles.apptList}>
          {displayed.map((bk) => {
            const st = statusDisplay(bk.status);
            const firstItem = bk.items?.[0];
            return (
              <div key={bk.id} className={staffStyles.apptCard}>
                <div>
                  <div className={common.metaLine} style={{ marginBottom: 4 }}>
                    <span className={common.mono}>{bk.reference_code}</span>
                    <span aria-hidden="true">·</span>
                    <span className={common.statusText}>{st.label}</span>
                    <span aria-hidden="true">·</span>
                    <span>{formatDateTime(bk.start_at, bk.timezone)}</span>
                  </div>
                  <div style={{ fontWeight: 600 }}>
                    {bk.customer_first_name} {bk.customer_last_name} — {(bk.items || []).map((i) => i.service_name_snapshot).join(', ')}
                  </div>
                  <div className={common.metaLine} style={{ marginTop: 4 }}>
                    <span>{bk.customer_email}</span>
                    {bk.service_mode && bk.service_mode !== 'in_branch' && (
                      <>
                        <span aria-hidden="true">·</span>
                        <span>{bk.service_mode === 'mobile' ? 'Mobile Service' : 'Online'}</span>
                      </>
                    )}
                    {bk.variant_label && (
                      <>
                        <span aria-hidden="true">·</span>
                        <span>{bk.variant_label}</span>
                      </>
                    )}
                  </div>
                  {(bk.items || []).length > 1 && (
                    <div style={{ marginTop: 10, paddingTop: 10, borderTop: '1px solid var(--ub-border)', display: 'flex', flexDirection: 'column', gap: 6 }}>
                      {(bk.items || []).map((it) => {
                        const itStatus = statusDisplay(it.status || bk.status);
                        const canCompleteItem = !['completed', 'cancelled', 'no_show'].includes(it.status || '');
                        return (
                          <div key={it.id} style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', gap: 10, fontSize: '0.8125rem' }}>
                            <span>
                              <strong>{it.service_name_snapshot}</strong>{' '}
                              <span style={{ color: 'var(--ub-text-muted)' }}>· {itStatus.label}</span>
                            </span>
                            {canCompleteItem && (
                              <button
                                type="button"
                                className={common.btnSecondary}
                                style={{ padding: '4px 10px', fontSize: '0.75rem' }}
                                onClick={() => setConfirmTarget({
                                  type: 'item',
                                  bookingId: bk.id,
                                  itemId: it.id,
                                  status: 'completed',
                                  title: `Mark "${it.service_name_snapshot}" as completed?`,
                                  message: `This completes the service item for booking ${bk.reference_code}.`,
                                  confirmLabel: 'Complete Item',
                                })}
                              >
                                Complete Item
                              </button>
                            )}
                          </div>
                        );
                      })}
                    </div>
                  )}
                </div>

                <div style={{ display: 'flex', flexWrap: 'wrap', gap: 8 }}>
                  {bk.status === 'confirmed' && (
                    <button type="button" className={common.btnSecondary} onClick={() => handleStatusChange(bk.id, 'waiting')}>
                      Waiting
                    </button>
                  )}
                  {(bk.status === 'confirmed' || bk.status === 'waiting') && (
                    <button type="button" className={common.btnPrimary} onClick={() => handleStatusChange(bk.id, 'checked_in')}>
                      Check In
                    </button>
                  )}
                  {['confirmed', 'waiting', 'checked_in'].includes(bk.status) && (
                    <button type="button" className={common.btnSecondary} onClick={() => handleStatusChange(bk.id, 'in_progress')}>
                      Start
                    </button>
                  )}
                  {['confirmed', 'waiting', 'checked_in', 'in_progress'].includes(bk.status) && (
                    <button
                      type="button"
                      className={common.btnPrimary}
                      onClick={() => setConfirmTarget({
                        type: 'booking',
                        bookingId: bk.id,
                        status: 'completed',
                        title: `Mark ${bk.reference_code} as completed?`,
                        message: 'This finalizes the appointment and records completion in booking history.',
                        confirmLabel: 'Mark Completed',
                      })}
                    >
                      Complete
                    </button>
                  )}
                  {['confirmed', 'waiting', 'checked_in'].includes(bk.status) && (
                    <button type="button" className={common.btnDanger} onClick={() => setNoShowTarget(bk)}>
                      No-Show
                    </button>
                  )}
                  {firstItem && (
                    <button
                      type="button"
                      className={common.btnGhost}
                      onClick={() => {
                        setNoteTarget({ bookingId: bk.id, itemId: firstItem.id, ref: bk.reference_code });
                        setNoteText(firstItem.staff_notes || '');
                      }}
                    >
                      Notes
                    </button>
                  )}
                </div>
              </div>
            );
          })}
        </div>
      )}

      <ConfirmDialog
        open={Boolean(noShowTarget)}
        title={`Mark ${noShowTarget?.reference_code || ''} as No-Show?`}
        message="This records the customer as absent and updates booking history."
        confirmLabel="Mark No-Show"
        tone="danger"
        onConfirm={async () => {
          await handleStatusChange(noShowTarget.id, 'no_show');
          setNoShowTarget(null);
        }}
        onCancel={() => setNoShowTarget(null)}
      />

      <ConfirmDialog
        open={Boolean(confirmTarget)}
        title={confirmTarget?.title || 'Confirm status change?'}
        message={confirmTarget?.message || 'This updates the appointment status.'}
        confirmLabel={confirmTarget?.confirmLabel || 'Confirm'}
        tone="primary"
        onConfirm={async () => {
          if (confirmTarget.type === 'item') {
            await handleItemStatusChange(confirmTarget.bookingId, confirmTarget.itemId, confirmTarget.status);
          } else {
            await handleStatusChange(confirmTarget.bookingId, confirmTarget.status);
          }
          setConfirmTarget(null);
        }}
        onCancel={() => setConfirmTarget(null)}
      />

      {noteTarget && (
        <div className={common.modalBackdrop} role="dialog" aria-modal="true">
          <div className={common.modalPanel}>
            <h3 className={common.title} style={{ fontSize: '1.125rem', marginBottom: 10 }}>
              Appointment Notes ({noteTarget.ref})
            </h3>
            <textarea
              className={common.textarea}
              value={noteText}
              onChange={(e) => setNoteText(e.target.value)}
              placeholder="Internal staff appointment notes..."
            />
            <div style={{ display: 'flex', justifyContent: 'flex-end', gap: 10, marginTop: 16 }}>
              <button type="button" className={common.btnSecondary} onClick={() => setNoteTarget(null)}>
                Cancel
              </button>
              <button
                type="button"
                className={common.btnPrimary}
                onClick={async () => {
                  try {
                    await staffApi.saveItemNotes(noteTarget.bookingId, noteTarget.itemId, noteText);
                    notify('Notes saved.', 'success');
                    setNoteTarget(null);
                    loadSchedule();
                  } catch (err) {
                    notify(err.message, 'error');
                  }
                }}
              >
                Save Notes
              </button>
            </div>
          </div>
        </div>
      )}
    </div>
  );
}
