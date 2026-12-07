import React, { useEffect, useState } from 'react';
import { Save } from 'lucide-react';
import { useBookingContext } from '../../core/context/BookingContext.jsx';
import { getFrontendFeatureManifest } from '../../feature-registry.js';
import { BookingButton, BookingInput } from '../../shared/components/Primitives.jsx';
import { BookingRulesSettings } from './BookingRulesSettings.jsx';

const TERMINOLOGY_PROFILES = [
  {
    id: 'generic',
    name: 'General Business',
    labels: {
      booking: 'Booking', bookings: 'Bookings', service: 'Service', services: 'Services',
      resource: 'Resource', resources: 'Resources', customer: 'Customer', customers: 'Customers',
      createBooking: 'Book Now',
    },
  },
  {
    id: 'consultation',
    name: 'Consultation Firm',
    labels: {
      booking: 'Consultation', bookings: 'Consultations', service: 'Consultation Type', services: 'Consultation Types',
      resource: 'Consultant', resources: 'Consultants', customer: 'Client', customers: 'Clients',
      createBooking: 'Book Consultation',
    },
  },
  {
    id: 'healthcare',
    name: 'Healthcare Clinic',
    labels: {
      booking: 'Appointment', bookings: 'Appointments', service: 'Treatment', services: 'Treatments',
      resource: 'Doctor', resources: 'Doctors', customer: 'Patient', customers: 'Patients',
      createBooking: 'Book Appointment',
    },
  },
];

export function BookingSettings() {
  const { config, features, labels, updateRuntimeConfig, notify } = useBookingContext();
  const [labelDraft, setLabelDraft] = useState(labels || {});
  const manifest = getFrontendFeatureManifest();

  useEffect(() => {
    setLabelDraft(labels || {});
  }, [labels]);

  const applyTerminologyProfile = async (profile) => {
    setLabelDraft((prev) => ({ ...prev, ...profile.labels }));
    await updateRuntimeConfig({ labels: { ...labels, ...profile.labels } });
    notify(`Applied "${profile.name}" terminology`, 'success');
  };

  return (
    <div className="space-y-8">
      <div>
        <h2 className="text-xl font-semibold">Booking Rules & Terminology</h2>
        <p className="text-sm" style={{ color: 'var(--booking-text-secondary)' }}>
          Configure industry terminology, operational policies, regional settings, and inspect active feature flags.
        </p>
      </div>

      {/* Industry Terminology Switcher */}
      <div className="booking-card p-5 space-y-4">
        <div className="flex flex-wrap items-center justify-between gap-3">
          <div>
            <h3 className="text-sm font-semibold">Configurable Business Terminology</h3>
            <p className="text-xs mt-0.5" style={{ color: 'var(--booking-text-secondary)' }}>
              Rename generic entities across the entire UI using one configuration change.
            </p>
          </div>
          <div className="flex flex-wrap gap-2">
            {TERMINOLOGY_PROFILES.map((p) => (
              <BookingButton key={p.id} variant="secondary" onClick={() => applyTerminologyProfile(p)}>
                {p.name}
              </BookingButton>
            ))}
          </div>
        </div>

        <div className="grid grid-cols-2 sm:grid-cols-4 gap-3 pt-2">
          {['booking', 'bookings', 'service', 'services', 'resource', 'resources', 'customer', 'createBooking'].map((key) => (
            <BookingInput
              key={key}
              id={`lbl-${key}`}
              label={key}
              value={labelDraft[key] || ''}
              onChange={(e) => setLabelDraft({ ...labelDraft, [key]: e.target.value })}
            />
          ))}
        </div>
        <div className="flex justify-end">
          <BookingButton onClick={() => updateRuntimeConfig({ labels: labelDraft })}>
            <Save className="w-4 h-4" />
            <span>Save Labels</span>
          </BookingButton>
        </div>
      </div>

      <BookingRulesSettings />

      {/* Feature Registry Status */}
      <div className="booking-card p-5 space-y-3">
        <h3 className="text-sm font-semibold">Active Feature Registry</h3>
        <p className="text-xs" style={{ color: 'var(--booking-text-secondary)' }}>
          Enforced authoritatively by the backend feature registry and booking.config.json.
        </p>
        <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-3 gap-2.5 pt-2">
          {manifest.features.map((f) => {
            const enabled = Boolean(features[f.id]);
            return (
              <div key={f.id} className="p-3 border flex items-center justify-between gap-2 text-xs" style={{ borderColor: 'var(--booking-border)', borderRadius: 'var(--booking-input-radius)' }}>
                <div>
                  <div className="font-semibold">{f.label}</div>
                  <div className="booking-mono opacity-70">{f.id}{f.required ? ' · Core' : ''}</div>
                </div>
                <span className="font-semibold" style={{ color: enabled ? 'var(--booking-success)' : 'var(--booking-text-secondary)' }}>
                  {enabled ? 'Enabled' : 'Disabled'}
                </span>
              </div>
            );
          })}
        </div>
      </div>
    </div>
  );
}
