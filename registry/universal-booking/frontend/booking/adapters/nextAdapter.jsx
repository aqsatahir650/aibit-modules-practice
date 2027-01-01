'use client';

import React from 'react';

/**
 * Factory for Next.js App Router adapter.
 * Host Next.js app passes its own Link, router, pathname, and searchParams hooks/instances
 * so the portable booking module itself never imports 'next/link' or 'next/navigation' directly.
 */
export function createNextRouterAdapter({ NextLink, router, pathname, searchParams }) {
  return {
    Link: ({ href, children, ...rest }) => (
      <NextLink href={href} {...rest}>
        {children}
      </NextLink>
    ),
    navigate: (href) => router.push(href),
    replace: (href) => router.replace(href),
    getPathname: () => pathname || '/',
    getSearchParam: (key) => searchParams?.get?.(key) ?? null,
  };
}
