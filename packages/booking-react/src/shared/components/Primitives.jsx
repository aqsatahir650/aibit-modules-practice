import React, { useEffect } from 'react';
import { X, AlertCircle, CheckCircle2, Clock, Ban, XCircle, HelpCircle } from 'lucide-react';
import { useBookingContext } from '../../core/context/BookingContext.jsx';

export function BookingButton({
  variant = 'primary',
  children,
  className = '',
  disabled = false,
  loading = false,
  type = 'button',
  ...props
}) {
  const { components } = useBookingContext();
  if (components?.Button) {
    const CustomButton = components.Button;
    return (
      <CustomButton variant={variant} disabled={disabled || loading} loading={loading} type={type} className={className} {...props}>
        {children}
      </CustomButton>
    );
  }

  const baseCls =
    variant === 'danger'
      ? 'text-white transition-colors'
      : variant === 'secondary'
        ? 'booking-btn-secondary'
        : 'booking-btn-primary';

  const dangerStyle =
    variant === 'danger'
      ? {
          backgroundColor: 'var(--booking-danger)',
          borderRadius: 'var(--booking-button-radius)',
          minHeight: 'var(--booking-btn-height)',
        }
      : {};

  return (
    <button
      type={type}
      disabled={disabled || loading}
      className={`inline-flex items-center justify-center gap-2 px-4 py-2 text-sm whitespace-nowrap shrink-0 disabled:opacity-50 disabled:cursor-not-allowed ${baseCls} ${className}`}
      style={dangerStyle}
      {...props}
    >
      {loading ? 'Processing...' : children}
    </button>
  );
}

export function BookingInput({ label, error, helpText, id, className = '', ...props }) {
  const { components } = useBookingContext();
  if (components?.Input) {
    const CustomInput = components.Input;
    return <CustomInput label={label} error={error} helpText={helpText} id={id} className={className} {...props} />;
  }

  return (
    <div className="flex flex-col gap-1.5">
      {label && (
        <label htmlFor={id} className="text-sm font-medium" style={{ color: 'var(--booking-text)' }}>
          {label}
          {props.required && <span className="ml-1" style={{ color: 'var(--booking-danger)' }}>*</span>}
        </label>
      )}
      <input
        id={id}
        className={`booking-input w-full px-3 py-2 text-sm ${className}`}
        aria-invalid={Boolean(error)}
        {...props}
      />
      {helpText && !error && (
        <p className="text-xs" style={{ color: 'var(--booking-text-secondary)' }}>{helpText}</p>
      )}
      {error && (
        <p className="text-xs" style={{ color: 'var(--booking-danger)' }}>{error}</p>
      )}
    </div>
  );
}

export function BookingStatusBadge({ status }) {
  const { config, components } = useBookingContext();
  if (components?.StatusBadge) {
    const CustomBadge = components.StatusBadge;
    return <CustomBadge status={status} />;
  }

  const statusMeta = config?.statuses?.[status] || { label: status, color: 'var(--booking-secondary)' };
  const icons = {
    confirmed: CheckCircle2,
    pending: Clock,
    cancelled: XCircle,
    completed: CheckCircle2,
    rejected: Ban,
    no_show: HelpCircle,
  };
  const Icon = icons[status] || AlertCircle;

  return (
    <span
      className="inline-flex items-center gap-1.5 text-xs font-medium whitespace-nowrap"
      style={{ color: statusMeta.color }}
    >
      <Icon className="w-3.5 h-3.5 shrink-0" aria-hidden="true" />
      <span>{statusMeta.label || status}</span>
    </span>
  );
}

export function BookingModal({ open, onClose, title, children, maxWidth = 'max-w-lg' }) {
  useEffect(() => {
    if (!open) return undefined;
    const onKey = (e) => {
      if (e.key === 'Escape') onClose?.();
    };
    window.addEventListener('keydown', onKey);
    return () => window.removeEventListener('keydown', onKey);
  }, [open, onClose]);

  if (!open) return null;

  return (
    <div
      className="fixed inset-0 z-50 flex items-center justify-center p-4 bg-slate-950/50 backdrop-blur-[1px]"
      role="dialog"
      aria-modal="true"
      aria-label={title}
      onClick={(e) => {
        if (e.target === e.currentTarget) onClose?.();
      }}
    >
      <div
        className={`w-full ${maxWidth} max-h-[90vh] flex flex-col border overflow-hidden`}
        style={{
          backgroundColor: 'var(--booking-surface)',
          borderColor: 'var(--booking-border)',
          borderRadius: 'var(--booking-modal-radius)',
          boxShadow: 'var(--booking-modal-shadow)',
          color: 'var(--booking-text)',
        }}
      >
        <div
          className="flex items-center justify-between px-6 py-4 border-b"
          style={{ borderColor: 'var(--booking-border)' }}
        >
          <h3 className="text-base font-semibold">{title}</h3>
          <button
            type="button"
            onClick={onClose}
            aria-label="Close modal"
            className="p-1.5 rounded-md hover:opacity-80"
            style={{ color: 'var(--booking-text-secondary)' }}
          >
            <X className="w-4 h-4" />
          </button>
        </div>
        <div className="p-6 overflow-y-auto">{children}</div>
      </div>
    </div>
  );
}

export function SkeletonList({ rows = 4 }) {
  return (
    <div className="space-y-3" aria-busy="true" aria-label="Loading">
      {Array.from({ length: rows }).map((_, idx) => (
        <div
          key={idx}
          className="h-12 w-full animate-pulse rounded-lg"
          style={{ backgroundColor: 'var(--booking-surface-muted)' }}
        />
      ))}
    </div>
  );
}

export function EmptyState({ title, description, action = null }) {
  return (
    <div
      className="flex flex-col items-center justify-center text-center py-12 px-6 border border-dashed"
      style={{
        borderColor: 'var(--booking-border)',
        borderRadius: 'var(--booking-card-radius)',
        backgroundColor: 'var(--booking-surface)',
      }}
    >
      <p className="text-base font-semibold" style={{ color: 'var(--booking-text)' }}>{title}</p>
      {description && (
        <p className="mt-1.5 text-sm max-w-md" style={{ color: 'var(--booking-text-secondary)' }}>
          {description}
        </p>
      )}
      {action && <div className="mt-4">{action}</div>}
    </div>
  );
}
