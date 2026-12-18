import React, { createContext, useContext } from 'react';
import { createBrowserNavigationAdapter } from '../utils/adapters.js';

const RouterAdapterContext = createContext(null);

export function RouterAdapterProvider({ adapter, children }) {
  const value = adapter || createBrowserNavigationAdapter();
  return <RouterAdapterContext.Provider value={value}>{children}</RouterAdapterContext.Provider>;
}

export function useRouterAdapter() {
  const ctx = useContext(RouterAdapterContext);
  return ctx || createBrowserNavigationAdapter();
}
