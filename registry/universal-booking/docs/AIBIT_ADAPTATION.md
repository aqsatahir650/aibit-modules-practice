# AiBit CLI & Registry Adaptation Guide

This module package is structured for zero-friction registration in the central **AiBit** CLI without shipping standalone CLI code inside the package itself.

## 1. Copying Module Assets

- **Backend**: Copy `universal-booking/server/src/modules/booking/` into `<host-backend>/src/modules/booking/`.
  - Omit `server/src/fixtures/devAuthFixture.js` and `server/src/fixtures/devMemoryRepositories.js` in production host deployments.
- **Migrations**: Copy selected `.sql` files from `universal-booking/migrations/` based on `module.manifest.json` `features[].migrations`, replacing `{{PREFIX}}` with the host's validated table prefix (`validateTablePrefix`).
- **Frontend**: Copy `universal-booking/client/src/modules/booking/`, `booking-staff/`, and `booking-admin/` (according to enabled features) into `<host-frontend>/src/modules/`.

## 2. Mounting Backend Routes in Host Express App

```js
import { createBookingModule } from './modules/booking/index.js';

const booking = createBookingModule({
  pool: hostMysql2Pool,
  tablePrefix: process.env.BOOKING_TABLE_PREFIX || 'booking_',
  features: resolvedFeatureFlags,
  authAdapter: {
    getAuthenticatedUser: (req) => req.aibitUser || req.user || null,
    resolveTenantId: (req, user) => user?.tenantId || 'default',
    hasRole: (user, roles) => roles.some((r) => user?.roles?.includes(r)),
    hasPermission: (user, perm) => Boolean(user?.permissions?.includes(perm)),
  },
  paymentProvider: hostPaymentAdapter,         // optional
  notificationProvider: hostSmtpAdapter,       // optional
  calendarProvider: hostGoogleCalendarAdapter, // optional
});

app.use('/api/v1/booking', booking.router);
```

## 3. Wiring Portable React Modules (Next.js App Router vs React + Vite)

### Next.js App Router Host
```jsx
import Link from 'next/link';
import { usePathname, useRouter, useSearchParams } from 'next/navigation';
import { BookingProvider, createNextRouterAdapter, createBookingAuthAdapter } from '@/modules/booking';

const routerAdapter = createNextRouterAdapter({ NextLink: Link, router, pathname, searchParams });
const authAdapter = createBookingAuthAdapter({
  getCurrentUser: () => aibitSession.user,
  getHeaders: () => ({ Authorization: `Bearer ${aibitSession.accessToken}` }),
});
```

### React + Vite Host
```jsx
import { BookingProvider, createViteRouterAdapter, createBookingAuthAdapter } from './modules/booking';

const routerAdapter = createViteRouterAdapter({ onNavigate: (href) => navigate(href), currentPath: location.pathname });
const authAdapter = createBookingAuthAdapter({
  getCurrentUser: () => aibitAuth.user,
  getHeaders: () => aibitAuth.authHeaders(),
});
```
