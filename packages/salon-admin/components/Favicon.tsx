'use client';

import { useEffect } from 'react';

export function Favicon() {
  useEffect(() => {
    // Remove any existing favicon links
    const existingLinks = document.querySelectorAll('link[rel="icon"], link[rel="apple-touch-icon"]');
    existingLinks.forEach((link) => link.remove());

    const appendIcon = (attrs: Record<string, string>) => {
      const link = document.createElement('link');
      Object.entries(attrs).forEach(([key, value]) => link.setAttribute(key, value));
      document.head.appendChild(link);
    };

    // Default / ICO for address-bar & search results
    appendIcon({ rel: 'icon', href: '/favicon.ico', sizes: 'any' });
    appendIcon({ rel: 'icon', type: 'image/png', sizes: '32x32', href: '/favicon-32x32.png' });
    appendIcon({ rel: 'icon', type: 'image/png', sizes: '16x16', href: '/favicon-16x16.png' });

    // Theme-aware PNGs (GlamAppoint mark)
    appendIcon({
      rel: 'icon',
      type: 'image/png',
      href: '/favicon-light.png',
      media: '(prefers-color-scheme: light)',
    });
    appendIcon({
      rel: 'icon',
      type: 'image/png',
      href: '/favicon-dark.png',
      media: '(prefers-color-scheme: dark)',
    });

    appendIcon({
      rel: 'apple-touch-icon',
      sizes: '180x180',
      href: '/apple-touch-icon.png',
    });
  }, []);

  return null;
}
