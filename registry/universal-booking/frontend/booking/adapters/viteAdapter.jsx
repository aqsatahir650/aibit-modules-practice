import React from 'react';

/**
 * Adapter factory for React + Vite SPA applications (or React Router / state-based navigation).
 * @param {{ onNavigate?: (href: string, opts?: { replace?: boolean }) => void, currentPath?: string, queryString?: string }} [options]
 */
export function createViteRouterAdapter({ onNavigate, currentPath = '/', queryString = '' } = {}) {
  return {
    Link: ({ href, children, onClick, ...rest }) => (
      <a
        href={href}
        onClick={(e) => {
          if (onClick) onClick(e);
          if (!e.defaultPrevented && onNavigate) {
            e.preventDefault();
            onNavigate(href);
          }
        }}
        {...rest}
      >
        {children}
      </a>
    ),
    navigate: (href) => {
      if (onNavigate) {
        onNavigate(href);
      } else if (typeof window !== 'undefined') {
        window.history.pushState({}, '', href);
        window.dispatchEvent(new PopStateEvent('popstate'));
      }
    },
    replace: (href) => {
      if (onNavigate) {
        onNavigate(href, { replace: true });
      } else if (typeof window !== 'undefined') {
        window.history.replaceState({}, '', href);
        window.dispatchEvent(new PopStateEvent('popstate'));
      }
    },
    getPathname: () => (typeof window !== 'undefined' ? window.location.pathname : currentPath),
    getSearchParam: (key) => {
      const search = typeof window !== 'undefined' ? window.location.search : queryString;
      return new URLSearchParams(search).get(key);
    },
  };
}
