import React, { createContext, useContext, useState, useCallback, useEffect, useMemo } from 'react';
import { Booking, UserRole, TechnicalService, SupportService, Venue, SystemUser, Department } from './types';
import { toast } from 'sonner';

export const DEFAULT_DEPARTMENTS: Department[] = [];

const isLocal = typeof window !== 'undefined' && (
  window.location.hostname === 'localhost' ||
  window.location.hostname === '127.0.0.1' ||
  window.location.hostname === '0.0.0.0' ||
  window.location.hostname === '[::1]' ||
  import.meta.env.DEV
);
export const API_BASE = import.meta.env.VITE_API_BASE || (isLocal ? 'http://localhost:8000/api' : 'https://cms.moa.gov.et/api');
const SERVER_URL = import.meta.env.VITE_SERVER_URL || (isLocal ? 'http://localhost:8000' : 'https://cms.moa.gov.et');

interface AppContextType {
  role: UserRole;
  setRole: (role: UserRole) => void;
  token: string | null;
  user: SystemUser | null;
  login: (email: string, pass: string) => Promise<void>;
  register: (name: string, email: string, pass: string) => Promise<void>;
  logout: () => void;
  bookings: Booking[];
  venues: Venue[];
  departments: Department[];
  technicalServices: TechnicalService[];
  supportServices: SupportService[];
  servicePrices: Record<string, number>;
  addBooking: (booking: any) => Promise<any>;
  updateBookingStatus: (id: string, status: Booking['status'], reason?: string) => Promise<void>;
  approveManagement: (id: string, approve: boolean, reason?: string) => Promise<void>;
  cancelBooking: (id: string, reason?: string) => Promise<void>;
  amendBookingDates: (id: string, params: { newStartDate?: string; newEndDate?: string; newStartTime?: string; newEndTime?: string; dailySchedules?: any[]; reason?: string }) => Promise<void>;
  extendBooking: (id: string, params: { newEndDate?: string; newEndTime?: string; dailySchedules?: any[]; reason?: string }) => Promise<void>;
  setBookingOverride: (id: string, isOverride: boolean, note?: string) => Promise<void>;
  deleteBooking: (id: string) => Promise<void>;
  addDepartment: (name: string, category?: string) => Promise<void>;
  updateDepartment: (id: string | number, name: string, category?: string) => Promise<void>;
  removeDepartment: (id: string | number) => Promise<void>;
  addService: (type: 'technical' | 'support', name: string, price: number) => Promise<void>;
  removeService: (type: 'technical' | 'support', id: string) => Promise<void>;
  updateServicePrice: (id: string, name: string, price: number, type: 'technical' | 'support') => Promise<void>;
  acknowledgeTechnicalTask: (id: string, acknowledged: boolean) => Promise<void>;
  toggleTechnicalServiceAvailability: (bookingId: string, serviceId: string) => Promise<void>;
  acknowledgeCateringTask: (id: string, acknowledged: boolean) => Promise<void>;
  toggleSupportServiceAvailability: (bookingId: string, serviceId: string) => Promise<void>;
  auditLogs: any[];
  toEthTime: (date: Date | string | undefined | null) => string;
  refreshData: () => void;
}

const AppContext = createContext<AppContextType | null>(null);

// =======================================================
// CRASH-PROOF MAPPERS (Prevents the White Screen of Death)
// =======================================================
export const mapBooking = (b: any): Booking => {
  let schedules = b.daily_schedules || [];
  if (typeof schedules === 'string') {
    try {
      schedules = JSON.parse(schedules);
    } catch {
      schedules = [];
    }
  }
  if (!Array.isArray(schedules)) {
    schedules = [];
  }

  return {
    id: b.id?.toString() || '',
    userId: b.user ? b.user.toString() : null,
    venueId: b.venue?.toString() || '',
    venueName: b.venue_name || 'Unknown Venue',
    eventTitle: b.event_title || 'Untitled Event',
    eventDescription: b.event_description || '',
    organizerName: b.organizer_name || 'Unknown Organizer',
    organizerEmail: b.organizer_email || '',
    organizerPhone: b.organizer_phone || '',
    organizerOrganization: b.organization || '',
    startDate: b.start_date || '',
    endDate: b.end_date || '',
    startTime: b.start_time?.substring(0, 5) || '',
    endTime: b.end_time?.substring(0, 5) || '',
    dailySchedules: schedules,
    participantCount: b.participant_count || 0,
    status: (b.status || 'pending').toLowerCase(),
    // Safely mapping arrays so it never crashes!
    technicalServices: (b.technical_services || []).map((id: any) => id?.toString()),
    supportServices: (b.support_services || []).map((id: any) => id?.toString()),
  letterAttachment: b.letter_attachment ? (b.letter_attachment.startsWith('http') ? b.letter_attachment : `${SERVER_URL}${b.letter_attachment}`) : null,
  ictAcknowledged: b.ict_acknowledged || false,
  unavailableTechnicalServices: (b.unavailable_technical_services || []).map((id: any) => id?.toString()),
  cateringAcknowledged: b.catering_acknowledged || false,
  unavailableSupportServices: (b.unavailable_support_services || []).map((id: any) => id?.toString()),
  createdAt: b.created_at || new Date().toISOString(),
  rejectionReason: b.rejection_reason || '',
  venueDailyRate: Number(b.venue_daily_rate || 0),
  serviceFees: Number(b.service_fees || 0),
  totalPrice: Number(b.total_price || 0),
  managementApprovedBy: b.management_approved_by_name || null,
  managementApprovedAt: b.management_approved_at || null,
  isOverride: Boolean(b.is_override),
  overrideNote: b.override_note || '',
  overrideMarkedByName: b.override_marked_by_name || null,
  overrideMarkedAt: b.override_marked_at || null,
  };
};

const mapVenue = (v: any): Venue => ({
  id: v.id?.toString() || '',
  name: v.name || '',
  type: v.type || '',
  capacity: v.capacity || 0,
  bestFor: v.best_for || '',
  price: Number(v.price || 0),
  status: v.status || 'vacant',
  included_services: v.included_services || [],

  image: v.image ? (v.image.startsWith('http') ? v.image : `${SERVER_URL}${v.image}`) : null,
});

const mapService = (s: any): any => ({
  ...s,
  id: s.id?.toString() || '',
  price: Number(s.price || 0),
});

export function AppProvider({ children }: { children: React.ReactNode }) {
  const [role, setRole] = useState<UserRole>('organizer');
  const [token, setToken] = useState<string | null>(localStorage.getItem('token'));
  const [user, setUser] = useState<SystemUser | null>(
    localStorage.getItem('user') ? JSON.parse(localStorage.getItem('user')!) : null
  );

  const [bookings, setBookings] = useState<Booking[]>([]);
  const [venues, setVenues] = useState<Venue[]>([]);
  const [departments, setDepartments] = useState<Department[]>(DEFAULT_DEPARTMENTS);
  const [technicalServices, setTechnicalServices] = useState<TechnicalService[]>([]);
  const [supportServices, setSupportServices] = useState<SupportService[]>([]);
  const [auditLogs, setAuditLogs] = useState<any[]>([]);
  const [refreshTrigger, setRefreshTrigger] = useState(0);

  // --- GREGORIAN TIME UTILITY ---
  const toEthTime = (date: Date | string | undefined | null) => {
    if (!date) return 'TBD';
    try {
      const d = typeof date === 'string' ? (date.includes('T') ? new Date(date) : new Date(`2000-01-01T${date}`)) : date;
      if (isNaN(d.getTime())) return typeof date === 'string' ? date : 'TBD';

      const gregHour = d.getHours();
      const mins = d.getMinutes().toString().padStart(2, '0');

      // Standard Gregorian 12-hour AM/PM format
      const hour12 = gregHour % 12 || 12;
      const period = gregHour >= 12 ? 'PM' : 'AM';

      return `${hour12.toString().padStart(2, '0')}:${mins} ${period}`;
    } catch {
      return typeof date === 'string' ? date : 'TBD';
    }
  };

  const refreshData = useCallback(() => setRefreshTrigger(prev => prev + 1), []);

  const getHeaders = useCallback((isJson = true) => {
    const h: any = {};
    if (isJson) h['Content-Type'] = 'application/json';
    if (token) h['Authorization'] = `Token ${token}`;
    return h;
  }, [token]);

  useEffect(() => {
    if (user) setRole(user.role);
  }, [user]);

  const login = async (email: string, pass: string) => {
    const res = await fetch(`${API_BASE}/auth/login/`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ email, password: pass })
    });
    const data = await res.json();
    if (!res.ok) throw new Error(data.error || 'Login failed');
    setToken(data.token);
    setUser(data.user);
    setRole(data.user.role);
    localStorage.setItem('token', data.token);
    localStorage.setItem('user', JSON.stringify(data.user));
    refreshData();
  };

  const register = async (name: string, email: string, pass: string) => {
    const res = await fetch(`${API_BASE}/auth/register/`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ name, email, password: pass })
    });
    const data = await res.json();
    if (!res.ok) throw new Error(data.error || 'Registration failed');
    setToken(data.token);
    setUser(data.user);
    setRole(data.user.role);
    localStorage.setItem('token', data.token);
    localStorage.setItem('user', JSON.stringify(data.user));
    refreshData();
  };

  const logout = async () => {
    if (token) {
      try {
        await fetch(`${API_BASE}/auth/logout/`, {
          method: 'DELETE',
          headers: { 'Authorization': `Token ${token}` }
        });
      } catch (_) { }
    }
    setToken(null);
    setUser(null);
    setRole('organizer');
    localStorage.removeItem('token');
    localStorage.removeItem('user');
    window.location.href = '/login';
  };

  useEffect(() => {
    if (!token) return;
    fetch(`${API_BASE}/auth/me/`, { headers: { 'Authorization': `Token ${token}` } })
      .then(r => {
        if (r.status === 401 || r.status === 403) {
          setToken(null); setUser(null);
          localStorage.removeItem('token'); localStorage.removeItem('user');
          return null;
        }
        return r.json();
      })
      .then(data => {
        if (data && data.id) {
          setUser(data);
          setRole(data.role);
          localStorage.setItem('user', JSON.stringify(data));
        }
      })
      .catch(() => { });
  }, [token]);

  // =======================================================
  // MASTER DATA FETCHER & PRIVACY SHIELD
  // =======================================================
  useEffect(() => {
    const fetchData = async () => {
      try {
        const currentToken = localStorage.getItem('token');
        const headers: HeadersInit = { 'Content-Type': 'application/json' };
        if (currentToken) headers['Authorization'] = `Token ${currentToken}`;

        const ts = Date.now();
        // Always fetch public bookings with all=true & cache-busting so calendar is immediate
        const publicHeaders: HeadersInit = { 'Content-Type': 'application/json' };
        const fetchPromises: any[] = [
          fetch(`${API_BASE}/bookings/?public=true&all=true&_t=${ts}`, { headers: publicHeaders }),
          fetch(`${API_BASE}/venues/?_t=${ts}`, { headers }),
          fetch(`${API_BASE}/technical-services/?_t=${ts}`, { headers }),
          fetch(`${API_BASE}/support-services/?_t=${ts}`, { headers }),
          fetch(`${API_BASE}/departments/?_t=${ts}`, { headers: publicHeaders }).catch(() => null),
          ...(currentToken ? [
            fetch(`${API_BASE}/bookings/?all=true&_t=${ts}`, { headers }),
            fetch(`${API_BASE}/audit-logs/?_t=${ts}`, { headers }),
          ] : [])
        ];

        const responses = await Promise.all(fetchPromises);

        // Check if any authenticated response is 401 (Unauthorized)
        const authResponses = currentToken ? responses.slice(5) : [];
        if (authResponses.some((r: any) => r.status === 401)) {
          console.warn("Unauthorized access detected. Clearing invalid token.");
          setToken(null);
          setUser(null);
          localStorage.removeItem('token');
          localStorage.removeItem('user');
          return;
        }

        const publicBData = await responses[0].json();
        const vData       = await responses[1].json();
        const tData       = await responses[2].json();
        const sData       = await responses[3].json();
        const dData       = responses[4] && responses[4].ok ? await responses[4].json().catch(() => null) : null;
        const ownBData    = currentToken && responses[5] ? await responses[5].json() : null;
        const aData       = currentToken && responses[6] ? await responses[6].json() : [];

        const safeArray = (data: any) => Array.isArray(data?.results) ? data.results : (Array.isArray(data) ? data : []);

        if (dData) {
          setDepartments(safeArray(dData));
        }

        const publicBookings = safeArray(publicBData).map(mapBooking);
        const ownBookings    = ownBData ? safeArray(ownBData).map(mapBooking) : [];

        // Merge: start with public, then overlay with own bookings (which have full detail)
        const ownIds = new Set(ownBookings.map((b: Booking) => b.id));
        const mergedRaw: Booking[] = [
          ...publicBookings.filter((b: Booking) => !ownIds.has(b.id)),
          ...ownBookings,
        ];

        // PRIVACY SHIELD – guest users and event organizers never see private details of other events
        const isStaffAdmin = Boolean(currentToken) && ['system_admin', 'event_management', 'admin_finance', 'leadership'].includes(role);
        const securedBookings = mergedRaw.map((b: Booking) => {
          const isMyBooking = Boolean(currentToken) && user && (
            b.userId?.toString() === user.id?.toString() ||
            b.organizerEmail?.toLowerCase() === user.email?.toLowerCase()
          );

          if (!isStaffAdmin && !isMyBooking) {
            const bStatus = (b.status || '').toLowerCase();
            const isTentative = ['pending', 'management_approved'].includes(bStatus);
            return {
              ...b,
              eventTitle: isTentative ? 'Tentative Hold' : 'Reserved (Unavailable)',
              organizerName: 'Private Booking',
              organizerEmail: 'Hidden',
              organizerPhone: 'Hidden',
              organizerOrganization: b.organizerOrganization || '',
              eventDescription: 'This time slot has been secured by another user.',
              totalPrice: 0,
              participantCount: 0,
              technicalServices: [],
              supportServices: [],
              letterAttachment: null,
              isOverride: false,
              overrideNote: '',
              overrideMarkedByName: null,
              overrideMarkedAt: null,
            };
          }
          return b;
        });

        setBookings(securedBookings);
        setVenues(safeArray(vData).map(mapVenue));

        // Set the services globally so the form can instantly read them!
        setTechnicalServices(safeArray(tData).map(mapService));
        setSupportServices(safeArray(sData).map(mapService));
        if (currentToken) {
          setAuditLogs(safeArray(aData));
        }

      } catch (error) {
        console.error('Failed to fetch data:', error);
      }
    };
    fetchData();

    // ── Auto-refresh polling every 25 seconds for live schedule synchronization ──
    const interval = setInterval(fetchData, 25000);

    // Refresh immediately when user refocuses the browser window
    const handleFocus = () => {
      if (document.visibilityState === 'visible') {
        fetchData();
      }
    };
    window.addEventListener('focus', handleFocus);
    document.addEventListener('visibilitychange', handleFocus);

    return () => {
      clearInterval(interval);
      window.removeEventListener('focus', handleFocus);
      document.removeEventListener('visibilitychange', handleFocus);
    };
  }, [refreshTrigger, token, user, role]); // Removed getHeaders from dependency to prevent loops

  const servicePrices = useMemo(() => {
    const prices: Record<string, number> = {};
    technicalServices.forEach(s => { prices[s.name] = Number(s.price); });
    supportServices.forEach(s => { prices[s.name] = Number(s.price); });
    return prices;
  }, [technicalServices, supportServices]);

  const addBooking = useCallback(async (form: any, onProgress?: (pct: number) => void) => {
    try {
      const formData = new FormData();
      formData.append('venue', form.venueId || form.venue);
      formData.append('event_title', form.eventTitle || form.event_title);
      formData.append('event_description', form.eventDescription || form.event_description || '');
      formData.append('organizer_name', form.organizerName || form.organizer_name || form.name || '');
      formData.append('organizer_email', form.organizerEmail || form.organizer_email || form.email || '');
      formData.append('organizer_phone', form.organizerPhone || form.organizer_phone || form.phone || '');

      formData.append('organization', form.organization || form.organizerOrganization || '');
      formData.append('total_price', (form.totalPrice || form.total_price || 0).toString());

      formData.append('start_date', form.startDate || form.start_date);
      formData.append('end_date', form.endDate || form.end_date);
      formData.append('participant_count', (form.participantCount || form.participant_count || 0).toString());

      const normalizedSchedules = (form.dailySchedules || []).map((ds: any) => ({
        ...ds,
        startTime: ds.allDay ? '08:30' : (ds.startTime || '08:30'),
        endTime: ds.allDay ? '17:30' : (ds.endTime || '17:30')
      }));
      formData.append('daily_schedules', JSON.stringify(normalizedSchedules));

      if (normalizedSchedules.length > 0) {
        const first = normalizedSchedules[0];
        formData.append('start_time', first.startTime);
        const last = normalizedSchedules[normalizedSchedules.length - 1];
        formData.append('end_time', last.endTime);
      }

      const t_services = form.technicalServices || form.technical_services || [];
      const s_services = form.supportServices || form.support_services || [];
      t_services.forEach((id: string) => formData.append('technical_services', id));
      s_services.forEach((id: string) => formData.append('support_services', id));

      if (form.status) formData.append('status', form.status);
      if (form.asGuest) formData.append('as_guest', 'true');

      if (form.letterAttachment) {
        formData.append('letter_attachment', form.letterAttachment);
      }

      // ── Use XHR so we get real upload-progress events ──────────────────
      const responseData = await new Promise<any>((resolve, reject) => {
        const xhr = new XMLHttpRequest();
        xhr.open('POST', `${API_BASE}/bookings/`);

        // Auth header (no Content-Type — browser sets multipart boundary automatically)
        const hdrs = getHeaders(false);
        Object.entries(hdrs).forEach(([k, v]) => {
          if (k.toLowerCase() !== 'content-type') xhr.setRequestHeader(k, v as string);
        });

        // Progress events
        xhr.upload.addEventListener('progress', (e) => {
          if (e.lengthComputable && onProgress) {
            onProgress(Math.round((e.loaded / e.total) * 100));
          }
        });

        xhr.addEventListener('load', () => {
          try {
            const data = JSON.parse(xhr.responseText);
            if (xhr.status >= 200 && xhr.status < 300) {
              resolve(data);
            } else {
              let errMsg = 'Failed to submit booking';
              if (data) {
                if (typeof data === 'string') errMsg = data;
                else if (data.detail) errMsg = data.detail;
                else if (data.error) errMsg = data.error;
                else {
                  const firstField = Object.keys(data)[0];
                  const firstErr = data[firstField];
                  errMsg = `${firstField.replace(/_/g, ' ')}: ${Array.isArray(firstErr) ? firstErr[0] : firstErr}`;
                }
              }
              reject(new Error(errMsg));
            }
          } catch {
            reject(new Error('Invalid server response'));
          }
        });

        xhr.addEventListener('error', () => reject(new Error('Failed to fetch')));
        xhr.addEventListener('timeout', () => reject(new Error('Request timed out. Please try a smaller file or check your connection.')));
        xhr.timeout = 120000; // 2-minute timeout

        xhr.send(formData);
      });

      toast.success('Booking request submitted successfully!');
      refreshData();
      return responseData;
    } catch (error: any) {
      console.error('Booking failed:', error);
      const msg = error.message || 'Failed to submit booking';
      toast.error(msg);
      throw error;
    }
  }, [refreshData, getHeaders]);

  const updateBookingStatus = useCallback(async (id: string, status: string, reason?: string) => {
    try {
      // 1. SAFE MAPPING: Ensure frontend labels match backend choices
      let backendStatus = status.toLowerCase();
      if (backendStatus === 'confirmed') backendStatus = 'paid';
      if (backendStatus === 'override') backendStatus = 'approved';
      if (backendStatus === 'reserved') backendStatus = 'pending';

      const res = await fetch(`${API_BASE}/bookings/${id}/update_status/`, {
        method: 'PATCH',
        headers: getHeaders(),
        body: JSON.stringify({ status: backendStatus, rejection_reason: reason }),
      });

      const responseData = await res.json();

      if (!res.ok) {
        console.error("SERVER ERROR DETAIL:", responseData);
        throw new Error(responseData.error || responseData.detail || JSON.stringify(responseData));
      }

      toast.success(`Booking set to ${backendStatus}`);

      // FIX: Using your app's actual data refresh function
      refreshData();

    } catch (error: any) {
      console.error("Update failed:", error);
      toast.error(error.message || 'Update failed');
      throw error;
    }
  }, [refreshData, getHeaders]);

  const approveManagement = useCallback(async (id: string, approve: boolean, reason?: string) => {
    try {
      const endpoint = approve ? 'approve_management' : 'reject_management';
      const bodyObj = approve ? {} : { rejection_reason: reason };
      const res = await fetch(`${API_BASE}/bookings/${id}/${endpoint}/`, {
        method: 'PATCH',
        headers: getHeaders(),
        body: JSON.stringify(bodyObj),
      });

      let responseData: any = {};
      const contentType = res.headers.get('content-type');
      if (contentType && contentType.includes('application/json')) {
        responseData = await res.json();
      } else {
        const text = await res.text();
        throw new Error(`Server error: ${res.status} ${res.statusText}`);
      }

      if (!res.ok) {
        throw new Error(responseData.error || responseData.detail || responseData.rejection_reason || 'Action failed');
      }

      toast.success(approve ? 'Booking approved by MoA Management' : 'Booking rejected by MoA Management');
      refreshData();
    } catch (error: any) {
      console.error("Management approval failed:", error);
      toast.error(error.message || 'Action failed');
      throw error;
    }
  }, [refreshData, getHeaders]);

  const cancelBooking = useCallback(async (id: string, reason?: string) => {
    try {
      const headers = getHeaders();
      const body = reason ? JSON.stringify({ reason }) : undefined;
      const res = await fetch(`${API_BASE}/bookings/${id}/cancel/`, {
        method: 'PATCH',
        headers,
        ...(body ? { body } : {})
      });
      if (res.ok) {
        toast.success('Booking cancelled successfully (record retained for audit tracking)');
        refreshData();
      } else {
        const data = await res.json().catch(() => ({}));
        throw new Error(data.error || data.detail || 'Cancellation failed');
      }
    } catch (error: any) {
      toast.error(error.message || 'Cancellation failed');
      throw error;
    }
  }, [refreshData, getHeaders]);

  const amendBookingDates = useCallback(async (
    id: string,
    params: { newStartDate?: string; newEndDate?: string; newStartTime?: string; newEndTime?: string; dailySchedules?: any[]; reason?: string }
  ) => {
    try {
      const headers = getHeaders();
      const payload: Record<string, any> = {};
      if (params.newStartDate) payload.new_start_date = params.newStartDate;
      if (params.newEndDate) payload.new_end_date = params.newEndDate;
      if (params.newStartTime) payload.new_start_time = params.newStartTime;
      if (params.newEndTime) payload.new_end_time = params.newEndTime;
      if (params.dailySchedules) payload.daily_schedules = params.dailySchedules;
      if (params.reason) payload.reason = params.reason;

      const res = await fetch(`${API_BASE}/bookings/${id}/amend_dates/`, {
        method: 'POST',
        headers,
        body: JSON.stringify(payload)
      });
      if (res.ok) {
        toast.success('Booking dates amended successfully');
        refreshData();
      } else {
        const data = await res.json().catch(() => ({}));
        throw new Error(data.error || data.detail || 'Failed to amend booking dates');
      }
    } catch (error: any) {
      toast.error(error.message || 'Failed to amend booking dates');
      throw error;
    }
  }, [refreshData, getHeaders]);

  const extendBooking = useCallback(async (id: string, params: { newEndDate?: string; newEndTime?: string; dailySchedules?: any[]; reason?: string }) => {
    return amendBookingDates(id, params);
  }, [amendBookingDates]);

  const setBookingOverride = useCallback(async (id: string, isOverride: boolean, note?: string) => {
    try {
      const headers = getHeaders();
      const res = await fetch(`${API_BASE}/bookings/${id}/set_override/`, {
        method: 'PATCH',
        headers,
        body: JSON.stringify({ is_override: isOverride, override_note: note ?? '' }),
      });
      if (res.ok) {
        toast.success(isOverride ? 'Booking marked as Override Booking' : 'Override Booking indicator removed');
        refreshData();
      } else {
        const data = await res.json().catch(() => ({}));
        throw new Error(data.error || data.detail || 'Failed to update override indicator');
      }
    } catch (error: any) {
      toast.error(error.message || 'Failed to update override indicator');
      throw error;
    }
  }, [refreshData, getHeaders]);

  const deleteBooking = useCallback(async (id: string) => {
    try {
      const res = await fetch(`${API_BASE}/bookings/${id}/`, { method: 'DELETE', headers: getHeaders() });
      if (res.ok || res.status === 204) {
        toast.success('Booking permanently deleted');
        refreshData();
      } else {
        const data = await res.json().catch(() => ({}));
        throw new Error(data.detail || 'Delete failed');
      }
    } catch (error: any) {
      toast.error(error.message || 'Failed to delete booking');
      throw error;
    }
  }, [refreshData, getHeaders]);

  const addService = useCallback(async (type: 'technical' | 'support', name: string, price: number) => {
    const endpoint = type === 'technical' ? 'technical-services' : 'support-services';
    try {
      await fetch(`${API_BASE}/${endpoint}/`, {
        method: 'POST',
        headers: getHeaders(),
        body: JSON.stringify({ name, price }),
      });
      refreshData();
      toast.success('Service added');
    } catch (error) {
      toast.error('Failed to add service');
    }
  }, [refreshData, getHeaders]);

  const removeService = useCallback(async (type: 'technical' | 'support', id: string) => {
    const endpoint = type === 'technical' ? 'technical-services' : 'support-services';
    try {
      await fetch(`${API_BASE}/${endpoint}/${id}/`, { method: 'DELETE', headers: getHeaders() });
      refreshData();
      toast.success('Service removed');
    } catch (error) {
      toast.error('Failed to remove service');
    }
  }, [refreshData, getHeaders]);

  const addDepartment = useCallback(async (name: string, category = 'executive_office') => {
    try {
      const res = await fetch(`${API_BASE}/departments/`, {
        method: 'POST',
        headers: getHeaders(),
        body: JSON.stringify({ name: name.trim(), category, is_active: true })
      });
      if (res.ok) {
        const itemType = category === 'project' ? 'Project' : 'Ministry Executive Office';
        toast.success(`${itemType} "${name}" added successfully`);
        const created = await res.json().catch(() => null);
        if (created) {
          setDepartments(prev => {
            const list = Array.isArray(prev) ? prev : [];
            const exists = list.some(d => d.id === created.id || d.name.toLowerCase() === created.name.toLowerCase());
            if (exists) return list.map(d => d.id === created.id ? created : d);
            return [...list, created];
          });
        }
        refreshData();
      } else {
        const data = await res.json().catch(() => ({}));
        throw new Error(data.name?.[0] || data.error || data.detail || 'Failed to add item');
      }
    } catch (error: any) {
      toast.error(error.message || 'Failed to add item');
      throw error;
    }
  }, [refreshData, getHeaders]);

  const updateDepartment = useCallback(async (id: string | number, name: string, category = 'executive_office') => {
    try {
      const res = await fetch(`${API_BASE}/departments/${id}/`, {
        method: 'PATCH',
        headers: getHeaders(),
        body: JSON.stringify({ name: name.trim(), category })
      });
      if (res.ok) {
        const itemType = category === 'project' ? 'Project' : 'Ministry Executive Office';
        toast.success(`${itemType} updated successfully`);
        const updated = await res.json().catch(() => null);
        if (updated) {
          setDepartments(prev => (Array.isArray(prev) ? prev : []).map(d => d.id === id ? updated : d));
        }
        refreshData();
      } else {
        const data = await res.json().catch(() => ({}));
        throw new Error(data.name?.[0] || data.error || data.detail || 'Failed to update item');
      }
    } catch (error: any) {
      toast.error(error.message || 'Failed to update item');
      throw error;
    }
  }, [refreshData, getHeaders]);

  const removeDepartment = useCallback(async (id: string | number) => {
    try {
      const res = await fetch(`${API_BASE}/departments/${id}/`, {
        method: 'DELETE',
        headers: getHeaders()
      });
      if (res.ok || res.status === 204) {
        toast.success('Removed successfully');
        setDepartments(prev => (Array.isArray(prev) ? prev : []).filter(d => d.id !== id));
        refreshData();
      } else {
        const data = await res.json().catch(() => ({}));
        throw new Error(data.detail || 'Failed to remove item');
      }
    } catch (error: any) {
      toast.error(error.message || 'Failed to remove item');
      throw error;
    }
  }, [refreshData, getHeaders]);

  const updateServicePrice = useCallback(async (id: string, name: string, price: number, type: 'technical' | 'support') => {
    const endpoint = type === 'technical' ? 'technical-services' : 'support-services';
    try {
      await fetch(`${API_BASE}/${endpoint}/${id}/`, {
        method: 'PATCH',
        headers: getHeaders(),
        body: JSON.stringify({ price }),
      });
      refreshData();
      toast.success('Price updated');
    } catch (error) {
      toast.error('Price update failed');
    }
  }, [refreshData, getHeaders]);

  const acknowledgeTechnicalTask = useCallback(async (id: string, acknowledged: boolean) => {
    try {
      const res = await fetch(`${API_BASE}/bookings/${id}/acknowledge_ict/`, {
        method: 'PATCH',
        headers: getHeaders(),
        body: JSON.stringify({ ict_acknowledged: acknowledged }),
      });
      if (res.ok) {
        toast.success(acknowledged ? 'Task acknowledged' : 'Acknowledgment reset');
        refreshData();
      }
    } catch (error) {
      toast.error('Failed to update technical status');
    }
  }, [refreshData, getHeaders]);

  const toggleTechnicalServiceAvailability = useCallback(async (bookingId: string, serviceId: string) => {
    try {
      const booking = bookings.find(b => b.id === bookingId);
      if (!booking) return;

      let newList = [...(booking.unavailableTechnicalServices || [])];
      if (newList.includes(serviceId)) {
        newList = newList.filter(id => id !== serviceId);
      } else {
        newList.push(serviceId);
      }

      const res = await fetch(`${API_BASE}/bookings/${bookingId}/set_unavailable_services/`, {
        method: 'PATCH',
        headers: getHeaders(),
        body: JSON.stringify({ unavailable_technical_services: newList }),
      });
      if (res.ok) {
        toast.success('Service status updated');
        refreshData();
      }
    } catch (error) {
      toast.error('Failed to update service availability');
    }
  }, [bookings, getHeaders, refreshData]);

  const toggleSupportServiceAvailability = useCallback(async (bookingId: string, serviceId: string) => {
    try {
      const booking = bookings.find(b => b.id === bookingId);
      if (!booking) return;

      let newList = [...(booking.unavailableSupportServices || [])];
      if (newList.includes(serviceId)) {
        newList = newList.filter(id => id !== serviceId);
      } else {
        newList.push(serviceId);
      }

      const res = await fetch(`${API_BASE}/bookings/${bookingId}/set_unavailable_support_services/`, {
        method: 'PATCH',
        headers: getHeaders(),
        body: JSON.stringify({ unavailable_support_services: newList }),
      });
      if (res.ok) {
        toast.success('Service status updated');
        refreshData();
      }
    } catch (error) {
      toast.error('Failed to update service availability');
    }
  }, [bookings, getHeaders, refreshData]);

  const acknowledgeCateringTask = useCallback(async (id: string, acknowledged: boolean) => {
    try {
      const res = await fetch(`${API_BASE}/bookings/${id}/acknowledge_catering/`, {
        method: 'PATCH',
        headers: getHeaders(),
        body: JSON.stringify({ catering_acknowledged: acknowledged }),
      });
      if (res.ok) {
        toast.success(acknowledged ? 'Catering task acknowledged' : 'Acknowledgment reset');
        refreshData();
      }
    } catch (error) {
      toast.error('Failed to update catering status');
    }
  }, [refreshData, getHeaders]);

  return (
    <AppContext.Provider value={{
      role, setRole, token, user, login, register, logout, bookings, venues, departments, addBooking, updateBookingStatus, cancelBooking, amendBookingDates, extendBooking, setBookingOverride, deleteBooking,
      approveManagement,
      technicalServices, supportServices, servicePrices,
      addService, removeService, updateServicePrice,
      addDepartment, updateDepartment, removeDepartment,
      acknowledgeTechnicalTask, toggleTechnicalServiceAvailability, acknowledgeCateringTask, toggleSupportServiceAvailability,
      auditLogs, toEthTime,
      refreshData
    }}>
      {children}
    </AppContext.Provider>
  );
}

export function useApp() {
  const ctx = useContext(AppContext);
  if (!ctx) throw new Error('useApp must be used within AppProvider');
  return ctx;
}