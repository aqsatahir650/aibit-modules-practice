import React, { useState } from 'react';
import { BrowserRouter, Navigate, Route, Routes } from 'react-router-dom';
import rootConfig from '../../booking.config.json';
import rootTheme from '../../booking.theme.json';
import { BookingProvider } from './core/context/BookingContext.jsx';
import { AdminLayout } from './layouts/AdminLayout.jsx';
import { CustomerLayout } from './layouts/CustomerLayout.jsx';
import {
  AdminAuditLogsPage,
  AdminAvailabilityPage,
  AdminBookingsPage,
  AdminCalendarPage,
  AdminCustomFieldsPage,
  AdminCustomersPage,
  AdminDashboardPage,
  AdminHolidaysPage,
  AdminResourcesPage,
  AdminServicesPage,
  AdminSettingsPage,
  AdminThemePage,
} from './pages/admin/AdminPages.jsx';
import { BookPage } from './pages/customer/BookPage.jsx';
import { MyBookingsPage } from './pages/customer/MyBookingsPage.jsx';
import './shared/styles/booking.css';

export function App() {
  const [sessionBookings, setSessionBookings] = useState([]);

  const handleSessionBookingCreated = (booking) => {
    setSessionBookings((prev) => [booking, ...prev]);
  };

  return (
    <BookingProvider config={rootConfig} theme={rootTheme}>
      <BrowserRouter>
        <Routes>
          {/* Customer Public Experience */}
          <Route
            path="/"
            element={
              <CustomerLayout>
                <BookPage onSessionBookingCreated={handleSessionBookingCreated} />
              </CustomerLayout>
            }
          />
          <Route
            path="/book"
            element={
              <CustomerLayout>
                <BookPage onSessionBookingCreated={handleSessionBookingCreated} />
              </CustomerLayout>
            }
          />
          <Route
            path="/my-bookings"
            element={
              <CustomerLayout>
                <MyBookingsPage sessionBookings={sessionBookings} />
              </CustomerLayout>
            }
          />

          {/* Business Owner / Admin Experience */}
          <Route path="/admin" element={<AdminLayout><AdminDashboardPage /></AdminLayout>} />
          <Route path="/admin/bookings" element={<AdminLayout><AdminBookingsPage /></AdminLayout>} />
          <Route path="/admin/calendar" element={<AdminLayout><AdminCalendarPage /></AdminLayout>} />
          <Route path="/admin/services" element={<AdminLayout><AdminServicesPage /></AdminLayout>} />
          <Route path="/admin/resources" element={<AdminLayout><AdminResourcesPage /></AdminLayout>} />
          <Route path="/admin/customers" element={<AdminLayout><AdminCustomersPage /></AdminLayout>} />
          <Route path="/admin/availability" element={<AdminLayout><AdminAvailabilityPage /></AdminLayout>} />
          <Route path="/admin/holidays" element={<AdminLayout><AdminHolidaysPage /></AdminLayout>} />
          <Route path="/admin/custom-fields" element={<AdminLayout><AdminCustomFieldsPage /></AdminLayout>} />
          <Route path="/admin/settings" element={<AdminLayout><AdminSettingsPage /></AdminLayout>} />
          <Route path="/admin/theme" element={<AdminLayout><AdminThemePage /></AdminLayout>} />
          <Route path="/admin/audit" element={<AdminLayout><AdminAuditLogsPage /></AdminLayout>} />

          <Route path="*" element={<Navigate to="/" replace />} />
        </Routes>
      </BrowserRouter>
    </BookingProvider>
  );
}

export default App;
