export function validateClientRedirect(target, allowedOrigins = [], fallback = '/') {
  if (!target || typeof target !== 'string') return fallback;
  const trimmed = target.trim();
  if (trimmed.startsWith('/') && !trimmed.startsWith('//') && !trimmed.startsWith('/\\')) {
    return trimmed;
  }
  try {
    const parsed = new URL(trimmed);
    const currentOrigin = typeof window !== 'undefined' ? window.location.origin : '';
    const allowed = new Set([currentOrigin, ...allowedOrigins].filter(Boolean));
    if (allowed.has(parsed.origin)) {
      return parsed.toString();
    }
  } catch {
    return fallback;
  }
  return fallback;
}

export function createViteNavigationAdapter(navigateFn, getPathnameFn, getSearchFn) {
  return {
    push: (path) => navigateFn(path),
    replace: (path) => navigateFn(path, { replace: true }),
    getPathname: () => (getPathnameFn ? getPathnameFn() : window.location.pathname),
    getSearchParam: (key) => {
      const search = getSearchFn ? getSearchFn() : window.location.search;
      return new URLSearchParams(search).get(key);
    },
  };
}

export function createNextNavigationAdapter(router, pathname, searchParams) {
  return {
    push: (path) => router.push(path),
    replace: (path) => router.replace(path),
    getPathname: () => pathname || '/',
    getSearchParam: (key) => searchParams?.get?.(key) ?? null,
  };
}

export function createBrowserNavigationAdapter() {
  return {
    push: (path) => {
      if (typeof window !== 'undefined') {
        window.history.pushState({}, '', path);
        window.dispatchEvent(new PopStateEvent('popstate'));
      }
    },
    replace: (path) => {
      if (typeof window !== 'undefined') {
        window.history.replaceState({}, '', path);
        window.dispatchEvent(new PopStateEvent('popstate'));
      }
    },
    getPathname: () => (typeof window !== 'undefined' ? window.location.pathname : '/'),
    getSearchParam: (key) => (typeof window !== 'undefined' ? new URLSearchParams(window.location.search).get(key) : null),
  };
}
