'use strict';

const fs = require('node:fs');
const path = require('node:path');

const MODULE_DESTINATION = 'src/modules/universal-booking';

function writeFile(file, contents) {
    fs.mkdirSync(path.dirname(file), { recursive: true });
    fs.writeFileSync(file, contents);
}

function importPathFor(fromFile, frontendDir) {
    const target = path.join(
        frontendDir,
        ...MODULE_DESTINATION.split('/')
    );
    let relative = path
        .relative(path.dirname(fromFile), target)
        .split(path.sep)
        .join('/');
    if (!relative.startsWith('.')) {
        relative = `./${relative}`;
    }
    return relative;
}

function pageSource(kind, { includeAdmin, includeStaff, backendUrl, importPath }) {
    const names = [
        'BookingProvider',
        'BookingWizard',
        'CustomerBookingsPortal',
        'RouterAdapterProvider',
        'createNextRouterAdapter',
        'createBookingAuthAdapter',
        'resolveBookingEnv'
    ];
    if (includeAdmin) {
        names.push('AdminPanel');
    }
    if (includeStaff) {
        names.push('StaffPortal');
    }

    const screen = kind === 'bookings'
        ? '<CustomerBookingsPortal />'
        : kind === 'admin'
            ? '<AdminPanel />'
            : kind === 'staff'
                ? '<StaffPortal />'
                : '<BookingWizard />';

    return `'use client';

import { Suspense } from 'react';
import Link from 'next/link';
import { usePathname, useRouter, useSearchParams } from 'next/navigation';
import { ${names.join(', ')} } from '${importPath}';

function UniversalBookingPage() {
  const router = useRouter();
  const pathname = usePathname();
  const searchParams = useSearchParams();
  const env = resolveBookingEnv({ apiBaseUrl: ${JSON.stringify(backendUrl || '')} || undefined });
  const adapter = createNextRouterAdapter({ NextLink: Link, router, pathname, searchParams });
  const authAdapter = createBookingAuthAdapter({
    getCurrentUser: () => (typeof window !== 'undefined' ? (window.__AIBIT_USER__ || null) : null),
    getHeaders: () => (typeof window !== 'undefined' ? (window.__AIBIT_AUTH_HEADERS__ || {}) : {})
  });

  return (
    <RouterAdapterProvider adapter={adapter}>
      <BookingProvider apiBaseUrl={env.apiBaseUrl} authAdapter={authAdapter}>
        ${screen}
      </BookingProvider>
    </RouterAdapterProvider>
  );
}

export default function UniversalBookingRoute() {
  return (
    <Suspense fallback={null}>
      <UniversalBookingPage />
    </Suspense>
  );
}
`;
}

function applyNextUniversalBookingIntegration(frontendDir, options = {}, { apply = false } = {}) {
    const appDir = fs.existsSync(path.join(frontendDir, 'app'))
        ? path.join(frontendDir, 'app')
        : path.join(frontendDir, 'src', 'app');
    const includeAdmin = options.features?.['booking-admin'] !== false;
    const includeStaff = options.features?.['staff-portal'] === true;
    const pages = [
        ['book', 'book'],
        ['bookings', 'bookings']
    ];
    if (includeAdmin) {
        pages.push(['admin', 'admin']);
    }
    if (includeStaff) {
        pages.push(['staff', 'staff']);
    }

    const files = [];
    if (apply) {
        for (const [route, kind] of pages) {
            const file = path.join(appDir, route, 'page.jsx');
            writeFile(file, pageSource(kind, {
                includeAdmin,
                includeStaff,
                backendUrl: options.backendUrl,
                importPath: importPathFor(file, frontendDir)
            }));
            files.push(file);
        }
    }

    return {
        applied: apply,
        complete: true,
        files
    };
}

module.exports = {
    applyNextUniversalBookingIntegration
};
