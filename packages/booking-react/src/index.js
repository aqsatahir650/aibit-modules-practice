// Centralized Public Package Exports (prepared for booking-react extraction)
// Centralized Public Package Exports
import './index.css';
import './shared/styles/booking.css';

// Core Provider & API & Theme & Registry
export { BookingProvider, useBookingContext } from './core/context/BookingContext.jsx';
export { createBookingApiClient } from './core/api/bookingApiClient.js';
export { THEME_PRESETS, DEFAULT_THEME, themeToCssVariables, deepMergeTheme } from './core/theme/themeEngine.js';
export {
  formatCurrency,
  formatDateInZone,
  formatTimeInZone,
  formatTimeStr,
  getDateInputStrInZone,
  interpolateLabel,
} from './core/localization/formatters.js';
export { getFrontendFeatureManifest, validateFrontendFeatures, buildDynamicNavigation } from './feature-registry.js';

// Shared Primitives
export {
  BookingButton,
  BookingInput,
  BookingStatusBadge,
  BookingModal,
  SkeletonList,
  EmptyState,
} from './shared/components/Primitives.jsx';

// Independent Feature Components
export { BookingForm } from './features/bookings/BookingForm.jsx';
export { BookingList } from './features/bookings/BookingList.jsx';
export { BookingDetails } from './features/bookings/BookingDetails.jsx';
export { BookingSummary } from './features/bookings/BookingSummary.jsx';
export { BookingConfirmation } from './features/bookings/BookingConfirmation.jsx';
export { BookingFilters } from './features/bookings/BookingFilters.jsx';
export { BookingCalendar } from './features/calendar/BookingCalendar.jsx';
export { DynamicForm } from './features/custom-fields/DynamicForm.jsx';
export { CustomFieldManager } from './features/custom-fields/CustomFieldManager.jsx';
export { TimeSlotPicker } from './features/availability/TimeSlotPicker.jsx';
export { DateSelector } from './features/availability/DateSelector.jsx';
export { AvailabilityManager } from './features/availability/AvailabilityManager.jsx';
export { ServiceSelector } from './features/services/ServiceSelector.jsx';
export { ServiceManagement } from './features/services/ServiceManagement.jsx';
export { ResourceSelector } from './features/resources/ResourceSelector.jsx';
export { ResourceManagement } from './features/resources/ResourceManagement.jsx';
export { CustomerDetailsForm } from './features/customers/CustomerDetailsForm.jsx';
export { CustomerManagement } from './features/customers/CustomerManagement.jsx';
export { HolidayManager } from './features/holidays/HolidayManager.jsx';
export { RescheduleBookingModal } from './features/rescheduling/RescheduleBookingModal.jsx';
export { CancelBookingModal } from './features/cancellation/CancelBookingModal.jsx';
export { BookingDashboard } from './features/analytics/BookingDashboard.jsx';
export { DashboardWidget } from './features/analytics/DashboardWidget.jsx';
export { BookingRulesSettings } from './features/theme-settings/BookingRulesSettings.jsx';
export { BookingSettings } from './features/theme-settings/BookingSettings.jsx';
export { ThemeCustomizer } from './features/theme-settings/ThemeCustomizer.jsx';

// Layouts
export { CustomerLayout } from './layouts/CustomerLayout.jsx';
export { AdminLayout } from './layouts/AdminLayout.jsx';
export { EmbeddedLayout } from './layouts/EmbeddedLayout.jsx';

// Headless Hooks
export {
  useBooking,
  useBookings,
  useBookingForm,
  useAvailability,
  useTimeSlots,
  useServices,
  useResources,
  useCustomers,
  useBookingCalendar,
  useBookingSettings,
  useBookingTheme,
  useBookingFilters,
  useBookingAnalytics,
  useCustomFields,
} from './shared/hooks/index.js';

// Complete customer pages

export { BookPage } from './pages/customer/BookPage.jsx';

export { MyBookingsPage } from './pages/customer/MyBookingsPage.jsx';

// Complete admin pages

export * from './pages/admin/AdminPages.jsx';
