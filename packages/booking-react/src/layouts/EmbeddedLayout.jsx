import React from 'react';

export function EmbeddedLayout({ children, className = '' }) {
  return (
    <div className={`w-full p-4 sm:p-6 ${className}`}>
      {children}
    </div>
  );
}
