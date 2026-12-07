import React from 'react';

export function DashboardWidget({ title, subtitle = null, action = null, children, className = '' }) {
  return (
    <section className={`booking-card p-5 flex flex-col gap-4 ${className}`}>
      <div className="flex items-start justify-between gap-4">
        <div>
          <h3 className="text-sm font-semibold">{title}</h3>
          {subtitle && (
            <p className="text-xs mt-0.5" style={{ color: 'var(--booking-text-secondary)' }}>
              {subtitle}
            </p>
          )}
        </div>
        {action && <div className="shrink-0">{action}</div>}
      </div>
      <div className="flex-1 min-h-0">{children}</div>
    </section>
  );
}
