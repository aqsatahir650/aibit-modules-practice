'use client';

import React, { createContext, useContext } from 'react';

const defaultRouterAdapter = {
  Link: ({ href, children, className, onClick, ...rest }) => (
    <a href={href} className={className} onClick={onClick} {...rest}>
      {children}
    </a>
  ),
  navigate: (href) => {
    if (typeof window !== 'undefined') {
      window.location.assign(href);
    }
  },
  replace: (href) => {
    if (typeof window !== 'undefined') {
      window.location.replace(href);
    }
  },
  getPathname: () => (typeof window !== 'undefined' ? window.location.pathname : '/'),
  getSearchParam: (key) => {
    if (typeof window === 'undefined') return null;
    return new URLSearchParams(window.location.search).get(key);
  },
};

const RouterAdapterContext = createContext(defaultRouterAdapter);

export function RouterAdapterProvider({ adapter, children }) {
  const merged = adapter ? { ...defaultRouterAdapter, ...adapter } : defaultRouterAdapter;
  return <RouterAdapterContext.Provider value={merged}>{children}</RouterAdapterContext.Provider>;
}

export function useBookingRouter() {
  return useContext(RouterAdapterContext);
}
