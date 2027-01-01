# User Web (`user-web`) Complete Codebase Index & Architecture Map

> **Purpose**: Instant reference guide for fast, targeted code modifications, debugging, and feature additions across the `user-web` customer portal.

---

## 1. Quick Technical Specifications

- **Framework**: Vite 5 + React 18 (SPA)
- **Styling**: Tailwind CSS v3 with dynamic CSS variables (`--brand-primary`, etc.) for white-label salon theming
- **Default Port**: `5173` (Proxies/connects to Fastify API at `http://localhost:4000` via `VITE_API_URL`)
- **Key Libraries**: `@stripe/react-stripe-js`, `lucide-react`, `react-router-dom` v6, `swiper` v11
- **State Management**: React Context (`AuthContext`, `SalonContext`, `CurrencyContext`, `BrandThemeContext`) + Custom Event Bus (`window.dispatchEvent`)

---

## 2. Directory Structure & File Map

```
user-web/
├── index.html                           # HTML shell, fonts, favicon
├── vite.config.js                       # Vite server & build configuration
├── tailwind.config.js                   # Tailwind theme colors mapping to CSS variables
├── postcss.config.js                    # PostCSS plugins (Autoprefixer, Tailwind)
├── src/
│   ├── main.jsx                         # App entry, Context providers, Gates (DemoBanner, SelectBranchGate)
│   ├── App.jsx                          # Router definition, global modal state, route wiring
│   ├── index.css                        # Design system tokens, brand CSS variables, custom utilities
│   │
│   ├── contexts/                        # Global State Providers
│   │   ├── AuthContext.jsx              # JWT auth state, user profile, completeness gates
│   │   ├── SalonContext.jsx             # Active salon/branch selection, multi-location state
│   │   ├── CurrencyContext.jsx          # Multi-currency state & price conversion helpers
│   │   └── BrandThemeContext.jsx        # Dynamic brand colors & custom theming from backend
│   │
│   ├── pages/
│   │   └── HomePage.jsx                 # Landing page (Hero, Services, Team, About, Reviews, Footer)
│   │
│   ├── components/
│   │   ├── Navigation.jsx               # Header bar, logo, branch switcher, account dropdown, sidebar triggers
│   │   ├── Sidebar.jsx                  # Slide-out drawer: FavoritesTab, BookingsTab, NotificationsTab
│   │   ├── Hero.jsx                     # Hero section with headline and action triggers
│   │   ├── Services.jsx                 # Category tabs, service list, add-to-cart, modal triggers
│   │   ├── AllServicesPage.jsx          # Dedicated full catalog page (/services)
│   │   ├── Team.jsx                     # Specialists grid, favorite toggle, direct specialist booking
│   │   ├── About.jsx                    # Salon description, amenities, hours, location map
│   │   ├── Reviews.jsx                  # Customer ratings & testimonials slider
│   │   ├── Footer.jsx                   # Bottom navigation, salon hours, contact info, copyright
│   │   ├── Dashboard.jsx                # /dashboard container: ProfileTab, SupportLog, SettingsTab
│   │   ├── OffersPage.jsx               # /offers/:campaignSlug promotional deals page
│   │   ├── PackageDetailPage.jsx        # /offers/:campaignSlug/package/:packageId detail page
│   │   │
│   │   ├── auth/                        # Auth Guards
│   │   │   └── ProtectedRoute.jsx       # Route guard redirecting unauthenticated users
│   │   │
│   │   ├── navigation/                  # Navigation & Global Routing
│   │   │   ├── GlobalModals.jsx         # Mount point for all global dialogs/modals
│   │   │   ├── NavigationWrapper.jsx    # Combines header, sidebar, and reschedule gate
│   │   │   ├── RouteHelpers.jsx         # Fallback spinners, OAuth callback, location guards
│   │   │   ├── RescheduleModalGate.jsx  # Reschedule modal router wrapper
│   │   │   └── NavigationAlertOverlay.jsx # Global alert popups
│   │   │
│   │   ├── booking/                     # Team / Specialist Booking Flow
│   │   │   ├── Step1Specialists.jsx     # Specialist selection step
│   │   │   ├── Step2DateTime.jsx        # Date picker, slot selection, conflicts
│   │   │   ├── Step3Review.jsx          # Order breakdown, summary, pricing
│   │   │   └── bookingModalHelpers.js   # Slot normalization helpers
│   │   │
│   │   ├── ServiceBookingModal/         # Multi-Service Cart Booking Modal
│   │   │   ├── index.jsx                # Re-export entry point
│   │   │   ├── ServiceBookingModalView.jsx # Multi-step booking dialog
│   │   │   ├── hooks/useServiceBookingModal.js # Internal booking state logic
│   │   │   ├── serviceBookingConflictHelpers.js # Professional schedule conflicts
│   │   │   └── serviceBookingTimeSlotHelpers.js # Slot availability computations
│   │   │
│   │   ├── services/
│   │   │   └── ServicesStickyCart.jsx   # Floating cart drawer on services browsing
│   │   │
│   │   ├── Dashboard/                   # Customer Dashboard Tabs & Cards
│   │   │   ├── BookingsTab.jsx          # Filterable appointments (Upcoming, Completed, Cancelled, Missed)
│   │   │   ├── BookingListCard.jsx      # Individual booking card with keep/cancel/reschedule/review
│   │   │   ├── DealPackageCard.jsx      # Multi-visit package appointment tracking
│   │   │   ├── FavoritesTab.jsx         # Favorite services, specialists, and past bookings
│   │   │   ├── ProfileTab.jsx           # Profile form, avatar upload, contact info
│   │   │   ├── SettingsTab.jsx          # Password update, email notification toggles
│   │   │   ├── SupportLog.jsx           # Customer support ticket history and creation
│   │   │   ├── AppointmentDetailsPanel.jsx # Deep-dive appointment info panel
│   │   │   └── dashboardUtils.js        # Formatting, date parsing, status calculators
│   │   │
│   │   ├── Modals & Dialogs:
│   │   │   ├── AuthModal.jsx            # Unified Login / Signup popup with Google OAuth
│   │   │   ├── ForgotPasswordModal.jsx  # Forgot password request modal
│   │   │   ├── ResetPassword.jsx        # Password reset input form
│   │   │   ├── VerifyResetCode.jsx      # Email OTP confirmation for password reset
│   │   │   ├── VerifyEmailCode.jsx      # Email OTP confirmation for account signup
│   │   │   ├── CompleteProfileModal.jsx # First-time profile data completion modal
│   │   │   ├── AgeCompletionModal.jsx   # Date of birth / age verification modal
│   │   │   ├── SelectBranchGate.jsx     # Mandatory branch selection modal if none chosen
│   │   │   ├── PaymentModal.jsx         # Stripe Elements payment dialog / Demo payment
│   │   │   ├── AlertModal.jsx           # Informational & confirmation popups
│   │   │   ├── CategoryModal.jsx        # Category service picker modal
│   │   │   ├── SpecialistModal.jsx      # Specialist profile, portfolio, direct booking
│   │   │   ├── SupportModal.jsx         # Contact support dialog
│   │   │   ├── FavoriteServiceModal.jsx # Add service to favorites confirmation
│   │   │   └── FavoriteProfessionalModal.jsx # Add specialist to favorites confirmation
│   │   │
│   │   └── common/
│   │       ├── Calendar.jsx             # Date picker calendar component
│   │       ├── CountryCodePicker.jsx    # International phone code selector
│   │       ├── DateOfBirthPicker.jsx    # Date of birth dropdown selector
│   │       └── PasswordStrengthIndicator.jsx # Live password strength meter
│   │
│   ├── hooks/
│   │   ├── useAuth.js                   # Shorthand hook for AuthContext
│   │   ├── useBookingCreation.js        # Complete appointment creation & payment state engine
│   │   └── useBodyScrollLock.js         # Disables background scrolling when modals open
│   │
│   ├── services/                        # API Communication Layer (Fetch & SSE)
│   │   ├── apiClient.js                 # Base API client, JWT refresh, SSE stream ticket
│   │   ├── appointmentService.js        # CRUD appointments, multi-day bookings, slots query
│   │   ├── appointmentPaymentService.js # Appointment charge calculations & payment record
│   │   ├── authService.js               # Customer auth, tokens, web sessions, Google OAuth
│   │   ├── authEmailPolicy.js           # Password & email verification policies
│   │   ├── cancelFromAdminChangeService.js # Admin modification cancellation handler
│   │   ├── cancellationPolicyService.js # Salon cancellation policy fetcher
│   │   ├── categoryService.js           # Categories fetcher
│   │   ├── dataTransformer.js           # Database-to-UI data normalization
│   │   ├── exchangeRateService.js       # Live currency exchange rate fetcher
│   │   ├── favoritesService.js          # Customer favorites CRUD (services, staff, bookings)
│   │   ├── heroOfferService.js          # Hero banner offers fetcher
│   │   ├── notificationService.js       # SSE notification streaming & unread badges
│   │   ├── preferredSalonService.js     # User preferred salon branch persistence
│   │   ├── professionalService.js       # Staff/Specialists availability & caching
│   │   ├── refundService.js             # Refund status queries
│   │   ├── reschedulePolicyService.js   # Salon reschedule policy fetcher
│   │   ├── reviewService.js             # Customer reviews submission & rating calculations
│   │   ├── salonService.js              # Salon metadata & branch locations
│   │   ├── serverSlots.js               # Server-side available slots calculation
│   │   ├── serviceService.js            # Services list & details
│   │   ├── supportService.js            # Support tickets submission
│   │   └── taxService.js                # Tax calculation helpers
│   │
│   └── utils/                           # Pure Logic & Helpers
│       ├── bookingCartUtils.js          # Cart storage (`servicesBookingSummary`), hydration, merging
│       ├── bookingQuote.js              # Cart pricing breakdown, discount, and tax quote
│       ├── cancelPolicy.js              # Cancellation refund percentage and fee logic
│       ├── countryCodes.js              # Country dial codes & ISO flags
│       ├── currencyUtils.js             # Currency symbol mapping & `formatPrice`
│       ├── demoMode.js / demoStore.js   # Client-side demo sandbox mode (no DB mutations)
│       ├── mediaUrl.js                  # Safe URL resolver for uploaded media/avatars
│       ├── multiDayServices.js          # Distribute overflow services across multiple days
│       ├── notificationNavigation.js    # Deep-link routing based on notification payloads
│       ├── offerPackagePolicy.js        # Deal package rules & visit constraints
│       ├── openHoursOverflow.js         # Computes if services exceed salon daily open hours
│       ├── passwordMode.js              # Password mode detection
│       ├── paymentHoldUtils.js          # Stripe payment intent holds & releases
│       ├── pendingBookingDraft.js       # Temporary booking draft preserved across login/signup
│       ├── profileCompleteness.js       # Checks required profile fields (phone, DOB, name)
│       ├── salonScope.js                # Current salon scoping & branch IDs
│       ├── serviceScheduling.js         # Per-service vs block scheduling calculations
│       └── validation.js                # Email, phone, password format validation
```

---

## 3. Application Routes (`App.jsx`)

| Path | Component | Purpose |
|---|---|---|
| `/` | `HomePage` | Full landing page (Hero, Services, Team, About, Reviews, Footer) |
| `/services` | `AllServicesPage` | Dedicated service search & categorized catalog |
| `/dashboard` | `Dashboard` (`ProtectedRoute`) | Customer profile, support tickets, account settings |
| `/offers/:campaignSlug` | `OffersPage` | Marketing campaign package offers |
| `/offers/:campaignSlug/package/:packageId` | `PackageDetailPage` | Specific promotional package detail & visit booking |
| `/support` | Redirect to `/dashboard?tab=support` | Shortcut to customer support |
| `/contact` | `ContactPage` | Salon contact info, inquiries, location map |
| `/privacypolicy`, `/privacy-policy` | `PrivacyPolicy` | Salon privacy policy |
| `/termsofservice`, `/terms-of-service` | `TermsOfService` | Salon terms of service |
| `/termsofuse`, `/terms-of-use` | `TermsOfUse` | Website usage terms |
| `/delete-account`, `/deleteaccount` | `DeleteAccountPage` | Customer account self-deletion |
| `/auth/callback` | `AuthCallback` | Google OAuth token capture & redirect |
| `/verify-email` | `VerifyEmailCode` | Email verification OTP entry |
| `/reset-password`, `/resetpassword` | `ResetPassword` | Set new password with verified token |
| `/verify-reset-code` | `VerifyResetCode` | Verify password reset email OTP |
| `/app-reset-password` | `AppResetPasswordBridge` | Mobile app deep-link password reset bridge |
| `*` | Redirect to `/` | Fallback 404 handler |

---

## 4. State & Context Architecture

### 1. `AuthContext` (`src/contexts/AuthContext.jsx`)
- **Key values**: `user`, `profile`, `loading`, `isWebCustomer`, `signIn`, `signUp`, `signOut`, `refreshProfile`
- **Session Tokens**: Stored in `localStorage` as `api_access_token` and `api_refresh_token`
- **Automatic Interceptors**: Refreshes expired access tokens transparently via `/api/v1/auth/refresh`
- **Mounted Guards**: Mounts `CompleteProfileModal` and `AgeCompletionModal` when mandatory profile fields are missing

### 2. `SalonContext` (`src/contexts/SalonContext.jsx`)
- **Key values**: `salons`, `selectedSalon`, `salonId`, `selectSalon`, `reloadSalons`, `salonReady`
- **Multi-branch scope**: Tracks selected salon branch in `localStorage` (`selected_salon_id`)
- **Headers**: Automatically injected into API requests via `X-Salon-Id`

### 3. `CurrencyContext` (`src/contexts/CurrencyContext.jsx`)
- **Key values**: `currency`, `setCurrency`, `rates`, `formatPrice`
- **Supported currencies**: USD, EUR, GBP, CAD, AUD, etc.

### 4. `BrandThemeContext` (`src/contexts/BrandThemeContext.jsx`)
- **Key values**: `mode` ('default' | 'custom'), `colors`, `loading`, `refresh`
- **Dynamic Theming**: Fetches salon theme config from `/api/v1/theme` and applies CSS variables (`--brand-primary`, `--brand-primary-soft`, `--brand-cart-bg`) directly onto `:root`

---

## 5. Core Workflows & Logic

### A. The Booking Pipeline
1. **Selection**: User clicks "Add to Cart" or "Book" on `Services.jsx` or `AllServicesPage.jsx`.
2. **Cart State**: Persisted in `localStorage` (`servicesBookingSummary`).
3. **Cart Drawer**: `ServicesStickyCart.jsx` shows current total, duration, and "Continue Booking".
4. **Duration Overflow Engine**:
   - `openHoursOverflow.js` checks if total service duration exceeds daily open hours.
   - If exceeded, prompts user for **Multi-Day Booking** (`multiDayServices.js`).
5. **Modal Launch**: Opens `ServiceBookingModal` (or `BookingModal` for specialist-led booking).
6. **Date & Slot Selection**: Queries `serverSlots.js` -> `GET /api/v1/appointments/available-slots`.
7. **Guest Login Preservation**: If not logged in, `pendingBookingDraft.js` saves state, launches `AuthModal`, and resumes checkout upon login.
8. **Payment & Hold**:
   - Authorized via `paymentHoldUtils.js` / Stripe Elements (`PaymentModal.jsx`).
   - Finalized via `useBookingCreation.js` -> `POST /api/v1/appointments`.

### B. Slide-out Drawer vs Dashboard Routes
- Clicking **Favorites**, **Bookings**, or **Notifications** in the top navigation does **NOT** navigate away from the current page; it slides open `Sidebar.jsx`.
- Navigating to `/dashboard` displays account management tabs: **Profile**, **Support Log**, and **Settings**.

### C. Real-time Events & Notifications
- Connected via Server-Sent Events (`/api/v1/events/stream`) through `notificationService.js`.
- Features real-time notification badge updates, appointment status changes, and admin reassignment alerts (Keep/Decline).

---

## 6. Fast Lookup Guide ("Where do I find...?")

| To change / debug: | Edit this file: |
|---|---|
| Header, navbar buttons, mobile menu | `src/components/Navigation.jsx` |
| Slide-out drawer (Bookings, Favorites, Notifications) | `src/components/Sidebar.jsx` |
| Appointment list, cancel/reschedule buttons, reviews | `src/components/Dashboard/BookingsTab.jsx` & `BookingListCard.jsx` |
| Cart drawer & service selection summary | `src/components/services/ServicesStickyCart.jsx` |
| Multi-service booking dialog & slot picker | `src/components/ServiceBookingModal/` |
| Single specialist booking dialog | `src/components/BookingModal.jsx` & `src/components/booking/` |
| Booking creation, pricing logic & API submission | `src/hooks/useBookingCreation.js` |
| Customer Profile / Settings / Support Log | `src/components/Dashboard/` |
| Login / Register / OTP verification modals | `src/components/AuthModal.jsx`, `VerifyEmailCode.jsx`, `AuthContext.jsx` |
| Salon branch selector dropdown & first-login gate | `src/components/SalonBranchDropdown.jsx` & `SelectBranchGate.jsx` |
| Brand colors, custom theme variables, styling | `src/lib/brandTheme.js`, `src/index.css`, `tailwind.config.js` |
| API endpoints, token refresh, and network calls | `src/services/apiClient.js` & `src/services/` |
| Currency symbols & price formatting | `src/utils/currencyUtils.js` |
| Demo sandbox mode behavior | `src/utils/demoMode.js` & `DemoBanner.jsx` |

---

## 7. Custom Global Events & Storage Keys

### Custom Window Events (`window.dispatchEvent`)
- `expandServicesBookingCart`: Opens the sticky services cart drawer.
- `clearServicesBookingSummary`: Clears all selected cart services.
- `brand_theme_changed`: Forces a refresh of brand theme CSS variables.
- `app:navigate`: Emits cross-component navigation (`{ detail: { to: '/path' } }`).
- `demo_mode_changed`: Syncs demo sandbox mode changes across tabs.

### LocalStorage & SessionStorage Keys
- `api_access_token` / `api_refresh_token`: User JWT session.
- `selected_salon_id`: Currently active salon branch ID.
- `servicesBookingSummary`: Active booking cart items.
- `pending_booking_draft`: Preserved booking cart across authentication redirects.
- `demo_mode_active`: Flags exploration in demo sandbox mode.
