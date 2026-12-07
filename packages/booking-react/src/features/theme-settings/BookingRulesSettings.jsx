import React, { useEffect, useState } from 'react';
import { Save } from 'lucide-react';
import { useBookingContext } from '../../core/context/BookingContext.jsx';
import { BookingButton, BookingInput } from '../../shared/components/Primitives.jsx';

export function BookingRulesSettings() {
  const { config, updateRuntimeConfig } = useBookingContext();
  const [booking, setBooking] = useState(config.booking || {});
  const [regional, setRegional] = useState(config.regional || {});
  const [saving, setSaving] = useState(false);

  useEffect(() => {
    setBooking(config.booking || {});
    setRegional(config.regional || {});
  }, [config]);

  const handleSave = async (e) => {
    e.preventDefault();
    setSaving(true);
    try {
      await updateRuntimeConfig({
        booking: {
          ...booking,
          slotIntervalMinutes: Number(booking.slotIntervalMinutes),
          defaultDurationMinutes: Number(booking.defaultDurationMinutes),
          bufferBeforeMinutes: Number(booking.bufferBeforeMinutes),
          bufferAfterMinutes: Number(booking.bufferAfterMinutes),
          minimumAdvanceMinutes: Number(booking.minimumAdvanceMinutes),
          maximumAdvanceDays: Number(booking.maximumAdvanceDays),
          cancellationDeadlineHours: Number(booking.cancellationDeadlineHours),
          rescheduleDeadlineHours: Number(booking.rescheduleDeadlineHours),
        },
        regional,
      });
    } finally {
      setSaving(false);
    }
  };

  return (
    <form onSubmit={handleSave} className="space-y-6">
      <div className="booking-card p-5 space-y-4">
        <h3 className="text-sm font-semibold">Scheduling & Policy Rules</h3>
        <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-4 gap-4">
          <BookingInput
            id="rule-interval"
            label="Slot Interval (min)"
            type="number"
            min={5}
            max={240}
            value={booking.slotIntervalMinutes ?? 30}
            onChange={(e) => setBooking({ ...booking, slotIntervalMinutes: e.target.value })}
          />
          <BookingInput
            id="rule-duration"
            label="Default Duration (min)"
            type="number"
            min={5}
            value={booking.defaultDurationMinutes ?? 60}
            onChange={(e) => setBooking({ ...booking, defaultDurationMinutes: e.target.value })}
          />
          <BookingInput
            id="rule-buf-before"
            label="Buffer Before (min)"
            type="number"
            min={0}
            value={booking.bufferBeforeMinutes ?? 0}
            onChange={(e) => setBooking({ ...booking, bufferBeforeMinutes: e.target.value })}
          />
          <BookingInput
            id="rule-buf-after"
            label="Buffer After (min)"
            type="number"
            min={0}
            value={booking.bufferAfterMinutes ?? 15}
            onChange={(e) => setBooking({ ...booking, bufferAfterMinutes: e.target.value })}
          />
          <BookingInput
            id="rule-min-adv"
            label="Minimum Notice (min)"
            type="number"
            min={0}
            value={booking.minimumAdvanceMinutes ?? 60}
            onChange={(e) => setBooking({ ...booking, minimumAdvanceMinutes: e.target.value })}
          />
          <BookingInput
            id="rule-max-adv"
            label="Max Advance Window (days)"
            type="number"
            min={1}
            max={730}
            value={booking.maximumAdvanceDays ?? 90}
            onChange={(e) => setBooking({ ...booking, maximumAdvanceDays: e.target.value })}
          />
          <BookingInput
            id="rule-cancel-dl"
            label="Cancellation Deadline (hrs)"
            type="number"
            min={0}
            value={booking.cancellationDeadlineHours ?? 24}
            onChange={(e) => setBooking({ ...booking, cancellationDeadlineHours: e.target.value })}
          />
          <BookingInput
            id="rule-resched-dl"
            label="Reschedule Deadline (hrs)"
            type="number"
            min={0}
            value={booking.rescheduleDeadlineHours ?? 12}
            onChange={(e) => setBooking({ ...booking, rescheduleDeadlineHours: e.target.value })}
          />
        </div>

        <div className="flex flex-wrap gap-6 pt-2 text-sm">
          <label className="inline-flex items-center gap-2 cursor-pointer">
            <input
              type="checkbox"
              checked={Boolean(booking.allowSameDayBooking)}
              onChange={(e) => setBooking({ ...booking, allowSameDayBooking: e.target.checked })}
            />
            <span>Allow Same-Day Booking</span>
          </label>
          <label className="inline-flex items-center gap-2 cursor-pointer">
            <input
              type="checkbox"
              checked={Boolean(booking.allowGuestBooking)}
              onChange={(e) => setBooking({ ...booking, allowGuestBooking: e.target.checked })}
            />
            <span>Allow Guest Booking</span>
          </label>
          <label className="inline-flex items-center gap-2 cursor-pointer">
            <input
              type="checkbox"
              checked={Boolean(booking.allowResourceSelection)}
              onChange={(e) => setBooking({ ...booking, allowResourceSelection: e.target.checked })}
            />
            <span>Allow Resource Selection</span>
          </label>
        </div>
      </div>

      <div className="booking-card p-5 space-y-4">
        <h3 className="text-sm font-semibold">Regional & Timezone Settings</h3>
        <div className="grid grid-cols-1 sm:grid-cols-3 gap-4">
          <div className="flex flex-col gap-1.5">
            <label htmlFor="reg-tz" className="text-sm font-medium">Business Timezone</label>
            <select
              id="reg-tz"
              value={regional.timezone || 'Asia/Karachi'}
              onChange={(e) => setRegional({ ...regional, timezone: e.target.value })}
              className="booking-input px-3 py-2 text-sm"
            >
              <option value="Asia/Karachi">Asia/Karachi (PKT)</option>
              <option value="UTC">UTC</option>
              <option value="America/New_York">America/New_York (EST/EDT)</option>
              <option value="Europe/London">Europe/London (GMT/BST)</option>
              <option value="Asia/Dubai">Asia/Dubai (GST)</option>
            </select>
          </div>
          <BookingInput
            id="reg-currency"
            label="Currency Code (ISO)"
            maxLength={3}
            value={regional.currency || 'PKR'}
            onChange={(e) => setRegional({ ...regional, currency: e.target.value.toUpperCase() })}
          />
          <div className="flex flex-col gap-1.5">
            <label htmlFor="reg-timefmt" className="text-sm font-medium">Time Format</label>
            <select
              id="reg-timefmt"
              value={regional.timeFormat || '12-hour'}
              onChange={(e) => setRegional({ ...regional, timeFormat: e.target.value })}
              className="booking-input px-3 py-2 text-sm"
            >
              <option value="12-hour">12-hour (AM/PM)</option>
              <option value="24-hour">24-hour</option>
            </select>
          </div>
        </div>
      </div>

      <div className="flex justify-end">
        <BookingButton type="submit" loading={saving}>
          <Save className="w-4 h-4" />
          <span>Save Rules & Regional Settings</span>
        </BookingButton>
      </div>
    </form>
  );
}
