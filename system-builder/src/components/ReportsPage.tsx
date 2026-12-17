import { useState, useEffect, useCallback, useMemo } from 'react';
import { useApp, API_BASE } from '@/lib/app-context';
import {
  BarChart,
  Bar,
  XAxis,
  YAxis,
  Tooltip,
  ResponsiveContainer,
  PieChart,
  Pie,
  Cell,
  CartesianGrid,
  AreaChart,
  Area,
} from 'recharts';
import {
  BarChart3,
  Building2,
  Calendar,
  ChevronLeft,
  ChevronRight,
  Clock,
  Download,
  Printer,
  RefreshCw,
  Users,
  Wrench,
  CheckCircle2,
  AlertTriangle,
  Search,
  Award,
  Layers,
  Activity,
  Banknote,
  TrendingUp,
} from 'lucide-react';
import { addDays, addMonths, addYears, format, parseISO } from 'date-fns';
import { Button } from '@/components/ui/button';
import ReportDrillDownModal, {
  PeriodBookingItem,
  ReportDrillDownConfig,
} from './ReportDrillDownModal';

export type ReportPeriod = 'daily' | 'weekly' | 'monthly' | 'quarterly' | 'semi_annual' | 'annual' | 'custom';

const PERIOD_OPTIONS: { id: ReportPeriod; label: string }[] = [
  { id: 'daily', label: 'Daily' },
  { id: 'weekly', label: 'Weekly' },
  { id: 'monthly', label: 'Monthly' },
  { id: 'quarterly', label: 'Quarterly' },
  { id: 'semi_annual', label: 'Semi-Annual' },
  { id: 'annual', label: 'Annual' },
  { id: 'custom', label: 'Custom Range' },
];

const STATUS_CHART_COLORS: Record<string, string> = {
  pending: '#f59e0b',
  reserved: '#f59e0b',
  management_approved: '#14b8a6',
  partial_paid: '#3b82f6',
  paid: '#059669',
  confirmed: '#059669',
  approved: '#8b5cf6',
  rejected: '#ef4444',
  cancelled: '#64748b',
  completed: '#0f172a',
};

export interface UtilizationReportData {
  summary: {
    period: string;
    period_label: string;
    start_date: string;
    end_date: string;
    total_days: number;
    overall_utilization_pct: number;
    total_booked_hours: number;
    total_available_hours: number;
    total_booked_venue_days: number;
    total_bookings: number;
    active_bookings: number;
    total_participants: number;
    avg_participants_per_event: number;
    vacant_venues: number;
    out_of_order_venues: number;
    total_venues: number;
    total_cleaning_hours: number;
    total_maintenance_downtime_hours: number;
  };
  venue_occupancy: Array<{
    venue_id: number;
    venue_name: string;
    venue_type: string;
    capacity: number;
    operational_status: string;
    cleaning_window: string;
    cleaning_hours: number;
    maintenance_events_count: number;
    maintenance_hours: number;
    out_of_order_hours: number;
    maintenance_downtime_hours: number;
    maintenance_dates: Array<{ date: string; start_time: string; end_time: string; hours: number }>;
    available_hours: number;
    availability_pct: number;
    booking_count: number;
    confirmed_count: number;
    booked_days: number;
    booked_hours: number;
    occupancy_rate_pct: number;
    total_participants: number;
    avg_participants_per_event: number;
    max_participants: number;
    capacity_utilization_pct: number;
    peak_capacity_pct: number;
  }>;
  most_booked_venues: UtilizationReportData['venue_occupancy'];
  top_departments: Array<{
    department: string;
    booking_type?: 'internal' | 'external';
    booking_count: number;
    confirmed_count: number;
    booked_hours: number;
    total_participants: number;
  }>;
  top_users: Array<{
    user_key: string;
    name: string;
    email: string;
    department: string;
    booking_count: number;
    confirmed_count: number;
    booked_hours: number;
    total_participants: number;
  }>;
  participants_per_event: Array<{
    booking_id: number;
    ref_id: string;
    event_title: string;
    venue_id: number;
    venue_name: string;
    venue_capacity: number;
    department: string;
    booking_type?: 'internal' | 'external';
    organizer_name: string;
    start_date: string;
    end_date: string;
    status: string;
    is_override?: boolean;
    override_note?: string;
    participant_count: number;
    capacity_utilization_pct: number;
  }>;
  all_period_bookings?: PeriodBookingItem[];
  internal_vs_external?: {
    summary: {
      internal_bookings: number;
      internal_active_bookings: number;
      internal_confirmed_bookings: number;
      internal_pct: number;
      internal_booked_hours: number;
      internal_participants: number;
      internal_collected_revenue: number;
      internal_projected_revenue: number;
      external_bookings: number;
      external_active_bookings: number;
      external_confirmed_bookings: number;
      external_pct: number;
      external_booked_hours: number;
      external_participants: number;
      external_collected_revenue: number;
      external_projected_revenue: number;
    };
    internal_organizations: Array<{
      organization: string;
      category: string;
      booking_count: number;
      active_count: number;
      confirmed_count: number;
      booked_hours: number;
      total_participants: number;
      collected_revenue: number;
      projected_revenue: number;
    }>;
    external_organizations: Array<{
      organization: string;
      category: string;
      booking_count: number;
      active_count: number;
      confirmed_count: number;
      booked_hours: number;
      total_participants: number;
      collected_revenue: number;
      projected_revenue: number;
    }>;
    by_venue: Array<{
      venue_id: number;
      venue_name: string;
      internal_bookings: number;
      external_bookings: number;
      internal_hours: number;
      external_hours: number;
    }>;
  };
  peak_periods: {
    busiest_days_of_week: Array<{ day: string; day_index: number; booking_days: number; booked_hours: number; participants: number }>;
    busiest_dates: Array<{ date: string; bookings: number; booked_hours: number; participants: number }>;
    busiest_months_scope: string;
    busiest_months: Array<{ month_key: string; month: string; full_month: string; bookings: number; booked_hours: number; participants: number }>;
    busiest_time_slots: Array<{ hour: string; label: string; sessions: number }>;
    dayparts: Array<{ slot: string; sessions: number }>;
  };
  status_summary: {
    total: number;
    grouped: {
      pending: number;
      approved: number;
      rejected: number;
      cancelled: number;
      completed: number;
    };
    detailed: Array<{
      status: string;
      label: string;
      count: number;
      percentage: number;
    }>;
  };
  revenue?: {
    summary: {
      collected_revenue: number;
      outstanding_revenue: number;
      projected_revenue: number;
      collection_rate_pct: number;
      avg_revenue_per_booking: number;
    };
    timeline: Array<{
      key: string;
      label: string;
      collected: number;
      outstanding: number;
      projected: number;
      bookings: number;
    }>;
    period_comparisons: Array<{
      period: ReportPeriod;
      label: string;
      start_date: string;
      end_date: string;
      collected: number;
      outstanding: number;
      projected: number;
      bookings: number;
    }>;
    quarterly_breakdown: Array<{
      label: string;
      collected: number;
      outstanding: number;
      projected: number;
      bookings: number;
    }>;
    semi_annual_breakdown: Array<{
      label: string;
      collected: number;
      outstanding: number;
      projected: number;
      bookings: number;
    }>;
    by_venue: Array<{
      venue_id: number;
      venue_name: string;
      venue_type: string;
      booking_count: number;
      paid_bookings_count: number;
      collected_revenue: number;
      outstanding_revenue: number;
      projected_revenue: number;
      revenue_share_pct: number;
    }>;
    by_department: Array<{
      department: string;
      booking_count: number;
      collected_revenue: number;
      outstanding_revenue: number;
      projected_revenue: number;
    }>;
    ledger: Array<{
      booking_id: number;
      ref_id: string;
      event_title: string;
      venue_id: number;
      venue_name: string;
      department: string;
      booking_type?: 'internal' | 'external';
      organizer_name: string;
      start_date: string;
      end_date: string;
      status: string;
      period_share_pct: number;
      booking_total: number;
      period_projected: number;
      period_collected: number;
      period_outstanding: number;
    }>;
  };
}

const formatEtb = (val: number | undefined | null) =>
  `ETB ${Number(val || 0).toLocaleString('en-US', { minimumFractionDigits: 2, maximumFractionDigits: 2 })}`;

const shiftAnchorDate = (anchorStr: string, period: ReportPeriod, dir: -1 | 1): string => {
  try {
    const d = parseISO(anchorStr);
    if (period === 'daily') return format(addDays(d, dir), 'yyyy-MM-dd');
    if (period === 'weekly') return format(addDays(d, dir * 7), 'yyyy-MM-dd');
    if (period === 'monthly') return format(addMonths(d, dir), 'yyyy-MM-dd');
    if (period === 'quarterly') return format(addMonths(d, dir * 3), 'yyyy-MM-dd');
    if (period === 'semi_annual') return format(addMonths(d, dir * 6), 'yyyy-MM-dd');
    return format(addYears(d, dir), 'yyyy-MM-dd');
  } catch {
    return anchorStr;
  }
};

const escapeCsv = (val: unknown): string => {
  const s = String(val ?? '');
  if (s.includes(',') || s.includes('"') || s.includes('\n')) {
    return `"${s.replace(/"/g, '""')}"`;
  }
  return s;
};

export default function ReportsPage() {
  const { token, venues } = useApp();

  const [activeTab, setActiveTab] = useState<'utilization' | 'revenue'>(() => {
    if (typeof window !== 'undefined') {
      const h = window.location.hash || '';
      const qIdx = h.indexOf('?');
      if (qIdx !== -1 && new URLSearchParams(h.slice(qIdx + 1)).get('tab') === 'revenue') {
        return 'revenue';
      }
    }
    return 'utilization';
  });
  const [period, setPeriod] = useState<ReportPeriod>('monthly');
  const [anchorDate, setAnchorDate] = useState<string>(() => format(new Date(), 'yyyy-MM-dd'));
  const [customStartDate, setCustomStartDate] = useState<string>(() => format(new Date(), 'yyyy-MM-dd'));
  const [customEndDate, setCustomEndDate] = useState<string>(() => format(new Date(), 'yyyy-MM-dd'));
  const [selectedVenue, setSelectedVenue] = useState<string>('all');
  const [originFilter, setOriginFilter] = useState<'all' | 'internal' | 'external'>('all');
  const [eventSearch, setEventSearch] = useState<string>('');
  const [revenueSearch, setRevenueSearch] = useState<string>('');
  const [report, setReport] = useState<UtilizationReportData | null>(null);
  const [loading, setLoading] = useState<boolean>(true);
  const [error, setError] = useState<string | null>(null);
  const [drillDown, setDrillDown] = useState<ReportDrillDownConfig | null>(null);

  useEffect(() => {
    const syncTabFromHash = () => {
      const h = window.location.hash || '';
      const qIdx = h.indexOf('?');
      if (qIdx !== -1 && new URLSearchParams(h.slice(qIdx + 1)).get('tab') === 'revenue') {
        setActiveTab('revenue');
      }
    };
    window.addEventListener('hashchange', syncTabFromHash);
    return () => window.removeEventListener('hashchange', syncTabFromHash);
  }, []);

  const fetchReport = useCallback(async () => {
    if (!token) return;
    if (period === 'custom') {
      if (!customStartDate || !customEndDate) {
        setError('Please select both Start Date and End Date.');
        return;
      }
      if (customEndDate < customStartDate) {
        setError('End Date cannot be earlier than Start Date.');
        return;
      }
    }

    setLoading(true);
    setError(null);
    try {
      const params = new URLSearchParams({
        period,
        anchor_date: anchorDate,
      });
      if (period === 'custom') {
        params.set('start_date', customStartDate);
        params.set('end_date', customEndDate);
      }
      if (selectedVenue !== 'all') {
        params.set('venue_id', selectedVenue);
      }
      const res = await fetch(`${API_BASE}/reports/utilization/?${params.toString()}`, {
        headers: {
          'Content-Type': 'application/json',
          Authorization: `Token ${token}`,
        },
      });
      if (!res.ok) {
        const errData = await res.json().catch(() => ({}));
        throw new Error(errData.error || errData.detail || `Failed to load report (${res.status})`);
      }
      const data: UtilizationReportData = await res.json();
      setReport(data);
    } catch (err: any) {
      setError(err.message || 'Failed to load utilization report.');
    } finally {
      setLoading(false);
    }
  }, [token, period, anchorDate, customStartDate, customEndDate, selectedVenue]);

  useEffect(() => {
    fetchReport();
  }, [fetchReport]);

  const filteredEvents = useMemo(() => {
    if (!report?.participants_per_event) return [];
    const q = eventSearch.trim().toLowerCase();
    return report.participants_per_event.filter((ev) => {
      if (originFilter !== 'all' && ev.booking_type && ev.booking_type !== originFilter) return false;
      if (!q) return true;
      return `${ev.ref_id} ${ev.event_title} ${ev.venue_name} ${ev.department} ${ev.organizer_name}`
        .toLowerCase()
        .includes(q);
    });
  }, [report, eventSearch, originFilter]);

  const filteredRevenueLedger = useMemo(() => {
    if (!report?.revenue?.ledger) return [];
    const q = revenueSearch.trim().toLowerCase();
    return report.revenue.ledger.filter((item) => {
      if (originFilter !== 'all' && item.booking_type && item.booking_type !== originFilter) return false;
      if (!q) return true;
      return `${item.ref_id} ${item.event_title} ${item.venue_name} ${item.department} ${item.organizer_name}`
        .toLowerCase()
        .includes(q);
    });
  }, [report, revenueSearch, originFilter]);

  const allPeriodBookings = useMemo<PeriodBookingItem[]>(() => {
    if (!report) return [];
    if (report.all_period_bookings) return report.all_period_bookings;
    const ledgerById = new Map((report.revenue?.ledger || []).map((l) => [l.booking_id, l]));
    return report.participants_per_event.map((ev) => {
      const rev = ledgerById.get(ev.booking_id);
      return {
        ...ev,
        booking_total: rev?.booking_total ?? 0,
        period_projected: rev?.period_projected ?? 0,
        period_collected: rev?.period_collected ?? 0,
        period_outstanding: rev?.period_outstanding ?? 0,
      };
    });
  }, [report]);

  const activePeriodBookings = useMemo(
    () => allPeriodBookings.filter((b) => !['cancelled', 'rejected'].includes(b.status)),
    [allPeriodBookings]
  );

  const openVenueBookingsDrillDown = (venueId: number, venueName: string, typeFilter?: 'internal' | 'external') => {
    const matches = allPeriodBookings.filter((b) => {
      if (Number(b.venue_id) !== Number(venueId)) return false;
      if (typeFilter && b.booking_type !== typeFilter) return false;
      return true;
    });
    setDrillDown({
      kind: 'bookings',
      title: typeFilter ? `${venueName} — ${typeFilter === 'internal' ? 'Internal' : 'External'} Bookings` : `${venueName} — Bookings Detail`,
      subtitle: `${report?.summary.period_label || ''} • ${matches.length} booking(s) found`,
      bookings: matches,
      manageQuery: `tab=all&venue=${venueId}`,
    });
  };

  const openDepartmentDrillDown = (department: string) => {
    const matches = activePeriodBookings.filter((b) => b.department === department);
    setDrillDown({
      kind: 'bookings',
      title: `${department} — Bookings`,
      subtitle: `${report?.summary.period_label || ''} • ${matches.length} active booking(s)`,
      bookings: matches,
      manageQuery: `tab=all&q=${encodeURIComponent(department)}`,
    });
  };

  const openUserDrillDown = (userKey: string, name: string) => {
    const matches = activePeriodBookings.filter(
      (b) => (b.user_key && b.user_key === userKey) || b.organizer_name === name
    );
    setDrillDown({
      kind: 'bookings',
      title: `${name} — Bookings`,
      subtitle: `${report?.summary.period_label || ''} • ${matches.length} active booking(s)`,
      bookings: matches,
      manageQuery: `tab=all&q=${encodeURIComponent(name)}`,
    });
  };

  const openStatusDrillDown = (group: 'pending' | 'approved' | 'rejected' | 'cancelled' | 'completed' | 'all', label: string) => {
    const matches =
      group === 'all'
        ? allPeriodBookings
        : allPeriodBookings.filter((b) => {
            if (b.status_group) return b.status_group === group;
            if (group === 'pending') return ['pending', 'reserved'].includes(b.status);
            if (group === 'approved') return ['management_approved', 'partial_paid', 'paid', 'confirmed', 'approved'].includes(b.status);
            return b.status === group;
          });
    setDrillDown({
      kind: 'bookings',
      title: `Status: ${label}`,
      subtitle: `${report?.summary.period_label || ''} • ${matches.length} booking(s)`,
      bookings: matches,
      manageQuery: group === 'all' ? 'tab=all' : `tab=all${group === 'cancelled' || group === 'rejected' ? `&status=${group}` : ''}`,
    });
  };

  const openHourSlotDrillDown = (hourStr: string, label: string) => {
    const slotHour = parseInt(hourStr.split(':')[0], 10);
    const matches = activePeriodBookings.filter((b) => {
      const stH = parseInt((b.start_time || '08:30').split(':')[0], 10);
      const etParts = (b.end_time || '17:30').split(':').map(Number);
      const etMin = (etParts[0] || 17) * 60 + (etParts[1] || 30);
      return stH < slotHour + 1 && etMin > slotHour * 60;
    });
    setDrillDown({
      kind: 'bookings',
      title: `Peak Time Slot: ${label}`,
      subtitle: `${report?.summary.period_label || ''} • ${matches.length} active booking(s) overlapping this hour`,
      bookings: matches,
    });
  };

  const openWeekdayDrillDown = (dayIndex: number, dayName: string) => {
    const matches = activePeriodBookings.filter((b) => {
      const dates = b.period_dates && b.period_dates.length > 0 ? b.period_dates : [b.start_date];
      return dates.some((dStr) => {
        try {
          const jsDay = parseISO(dStr).getDay();
          const pyDay = (jsDay + 6) % 7;
          return pyDay === dayIndex;
        } catch {
          return false;
        }
      });
    });
    setDrillDown({
      kind: 'bookings',
      title: `Peak Day of Week: ${dayName}`,
      subtitle: `${report?.summary.period_label || ''} • ${matches.length} active booking(s) on ${dayName}`,
      bookings: matches,
    });
  };

  const openDateDrillDown = (dateStr: string) => {
    const matches = activePeriodBookings.filter((b) => {
      if (b.period_dates && b.period_dates.length > 0) return b.period_dates.includes(dateStr);
      return b.start_date <= dateStr && b.end_date >= dateStr;
    });
    setDrillDown({
      kind: 'bookings',
      title: `Peak Date: ${dateStr}`,
      subtitle: `${matches.length} active event(s) scheduled on ${dateStr}`,
      bookings: matches,
      manageQuery: `tab=all&date=${dateStr}`,
    });
  };

  const openDaypartDrillDown = (slotLabel: string) => {
    const lower = slotLabel.toLowerCase();
    const matches = activePeriodBookings.filter((b) => {
      const [sh, sm] = (b.start_time || '08:30').split(':').map(Number);
      const [eh, em] = (b.end_time || '17:30').split(':').map(Number);
      const st = (sh || 8) * 60 + (sm || 30);
      const et = (eh || 17) * 60 + (em || 30);
      if (lower.includes('morning')) return st < 12 * 60 && et > 8 * 60 + 30;
      if (lower.includes('afternoon')) return st < 17 * 60 + 30 && et > 12 * 60;
      return et > 17 * 60 + 30;
    });
    setDrillDown({
      kind: 'bookings',
      title: `Daypart: ${slotLabel}`,
      subtitle: `${report?.summary.period_label || ''} • ${matches.length} active booking(s)`,
      bookings: matches,
    });
  };

  const openSingleBookingDrillDown = (bookingId: number) => {
    const found = allPeriodBookings.find((b) => b.booking_id === bookingId);
    if (!found) return;
    setDrillDown({
      kind: 'single_booking',
      title: found.event_title,
      subtitle: `${found.ref_id} • ${found.venue_name}`,
      booking: found,
    });
  };

  const handleExportCsv = () => {
    if (!report) return;
    const rows: string[][] = [];
    rows.push(['MoA Conference Portal — Facility Utilization Report']);
    rows.push(['Period', report.summary.period_label, 'Range', `${report.summary.start_date} to ${report.summary.end_date}`]);
    rows.push(['Overall Facility Utilization (%)', String(report.summary.overall_utilization_pct)]);
    rows.push(['Total Booked Hours', String(report.summary.total_booked_hours), 'Total Available Hours', String(report.summary.total_available_hours)]);
    rows.push(['Total Bookings', String(report.summary.total_bookings), 'Total Participants', String(report.summary.total_participants)]);
    rows.push([]);

    rows.push(['--- Venue Occupancy, Availability & Capacity Utilization ---']);
    rows.push([
      'Venue',
      'Type',
      'Status',
      'Bookings',
      'Confirmed',
      'Booked Days',
      'Booked Hours',
      'Available Hours',
      'Occupancy (%)',
      'Capacity',
      'Total Participants',
      'Avg Participants/Event',
      'Avg Capacity Util (%)',
      'Peak Capacity Util (%)',
      'Cleaning Hours',
      'Maintenance Events',
      'Maintenance Downtime Hours',
      'Availability (%)',
    ]);
    report.venue_occupancy.forEach((v) => {
      rows.push([
        v.venue_name,
        v.venue_type,
        v.operational_status,
        String(v.booking_count),
        String(v.confirmed_count),
        String(v.booked_days),
        String(v.booked_hours),
        String(v.available_hours),
        String(v.occupancy_rate_pct),
        String(v.capacity),
        String(v.total_participants),
        String(v.avg_participants_per_event),
        String(v.capacity_utilization_pct),
        String(v.peak_capacity_pct),
        String(v.cleaning_hours),
        String(v.maintenance_events_count),
        String(v.maintenance_downtime_hours),
        String(v.availability_pct),
      ]);
    });
    rows.push([]);

    rows.push(['--- Booking Status Summary ---']);
    rows.push(['Group', 'Pending', 'Approved', 'Rejected', 'Cancelled', 'Completed']);
    rows.push([
      'Count',
      String(report.status_summary.grouped.pending),
      String(report.status_summary.grouped.approved),
      String(report.status_summary.grouped.rejected),
      String(report.status_summary.grouped.cancelled),
      String(report.status_summary.grouped.completed),
    ]);
    rows.push([]);

    rows.push(['--- Top Departments ---']);
    rows.push(['Department', 'Type', 'Bookings', 'Confirmed', 'Booked Hours', 'Total Participants']);
    report.top_departments.forEach((d) => {
      rows.push([d.department, d.booking_type || 'internal', String(d.booking_count), String(d.confirmed_count), String(d.booked_hours), String(d.total_participants)]);
    });
    rows.push([]);

    if (report.internal_vs_external) {
      const ie = report.internal_vs_external.summary;
      rows.push(['--- Internal vs External Bookings Summary ---']);
      rows.push(['Classification', 'Total Bookings', 'Share (%)', 'Active Bookings', 'Booked Hours', 'Participants', 'Collected Revenue (ETB)', 'Projected Revenue (ETB)']);
      rows.push(['Internal (Ministry Departments & Projects)', String(ie.internal_bookings), String(ie.internal_pct), String(ie.internal_active_bookings), String(ie.internal_booked_hours), String(ie.internal_participants), String(ie.internal_collected_revenue), String(ie.internal_projected_revenue)]);
      rows.push(['External (External Organizations)', String(ie.external_bookings), String(ie.external_pct), String(ie.external_active_bookings), String(ie.external_booked_hours), String(ie.external_participants), String(ie.external_collected_revenue), String(ie.external_projected_revenue)]);
      rows.push([]);
    }

    rows.push(['--- Top Users ---']);
    rows.push(['Name', 'Email', 'Department', 'Bookings', 'Confirmed', 'Booked Hours', 'Total Participants']);
    report.top_users.forEach((u) => {
      rows.push([u.name, u.email, u.department, String(u.booking_count), String(u.confirmed_count), String(u.booked_hours), String(u.total_participants)]);
    });
    rows.push([]);

    rows.push(['--- Participants per Event ---']);
    rows.push(['Ref ID', 'Event Title', 'Venue', 'Department', 'Organizer', 'Start Date', 'End Date', 'Status', 'Participants', 'Venue Capacity', 'Capacity Util (%)']);
    report.participants_per_event.forEach((ev) => {
      rows.push([
        ev.ref_id,
        ev.event_title,
        ev.venue_name,
        ev.department,
        ev.organizer_name,
        ev.start_date,
        ev.end_date,
        ev.status,
        String(ev.participant_count),
        String(ev.venue_capacity),
        String(ev.capacity_utilization_pct),
      ]);
    });

    if (report.revenue) {
      rows.push([]);
      rows.push(['--- Revenue Summary ---']);
      rows.push(['Collected Revenue (ETB)', String(report.revenue.summary.collected_revenue), 'Outstanding Receivables (ETB)', String(report.revenue.summary.outstanding_revenue), 'Total Projected Revenue (ETB)', String(report.revenue.summary.projected_revenue)]);
      rows.push([]);
      rows.push(['--- Multi-Period Revenue Comparison ---']);
      rows.push(['Period', 'Label', 'Range', 'Bookings', 'Collected (ETB)', 'Outstanding (ETB)', 'Projected (ETB)']);
      report.revenue.period_comparisons.forEach((pc) => {
        rows.push([pc.period, pc.label, `${pc.start_date} to ${pc.end_date}`, String(pc.bookings), String(pc.collected), String(pc.outstanding), String(pc.projected)]);
      });
      rows.push([]);
      rows.push(['--- Revenue by Venue ---']);
      rows.push(['Venue', 'Bookings', 'Paid Bookings', 'Collected (ETB)', 'Outstanding (ETB)', 'Projected (ETB)', 'Share (%)']);
      report.revenue.by_venue.forEach((rv) => {
        rows.push([rv.venue_name, String(rv.booking_count), String(rv.paid_bookings_count), String(rv.collected_revenue), String(rv.outstanding_revenue), String(rv.projected_revenue), String(rv.revenue_share_pct)]);
      });
      rows.push([]);
      rows.push(['--- Revenue Ledger ---']);
      rows.push(['Ref ID', 'Event', 'Venue', 'Department', 'Dates', 'Status', 'Period Share (%)', 'Booking Total (ETB)', 'Period Collected (ETB)', 'Period Outstanding (ETB)', 'Period Projected (ETB)']);
      report.revenue.ledger.forEach((rl) => {
        rows.push([rl.ref_id, rl.event_title, rl.venue_name, rl.department, `${rl.start_date} to ${rl.end_date}`, rl.status, String(rl.period_share_pct), String(rl.booking_total), String(rl.period_collected), String(rl.period_outstanding), String(rl.period_projected)]);
      });
    }

    const csvContent = rows.map((r) => r.map(escapeCsv).join(',')).join('\n');
    const blob = new Blob([csvContent], { type: 'text/csv;charset=utf-8;' });
    const url = URL.createObjectURL(blob);
    const link = document.createElement('a');
    link.href = url;
    link.download = `moa-utilization-report-${report.summary.period}-${report.summary.start_date}.csv`;
    link.click();
    URL.revokeObjectURL(url);
  };

  return (
    <div className="max-w-[1400px] mx-auto pb-20 space-y-6 animate-in fade-in duration-500">
      {/* Header */}
      <div className="flex flex-col lg:flex-row lg:items-center justify-between gap-4">
        <div>
          <h1 className="text-2xl sm:text-3xl font-black text-slate-900 flex items-center gap-3 tracking-tight">
            <BarChart3 className="w-7 h-7 sm:w-8 sm:h-8 text-[#268053]" />
            Facility Utilization & Occupancy Reports
          </h1>
          <p className="text-sm text-slate-500 font-medium mt-1">
            Monitor individual venue occupancy, facility availability, peak periods, departments, users, and participant capacity.
          </p>
        </div>
        <div className="flex flex-wrap items-center gap-2 print:hidden">
          <Button variant="outline" size="sm" onClick={fetchReport} disabled={loading} className="font-bold text-xs">
            <RefreshCw className={`w-3.5 h-3.5 mr-1.5 ${loading ? 'animate-spin' : ''}`} />
            Refresh
          </Button>
          <Button variant="outline" size="sm" onClick={handleExportCsv} disabled={!report} className="font-bold text-xs">
            <Download className="w-3.5 h-3.5 mr-1.5" />
            Export CSV
          </Button>
          <Button
            size="sm"
            onClick={() => window.print()}
            disabled={!report}
            className="bg-[#268053] hover:bg-[#1b5e3a] text-white font-bold text-xs"
          >
            <Printer className="w-3.5 h-3.5 mr-1.5" />
            Print Report
          </Button>
        </div>
      </div>

      {/* Period & Venue Filter Bar */}
      <div className="bg-white border border-slate-200 rounded-2xl p-4 shadow-sm space-y-4 print:hidden">
        <div className="flex flex-col xl:flex-row xl:items-center justify-between gap-4">
          {/* Period Pills */}
          <div className="flex flex-wrap items-center gap-1.5">
            {PERIOD_OPTIONS.map((opt) => (
              <button
                key={opt.id}
                type="button"
                onClick={() => {
                  if (opt.id === 'custom') {
                    setCustomStartDate(report?.summary.start_date || anchorDate);
                    setCustomEndDate(report?.summary.end_date || anchorDate);
                  } else if (period === 'custom' && customStartDate) {
                    setAnchorDate(customStartDate);
                  }
                  setPeriod(opt.id);
                }}
                className={`px-3.5 py-2 rounded-xl text-xs font-bold transition-all ${
                  period === opt.id
                    ? 'bg-[#268053] text-white shadow-sm'
                    : 'bg-slate-100 text-slate-600 hover:bg-slate-200'
                }`}
              >
                {opt.label}
              </button>
            ))}
          </div>

          {/* Period Navigation, Reference Date & Venue Filter */}
          <div className="flex flex-wrap items-center gap-2.5">
            <div className="flex items-center bg-slate-50 border border-slate-200 rounded-xl p-1">
              <button
                type="button"
                aria-label="Previous period"
                disabled={period === 'custom'}
                onClick={() => setAnchorDate((prev) => shiftAnchorDate(prev, period === 'custom' ? 'daily' : period, -1))}
                className="p-1.5 rounded-lg hover:bg-white text-slate-600 transition-colors disabled:opacity-40"
              >
                <ChevronLeft size={16} />
              </button>
              <input
                type="date"
                aria-label="Reference Date"
                value={period === 'custom' ? customStartDate : anchorDate}
                onChange={(e) => {
                  if (!e.target.value) return;
                  setAnchorDate(e.target.value);
                  if (period === 'custom') {
                    setCustomStartDate(e.target.value);
                    setCustomEndDate(e.target.value);
                  }
                }}
                className="bg-transparent text-xs font-bold text-slate-700 px-2 outline-none"
              />
              <button
                type="button"
                aria-label="Next period"
                disabled={period === 'custom'}
                onClick={() => setAnchorDate((prev) => shiftAnchorDate(prev, period === 'custom' ? 'daily' : period, 1))}
                className="p-1.5 rounded-lg hover:bg-white text-slate-600 transition-colors disabled:opacity-40"
              >
                <ChevronRight size={16} />
              </button>
            </div>

            <Button
              variant="outline"
              size="sm"
              onClick={() => {
                const todayStr = format(new Date(), 'yyyy-MM-dd');
                setAnchorDate(todayStr);
                if (period === 'custom') {
                  setCustomStartDate(todayStr);
                  setCustomEndDate(todayStr);
                }
              }}
              className="text-xs font-bold h-9"
            >
              Today
            </Button>

            <div className="relative">
              <Building2 className="w-4 h-4 text-slate-400 absolute left-3 top-1/2 -translate-y-1/2" />
              <select
                aria-label="Filter by Venue"
                value={selectedVenue}
                onChange={(e) => setSelectedVenue(e.target.value)}
                className="pl-9 pr-8 py-2 text-xs font-bold text-slate-700 bg-slate-50 border border-slate-200 rounded-xl outline-none focus:ring-2 focus:ring-[#268053]/20 focus:border-[#268053]"
              >
                <option value="all">All Facilities ({venues.length})</option>
                {venues.map((v) => (
                  <option key={v.id} value={v.id}>
                    {v.name}
                  </option>
                ))}
              </select>
            </div>
          </div>
        </div>

        {/* Specific Date & Custom Date Range Filter Row */}
        <div className="flex flex-wrap items-center justify-between gap-3 pt-3 border-t border-slate-100">
          <div className="flex flex-wrap items-center gap-2.5">
            <span className="text-[11px] font-black uppercase tracking-wider text-slate-500 flex items-center gap-1.5">
              <Calendar size={13} className="text-[#268053]" />
              Date Range Filter:
            </span>
            <div className="flex items-center gap-1.5 bg-slate-50 border border-slate-200 rounded-xl px-2.5 py-1.5">
              <span className="text-[10px] font-bold uppercase text-slate-400">From</span>
              <input
                type="date"
                aria-label="Start Date"
                value={period === 'custom' ? customStartDate : (report?.summary.start_date || anchorDate)}
                onChange={(e) => {
                  const val = e.target.value;
                  if (!val) return;
                  setCustomStartDate(val);
                  if (period !== 'custom') {
                    setCustomEndDate(val > (report?.summary.end_date || val) ? val : (report?.summary.end_date || val));
                  }
                  setPeriod('custom');
                }}
                className="bg-transparent text-xs font-bold text-slate-700 outline-none"
              />
            </div>
            <div className="flex items-center gap-1.5 bg-slate-50 border border-slate-200 rounded-xl px-2.5 py-1.5">
              <span className="text-[10px] font-bold uppercase text-slate-400">To</span>
              <input
                type="date"
                aria-label="End Date"
                value={period === 'custom' ? customEndDate : (report?.summary.end_date || anchorDate)}
                onChange={(e) => {
                  const val = e.target.value;
                  if (!val) return;
                  setCustomEndDate(val);
                  if (period !== 'custom') {
                    const startBase = report?.summary.start_date || anchorDate;
                    setCustomStartDate(val < startBase ? val : startBase);
                  }
                  setPeriod('custom');
                }}
                className="bg-transparent text-xs font-bold text-slate-700 outline-none"
              />
            </div>
            <Button
              type="button"
              variant="outline"
              size="sm"
              onClick={() => {
                setAnchorDate(period === 'custom' ? customStartDate : anchorDate);
                setPeriod('daily');
              }}
              className="text-xs font-bold h-8"
            >
              Filter Single Date
            </Button>
            {period === 'custom' && (
              <Button
                type="button"
                variant="ghost"
                size="sm"
                onClick={() => setPeriod('monthly')}
                className="text-xs font-bold text-rose-600 hover:text-rose-700 hover:bg-rose-50 h-8"
              >
                Reset to Monthly
              </Button>
            )}
          </div>
        </div>

        {report && (
          <div className="flex flex-wrap items-center justify-between gap-2 pt-3 border-t border-slate-100 text-xs text-slate-500">
            <span className="font-bold text-slate-700 flex items-center gap-1.5">
              <Calendar size={14} className="text-[#268053]" />
              Reporting Window: <span className="text-[#268053]">{report.summary.period_label}</span>
              <span className="text-slate-400 font-normal">
                ({report.summary.start_date} to {report.summary.end_date} &bull; {report.summary.total_days} days)
              </span>
            </span>
          </div>
        )}
      </div>

      {/* Report Mode Switcher */}
      <div className="flex flex-wrap gap-2 border-b border-slate-200 pb-2 print:hidden">
        <button
          type="button"
          onClick={() => setActiveTab('utilization')}
          className={`px-4 py-2 rounded-xl text-xs font-black flex items-center gap-2 transition-all ${
            activeTab === 'utilization'
              ? 'bg-[#112a1f] text-white shadow-sm'
              : 'bg-white text-slate-600 border border-slate-200 hover:bg-slate-50'
          }`}
        >
          <BarChart3 size={15} />
          Facility Utilization & Occupancy
        </button>
        <button
          type="button"
          onClick={() => setActiveTab('revenue')}
          className={`px-4 py-2 rounded-xl text-xs font-black flex items-center gap-2 transition-all ${
            activeTab === 'revenue'
              ? 'bg-[#112a1f] text-white shadow-sm'
              : 'bg-white text-slate-600 border border-slate-200 hover:bg-slate-50'
          }`}
        >
          <Banknote size={15} />
          Revenue Reports
        </button>
      </div>

      {/* Loading / Error states */}
      {error && (
        <div className="bg-rose-50 border border-rose-200 text-rose-800 rounded-2xl p-5 flex items-center gap-3 text-sm font-medium">
          <AlertTriangle className="w-5 h-5 text-rose-600 shrink-0" />
          <span>{error}</span>
        </div>
      )}

      {loading && !report && (
        <div className="bg-white border border-slate-200 rounded-2xl p-16 text-center text-slate-500">
          <div className="w-8 h-8 border-2 border-[#268053]/20 border-t-[#268053] rounded-full animate-spin mx-auto mb-3" />
          <p className="text-sm font-bold">Generating utilization report...</p>
        </div>
      )}

      {report && activeTab === 'utilization' && (
        <>
          {/* KPI Summary Strip */}
          <div className="grid grid-cols-1 sm:grid-cols-2 xl:grid-cols-4 gap-4">
            <button
              type="button"
              onClick={() =>
                setDrillDown({
                  kind: 'venues',
                  title: 'Facility Occupancy & Utilization Breakdown',
                  subtitle: `${report.summary.period_label} • ${report.summary.total_booked_hours}h booked of ${report.summary.total_available_hours}h available`,
                  venues: report.venue_occupancy,
                })
              }
              className="text-left bg-[#112a1f] text-white rounded-2xl p-5 border border-emerald-500/20 shadow-sm hover:shadow-lg hover:border-emerald-400/50 transition-all cursor-pointer group"
            >
              <div className="flex items-center justify-between mb-2">
                <span className="text-[11px] font-black uppercase tracking-widest text-emerald-300">
                  Total Occupancy & Utilization
                </span>
                <Activity className="w-5 h-5 text-emerald-400 group-hover:scale-110 transition-transform" />
              </div>
              <p className="text-3xl font-black">{report.summary.overall_utilization_pct}%</p>
              <p className="text-xs text-emerald-100/80 mt-1">
                {report.summary.total_booked_hours}h / {report.summary.total_available_hours}h &bull; {report.summary.total_booked_venue_days} venue-days occupied
              </p>
            </button>

            <button
              type="button"
              onClick={() => openStatusDrillDown('all', 'All Bookings in Period')}
              className="text-left bg-white rounded-2xl p-5 border border-slate-200 shadow-sm hover:shadow-md hover:border-[#268053]/40 transition-all cursor-pointer group"
            >
              <div className="flex items-center justify-between mb-2">
                <span className="text-[11px] font-black uppercase tracking-widest text-slate-400">
                  Total Bookings
                </span>
                <Layers className="w-5 h-5 text-[#268053] group-hover:scale-110 transition-transform" />
              </div>
              <p className="text-3xl font-black text-slate-900">{report.summary.total_bookings}</p>
              <p className="text-xs text-slate-500 mt-1">
                {report.summary.active_bookings} active/occupied &bull; {report.status_summary.grouped.cancelled + report.status_summary.grouped.rejected} cancelled/rejected
              </p>
            </button>

            <button
              type="button"
              onClick={() =>
                setDrillDown({
                  kind: 'bookings',
                  title: 'Event Participation Breakdown',
                  subtitle: `${report.summary.period_label} • ${report.summary.total_participants.toLocaleString()} total participants`,
                  bookings: [...activePeriodBookings].sort((a, b) => b.participant_count - a.participant_count),
                  manageQuery: 'tab=all',
                })
              }
              className="text-left bg-white rounded-2xl p-5 border border-slate-200 shadow-sm hover:shadow-md hover:border-blue-300 transition-all cursor-pointer group"
            >
              <div className="flex items-center justify-between mb-2">
                <span className="text-[11px] font-black uppercase tracking-widest text-slate-400">
                  Total Participants
                </span>
                <Users className="w-5 h-5 text-blue-600 group-hover:scale-110 transition-transform" />
              </div>
              <p className="text-3xl font-black text-slate-900">
                {report.summary.total_participants.toLocaleString()}
              </p>
              <p className="text-xs text-slate-500 mt-1">
                Avg {report.summary.avg_participants_per_event} participants per active event
              </p>
            </button>

            <button
              type="button"
              onClick={() =>
                setDrillDown({
                  kind: 'downtime',
                  title: 'Venue Availability & Maintenance Downtime',
                  subtitle: `${report.summary.period_label} • ${report.summary.vacant_venues}/${report.summary.total_venues} vacant`,
                  venues: report.venue_occupancy,
                })
              }
              className="text-left bg-white rounded-2xl p-5 border border-slate-200 shadow-sm hover:shadow-md hover:border-amber-300 transition-all cursor-pointer group"
            >
              <div className="flex items-center justify-between mb-2">
                <span className="text-[11px] font-black uppercase tracking-widest text-slate-400">
                  Availability & Downtime
                </span>
                <Wrench className="w-5 h-5 text-amber-600 group-hover:scale-110 transition-transform" />
              </div>
              <p className="text-3xl font-black text-slate-900">
                {report.summary.vacant_venues}/{report.summary.total_venues}
                <span className="text-sm font-bold text-slate-500 ml-1.5">Vacant</span>
              </p>
              <p className="text-xs text-slate-500 mt-1">
                {report.summary.out_of_order_venues} Out of Order &bull; {report.summary.total_maintenance_downtime_hours}h maint. &bull; {report.summary.total_cleaning_hours}h cleaning
              </p>
            </button>
          </div>

          {/* Row 1: Most Booked Venues Chart + Booking Status Summary */}
          <div className="grid grid-cols-1 lg:grid-cols-3 gap-6">
            {/* Most Frequently Booked Venues & Occupancy */}
            <div className="lg:col-span-2 bg-white border border-slate-200 rounded-2xl p-6 shadow-sm hover:border-[#268053]/30 transition-all">
              <div
                onClick={() =>
                  setDrillDown({
                    kind: 'venues',
                    title: 'Most Frequently Booked Venues & Occupancy',
                    subtitle: `${report.summary.period_label} • Click any venue row to inspect its bookings`,
                    venues: report.most_booked_venues,
                  })
                }
                className="flex items-center justify-between mb-4 cursor-pointer group"
              >
                <div>
                  <h2 className="text-base font-black text-slate-900 group-hover:text-[#268053] transition-colors">
                    Most Frequently Booked Venues & Occupancy
                  </h2>
                  <p className="text-xs text-slate-500">Booked events and occupancy rate (%) per facility (click bars or header for details)</p>
                </div>
                <span className="text-[11px] font-bold text-[#268053] shrink-0">View Details &rarr;</span>
              </div>
              {report.most_booked_venues.length === 0 ? (
                <p className="text-sm text-slate-400 py-12 text-center">No venue data available for this period.</p>
              ) : (
                <div className="h-72">
                  <ResponsiveContainer width="100%" height="100%">
                    <BarChart data={report.most_booked_venues} margin={{ top: 10, right: 20, left: 0, bottom: 20 }}>
                      <CartesianGrid strokeDasharray="3 3" stroke="#f1f5f9" />
                      <XAxis dataKey="venue_name" tick={{ fontSize: 11, fill: '#475569' }} interval={0} angle={-15} textAnchor="end" height={55} />
                      <YAxis yAxisId="left" tick={{ fontSize: 11, fill: '#475569' }} allowDecimals={false} />
                      <YAxis yAxisId="right" orientation="right" tick={{ fontSize: 11, fill: '#64748b' }} domain={[0, 100]} unit="%" />
                      <Tooltip />
                      <Bar
                        yAxisId="left"
                        dataKey="booking_count"
                        name="Bookings"
                        fill="#268053"
                        radius={[6, 6, 0, 0]}
                        className="cursor-pointer"
                        onClick={(data: any) => data?.venue_id && openVenueBookingsDrillDown(data.venue_id, data.venue_name)}
                      />
                      <Bar
                        yAxisId="right"
                        dataKey="occupancy_rate_pct"
                        name="Occupancy %"
                        fill="#3b82f6"
                        radius={[6, 6, 0, 0]}
                        className="cursor-pointer"
                        onClick={(data: any) => data?.venue_id && openVenueBookingsDrillDown(data.venue_id, data.venue_name)}
                      />
                    </BarChart>
                  </ResponsiveContainer>
                </div>
              )}
            </div>

            {/* Booking Status Summary */}
            <div className="bg-white border border-slate-200 rounded-2xl p-6 shadow-sm flex flex-col hover:border-[#268053]/30 transition-all">
              <div
                onClick={() => openStatusDrillDown('all', 'All Bookings by Status')}
                className="cursor-pointer group mb-4"
              >
                <div className="flex items-center justify-between">
                  <h2 className="text-base font-black text-slate-900 group-hover:text-[#268053] transition-colors">
                    Booking Status Summary
                  </h2>
                  <span className="text-[11px] font-bold text-[#268053]">All &rarr;</span>
                </div>
                <p className="text-xs text-slate-500">Click any status tile or slice to inspect bookings</p>
              </div>

              <div className="grid grid-cols-2 sm:grid-cols-3 lg:grid-cols-2 gap-2 mb-4">
                {[
                  { key: 'pending' as const, label: 'Pending', value: report.status_summary.grouped.pending, cls: 'bg-amber-50 text-amber-800 border-amber-200 hover:bg-amber-100' },
                  { key: 'approved' as const, label: 'Approved', value: report.status_summary.grouped.approved, cls: 'bg-emerald-50 text-emerald-800 border-emerald-200 hover:bg-emerald-100' },
                  { key: 'completed' as const, label: 'Completed', value: report.status_summary.grouped.completed, cls: 'bg-slate-100 text-slate-800 border-slate-300 hover:bg-slate-200' },
                  { key: 'rejected' as const, label: 'Rejected', value: report.status_summary.grouped.rejected, cls: 'bg-rose-50 text-rose-800 border-rose-200 hover:bg-rose-100' },
                  { key: 'cancelled' as const, label: 'Cancelled', value: report.status_summary.grouped.cancelled, cls: 'bg-slate-50 text-slate-600 border-slate-200 hover:bg-slate-100' },
                ].map((item) => (
                  <button
                    key={item.label}
                    type="button"
                    onClick={() => openStatusDrillDown(item.key, item.label)}
                    className={`text-left px-3 py-2 rounded-xl border transition-all cursor-pointer ${item.cls}`}
                  >
                    <p className="text-[10px] font-black uppercase tracking-wider">{item.label}</p>
                    <p className="text-lg font-black">{item.value}</p>
                  </button>
                ))}
              </div>

              {report.status_summary.detailed.length > 0 ? (
                <div className="h-44 mt-auto">
                  <ResponsiveContainer width="100%" height="100%">
                    <PieChart>
                      <Pie
                        data={report.status_summary.detailed}
                        dataKey="count"
                        nameKey="label"
                        cx="50%"
                        cy="50%"
                        innerRadius={38}
                        outerRadius={66}
                        paddingAngle={2}
                        className="cursor-pointer"
                        onClick={(entry: any) => {
                          if (!entry?.status) return;
                          const matches = allPeriodBookings.filter((b) => b.status === entry.status);
                          setDrillDown({
                            kind: 'bookings',
                            title: `Status: ${entry.label}`,
                            subtitle: `${report.summary.period_label} • ${matches.length} booking(s)`,
                            bookings: matches,
                          });
                        }}
                      >
                        {report.status_summary.detailed.map((entry) => (
                          <Cell key={entry.status} fill={STATUS_CHART_COLORS[entry.status] || '#94a3b8'} />
                        ))}
                      </Pie>
                      <Tooltip />
                    </PieChart>
                  </ResponsiveContainer>
                </div>
              ) : (
                <p className="text-xs text-slate-400 text-center py-8 mt-auto">No bookings in this period.</p>
              )}
            </div>
          </div>

          {/* Individual Venue Occupancy, Availability, Downtime & Participant Capacity Table */}
          <div className="bg-white border border-slate-200 rounded-2xl shadow-sm overflow-hidden">
            <div
              onClick={() =>
                setDrillDown({
                  kind: 'venues',
                  title: 'Individual Venue Occupancy & Capacity Detail',
                  subtitle: `${report.summary.period_label} • Click any venue row to inspect its bookings`,
                  venues: report.venue_occupancy,
                })
              }
              className="p-6 border-b border-slate-100 flex items-center justify-between gap-3 cursor-pointer hover:bg-slate-50/60 transition-colors"
            >
              <div>
                <h2 className="text-base font-black text-slate-900">
                  Individual Venue Occupancy, Maintenance Downtime & Capacity Utilization
                </h2>
                <p className="text-xs text-slate-500 mt-0.5">
                  Click any venue row to view its reservations, schedule, and capacity fill.
                </p>
              </div>
              <span className="text-[11px] font-bold text-[#268053] shrink-0">Compare All &rarr;</span>
            </div>
            <div className="overflow-x-auto">
              <table className="w-full text-left text-xs">
                <thead className="bg-slate-50 text-[10px] font-black uppercase tracking-wider text-slate-500 border-b border-slate-200">
                  <tr>
                    <th className="px-4 py-3">Venue</th>
                    <th className="px-4 py-3">Status</th>
                    <th className="px-4 py-3 text-right">Bookings</th>
                    <th className="px-4 py-3 text-right">Booked / Avail Hrs</th>
                    <th className="px-4 py-3">Occupancy</th>
                    <th className="px-4 py-3 text-right">Participants (Avg / Max)</th>
                    <th className="px-4 py-3 text-right">Capacity Util</th>
                    <th className="px-4 py-3 text-right">Maint. & Cleaning Downtime</th>
                    <th className="px-4 py-3 text-right">Availability</th>
                  </tr>
                </thead>
                <tbody className="divide-y divide-slate-100">
                  {report.venue_occupancy.map((v) => (
                    <tr
                      key={v.venue_id}
                      onClick={() => openVenueBookingsDrillDown(v.venue_id, v.venue_name)}
                      className="hover:bg-emerald-50/40 cursor-pointer transition-colors"
                    >
                      <td className="px-4 py-3">
                        <p className="font-bold text-slate-900">{v.venue_name}</p>
                        <p className="text-[11px] text-slate-400">{v.venue_type} &bull; Cap {v.capacity}</p>
                      </td>
                      <td className="px-4 py-3">
                        {v.operational_status === 'out_of_order' ? (
                          <span className="inline-flex items-center gap-1 px-2 py-0.5 rounded-full text-[10px] font-black uppercase bg-rose-100 text-rose-700">
                            Out of Order
                          </span>
                        ) : (
                          <span className="inline-flex items-center gap-1 px-2 py-0.5 rounded-full text-[10px] font-black uppercase bg-emerald-100 text-emerald-700">
                            <CheckCircle2 size={10} /> Vacant
                          </span>
                        )}
                      </td>
                      <td className="px-4 py-3 text-right font-bold text-slate-800">
                        {v.booking_count} <span className="text-slate-400 font-normal">({v.confirmed_count} conf.)</span>
                      </td>
                      <td className="px-4 py-3 text-right font-medium text-slate-700">
                        {v.booked_hours}h / {v.available_hours}h
                        <span className="block text-[10px] text-slate-400">{v.booked_days} day(s)</span>
                      </td>
                      <td className="px-4 py-3 min-w-[120px]">
                        <div className="flex items-center gap-2">
                          <div className="flex-1 h-2 bg-slate-100 rounded-full overflow-hidden">
                            <div
                              className="h-full bg-[#268053] rounded-full"
                              style={{ width: `${Math.min(100, v.occupancy_rate_pct)}%` }}
                            />
                          </div>
                          <span className="font-bold text-slate-800 w-10 text-right">{v.occupancy_rate_pct}%</span>
                        </div>
                      </td>
                      <td className="px-4 py-3 text-right font-medium text-slate-700">
                        <span className="font-bold text-slate-900">{v.total_participants.toLocaleString()}</span>
                        <span className="block text-[10px] text-slate-400">
                          Avg {v.avg_participants_per_event} &bull; Peak {v.max_participants}
                        </span>
                      </td>
                      <td className="px-4 py-3 text-right">
                        <span className="font-black text-blue-700">{v.capacity_utilization_pct}%</span>
                        <span className="block text-[10px] text-slate-400">Peak {v.peak_capacity_pct}%</span>
                      </td>
                      <td className="px-4 py-3 text-right text-slate-600">
                        <span className="font-bold text-amber-700">{v.maintenance_downtime_hours}h</span> maint.
                        <span className="block text-[10px] text-slate-400">
                          {v.maintenance_events_count} block(s) &bull; {v.cleaning_hours}h clean ({v.cleaning_window})
                        </span>
                        {v.maintenance_dates.length > 0 && (
                          <span className="block text-[10px] text-amber-600 font-semibold mt-0.5">
                            {v.maintenance_dates.map((md) => `${md.date} (${md.start_time}–${md.end_time})`).join(', ')}
                          </span>
                        )}
                      </td>
                      <td className="px-4 py-3 text-right font-black text-slate-800">{v.availability_pct}%</td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
          </div>

          {/* Internal vs External Bookings Classification & Volume */}
          {report.internal_vs_external && (
            <div className="bg-white border border-slate-200 rounded-2xl p-6 shadow-sm space-y-6">
              <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-2">
                <div>
                  <h2 className="text-base font-black text-slate-900">
                    Internal vs. External Bookings
                  </h2>
                  <p className="text-xs text-slate-500">
                    Booking volume, occupancy duration, participation, and revenue split between internal Ministry departments/projects and external organizations
                  </p>
                </div>
              </div>

              {/* Comparison Cards */}
              <div className="grid grid-cols-1 md:grid-cols-2 gap-4">
                <button
                  type="button"
                  onClick={() =>
                    setDrillDown({
                      kind: 'bookings',
                      title: 'Internal Ministry Department & Project Bookings',
                      subtitle: `${report.summary.period_label} • ${report.internal_vs_external!.summary.internal_bookings} total (${report.internal_vs_external!.summary.internal_active_bookings} active)`,
                      bookings: allPeriodBookings.filter((b) => b.booking_type === 'internal'),
                      manageQuery: 'tab=all',
                    })
                  }
                  className="text-left rounded-2xl border border-emerald-200 bg-emerald-50/60 hover:bg-emerald-50 hover:border-[#268053] p-5 transition-all cursor-pointer"
                >
                  <div className="flex items-center justify-between mb-2">
                    <span className="text-[11px] font-black uppercase tracking-widest text-emerald-800">
                      Internal Ministry Departments & Projects
                    </span>
                    <span className="px-2.5 py-0.5 rounded-full text-[11px] font-black bg-[#268053] text-white">
                      {report.internal_vs_external.summary.internal_pct}% of volume
                    </span>
                  </div>
                  <div className="grid grid-cols-3 gap-3 mt-3">
                    <div>
                      <p className="text-[10px] font-bold uppercase text-emerald-700/80">Total Bookings</p>
                      <p className="text-2xl font-black text-emerald-950">{report.internal_vs_external.summary.internal_bookings}</p>
                      <p className="text-[10px] text-emerald-700">{report.internal_vs_external.summary.internal_active_bookings} active</p>
                    </div>
                    <div>
                      <p className="text-[10px] font-bold uppercase text-emerald-700/80">Duration</p>
                      <p className="text-2xl font-black text-emerald-950">{report.internal_vs_external.summary.internal_booked_hours}h</p>
                      <p className="text-[10px] text-emerald-700">{report.internal_vs_external.summary.internal_participants.toLocaleString()} pax</p>
                    </div>
                    <div>
                      <p className="text-[10px] font-bold uppercase text-emerald-700/80">Projected Rev</p>
                      <p className="text-sm font-black text-emerald-950 mt-1">{formatEtb(report.internal_vs_external.summary.internal_projected_revenue)}</p>
                      <p className="text-[10px] text-emerald-700">Col: {formatEtb(report.internal_vs_external.summary.internal_collected_revenue)}</p>
                    </div>
                  </div>
                </button>

                <button
                  type="button"
                  onClick={() =>
                    setDrillDown({
                      kind: 'bookings',
                      title: 'External Organization & Partner Bookings',
                      subtitle: `${report.summary.period_label} • ${report.internal_vs_external!.summary.external_bookings} total (${report.internal_vs_external!.summary.external_active_bookings} active)`,
                      bookings: allPeriodBookings.filter((b) => b.booking_type === 'external'),
                      manageQuery: 'tab=all',
                    })
                  }
                  className="text-left rounded-2xl border border-blue-200 bg-blue-50/60 hover:bg-blue-50 hover:border-blue-400 p-5 transition-all cursor-pointer"
                >
                  <div className="flex items-center justify-between mb-2">
                    <span className="text-[11px] font-black uppercase tracking-widest text-blue-800">
                      External Organizations & Partners
                    </span>
                    <span className="px-2.5 py-0.5 rounded-full text-[11px] font-black bg-blue-600 text-white">
                      {report.internal_vs_external.summary.external_pct}% of volume
                    </span>
                  </div>
                  <div className="grid grid-cols-3 gap-3 mt-3">
                    <div>
                      <p className="text-[10px] font-bold uppercase text-blue-700/80">Total Bookings</p>
                      <p className="text-2xl font-black text-blue-950">{report.internal_vs_external.summary.external_bookings}</p>
                      <p className="text-[10px] text-blue-700">{report.internal_vs_external.summary.external_active_bookings} active</p>
                    </div>
                    <div>
                      <p className="text-[10px] font-bold uppercase text-blue-700/80">Duration</p>
                      <p className="text-2xl font-black text-blue-950">{report.internal_vs_external.summary.external_booked_hours}h</p>
                      <p className="text-[10px] text-blue-700">{report.internal_vs_external.summary.external_participants.toLocaleString()} pax</p>
                    </div>
                    <div>
                      <p className="text-[10px] font-bold uppercase text-blue-700/80">Projected Rev</p>
                      <p className="text-sm font-black text-blue-950 mt-1">{formatEtb(report.internal_vs_external.summary.external_projected_revenue)}</p>
                      <p className="text-[10px] text-blue-700">Col: {formatEtb(report.internal_vs_external.summary.external_collected_revenue)}</p>
                    </div>
                  </div>
                </button>
              </div>

              {/* Per-Venue Internal vs External Volume Chart + Breakdown Tables */}
              <div className="grid grid-cols-1 lg:grid-cols-3 gap-6">
                <div className="border border-slate-100 rounded-xl p-4 bg-slate-50/50">
                  <h3 className="text-xs font-black uppercase tracking-wider text-slate-600 mb-3">
                    Volume by Venue (Internal vs External)
                  </h3>
                  <div className="h-52">
                    <ResponsiveContainer width="100%" height="100%">
                      <BarChart data={report.internal_vs_external.by_venue} margin={{ top: 5, right: 10, left: 0, bottom: 20 }}>
                        <CartesianGrid strokeDasharray="3 3" stroke="#e2e8f0" />
                        <XAxis dataKey="venue_name" tick={{ fontSize: 10 }} interval={0} angle={-15} textAnchor="end" height={45} />
                        <YAxis allowDecimals={false} tick={{ fontSize: 11 }} />
                        <Tooltip />
                        <Bar
                          dataKey="internal_bookings"
                          name="Internal"
                          stackId="orig"
                          fill="#268053"
                          className="cursor-pointer"
                          onClick={(data: any) => data?.venue_id && openVenueBookingsDrillDown(data.venue_id, data.venue_name, 'internal')}
                        />
                        <Bar
                          dataKey="external_bookings"
                          name="External"
                          stackId="orig"
                          fill="#3b82f6"
                          radius={[4, 4, 0, 0]}
                          className="cursor-pointer"
                          onClick={(data: any) => data?.venue_id && openVenueBookingsDrillDown(data.venue_id, data.venue_name, 'external')}
                        />
                      </BarChart>
                    </ResponsiveContainer>
                  </div>
                </div>

                {/* Internal Organizations Table */}
                <div className="border border-slate-100 rounded-xl overflow-hidden">
                  <div
                    onClick={() =>
                      setDrillDown({
                        kind: 'bookings',
                        title: 'Internal Ministry Department Bookings',
                        subtitle: `${report.summary.period_label} • All internal bookings`,
                        bookings: allPeriodBookings.filter((b) => b.booking_type === 'internal'),
                      })
                    }
                    className="px-4 py-2.5 bg-emerald-50 border-b border-emerald-100 flex items-center justify-between cursor-pointer hover:bg-emerald-100/70 transition-colors"
                  >
                    <span className="text-xs font-black text-emerald-900">Internal Ministry Departments</span>
                    <span className="text-[10px] font-bold text-emerald-700">{report.internal_vs_external.internal_organizations.length} units &rarr;</span>
                  </div>
                  <div className="max-h-52 overflow-y-auto">
                    {report.internal_vs_external.internal_organizations.length === 0 ? (
                      <p className="text-xs text-slate-400 p-6 text-center">No internal bookings in period.</p>
                    ) : (
                      <table className="w-full text-xs text-left">
                        <thead className="bg-slate-50 text-[10px] font-black uppercase text-slate-500">
                          <tr>
                            <th className="px-3 py-2">Department / Project</th>
                            <th className="px-3 py-2 text-right">Bookings</th>
                            <th className="px-3 py-2 text-right">Hours</th>
                          </tr>
                        </thead>
                        <tbody className="divide-y divide-slate-100">
                          {report.internal_vs_external.internal_organizations.map((o) => (
                            <tr
                              key={o.organization}
                              onClick={() => openDepartmentDrillDown(o.organization)}
                              className="hover:bg-emerald-50/40 cursor-pointer transition-colors"
                            >
                              <td className="px-3 py-2 font-bold text-slate-800">{o.organization}</td>
                              <td className="px-3 py-2 text-right font-black text-[#268053]">{o.booking_count}</td>
                              <td className="px-3 py-2 text-right text-slate-600">{o.booked_hours}h</td>
                            </tr>
                          ))}
                        </tbody>
                      </table>
                    )}
                  </div>
                </div>

                {/* External Organizations Table */}
                <div className="border border-slate-100 rounded-xl overflow-hidden">
                  <div
                    onClick={() =>
                      setDrillDown({
                        kind: 'bookings',
                        title: 'External Organization Bookings',
                        subtitle: `${report.summary.period_label} • All external bookings`,
                        bookings: allPeriodBookings.filter((b) => b.booking_type === 'external'),
                      })
                    }
                    className="px-4 py-2.5 bg-blue-50 border-b border-blue-100 flex items-center justify-between cursor-pointer hover:bg-blue-100/70 transition-colors"
                  >
                    <span className="text-xs font-black text-blue-900">External Organizations</span>
                    <span className="text-[10px] font-bold text-blue-700">{report.internal_vs_external.external_organizations.length} orgs &rarr;</span>
                  </div>
                  <div className="max-h-52 overflow-y-auto">
                    {report.internal_vs_external.external_organizations.length === 0 ? (
                      <p className="text-xs text-slate-400 p-6 text-center">No external bookings in period.</p>
                    ) : (
                      <table className="w-full text-xs text-left">
                        <thead className="bg-slate-50 text-[10px] font-black uppercase text-slate-500">
                          <tr>
                            <th className="px-3 py-2">Organization</th>
                            <th className="px-3 py-2 text-right">Bookings</th>
                            <th className="px-3 py-2 text-right">Hours</th>
                          </tr>
                        </thead>
                        <tbody className="divide-y divide-slate-100">
                          {report.internal_vs_external.external_organizations.map((o) => (
                            <tr
                              key={o.organization}
                              onClick={() => openDepartmentDrillDown(o.organization)}
                              className="hover:bg-blue-50/40 cursor-pointer transition-colors"
                            >
                              <td className="px-3 py-2 font-bold text-slate-800">{o.organization}</td>
                              <td className="px-3 py-2 text-right font-black text-blue-600">{o.booking_count}</td>
                              <td className="px-3 py-2 text-right text-slate-600">{o.booked_hours}h</td>
                            </tr>
                          ))}
                        </tbody>
                      </table>
                    )}
                  </div>
                </div>
              </div>
            </div>
          )}

          {/* Row 2: Top Departments & Top Users */}
          <div className="grid grid-cols-1 lg:grid-cols-2 gap-6">
            {/* Most Frequent Departments */}
            <div className="bg-white border border-slate-200 rounded-2xl p-6 shadow-sm">
              <div
                onClick={() =>
                  setDrillDown({
                    kind: 'bookings',
                    title: 'All Active Department Bookings',
                    subtitle: `${report.summary.period_label} • Click any department row or bar to filter`,
                    bookings: activePeriodBookings,
                  })
                }
                className="flex items-center justify-between mb-4 cursor-pointer group"
              >
                <div>
                  <h2 className="text-base font-black text-slate-900 flex items-center gap-2 group-hover:text-[#268053] transition-colors">
                    <Building2 className="w-4 h-4 text-[#268053]" />
                    Departments Booking Most Frequently
                  </h2>
                  <p className="text-xs text-slate-500">Click any bar or row to view department bookings</p>
                </div>
                <span className="text-[11px] font-bold text-[#268053] shrink-0">All &rarr;</span>
              </div>
              {report.top_departments.length === 0 ? (
                <p className="text-sm text-slate-400 py-10 text-center">No department bookings in this period.</p>
              ) : (
                <>
                  <div className="h-52 mb-4">
                    <ResponsiveContainer width="100%" height="100%">
                      <BarChart
                        data={report.top_departments.slice(0, 6)}
                        layout="vertical"
                        margin={{ top: 5, right: 20, left: 10, bottom: 5 }}
                      >
                        <CartesianGrid strokeDasharray="3 3" stroke="#f1f5f9" />
                        <XAxis type="number" allowDecimals={false} tick={{ fontSize: 11 }} />
                        <YAxis
                          type="category"
                          dataKey="department"
                          width={140}
                          tick={{ fontSize: 11, fill: '#334155' }}
                          tickFormatter={(val: string) => (val.length > 20 ? `${val.slice(0, 18)}…` : val)}
                        />
                        <Tooltip />
                        <Bar
                          dataKey="booking_count"
                          name="Bookings"
                          fill="#268053"
                          radius={[0, 6, 6, 0]}
                          className="cursor-pointer"
                          onClick={(data: any) => data?.department && openDepartmentDrillDown(data.department)}
                        />
                      </BarChart>
                    </ResponsiveContainer>
                  </div>
                  <div className="overflow-x-auto max-h-56 overflow-y-auto">
                    <table className="w-full text-xs text-left">
                      <thead className="bg-slate-50 text-[10px] font-black uppercase text-slate-500">
                        <tr>
                          <th className="px-3 py-2">Department / Office</th>
                          <th className="px-3 py-2 text-right">Bookings</th>
                          <th className="px-3 py-2 text-right">Hours</th>
                          <th className="px-3 py-2 text-right">Participants</th>
                        </tr>
                      </thead>
                      <tbody className="divide-y divide-slate-100">
                        {report.top_departments.map((d) => (
                          <tr
                            key={d.department}
                            onClick={() => openDepartmentDrillDown(d.department)}
                            className="hover:bg-emerald-50/40 cursor-pointer transition-colors"
                          >
                            <td className="px-3 py-2 font-bold text-slate-800">
                              <span>{d.department}</span>
                              {d.booking_type && (
                                <span
                                  className={`ml-2 px-1.5 py-0.5 rounded text-[9px] font-black uppercase ${
                                    d.booking_type === 'internal'
                                      ? 'bg-emerald-100 text-emerald-700'
                                      : 'bg-blue-100 text-blue-700'
                                  }`}
                                >
                                  {d.booking_type}
                                </span>
                              )}
                            </td>
                            <td className="px-3 py-2 text-right font-bold">{d.booking_count}</td>
                            <td className="px-3 py-2 text-right text-slate-600">{d.booked_hours}h</td>
                            <td className="px-3 py-2 text-right text-slate-600">{d.total_participants.toLocaleString()}</td>
                          </tr>
                        ))}
                      </tbody>
                    </table>
                  </div>
                </>
              )}
            </div>

            {/* Most Frequent Users */}
            <div className="bg-white border border-slate-200 rounded-2xl p-6 shadow-sm">
              <div
                onClick={() =>
                  setDrillDown({
                    kind: 'bookings',
                    title: 'All Active Organizer Bookings',
                    subtitle: `${report.summary.period_label} • Click any user row to view their events`,
                    bookings: activePeriodBookings,
                  })
                }
                className="flex items-center justify-between mb-4 cursor-pointer group"
              >
                <div>
                  <h2 className="text-base font-black text-slate-900 flex items-center gap-2 group-hover:text-[#268053] transition-colors">
                    <Award className="w-4 h-4 text-[#268053]" />
                    Users Booking Most Frequently
                  </h2>
                  <p className="text-xs text-slate-500">Click any organizer row to inspect their bookings</p>
                </div>
                <span className="text-[11px] font-bold text-[#268053] shrink-0">All &rarr;</span>
              </div>
              {report.top_users.length === 0 ? (
                <p className="text-sm text-slate-400 py-10 text-center">No user bookings in this period.</p>
              ) : (
                <div className="overflow-x-auto max-h-[380px] overflow-y-auto">
                  <table className="w-full text-xs text-left">
                    <thead className="bg-slate-50 text-[10px] font-black uppercase text-slate-500 sticky top-0">
                      <tr>
                        <th className="px-3 py-2">User / Organizer</th>
                        <th className="px-3 py-2">Department</th>
                        <th className="px-3 py-2 text-right">Bookings</th>
                        <th className="px-3 py-2 text-right">Hours</th>
                        <th className="px-3 py-2 text-right">Participants</th>
                      </tr>
                    </thead>
                    <tbody className="divide-y divide-slate-100">
                      {report.top_users.map((u) => (
                        <tr
                          key={u.user_key}
                          onClick={() => openUserDrillDown(u.user_key, u.name)}
                          className="hover:bg-emerald-50/40 cursor-pointer transition-colors"
                        >
                          <td className="px-3 py-2.5">
                            <p className="font-bold text-slate-900">{u.name}</p>
                            {u.email && <p className="text-[11px] text-slate-400">{u.email}</p>}
                          </td>
                          <td className="px-3 py-2.5 text-slate-600">{u.department}</td>
                          <td className="px-3 py-2.5 text-right font-black text-[#268053]">{u.booking_count}</td>
                          <td className="px-3 py-2.5 text-right text-slate-600">{u.booked_hours}h</td>
                          <td className="px-3 py-2.5 text-right text-slate-600">{u.total_participants.toLocaleString()}</td>
                        </tr>
                      ))}
                    </tbody>
                  </table>
                </div>
              )}
            </div>
          </div>

          {/* Row 3: Peak Booking Periods (Busiest Days, Months & Time Slots) */}
          <div className="bg-white border border-slate-200 rounded-2xl p-6 shadow-sm space-y-6">
            <div>
              <h2 className="text-base font-black text-slate-900 flex items-center gap-2">
                <Clock className="w-4 h-4 text-[#268053]" />
                Peak Booking Periods
              </h2>
              <p className="text-xs text-slate-500">Busiest days of week, specific peak dates, busiest months, and hourly time slots</p>
            </div>

            <div className="grid grid-cols-1 lg:grid-cols-3 gap-6">
              {/* Busiest Days of Week */}
              <div className="border border-slate-100 rounded-xl p-4 bg-slate-50/50">
                <h3 className="text-xs font-black uppercase tracking-wider text-slate-600 mb-3">
                  Busiest Days of Week <span className="text-[10px] text-slate-400 font-normal">(click bar)</span>
                </h3>
                <div className="h-48">
                  <ResponsiveContainer width="100%" height="100%">
                    <BarChart data={report.peak_periods.busiest_days_of_week}>
                      <CartesianGrid strokeDasharray="3 3" stroke="#e2e8f0" />
                      <XAxis dataKey="day" tick={{ fontSize: 11 }} />
                      <YAxis allowDecimals={false} tick={{ fontSize: 11 }} />
                      <Tooltip />
                      <Bar
                        dataKey="booking_days"
                        name="Event Days"
                        fill="#268053"
                        radius={[4, 4, 0, 0]}
                        className="cursor-pointer"
                        onClick={(data: any) => data?.day && openWeekdayDrillDown(data.day_index, data.day)}
                      />
                    </BarChart>
                  </ResponsiveContainer>
                </div>
              </div>

              {/* Busiest Months */}
              <div
                onClick={() =>
                  setDrillDown({
                    kind: 'bookings',
                    title: `Active Bookings (${report.summary.period_label})`,
                    subtitle: `${report.peak_periods.busiest_months_scope} • ${activePeriodBookings.length} active booking(s)`,
                    bookings: activePeriodBookings,
                  })
                }
                className="border border-slate-100 rounded-xl p-4 bg-slate-50/50 hover:border-[#268053]/40 cursor-pointer transition-all"
              >
                <h3 className="text-xs font-black uppercase tracking-wider text-slate-600 mb-3">
                  Busiest Months ({report.peak_periods.busiest_months_scope})
                </h3>
                <div className="h-48">
                  <ResponsiveContainer width="100%" height="100%">
                    <AreaChart data={report.peak_periods.busiest_months}>
                      <CartesianGrid strokeDasharray="3 3" stroke="#e2e8f0" />
                      <XAxis dataKey="month" tick={{ fontSize: 10 }} />
                      <YAxis allowDecimals={false} tick={{ fontSize: 11 }} />
                      <Tooltip />
                      <Area type="monotone" dataKey="bookings" name="Bookings" stroke="#268053" fill="#268053" fillOpacity={0.2} />
                    </AreaChart>
                  </ResponsiveContainer>
                </div>
              </div>

              {/* Busiest Hourly Time Slots */}
              <div className="border border-slate-100 rounded-xl p-4 bg-slate-50/50">
                <h3 className="text-xs font-black uppercase tracking-wider text-slate-600 mb-3">
                  Busiest Time Slots <span className="text-[10px] text-slate-400 font-normal">(click bar)</span>
                </h3>
                <div className="h-48">
                  <ResponsiveContainer width="100%" height="100%">
                    <BarChart data={report.peak_periods.busiest_time_slots}>
                      <CartesianGrid strokeDasharray="3 3" stroke="#e2e8f0" />
                      <XAxis dataKey="hour" tick={{ fontSize: 10 }} />
                      <YAxis allowDecimals={false} tick={{ fontSize: 11 }} />
                      <Tooltip />
                      <Bar
                        dataKey="sessions"
                        name="Sessions"
                        fill="#3b82f6"
                        radius={[4, 4, 0, 0]}
                        className="cursor-pointer"
                        onClick={(data: any) => data?.hour && openHourSlotDrillDown(data.hour, data.label)}
                      />
                    </BarChart>
                  </ResponsiveContainer>
                </div>
              </div>
            </div>

            {/* Dayparts & Busiest Specific Dates */}
            <div className="grid grid-cols-1 lg:grid-cols-2 gap-4 pt-2">
              <div className="flex flex-wrap gap-3 items-center">
                {report.peak_periods.dayparts.map((dp) => (
                  <button
                    key={dp.slot}
                    type="button"
                    onClick={() => openDaypartDrillDown(dp.slot)}
                    className="text-left flex-1 min-w-[140px] bg-slate-50 border border-slate-200 hover:border-[#268053] hover:bg-emerald-50/40 rounded-xl px-4 py-3 transition-all cursor-pointer"
                  >
                    <p className="text-[10px] font-black uppercase tracking-wider text-slate-400">{dp.slot}</p>
                    <p className="text-lg font-black text-slate-900 mt-0.5">{dp.sessions} sessions</p>
                  </button>
                ))}
              </div>
              <div className="bg-slate-50 border border-slate-200 rounded-xl p-3">
                <p className="text-[10px] font-black uppercase tracking-wider text-slate-500 mb-2">
                  Top Busiest Dates in Period (click date for events)
                </p>
                {report.peak_periods.busiest_dates.length === 0 ? (
                  <p className="text-xs text-slate-400">No active dates in this period.</p>
                ) : (
                  <div className="flex flex-wrap gap-2">
                    {report.peak_periods.busiest_dates.slice(0, 6).map((bd) => (
                      <button
                        key={bd.date}
                        type="button"
                        onClick={() => openDateDrillDown(bd.date)}
                        className="inline-flex items-center gap-1.5 px-2.5 py-1 rounded-lg bg-white border border-slate-200 hover:border-[#268053] hover:bg-emerald-50/50 text-xs font-bold text-slate-700 transition-all cursor-pointer"
                      >
                        <span className="text-[#268053]">{bd.date}</span>
                        <span className="text-slate-400">&bull;</span>
                        <span>{bd.bookings} ev ({bd.booked_hours}h)</span>
                      </button>
                    ))}
                  </div>
                )}
              </div>
            </div>
          </div>

          {/* Row 4: Participants per Event */}
          <div className="bg-white border border-slate-200 rounded-2xl shadow-sm overflow-hidden">
            <div className="p-6 border-b border-slate-100 flex flex-col sm:flex-row sm:items-center justify-between gap-3">
              <div>
                <h2 className="text-base font-black text-slate-900">Participants per Event</h2>
                <p className="text-xs text-slate-500">
                  Total of {report.summary.total_participants.toLocaleString()} participants across {report.participants_per_event.length} active events
                </p>
              </div>
              <div className="flex flex-wrap items-center gap-2 print:hidden">
                <div className="flex items-center bg-slate-100 rounded-xl p-0.5 text-[11px] font-bold">
                  {(['all', 'internal', 'external'] as const).map((f) => (
                    <button
                      key={f}
                      type="button"
                      onClick={() => setOriginFilter(f)}
                      className={`px-2.5 py-1 rounded-lg capitalize transition-all ${
                        originFilter === f ? 'bg-white text-slate-900 shadow-sm' : 'text-slate-500 hover:text-slate-800'
                      }`}
                    >
                      {f}
                    </button>
                  ))}
                </div>
                <div className="relative w-full sm:w-64">
                  <Search className="w-4 h-4 text-slate-400 absolute left-3 top-1/2 -translate-y-1/2" />
                  <input
                    type="text"
                    placeholder="Filter events, venue, dept..."
                    value={eventSearch}
                    onChange={(e) => setEventSearch(e.target.value)}
                    className="w-full pl-9 pr-3 py-2 text-xs font-bold bg-slate-50 border border-slate-200 rounded-xl outline-none focus:ring-2 focus:ring-[#268053]/20 focus:border-[#268053]"
                  />
                </div>
              </div>
            </div>
            <div className="overflow-x-auto max-h-96 overflow-y-auto">
              <table className="w-full text-left text-xs">
                <thead className="bg-slate-50 text-[10px] font-black uppercase tracking-wider text-slate-500 border-b border-slate-200 sticky top-0">
                  <tr>
                    <th className="px-4 py-3">Ref ID</th>
                    <th className="px-4 py-3">Event</th>
                    <th className="px-4 py-3">Venue</th>
                    <th className="px-4 py-3">Department</th>
                    <th className="px-4 py-3">Dates</th>
                    <th className="px-4 py-3">Status</th>
                    <th className="px-4 py-3 text-right">Participants</th>
                    <th className="px-4 py-3 text-right">Capacity Fill</th>
                  </tr>
                </thead>
                <tbody className="divide-y divide-slate-100">
                  {filteredEvents.length === 0 ? (
                    <tr>
                      <td colSpan={8} className="px-4 py-10 text-center text-slate-400">
                        No matching events in this period.
                      </td>
                    </tr>
                  ) : (
                    filteredEvents.map((ev) => (
                      <tr
                        key={ev.booking_id}
                        onClick={() => openSingleBookingDrillDown(ev.booking_id)}
                        className="hover:bg-emerald-50/40 cursor-pointer transition-colors"
                      >
                        <td className="px-4 py-2.5 font-mono font-bold text-slate-600">{ev.ref_id}</td>
                        <td className="px-4 py-2.5 font-bold text-slate-900">
                          {ev.event_title}
                          {ev.is_override && (
                            <span className="ml-1.5 px-1.5 py-0.5 rounded bg-orange-100 text-orange-800 border border-orange-300 text-[9px] font-black uppercase">
                              Override
                            </span>
                          )}
                        </td>
                        <td className="px-4 py-2.5 text-slate-700">{ev.venue_name}</td>
                        <td className="px-4 py-2.5 text-slate-600">
                          {ev.department}
                          {ev.booking_type && (
                            <span
                              className={`ml-1.5 px-1.5 py-0.5 rounded text-[9px] font-black uppercase ${
                                ev.booking_type === 'internal'
                                  ? 'bg-emerald-100 text-emerald-700'
                                  : 'bg-blue-100 text-blue-700'
                              }`}
                            >
                              {ev.booking_type}
                            </span>
                          )}
                        </td>
                        <td className="px-4 py-2.5 text-slate-600 whitespace-nowrap">
                          {ev.start_date === ev.end_date ? ev.start_date : `${ev.start_date} – ${ev.end_date}`}
                        </td>
                        <td className="px-4 py-2.5 uppercase text-[10px] font-black text-slate-600">{ev.status.replace(/_/g, ' ')}</td>
                        <td className="px-4 py-2.5 text-right font-black text-slate-900">
                          {ev.participant_count.toLocaleString()}
                        </td>
                        <td className="px-4 py-2.5 text-right font-bold text-[#268053]">
                          {ev.venue_capacity > 0 ? `${ev.capacity_utilization_pct}% (${ev.participant_count}/${ev.venue_capacity})` : '—'}
                        </td>
                      </tr>
                    ))
                  )}
                </tbody>
              </table>
            </div>
          </div>
        </>
      )}

      {report && activeTab === 'revenue' && report.revenue && (
        <>
          {/* Revenue KPI Cards */}
          <div className="grid grid-cols-1 sm:grid-cols-2 xl:grid-cols-4 gap-4">
            <button
              type="button"
              onClick={() =>
                setDrillDown({
                  kind: 'bookings',
                  title: 'Collected Revenue Bookings',
                  subtitle: `${report.summary.period_label} • ${formatEtb(report.revenue!.summary.collected_revenue)} collected`,
                  bookings: activePeriodBookings.filter((b) => b.period_collected > 0),
                  manageQuery: 'tab=confirmed',
                })
              }
              className="text-left bg-[#112a1f] text-white rounded-2xl p-5 border border-emerald-500/20 shadow-sm hover:shadow-lg hover:border-emerald-400/50 transition-all cursor-pointer group"
            >
              <div className="flex items-center justify-between mb-2">
                <span className="text-[11px] font-black uppercase tracking-widest text-emerald-300">
                  Collected Revenue
                </span>
                <Banknote className="w-5 h-5 text-emerald-400 group-hover:scale-110 transition-transform" />
              </div>
              <p className="text-2xl font-black">{formatEtb(report.revenue.summary.collected_revenue)}</p>
              <p className="text-xs text-emerald-100/80 mt-1">
                {report.revenue.summary.collection_rate_pct}% collection rate (settled + 50% advances)
              </p>
            </button>

            <button
              type="button"
              onClick={() =>
                setDrillDown({
                  kind: 'bookings',
                  title: 'Outstanding Receivables',
                  subtitle: `${report.summary.period_label} • ${formatEtb(report.revenue!.summary.outstanding_revenue)} pending collection`,
                  bookings: activePeriodBookings.filter((b) => b.period_outstanding > 0),
                  manageQuery: 'tab=partial',
                })
              }
              className="text-left bg-white rounded-2xl p-5 border border-slate-200 shadow-sm hover:shadow-md hover:border-amber-300 transition-all cursor-pointer group"
            >
              <div className="flex items-center justify-between mb-2">
                <span className="text-[11px] font-black uppercase tracking-widest text-slate-400">
                  Outstanding Receivables
                </span>
                <Clock className="w-5 h-5 text-amber-600 group-hover:scale-110 transition-transform" />
              </div>
              <p className="text-2xl font-black text-amber-700">{formatEtb(report.revenue.summary.outstanding_revenue)}</p>
              <p className="text-xs text-slate-500 mt-1">
                Pending & partial-paid balances in period
              </p>
            </button>

            <button
              type="button"
              onClick={() =>
                setDrillDown({
                  kind: 'bookings',
                  title: 'Total Projected Revenue Breakdown',
                  subtitle: `${report.summary.period_label} • ${formatEtb(report.revenue!.summary.projected_revenue)} gross value`,
                  bookings: activePeriodBookings.filter((b) => b.period_projected > 0),
                  manageQuery: 'tab=all',
                })
              }
              className="text-left bg-white rounded-2xl p-5 border border-slate-200 shadow-sm hover:shadow-md hover:border-[#268053]/40 transition-all cursor-pointer group"
            >
              <div className="flex items-center justify-between mb-2">
                <span className="text-[11px] font-black uppercase tracking-widest text-slate-400">
                  Total Projected Revenue
                </span>
                <TrendingUp className="w-5 h-5 text-[#268053] group-hover:scale-110 transition-transform" />
              </div>
              <p className="text-2xl font-black text-slate-900">{formatEtb(report.revenue.summary.projected_revenue)}</p>
              <p className="text-xs text-slate-500 mt-1">
                Gross active booking value in period
              </p>
            </button>

            <button
              type="button"
              onClick={() =>
                setDrillDown({
                  kind: 'bookings',
                  title: 'Revenue per Active Event',
                  subtitle: `${report.summary.period_label} • Sorted by highest projected revenue`,
                  bookings: [...activePeriodBookings].sort((a, b) => b.period_projected - a.period_projected),
                  manageQuery: 'tab=all',
                })
              }
              className="text-left bg-white rounded-2xl p-5 border border-slate-200 shadow-sm hover:shadow-md hover:border-blue-300 transition-all cursor-pointer group"
            >
              <div className="flex items-center justify-between mb-2">
                <span className="text-[11px] font-black uppercase tracking-widest text-slate-400">
                  Avg Revenue / Event
                </span>
                <Activity className="w-5 h-5 text-blue-600 group-hover:scale-110 transition-transform" />
              </div>
              <p className="text-2xl font-black text-slate-900">{formatEtb(report.revenue.summary.avg_revenue_per_booking)}</p>
              <p className="text-xs text-slate-500 mt-1">
                Across {report.summary.active_bookings} active bookings
              </p>
            </button>
          </div>

          {/* Multi-Period Revenue Comparison Strip */}
          <div className="bg-white border border-slate-200 rounded-2xl p-6 shadow-sm">
            <div
              onClick={() =>
                setDrillDown({
                  kind: 'timeline',
                  title: 'Multi-Period Revenue Breakdown',
                  subtitle: `Anchored on ${anchorDate} across daily, weekly, monthly, quarterly, semi-annual, and annual periods`,
                  timeline: report.revenue!.period_comparisons.map((pc) => ({
                    key: pc.period,
                    label: `${pc.period.replace('_', '-').toUpperCase()} (${pc.label})`,
                    collected: pc.collected,
                    outstanding: pc.outstanding,
                    projected: pc.projected,
                    bookings: pc.bookings,
                  })),
                })
              }
              className="mb-4 flex items-center justify-between cursor-pointer group"
            >
              <div>
                <h2 className="text-base font-black text-slate-900 group-hover:text-[#268053] transition-colors">
                  Revenue Across All Reporting Periods
                </h2>
                <p className="text-xs text-slate-500">
                  Daily, weekly, monthly, quarterly, semi-annual, and annual revenue anchored on {anchorDate} (click a card to filter, or header for table)
                </p>
              </div>
              <span className="text-[11px] font-bold text-[#268053] shrink-0">Table View &rarr;</span>
            </div>
            <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-3 xl:grid-cols-6 gap-3">
              {report.revenue.period_comparisons.map((pc) => {
                const isSelected = pc.period === period;
                return (
                  <button
                    key={pc.period}
                    type="button"
                    onClick={() => setPeriod(pc.period)}
                    className={`text-left p-4 rounded-2xl border transition-all ${
                      isSelected
                        ? 'bg-emerald-50/70 border-[#268053] ring-2 ring-[#268053]/15 shadow-sm'
                        : 'bg-slate-50/70 border-slate-200 hover:bg-white hover:border-slate-300'
                    }`}
                  >
                    <div className="flex items-center justify-between mb-1">
                      <span className="text-[10px] font-black uppercase tracking-widest text-[#268053]">
                        {pc.period.replace('_', '-')}
                      </span>
                      <span className="text-[10px] font-bold text-slate-400">{pc.bookings} ev</span>
                    </div>
                    <p className="text-xs font-bold text-slate-700 truncate mb-2">{pc.label}</p>
                    <p className="text-sm font-black text-slate-900">{formatEtb(pc.collected)}</p>
                    <p className="text-[10px] text-slate-500 mt-0.5">
                      Proj: {formatEtb(pc.projected)}
                    </p>
                  </button>
                );
              })}
            </div>
          </div>

          {/* Revenue Trend & Quarterly/Semi-Annual Breakdown */}
          <div className="grid grid-cols-1 lg:grid-cols-3 gap-6">
            <div className="lg:col-span-2 bg-white border border-slate-200 rounded-2xl p-6 shadow-sm">
              <div
                onClick={() =>
                  setDrillDown({
                    kind: 'timeline',
                    title: `Revenue Breakdown (${report.summary.period_label})`,
                    subtitle: 'Itemized sub-period collected, outstanding, and projected revenue',
                    timeline: report.revenue!.timeline,
                  })
                }
                className="mb-4 flex items-center justify-between cursor-pointer group"
              >
                <div>
                  <h2 className="text-base font-black text-slate-900 group-hover:text-[#268053] transition-colors">
                    Revenue Breakdown ({report.summary.period_label})
                  </h2>
                  <p className="text-xs text-slate-500">Collected vs. outstanding receivables across the selected period (click for table)</p>
                </div>
                <span className="text-[11px] font-bold text-[#268053] shrink-0">Table &rarr;</span>
              </div>
              {report.revenue.timeline.length === 0 ? (
                <p className="text-sm text-slate-400 py-12 text-center">No revenue data in this period.</p>
              ) : (
                <div className="h-72">
                  <ResponsiveContainer width="100%" height="100%">
                    <BarChart data={report.revenue.timeline} margin={{ top: 10, right: 16, left: 10, bottom: 10 }}>
                      <CartesianGrid strokeDasharray="3 3" stroke="#f1f5f9" />
                      <XAxis dataKey="label" tick={{ fontSize: 11, fill: '#475569' }} />
                      <YAxis tick={{ fontSize: 11, fill: '#475569' }} />
                      <Tooltip formatter={(v: any) => formatEtb(Number(v))} />
                      <Bar dataKey="collected" name="Collected (ETB)" stackId="rev" fill="#268053" radius={[0, 0, 0, 0]} />
                      <Bar dataKey="outstanding" name="Outstanding (ETB)" stackId="rev" fill="#f59e0b" radius={[6, 6, 0, 0]} />
                    </BarChart>
                  </ResponsiveContainer>
                </div>
              )}
            </div>

            {/* Revenue by Department or Quarterly/Semi-Annual Subtotals */}
            <div className="bg-white border border-slate-200 rounded-2xl p-6 shadow-sm space-y-5">
              {report.revenue.quarterly_breakdown.length > 0 && (
                <div>
                  <h3 className="text-sm font-black text-slate-900 mb-2">Quarterly & Half-Year Subtotals</h3>
                  <div className="space-y-2">
                    {report.revenue.semi_annual_breakdown.map((hb) => (
                      <button
                        key={hb.label}
                        type="button"
                        onClick={() =>
                          setDrillDown({
                            kind: 'timeline',
                            title: `${hb.label} Revenue Subtotal`,
                            subtitle: `${hb.bookings} active booking(s) in ${hb.label}`,
                            timeline: [{ key: hb.label, label: hb.label, collected: hb.collected, outstanding: hb.outstanding, projected: hb.projected, bookings: hb.bookings }],
                          })
                        }
                        className="w-full text-left flex items-center justify-between bg-emerald-50/70 hover:bg-emerald-100/70 border border-emerald-200 rounded-xl px-3 py-2 text-xs transition-colors cursor-pointer"
                      >
                        <span className="font-black text-emerald-900">{hb.label}</span>
                        <span className="font-bold text-emerald-800">{formatEtb(hb.collected)} <span className="text-[10px] text-emerald-600 font-normal">/ {formatEtb(hb.projected)}</span></span>
                      </button>
                    ))}
                    {report.revenue.quarterly_breakdown.map((qb) => (
                      <button
                        key={qb.label}
                        type="button"
                        onClick={() =>
                          setDrillDown({
                            kind: 'timeline',
                            title: `${qb.label} Revenue Subtotal`,
                            subtitle: `${qb.bookings} active booking(s) in ${qb.label}`,
                            timeline: [{ key: qb.label, label: qb.label, collected: qb.collected, outstanding: qb.outstanding, projected: qb.projected, bookings: qb.bookings }],
                          })
                        }
                        className="w-full text-left flex items-center justify-between bg-slate-50 hover:bg-slate-100 border border-slate-200 rounded-xl px-3 py-2 text-xs transition-colors cursor-pointer"
                      >
                        <span className="font-bold text-slate-700">{qb.label} ({qb.bookings} ev)</span>
                        <span className="font-black text-slate-900">{formatEtb(qb.collected)}</span>
                      </button>
                    ))}
                  </div>
                </div>
              )}

              <div>
                <h2 className="text-base font-black text-slate-900 mb-1">Revenue by Department</h2>
                <p className="text-xs text-slate-500 mb-3">Top revenue-generating ministries & offices</p>
                {report.revenue.by_department.length === 0 ? (
                  <p className="text-xs text-slate-400 py-8 text-center">No department revenue in this period.</p>
                ) : (
                  <div className="space-y-2 max-h-64 overflow-y-auto">
                    {report.revenue.by_department.map((d) => (
                      <button
                        key={d.department}
                        type="button"
                        onClick={() => openDepartmentDrillDown(d.department)}
                        className="w-full text-left p-3 rounded-xl bg-slate-50 hover:bg-emerald-50/50 border border-slate-200/70 hover:border-[#268053]/40 flex items-center justify-between gap-2 text-xs transition-all cursor-pointer"
                      >
                        <div className="min-w-0">
                          <p className="font-bold text-slate-800 truncate">{d.department}</p>
                          <p className="text-[10px] text-slate-500">{d.booking_count} booking(s)</p>
                        </div>
                        <div className="text-right shrink-0">
                          <p className="font-black text-[#268053]">{formatEtb(d.collected_revenue)}</p>
                          <p className="text-[10px] text-slate-400">Proj {formatEtb(d.projected_revenue)}</p>
                        </div>
                      </button>
                    ))}
                  </div>
                )}
              </div>
            </div>
          </div>

          {/* Revenue by Venue Table */}
          <div className="bg-white border border-slate-200 rounded-2xl shadow-sm overflow-hidden">
            <div className="p-6 border-b border-slate-100">
              <h2 className="text-base font-black text-slate-900">Revenue by Venue</h2>
              <p className="text-xs text-slate-500 mt-0.5">
                Facility-level collected revenue, outstanding balances, and share of total revenue
              </p>
            </div>
            <div className="overflow-x-auto">
              <table className="w-full text-left text-xs">
                <thead className="bg-slate-50 text-[10px] font-black uppercase tracking-wider text-slate-500 border-b border-slate-200">
                  <tr>
                    <th className="px-4 py-3">Venue</th>
                    <th className="px-4 py-3 text-right">Active Bookings</th>
                    <th className="px-4 py-3 text-right">Paid Bookings</th>
                    <th className="px-4 py-3 text-right">Collected Revenue</th>
                    <th className="px-4 py-3 text-right">Outstanding</th>
                    <th className="px-4 py-3 text-right">Projected Total</th>
                    <th className="px-4 py-3 text-right">Revenue Share</th>
                  </tr>
                </thead>
                <tbody className="divide-y divide-slate-100">
                  {report.revenue.by_venue.map((rv) => (
                    <tr
                      key={rv.venue_id}
                      onClick={() => openVenueBookingsDrillDown(rv.venue_id, rv.venue_name)}
                      className="hover:bg-emerald-50/40 cursor-pointer transition-colors"
                    >
                      <td className="px-4 py-3">
                        <p className="font-bold text-slate-900">{rv.venue_name}</p>
                        <p className="text-[11px] text-slate-400">{rv.venue_type}</p>
                      </td>
                      <td className="px-4 py-3 text-right font-bold text-slate-800">{rv.booking_count}</td>
                      <td className="px-4 py-3 text-right text-slate-600">{rv.paid_bookings_count}</td>
                      <td className="px-4 py-3 text-right font-black text-[#268053]">{formatEtb(rv.collected_revenue)}</td>
                      <td className="px-4 py-3 text-right font-bold text-amber-700">{formatEtb(rv.outstanding_revenue)}</td>
                      <td className="px-4 py-3 text-right font-black text-slate-900">{formatEtb(rv.projected_revenue)}</td>
                      <td className="px-4 py-3 text-right font-bold text-slate-700">{rv.revenue_share_pct}%</td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
          </div>

          {/* Revenue Ledger */}
          <div className="bg-white border border-slate-200 rounded-2xl shadow-sm overflow-hidden">
            <div className="p-6 border-b border-slate-100 flex flex-col sm:flex-row sm:items-center justify-between gap-3">
              <div>
                <h2 className="text-base font-black text-slate-900">Booking Revenue Ledger</h2>
                <p className="text-xs text-slate-500">
                  Itemized revenue per booking for {report.summary.period_label} (multi-day events pro-rated by days in period)
                </p>
              </div>
              <div className="relative w-full sm:w-64 print:hidden">
                <Search className="w-4 h-4 text-slate-400 absolute left-3 top-1/2 -translate-y-1/2" />
                <input
                  type="text"
                  placeholder="Search ref, event, venue..."
                  value={revenueSearch}
                  onChange={(e) => setRevenueSearch(e.target.value)}
                  className="w-full pl-9 pr-3 py-2 text-xs font-bold bg-slate-50 border border-slate-200 rounded-xl outline-none focus:ring-2 focus:ring-[#268053]/20 focus:border-[#268053]"
                />
              </div>
            </div>
            <div className="overflow-x-auto max-h-96 overflow-y-auto">
              <table className="w-full text-left text-xs">
                <thead className="bg-slate-50 text-[10px] font-black uppercase tracking-wider text-slate-500 border-b border-slate-200 sticky top-0">
                  <tr>
                    <th className="px-4 py-3">Ref ID</th>
                    <th className="px-4 py-3">Event</th>
                    <th className="px-4 py-3">Venue</th>
                    <th className="px-4 py-3">Dates</th>
                    <th className="px-4 py-3">Status</th>
                    <th className="px-4 py-3 text-right">Booking Total</th>
                    <th className="px-4 py-3 text-right">Collected (Period)</th>
                    <th className="px-4 py-3 text-right">Outstanding (Period)</th>
                  </tr>
                </thead>
                <tbody className="divide-y divide-slate-100">
                  {filteredRevenueLedger.length === 0 ? (
                    <tr>
                      <td colSpan={8} className="px-4 py-10 text-center text-slate-400">
                        No revenue records in this period.
                      </td>
                    </tr>
                  ) : (
                    filteredRevenueLedger.map((item) => (
                      <tr
                        key={item.booking_id}
                        onClick={() => openSingleBookingDrillDown(item.booking_id)}
                        className="hover:bg-emerald-50/40 cursor-pointer transition-colors"
                      >
                        <td className="px-4 py-2.5 font-mono font-bold text-slate-600">{item.ref_id}</td>
                        <td className="px-4 py-2.5">
                          <p className="font-bold text-slate-900">{item.event_title}</p>
                          <p className="text-[10px] text-slate-400">{item.department}</p>
                        </td>
                        <td className="px-4 py-2.5 text-slate-700">{item.venue_name}</td>
                        <td className="px-4 py-2.5 text-slate-600 whitespace-nowrap">
                          {item.start_date === item.end_date ? item.start_date : `${item.start_date} – ${item.end_date}`}
                          {item.period_share_pct < 100 && (
                            <span className="block text-[10px] text-blue-600 font-bold">{item.period_share_pct}% in period</span>
                          )}
                        </td>
                        <td className="px-4 py-2.5 uppercase text-[10px] font-black text-slate-600">
                          {item.status.replace(/_/g, ' ')}
                        </td>
                        <td className="px-4 py-2.5 text-right font-medium text-slate-700">{formatEtb(item.booking_total)}</td>
                        <td className="px-4 py-2.5 text-right font-black text-[#268053]">{formatEtb(item.period_collected)}</td>
                        <td className="px-4 py-2.5 text-right font-bold text-amber-700">{formatEtb(item.period_outstanding)}</td>
                      </tr>
                    ))
                  )}
                </tbody>
              </table>
            </div>
          </div>
        </>
      )}

      <ReportDrillDownModal
        config={drillDown}
        onClose={() => setDrillDown(null)}
        onSelectVenue={(v) => openVenueBookingsDrillDown(v.venue_id, v.venue_name)}
      />
    </div>
  );
}
