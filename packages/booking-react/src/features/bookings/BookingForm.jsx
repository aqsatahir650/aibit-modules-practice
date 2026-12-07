import React, { useMemo, useState } from 'react';
import { ChevronLeft, ChevronRight } from 'lucide-react';
import { useBookingContext } from '../../core/context/BookingContext.jsx';
import { BookingButton } from '../../shared/components/Primitives.jsx';
import { useBookingForm } from '../../shared/hooks/useBookingHooks.js';
import { DateSelector } from '../availability/DateSelector.jsx';
import { TimeSlotPicker } from '../availability/TimeSlotPicker.jsx';
import { CustomerDetailsForm } from '../customers/CustomerDetailsForm.jsx';
import { DynamicForm } from '../custom-fields/DynamicForm.jsx';
import { ResourceSelector } from '../resources/ResourceSelector.jsx';
import { ServiceSelector } from '../services/ServiceSelector.jsx';
import { BookingConfirmation } from './BookingConfirmation.jsx';
import { BookingSummary } from './BookingSummary.jsx';

export function BookingForm({
  initialServiceId = null,
  steps: propSteps = null,
  onBookingCreated = null,
  onViewMyBookings = null,
  className = '',
}) {
  const { config, labels, isFeatureEnabled } = useBookingContext();
  const formState = useBookingForm({ initialServiceId, onBookingCreated });

  const visibleSteps = useMemo(() => {
    const rawSteps = propSteps || config.form?.steps || [
      { id: 'service', label: `Select ${labels.service}`, visible: true },
      { id: 'resource', label: `Select ${labels.resource}`, visible: true },
      { id: 'datetime', label: 'Date & Time', visible: true },
      { id: 'details', label: 'Your Details', visible: true },
      { id: 'review', label: 'Review & Confirm', visible: true },
    ];
    return rawSteps.filter((s) => {
      if (s.visible === false) return false;
      if (s.id === 'resource' && config.booking?.allowResourceSelection === false) return false;
      return true;
    });
  }, [propSteps, config.form?.steps, config.booking?.allowResourceSelection, labels.service, labels.resource]);

  const [stepIdx, setStepIdx] = useState(0);
  const currentStep = visibleSteps[stepIdx] || visibleSteps[0];

  if (formState.createdBooking) {
    return (
      <div className={className}>
        <BookingConfirmation
          booking={formState.createdBooking}
          onBookAnother={() => { formState.resetForm(); setStepIdx(0); }}
          onViewMyBookings={onViewMyBookings}
        />
      </div>
    );
  }

  const canProceed = () => {
    if (!currentStep) return false;
    if (currentStep.id === 'service') return Boolean(formState.selectedServiceId);
    if (currentStep.id === 'resource') {
      return config.booking?.requireResourceSelection ? Boolean(formState.selectedResourceId) : true;
    }
    if (currentStep.id === 'datetime') return Boolean(formState.selectedDate && formState.selectedSlot);
    return true;
  };

  const handleNext = () => {
    if (currentStep.id === 'details' && !formState.validateDetails()) {
      return;
    }
    setStepIdx((i) => Math.min(visibleSteps.length - 1, i + 1));
  };

  return (
    <div className={`space-y-6 ${className}`}>
      {/* Stepper Header */}
      <nav aria-label="Booking progress" className="booking-card p-3">
        <ol className="grid grid-cols-2 sm:grid-cols-5 gap-2">
          {visibleSteps.map((st, idx) => {
            const active = idx === stepIdx;
            const completed = idx < stepIdx;
            return (
              <li key={st.id}>
                <button
                  type="button"
                  disabled={idx > stepIdx}
                  onClick={() => idx <= stepIdx && setStepIdx(idx)}
                  className="w-full text-left px-3 py-2 text-xs font-medium transition-colors flex items-center gap-2 disabled:opacity-50"
                  style={{
                    borderRadius: 'var(--booking-button-radius)',
                    backgroundColor: active ? 'var(--booking-primary)' : completed ? 'var(--booking-surface-muted)' : 'transparent',
                    color: active ? '#ffffff' : 'var(--booking-text)',
                  }}
                >
                  <span className="booking-tabular font-semibold">{idx + 1}.</span>
                  <span className="truncate">{st.label}</span>
                </button>
              </li>
            );
          })}
        </ol>
      </nav>

      {/* Active Step Body */}
      <div className="booking-card p-6 space-y-5">
        {currentStep?.id === 'service' && (
          <div className="space-y-4">
            <h2 className="text-lg font-semibold">Choose a {labels.service}</h2>
            <ServiceSelector
              services={formState.services}
              selectedServiceId={formState.selectedServiceId}
              loading={formState.servicesLoading}
              onSelect={(id) => formState.setSelectedServiceId(id)}
            />
          </div>
        )}

        {currentStep?.id === 'resource' && (
          <div className="space-y-4">
            <h2 className="text-lg font-semibold">Choose a {labels.resource}</h2>
            <ResourceSelector
              resources={formState.resources}
              selectedResourceId={formState.selectedResourceId}
              loading={formState.resourcesLoading}
              allowAny={!config.booking?.requireResourceSelection}
              onSelect={(id) => formState.setSelectedResourceId(id)}
            />
          </div>
        )}

        {currentStep?.id === 'datetime' && (
          <div className="space-y-6">
            <h2 className="text-lg font-semibold">Select Date & Time</h2>
            <DateSelector
              selectedDate={formState.selectedDate}
              onChange={(d) => formState.setSelectedDate(d)}
            />
            <div className="space-y-2.5">
              <div className="flex items-center justify-between">
                <span className="text-sm font-medium">Available Slots</span>
                <span className="text-xs" style={{ color: 'var(--booking-text-secondary)' }}>
                  Timezone: {config.regional?.timezone}
                </span>
              </div>
              <TimeSlotPicker
                slots={formState.slots}
                selectedSlot={formState.selectedSlot}
                onSelect={(s) => formState.setSelectedSlot(s)}
                loading={formState.slotsLoading}
                error={formState.slotsError}
              />
            </div>
          </div>
        )}

        {currentStep?.id === 'details' && (
          <div className="space-y-6">
            <h2 className="text-lg font-semibold">{labels.customer} Information</h2>
            <CustomerDetailsForm
              customer={formState.customer}
              onChange={formState.setCustomer}
              notes={formState.notes}
              onNotesChange={formState.setNotes}
              errors={formState.validationErrors}
            />
            {isFeatureEnabled('customFields') && formState.customFields.length > 0 && (
              <div className="pt-4 border-t" style={{ borderColor: 'var(--booking-border)' }}>
                <DynamicForm
                  fields={formState.customFields}
                  values={formState.customValues}
                  onChange={formState.setCustomValues}
                  errors={formState.validationErrors}
                />
              </div>
            )}
          </div>
        )}

        {currentStep?.id === 'review' && (
          <div className="space-y-5">
            <h2 className="text-lg font-semibold">Review & Confirm</h2>
            <BookingSummary
              service={formState.selectedService}
              resource={formState.selectedResource}
              date={formState.selectedDate}
              slot={formState.selectedSlot}
              customer={formState.customer}
              customFields={formState.customFields}
              customValues={formState.customValues}
            />
            {formState.submitError && (
              <p className="text-sm font-medium" style={{ color: 'var(--booking-danger)' }}>
                {formState.submitError}
              </p>
            )}
          </div>
        )}

        {/* Step Navigation */}
        <div
          className="flex items-center justify-between pt-4 border-t"
          style={{ borderColor: 'var(--booking-border)' }}
        >
          <BookingButton
            variant="secondary"
            disabled={stepIdx === 0}
            onClick={() => setStepIdx((i) => Math.max(0, i - 1))}
          >
            <ChevronLeft className="w-4 h-4" />
            <span>Back</span>
          </BookingButton>

          {stepIdx < visibleSteps.length - 1 ? (
            <BookingButton disabled={!canProceed()} onClick={handleNext}>
              <span>Continue</span>
              <ChevronRight className="w-4 h-4" />
            </BookingButton>
          ) : (
            <BookingButton loading={formState.submitting} onClick={formState.submitBooking}>
              <span>{labels.confirmBooking || 'Confirm Booking'}</span>
            </BookingButton>
          )}
        </div>
      </div>
    </div>
  );
}
