import { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import { useBookingContext } from '../../core/context/BookingContext.jsx';
import { getDateInputStrInZone } from '../../core/localization/formatters.js';

export function useServices({ includeInactive = false } = {}) {
  const { apiClient } = useBookingContext();
  const [services, setServices] = useState([]);
  const [categories, setCategories] = useState([]);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState(null);

  const refetch = useCallback(async () => {
    setLoading(true);
    setError(null);
    try {
      const [svcRes, catRes] = await Promise.all([
        apiClient.get('/services', { params: { includeInactive: String(includeInactive) } }),
        apiClient.get('/services/categories'),
      ]);
      setServices(svcRes?.data?.data || []);
      setCategories(catRes?.data?.data || []);
    } catch (err) {
      setError(err.message);
    } finally {
      setLoading(false);
    }
  }, [apiClient, includeInactive]);

  useEffect(() => {
    refetch();
  }, [refetch]);

  const createService = useCallback(async (payload) => {
    const res = await apiClient.post('/services', payload);
    await refetch();
    return res?.data?.data;
  }, [apiClient, refetch]);

  const updateService = useCallback(async (id, payload) => {
    const res = await apiClient.put(`/services/${id}`, payload);
    await refetch();
    return res?.data?.data;
  }, [apiClient, refetch]);

  const removeService = useCallback(async (id) => {
    const res = await apiClient.delete(`/services/${id}`);
    await refetch();
    return res?.data?.data;
  }, [apiClient, refetch]);

  return { services, categories, loading, error, refetch, createService, updateService, removeService };
}

export function useResources({ serviceId = null, includeInactive = false } = {}) {
  const { apiClient } = useBookingContext();
  const [resources, setResources] = useState([]);
  const [resourceTypes, setResourceTypes] = useState([]);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState(null);

  const refetch = useCallback(async () => {
    setLoading(true);
    setError(null);
    try {
      const [resList, typesList] = await Promise.all([
        apiClient.get('/resources', {
          params: {
            includeInactive: String(includeInactive),
            ...(serviceId ? { serviceId } : {}),
          },
        }),
        apiClient.get('/resources/types'),
      ]);
      setResources(resList?.data?.data || []);
      setResourceTypes(typesList?.data?.data || []);
    } catch (err) {
      setError(err.message);
    } finally {
      setLoading(false);
    }
  }, [apiClient, includeInactive, serviceId]);

  useEffect(() => {
    refetch();
  }, [refetch]);

  const createResource = useCallback(async (payload) => {
    const res = await apiClient.post('/resources', payload);
    await refetch();
    return res?.data?.data;
  }, [apiClient, refetch]);

  const updateResource = useCallback(async (id, payload) => {
    const res = await apiClient.put(`/resources/${id}`, payload);
    await refetch();
    return res?.data?.data;
  }, [apiClient, refetch]);

  const removeResource = useCallback(async (id) => {
    const res = await apiClient.delete(`/resources/${id}`);
    await refetch();
    return res?.data?.data;
  }, [apiClient, refetch]);

  return { resources, resourceTypes, loading, error, refetch, createResource, updateResource, removeResource };
}

export function useAvailability({ resourceId = null } = {}) {
  const { apiClient } = useBookingContext();
  const [windows, setWindows] = useState([]);
  const [breaks, setBreaks] = useState([]);
  const [holidays, setHolidays] = useState([]);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState(null);

  const refetch = useCallback(async () => {
    setLoading(true);
    setError(null);
    try {
      const [availRes, holRes] = await Promise.all([
        apiClient.get('/availability', { params: resourceId ? { resourceId } : {} }),
        apiClient.get('/holidays'),
      ]);
      setWindows(availRes?.data?.data?.windows || []);
      setBreaks(availRes?.data?.data?.breaks || []);
      setHolidays(holRes?.data?.data || []);
    } catch (err) {
      setError(err.message);
    } finally {
      setLoading(false);
    }
  }, [apiClient, resourceId]);

  useEffect(() => {
    refetch();
  }, [refetch]);

  const addWindow = useCallback(async (payload) => {
    const res = await apiClient.post('/availability', payload);
    await refetch();
    return res?.data?.data;
  }, [apiClient, refetch]);

  const updateWindow = useCallback(async (id, payload) => {
    const res = await apiClient.put(`/availability/${id}`, payload);
    await refetch();
    return res?.data?.data;
  }, [apiClient, refetch]);

  const addBreak = useCallback(async (payload) => {
    const res = await apiClient.post('/availability/breaks', payload);
    await refetch();
    return res?.data?.data;
  }, [apiClient, refetch]);

  const removeBreak = useCallback(async (id) => {
    await apiClient.delete(`/availability/breaks/${id}`);
    await refetch();
  }, [apiClient, refetch]);

  const addHoliday = useCallback(async (payload) => {
    const res = await apiClient.post('/holidays', payload);
    await refetch();
    return res?.data?.data;
  }, [apiClient, refetch]);

  const removeHoliday = useCallback(async (id) => {
    await apiClient.delete(`/holidays/${id}`);
    await refetch();
  }, [apiClient, refetch]);

  return {
    windows, breaks, holidays, loading, error, refetch,
    addWindow, updateWindow, addBreak, removeBreak, addHoliday, removeHoliday,
  };
}

export function useTimeSlots({ serviceId, resourceId = null, date, excludeBookingId = null } = {}) {
  const { apiClient } = useBookingContext();
  const [slots, setSlots] = useState([]);
  const [timezone, setTimezone] = useState('UTC');
  const [loading, setLoading] = useState(false);
  const [error, setError] = useState(null);
  const abortRef = useRef(null);

  const refetch = useCallback(async () => {
    if (!serviceId || !date) {
      setSlots([]);
      return;
    }
    if (abortRef.current) abortRef.current.abort();
    const controller = new AbortController();
    abortRef.current = controller;
    setLoading(true);
    setError(null);
    try {
      const res = await apiClient.get('/availability/slots', {
        params: {
          serviceId,
          date,
          ...(resourceId ? { resourceId } : {}),
          ...(excludeBookingId ? { excludeBookingId } : {}),
        },
        signal: controller.signal,
      });
      setSlots(res?.data?.data?.slots || []);
      setTimezone(res?.data?.data?.timezone || 'UTC');
    } catch (err) {
      if (err.name !== 'CanceledError' && err.name !== 'AbortError') {
        setError(err.message);
      }
    } finally {
      setLoading(false);
    }
  }, [apiClient, serviceId, resourceId, date, excludeBookingId]);

  useEffect(() => {
    refetch();
    return () => abortRef.current?.abort();
  }, [refetch]);

  return { slots, timezone, loading, error, refetch };
}

export function useCustomFields({ serviceId = null } = {}) {
  const { apiClient, isFeatureEnabled } = useBookingContext();
  const [fields, setFields] = useState([]);
  const [loading, setLoading] = useState(false);
  const [error, setError] = useState(null);

  const enabled = isFeatureEnabled('customFields');

  const refetch = useCallback(async () => {
    if (!enabled) {
      setFields([]);
      return;
    }
    setLoading(true);
    setError(null);
    try {
      const res = await apiClient.get('/custom-fields', {
        params: serviceId ? { serviceId } : {},
      });
      setFields(res?.data?.data || []);
    } catch (err) {
      setError(err.message);
    } finally {
      setLoading(false);
    }
  }, [apiClient, enabled, serviceId]);

  useEffect(() => {
    refetch();
  }, [refetch]);

  const createField = useCallback(async (payload) => {
    const res = await apiClient.post('/custom-fields', payload);
    await refetch();
    return res?.data?.data;
  }, [apiClient, refetch]);

  const updateField = useCallback(async (id, payload) => {
    const res = await apiClient.put(`/custom-fields/${id}`, payload);
    await refetch();
    return res?.data?.data;
  }, [apiClient, refetch]);

  const deleteField = useCallback(async (id) => {
    const res = await apiClient.delete(`/custom-fields/${id}`);
    await refetch();
    return res?.data?.data;
  }, [apiClient, refetch]);

  return { fields, loading, error, refetch, createField, updateField, deleteField };
}

export function useBookingFilters(initial = {}) {
  const [filters, setFilters] = useState({
    search: '',
    status: '',
    serviceId: '',
    resourceId: '',
    scope: '',
    fromDate: '',
    toDate: '',
    page: 1,
    pageSize: 10,
    sortBy: 'start_at',
    sortOrder: 'desc',
    ...initial,
  });

  const updateFilter = useCallback((key, value) => {
    setFilters((prev) => ({
      ...prev,
      [key]: value,
      ...(key !== 'page' ? { page: 1 } : {}),
    }));
  }, []);

  const resetFilters = useCallback(() => {
    setFilters({
      search: '',
      status: '',
      serviceId: '',
      resourceId: '',
      scope: '',
      fromDate: '',
      toDate: '',
      page: 1,
      pageSize: 10,
      sortBy: 'start_at',
      sortOrder: 'desc',
    });
  }, []);

  return { filters, setFilters, updateFilter, resetFilters };
}

export function useBookings(filters = {}, { autoFetch = true } = {}) {
  const { apiClient, notify } = useBookingContext();
  const [bookings, setBookings] = useState([]);
  const [total, setTotal] = useState(0);
  const [loading, setLoading] = useState(autoFetch);
  const [error, setError] = useState(null);

  const filterKey = JSON.stringify(filters);

  const refetch = useCallback(async () => {
    setLoading(true);
    setError(null);
    try {
      const cleanParams = Object.fromEntries(
        Object.entries(filters).filter(([, v]) => v !== '' && v !== null && v !== undefined)
      );
      const res = await apiClient.get('/bookings', { params: cleanParams });
      const data = res?.data?.data || {};
      setBookings(data.items || []);
      setTotal(Number(data.total || 0));
    } catch (err) {
      setError(err.message);
    } finally {
      setLoading(false);
    }
  }, [apiClient, filterKey]);

  useEffect(() => {
    if (autoFetch) refetch();
  }, [autoFetch, refetch]);

  const cancelBooking = useCallback(async (id, reason = '', token = null) => {
    const res = await apiClient.post(
      `/bookings/${id}/cancel`,
      { reason },
      token ? { headers: { 'x-booking-token': token } } : undefined
    );
    notify('Booking cancelled', 'info');
    await refetch();
    return res?.data?.data;
  }, [apiClient, notify, refetch]);

  const rescheduleBooking = useCallback(async (id, payload, token = null) => {
    const res = await apiClient.post(
      `/bookings/${id}/reschedule`,
      payload,
      token ? { headers: { 'x-booking-token': token } } : undefined
    );
    notify('Booking rescheduled', 'success');
    await refetch();
    return res?.data?.data;
  }, [apiClient, notify, refetch]);

  const updateStatus = useCallback(async (id, status, reason = '') => {
    const res = await apiClient.patch(`/bookings/${id}/status`, { status, reason });
    notify(`Status updated to ${status}`, 'success');
    await refetch();
    return res?.data?.data;
  }, [apiClient, notify, refetch]);

  const approveBooking = useCallback(async (id) => {
    const res = await apiClient.post(`/bookings/${id}/approve`, {});
    notify('Booking approved', 'success');
    await refetch();
    return res?.data?.data;
  }, [apiClient, notify, refetch]);

  const rejectBooking = useCallback(async (id, reason = '') => {
    const res = await apiClient.post(`/bookings/${id}/reject`, { reason });
    notify('Booking rejected', 'info');
    await refetch();
    return res?.data?.data;
  }, [apiClient, notify, refetch]);

  return {
    bookings, total, loading, error, refetch,
    cancelBooking, rescheduleBooking, updateStatus, approveBooking, rejectBooking,
  };
}

export function useBooking(bookingId, { token = null } = {}) {
  const { apiClient } = useBookingContext();
  const [booking, setBooking] = useState(null);
  const [history, setHistory] = useState({ statusHistory: [], rescheduleHistory: [] });
  const [loading, setLoading] = useState(false);
  const [error, setError] = useState(null);

  const refetch = useCallback(async () => {
    if (!bookingId) return;
    setLoading(true);
    setError(null);
    try {
      const headers = token ? { 'x-booking-token': token } : undefined;
      const [bRes, hRes] = await Promise.all([
        apiClient.get(`/bookings/${bookingId}`, { headers }),
        apiClient.get(`/bookings/${bookingId}/history`, { headers }).catch(() => ({ data: { data: { statusHistory: [], rescheduleHistory: [] } } })),
      ]);
      setBooking(bRes?.data?.data || null);
      setHistory(hRes?.data?.data || { statusHistory: [], rescheduleHistory: [] });
    } catch (err) {
      setError(err.message);
    } finally {
      setLoading(false);
    }
  }, [apiClient, bookingId, token]);

  useEffect(() => {
    refetch();
  }, [refetch]);

  return { booking, history, loading, error, refetch };
}

export function useBookingForm({ initialServiceId = null, onBookingCreated = null } = {}) {
  const { apiClient, config, regional, notify } = useBookingContext();
  const { services, loading: servicesLoading } = useServices();
  const [selectedServiceId, setSelectedServiceId] = useState(initialServiceId);
  const { resources, loading: resourcesLoading } = useResources({ serviceId: selectedServiceId });
  const [selectedResourceId, setSelectedResourceId] = useState(null);
  const [selectedDate, setSelectedDate] = useState(() =>
    getDateInputStrInZone(new Date(Date.now() + 86400000), regional?.timezone || 'UTC')
  );
  const [selectedSlot, setSelectedSlot] = useState(null);
  const { slots, loading: slotsLoading, error: slotsError, refetch: refetchSlots } = useTimeSlots({
    serviceId: selectedServiceId,
    resourceId: selectedResourceId,
    date: selectedDate,
  });
  const { fields: customFields } = useCustomFields({ serviceId: selectedServiceId });

  const [customer, setCustomer] = useState({ full_name: '', email: '', phone: '' });
  const [notes, setNotes] = useState('');
  const [customValues, setCustomValues] = useState({});
  const [submitting, setSubmitting] = useState(false);
  const [submitError, setSubmitError] = useState(null);
  const [validationErrors, setValidationErrors] = useState({});
  const [createdBooking, setCreatedBooking] = useState(null);

  const selectedService = useMemo(
    () => services.find((s) => s.id === Number(selectedServiceId)) || null,
    [services, selectedServiceId]
  );

  const selectedResource = useMemo(() => {
    const id = selectedSlot?.resourceId || selectedResourceId;
    return resources.find((r) => r.id === Number(id)) || null;
  }, [resources, selectedResourceId, selectedSlot]);

  const validateDetails = useCallback(() => {
    const errs = {};
    if (!customer.full_name?.trim()) errs.full_name = 'Full name is required.';
    if (!customer.email?.trim() || !/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(customer.email.trim())) {
      errs.email = 'A valid email address is required.';
    }
    for (const f of customFields) {
      if (!f.is_visible) continue;
      const val = customValues[f.field_key];
      const empty = val === undefined || val === null || String(val).trim() === '' || (Array.isArray(val) && val.length === 0);
      if (f.is_required && empty) {
        errs[`cf_${f.field_key}`] = `${f.label} is required.`;
      }
      if (!empty && f.validation_json?.minLength && String(val).trim().length < f.validation_json.minLength) {
        errs[`cf_${f.field_key}`] = `${f.label} must be at least ${f.validation_json.minLength} characters.`;
      }
    }
    setValidationErrors(errs);
    return Object.keys(errs).length === 0;
  }, [customer, customFields, customValues]);

  const submitBooking = useCallback(async () => {
    if (!selectedServiceId || !selectedDate || !selectedSlot) {
      setSubmitError('Please select a service, date, and available time slot.');
      return null;
    }
    if (!validateDetails()) {
      setSubmitError('Please fix the highlighted form errors.');
      return null;
    }
    setSubmitting(true);
    setSubmitError(null);
    try {
      const res = await apiClient.post('/bookings', {
        service_id: Number(selectedServiceId),
        resource_id: selectedSlot.resourceId || Number(selectedResourceId) || null,
        date: selectedDate,
        time: selectedSlot.startTime,
        customer,
        notes,
        custom_fields: customValues,
      });
      const data = res?.data?.data;
      setCreatedBooking(data);
      notify(`${config.labels?.booking || 'Booking'} confirmed (${data.booking_reference})`, 'success');
      if (typeof onBookingCreated === 'function') onBookingCreated(data);
      refetchSlots();
      return data;
    } catch (err) {
      setSubmitError(err.message);
      notify(err.message, 'error');
      refetchSlots();
      return null;
    } finally {
      setSubmitting(false);
    }
  }, [
    apiClient, config.labels?.booking, customValues, customer, notes,
    notify, onBookingCreated, refetchSlots, selectedDate, selectedResourceId,
    selectedServiceId, selectedSlot, validateDetails,
  ]);

  const resetForm = useCallback(() => {
    setSelectedServiceId(initialServiceId);
    setSelectedResourceId(null);
    setSelectedSlot(null);
    setCustomer({ full_name: '', email: '', phone: '' });
    setNotes('');
    setCustomValues({});
    setValidationErrors({});
    setSubmitError(null);
    setCreatedBooking(null);
  }, [initialServiceId]);

  return {
    services, servicesLoading,
    resources, resourcesLoading,
    slots, slotsLoading, slotsError, refetchSlots,
    customFields,
    selectedServiceId, setSelectedServiceId: (id) => { setSelectedServiceId(id); setSelectedResourceId(null); setSelectedSlot(null); },
    selectedResourceId, setSelectedResourceId: (id) => { setSelectedResourceId(id); setSelectedSlot(null); },
    selectedDate, setSelectedDate: (d) => { setSelectedDate(d); setSelectedSlot(null); },
    selectedSlot, setSelectedSlot,
    selectedService, selectedResource,
    customer, setCustomer,
    notes, setNotes,
    customValues, setCustomValues,
    submitting, submitError, validationErrors,
    createdBooking,
    validateDetails, submitBooking, resetForm,
  };
}

export function useCustomers() {
  const { apiClient } = useBookingContext();
  const [customers, setCustomers] = useState([]);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState(null);
  const [search, setSearch] = useState('');

  const refetch = useCallback(async () => {
    setLoading(true);
    setError(null);
    try {
      const res = await apiClient.get('/customers', { params: search ? { search } : {} });
      setCustomers(res?.data?.data?.items || []);
    } catch (err) {
      setError(err.message);
    } finally {
      setLoading(false);
    }
  }, [apiClient, search]);

  useEffect(() => {
    refetch();
  }, [refetch]);

  return { customers, loading, error, search, setSearch, refetch };
}

export function useBookingCalendar(initialView = null) {
  const { config } = useBookingContext();
  const [view, setView] = useState(initialView || config.ui?.defaultCalendarView || 'week');
  const [anchorDate, setAnchorDate] = useState(() => new Date());
  const [serviceFilter, setServiceFilter] = useState('');
  const [resourceFilter, setResourceFilter] = useState('');

  const dateRange = useMemo(() => {
    const start = new Date(anchorDate);
    const end = new Date(anchorDate);
    if (view === 'day') {
      start.setHours(0, 0, 0, 0);
      end.setHours(23, 59, 59, 999);
    } else if (view === 'month') {
      start.setDate(1);
      start.setHours(0, 0, 0, 0);
      end.setMonth(end.getMonth() + 1, 0);
      end.setHours(23, 59, 59, 999);
    } else {
      const dow = start.getDay();
      const weekStart = config.regional?.weekStartsOn === 'sunday' ? 0 : 1;
      const diff = (dow - weekStart + 7) % 7;
      start.setDate(start.getDate() - diff);
      start.setHours(0, 0, 0, 0);
      end.setTime(start.getTime());
      end.setDate(start.getDate() + 6);
      end.setHours(23, 59, 59, 999);
    }
    return {
      fromDate: start.toISOString().slice(0, 10),
      toDate: end.toISOString().slice(0, 10),
      startDateObj: start,
      endDateObj: end,
    };
  }, [anchorDate, view, config.regional?.weekStartsOn]);

  const { bookings, loading, error, refetch, rescheduleBooking, updateStatus } = useBookings({
    fromDate: dateRange.fromDate,
    toDate: dateRange.toDate,
    serviceId: serviceFilter,
    resourceId: resourceFilter,
    pageSize: 100,
    sortBy: 'start_at',
    sortOrder: 'asc',
  });

  const navigate = useCallback((direction) => {
    setAnchorDate((prev) => {
      const d = new Date(prev);
      const step = direction === 'prev' ? -1 : 1;
      if (view === 'day') d.setDate(d.getDate() + step);
      else if (view === 'month') d.setMonth(d.getMonth() + step);
      else d.setDate(d.getDate() + step * 7);
      return d;
    });
  }, [view]);

  return {
    view, setView, anchorDate, setAnchorDate, navigate,
    dateRange, serviceFilter, setServiceFilter, resourceFilter, setResourceFilter,
    bookings, loading, error, refetch, rescheduleBooking, updateStatus,
  };
}

export function useBookingSettings() {
  const { config, updateRuntimeConfig, refreshConfigAndTheme, configLoading } = useBookingContext();
  return { config, updateSettings: updateRuntimeConfig, refetch: refreshConfigAndTheme, loading: configLoading };
}

export function useBookingTheme() {
  const { theme, updateRuntimeTheme, resetRuntimeTheme } = useBookingContext();
  return { theme, updateTheme: updateRuntimeTheme, resetTheme: resetRuntimeTheme };
}

export function useBookingAnalytics() {
  const { apiClient, isFeatureEnabled } = useBookingContext();
  const [stats, setStats] = useState(null);
  const [trends, setTrends] = useState([]);
  const [utilization, setUtilization] = useState([]);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState(null);

  const enabled = isFeatureEnabled('dashboardAnalytics');

  const refetch = useCallback(async () => {
    if (!enabled) {
      setLoading(false);
      return;
    }
    setLoading(true);
    setError(null);
    try {
      const [sRes, tRes, uRes] = await Promise.all([
        apiClient.get('/dashboard/stats'),
        apiClient.get('/dashboard/trends'),
        apiClient.get('/dashboard/resource-utilization'),
      ]);
      setStats(sRes?.data?.data || null);
      setTrends(tRes?.data?.data || []);
      setUtilization(uRes?.data?.data || []);
    } catch (err) {
      setError(err.message);
    } finally {
      setLoading(false);
    }
  }, [apiClient, enabled]);

  useEffect(() => {
    refetch();
  }, [refetch]);

  return { stats, trends, utilization, loading, error, refetch };
}
