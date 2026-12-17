import { useApp } from '@/lib/app-context';
import { BarChart, Bar, XAxis, YAxis, Tooltip, ResponsiveContainer, PieChart, Pie, Cell, CartesianGrid, AreaChart, Area } from 'recharts';
import {
  Calendar, Building2, Users, TrendingUp, CheckCircle2, ListFilter, Zap, ArrowRight,
  ShieldAlert, DollarSign, Clock, Activity, AlertTriangle, ChevronLeft, ChevronRight,
  Banknote, BarChart3, CalendarCheck, Target, Filter,
  Star, X as CloseIcon, Building, Mail, Phone, Clock3, AlertCircle, XCircle, FileText, User,
  Search, ArrowUpRight
} from 'lucide-react';
import { format, addDays, differenceInDays, isToday, isFuture, isPast, parseISO, subDays } from 'date-fns';
import { Booking, BookingStatus } from '@/lib/types';
import { GREG_MONTHS, GregorianCalendar } from '@/components/ui/ethiopian-calendar';
import { useState, useMemo, useEffect, useRef } from 'react';
import { Button } from '@/components/ui/button';

function ScrollReveal({ children, delay = 0, className = "" }: { children: React.ReactNode, delay?: number, className?: string }) {
  const [isVisible, setIsVisible] = useState(false);
  const ref = useRef<HTMLDivElement>(null);

  useEffect(() => {
    const observer = new IntersectionObserver(
      ([entry]) => {
        if (entry.isIntersecting) {
          setIsVisible(true);
          observer.unobserve(entry.target);
        }
      },
      { threshold: 0.1, rootMargin: '0px 0px -50px 0px' }
    );

    const currentRef = ref.current;
    if (currentRef) observer.observe(currentRef);
    return () => {
      if (currentRef) observer.unobserve(currentRef);
    };
  }, []);

  return (
    <div
      ref={ref}
      className={className}
      style={{
        opacity: isVisible ? 1 : 0,
        transform: isVisible ? 'translateY(0)' : 'translateY(30px)',
        transition: `all 0.8s cubic-bezier(0.16, 1, 0.3, 1) ${delay}ms`,
      }}
    >
      {children}
    </div>
  );
}

const GREG_MONTHS_SHORT = GREG_MONTHS.map(m => m.substring(0, 3));

const COLORS = ['#268053', '#f59e0b', '#3b82f6', '#8b5cf6', '#ec4899', '#14b8a6'];
const STATUS_COLORS: Record<string, string> = {
  pending: '#f59e0b',      // Amber
  management_approved: '#14b8a6', // Teal
  approved: '#3b82f6',     // Blue (Awaiting Payment)
  confirmed: '#059669',    // Emerald (Paid)
  paid: '#059669',         // Emerald (Paid)
  partial_paid: '#10b981', // Light Emerald (Advance)
  override: '#8b5cf6',     // Violet
  reserved: '#f59e0b',     // Amber (Pending)
  rejected: '#ef4444',     // Red
  cancelled: '#64748b',    // Slate
  completed: '#0f172a',    // Dark
};

const getGregDateString = (gregStr: string) => {
  if (!gregStr) return '';
  try {
    const [y, m, d] = gregStr.split('-').map(Number);
    const gDate = new Date(y, m - 1, d, 12, 0, 0);
    return format(gDate, 'MMM d, yyyy');
  } catch {
    return gregStr;
  }
};

function StatusBadge({ status }: { status: BookingStatus }) {
  const configs: Record<string, { color: string, bg: string, border: string, icon: any, label: string }> = {
    pending: { label: 'Awaiting MoA Approval', color: 'text-amber-700', bg: 'bg-amber-50', border: 'border-amber-200', icon: <Clock3 size={14} /> },
    reserved: { label: 'Pending Approval', color: 'text-amber-700', bg: 'bg-amber-50', border: 'border-amber-200', icon: <Clock3 size={14} /> },
    management_approved: { label: 'MoA Approved', color: 'text-teal-700', bg: 'bg-teal-50', border: 'border-teal-200', icon: <CheckCircle2 size={14} /> },
    approved: { label: 'Awaiting Payment', color: 'text-blue-700', bg: 'bg-blue-50', border: 'border-blue-200', icon: <Clock size={14} /> },
    paid: { label: 'Fully Paid', color: 'text-emerald-700', bg: 'bg-emerald-50', border: 'border-emerald-200', icon: <CheckCircle2 size={14} /> },
    confirmed: { label: 'Confirmed', color: 'text-emerald-700', bg: 'bg-emerald-50', border: 'border-emerald-200', icon: <CheckCircle2 size={14} /> },
    partial_paid: { label: 'Advance Paid', color: 'text-emerald-600', bg: 'bg-emerald-50', border: 'border-emerald-100', icon: <Activity size={14} /> },
    override: { label: 'VIP Override', color: 'text-purple-700', bg: 'bg-purple-50', border: 'border-purple-200', icon: <Star size={14} /> },
    rejected: { label: 'Rejected', color: 'text-rose-700', bg: 'bg-rose-50', border: 'border-rose-200', icon: <XCircle size={14} /> },
    cancelled: { label: 'Cancelled', color: 'text-slate-500', bg: 'bg-slate-50', border: 'border-slate-200', icon: <AlertCircle size={14} /> },
    completed: { label: 'Completed', color: 'text-slate-800', bg: 'bg-slate-200', border: 'border-slate-400', icon: <CheckCircle2 size={14} /> },
  };
  const cfg = configs[status] || configs.reserved;
  return (
    <div className={`inline-flex items-center gap-1.5 px-3 py-1.5 rounded-full text-[10px] font-black uppercase tracking-wider border ${cfg.bg} ${cfg.color} ${cfg.border} shadow-sm`}>
      {cfg.icon}
      {cfg.label}
    </div>
  );
}

function EventDetailsModal({ booking, onClose }: { booking: Booking, onClose: () => void }) {
  const { venues, technicalServices, supportServices, toEthTime } = useApp();
  const venue = venues.find(v => v.id === booking.venueId);
  const dept = (booking.organizerOrganization || (booking as any).organization || (booking as any).organizer_organization || '').trim();

  const gregDateFull = (gregStr: string) => {
    try {
      const [y, m, d] = gregStr.split('-').map(Number);
      return format(new Date(y, m - 1, d, 12), 'MMMM d, yyyy');
    } catch { return gregStr; }
  };

  return (
    <div className="fixed inset-0 z-[130] flex items-center justify-center p-4 bg-slate-900/60 backdrop-blur-sm animate-in fade-in duration-300" onClick={onClose}>
      <div className="bg-white w-full max-w-4xl rounded-[2rem] shadow-2xl overflow-hidden flex flex-col max-h-[90vh]" onClick={e => e.stopPropagation()}>
        <div className="bg-gradient-to-br from-[#1b4332] to-[#268053] p-6 sm:p-8 text-white relative shrink-0">
          <div className="absolute inset-0 opacity-10" style={{ backgroundImage: `radial-gradient(circle at 1px 1px, white 1px, transparent 0)`, backgroundSize: '24px 24px' }} />
          <button onClick={onClose} className="absolute top-4 right-4 sm:top-6 sm:right-6 w-8 h-8 sm:w-10 sm:h-10 rounded-full bg-black/20 hover:bg-black/40 text-white backdrop-blur-md flex items-center justify-center transition-all z-20">
            <CloseIcon size={20} />
          </button>
          <div className="relative z-10 pr-12 pt-2 sm:pt-4">
            <div className="flex items-center gap-2 flex-wrap">
              <StatusBadge status={booking.status as BookingStatus} />
              {(booking.isOverride || booking.is_override) && (
                <div className="inline-flex items-center gap-1.5 px-3 py-1.5 rounded-full text-[10px] font-black uppercase tracking-wider border bg-orange-100 text-orange-800 border-orange-300 shadow-sm">
                  <ShieldAlert size={13} className="text-orange-600" />
                  Override Booking
                </div>
              )}
            </div>
            <div className="mt-3 sm:mt-4">
              <h2 className="text-lg sm:text-2xl md:text-3xl font-serif font-black text-white tracking-tight drop-shadow-sm uppercase leading-snug break-words px-4 py-2.5 bg-white/10 backdrop-blur-md rounded-2xl border border-white/15 inline-block max-w-full">
                {booking.eventTitle}
              </h2>
            </div>
          </div>
        </div>
        <div className="flex-1 overflow-y-auto p-8 font-sans custom-scrollbar">
          <div className="grid md:grid-cols-2 lg:grid-cols-3 gap-8">
            <div className="space-y-6">
              <div>
                <label className="text-[10px] font-black text-slate-400 uppercase tracking-widest block mb-3">Event Date & Time</label>
                <div className="space-y-3">
                  <div className="flex items-center gap-4 bg-slate-50 p-4 rounded-xl border border-slate-100">
                    <div className="w-10 h-10 rounded-lg bg-white shadow-sm flex items-center justify-center text-[#268053]"><Calendar size={20} /></div>
                    <div>
                      <p className="text-sm font-black text-slate-900 leading-none mb-1">
                        {booking.startDate === booking.endDate ? gregDateFull(booking.startDate) : `${gregDateFull(booking.startDate)} â€” ${gregDateFull(booking.endDate)}`}
                      </p>
                      <p className="text-[10px] font-bold text-slate-400 uppercase tracking-tight">Booking Duration</p>
                    </div>
                  </div>
                  <div className="flex items-center gap-4 bg-slate-50 p-4 rounded-xl border border-slate-100">
                    <div className="w-10 h-10 rounded-lg bg-white shadow-sm flex items-center justify-center text-[#268053]"><Clock size={20} /></div>
                    <div>
                      <p className="text-sm font-black text-slate-900 leading-none mb-1">{toEthTime(booking.startTime)} - {toEthTime(booking.endTime)}</p>
                      <p className="text-[10px] font-bold text-slate-400 uppercase tracking-tight">Access Schedule</p>
                    </div>
                  </div>
                </div>
              </div>
              <div>
                <label className="text-[10px] font-black text-slate-400 uppercase tracking-widest block mb-3">Venue & Capacity</label>
                <div className="flex items-start gap-4">
                  <div className="w-10 h-10 rounded-lg bg-emerald-50 flex items-center justify-center text-emerald-600 shrink-0"><Building size={20} /></div>
                  <div>
                    <p className="text-base font-black text-slate-900 leading-tight mb-2 uppercase tracking-tight">{venue?.name || 'Unknown Venue'}</p>
                    <div className="flex items-center gap-2 text-slate-500 font-bold text-xs"><Users size={14} className="text-[#268053]" /><span>{booking.participantCount} Expected Guests</span></div>
                  </div>
                </div>
              </div>
            </div>
            <div className="space-y-6">
              <div>
                <label className="text-[10px] font-black text-slate-400 uppercase tracking-widest block mb-3">Booking Department & Contact</label>
                <div className="space-y-3 bg-slate-50 p-5 rounded-xl border border-slate-100">
                  {dept && dept !== 'Protected' && (
                    <div className="flex items-start gap-3 pb-3 border-b border-slate-200/70">
                      <div className="w-8 h-8 rounded-lg bg-emerald-100 text-[#1b5e3a] flex items-center justify-center shrink-0 mt-0.5">
                        <Building2 size={16} />
                      </div>
                      <div className="min-w-0 flex-1">
                        <p className="text-[9px] sm:text-[10px] font-bold text-slate-400 uppercase tracking-tight">Booking Department</p>
                        <p className="text-xs sm:text-sm font-black text-slate-900 break-words leading-snug">{dept}</p>
                      </div>
                    </div>
                  )}
                  <div className="flex items-center gap-3">
                    <div className="w-6 h-6 rounded-full bg-white flex items-center justify-center text-slate-400"><User size={14} /></div>
                    <span className="text-sm font-bold text-slate-700">{booking.organizerName}</span>
                  </div>
                  <div className="flex items-center gap-3">
                    <div className="w-6 h-6 rounded-full bg-white flex items-center justify-center text-slate-400"><Mail size={14} /></div>
                    <span className="text-xs font-semibold text-slate-500">{booking.organizerEmail}</span>
                  </div>
                  {booking.organizerPhone && (
                    <div className="flex items-center gap-3">
                      <div className="w-6 h-6 rounded-full bg-white flex items-center justify-center text-slate-400"><Phone size={14} /></div>
                      <span className="text-xs font-semibold text-slate-500">{booking.organizerPhone}</span>
                    </div>
                  )}
                </div>
              </div>
              <div>
                <label className="text-[10px] font-black text-slate-400 uppercase tracking-widest block mb-2">Event Overview</label>
                <div className="bg-[#f8fafc] p-4 rounded-xl border border-slate-100 h-28 overflow-y-auto custom-scrollbar">
                  <p className="text-sm font-medium text-slate-600 leading-relaxed italic">
                    {booking.eventDescription ? `"${booking.eventDescription}"` : 'No description provided.'}
                  </p>
                </div>
              </div>
            </div>
            <div className="space-y-6">
              <div>
                <label className="text-[10px] font-black text-slate-400 uppercase tracking-widest block mb-3">Requested Services</label>
                <div className="bg-slate-50 p-4 rounded-xl border border-slate-100">
                  {(!booking.technicalServices?.length && !booking.supportServices?.length) ? (
                    <p className="text-slate-400 italic text-sm">No extra services requested.</p>
                  ) : (
                    <div className="flex flex-wrap gap-1.5">
                      {booking.technicalServices?.map(id => {
                        const s = technicalServices.find(x => x.id === id);
                        return s ? <span key={id} className="inline-flex px-2 py-1 rounded bg-white border border-slate-200 text-slate-700 text-[10px] font-bold shadow-sm">{s.name}</span> : null;
                      })}
                      {booking.supportServices?.map(id => {
                        const s = supportServices.find(x => x.id === id);
                        return s ? <span key={id} className="inline-flex px-2 py-1 rounded bg-white border border-slate-200 text-slate-700 text-[10px] font-bold shadow-sm">{s.name}</span> : null;
                      })}
                    </div>
                  )}
                </div>
              </div>
              {booking.letterAttachment && (
                <div>
                  <label className="text-[10px] font-black text-slate-400 uppercase tracking-widest block mb-3">Attachment</label>
                  <a href={booking.letterAttachment} target="_blank" rel="noopener noreferrer" className="flex items-center justify-between p-3 rounded-lg bg-emerald-50 border border-emerald-100 hover:bg-emerald-100 transition-colors group">
                    <div className="flex items-center gap-3">
                      <div className="w-8 h-8 rounded bg-emerald-100 flex items-center justify-center text-[#268053]"><FileText size={16} /></div>
                      <div>
                        <p className="font-bold text-[#268053] text-xs">Official Request Letter</p>
                        <p className="text-[10px] text-emerald-600">View PDF Document</p>
                      </div>
                    </div>
                  </a>
                </div>
              )}
              <div className="bg-slate-900 rounded-xl p-4 text-white shadow-lg relative overflow-hidden">
                <div className="absolute -right-4 -top-4 w-16 h-16 bg-white/10 rounded-full blur-xl" />
                <p className="text-white/50 text-[10px] font-black uppercase tracking-widest mb-1 relative z-10">Total Valuation</p>
                <p className="text-2xl font-black text-white relative z-10">{booking.totalPrice?.toFixed(2)} ETB</p>
              </div>
            </div>
          </div>
        </div>
        <div className="p-6 bg-slate-50 border-t border-slate-100 shrink-0 flex justify-end">
          <button onClick={onClose} className="px-8 py-3 bg-white border border-slate-200 rounded-xl text-sm font-black text-slate-700 hover:bg-slate-100 hover:border-slate-300 transition-all shadow-sm">Close Modal</button>
        </div>
      </div>
    </div>
  );
}

interface DrillDownConfig {
  title: string;
  subtitle: string;
  bookings: Booking[];
  mode?: 'bookings' | 'approval' | 'participants' | 'revenue';
  manageBookingsQuery?: string;
}

export default function Dashboard() {
  const { bookings: rawBookings, venues, technicalServices, supportServices, auditLogs, toEthTime, role } = useApp();
  const isAdmin = role !== 'organizer';
  const canOpenManageBookings = ['system_admin', 'event_management', 'leadership'].includes(role || '');
  const [activeBooking, setActiveBooking] = useState<Booking | null>(null);
  const [selectedDayBookings, setSelectedDayBookings] = useState<{ name: string, fullDate: string, bookings: Booking[] } | null>(null);
  const [drillDown, setDrillDown] = useState<DrillDownConfig | null>(null);
  const [drillSearch, setDrillSearch] = useState('');
  const [approvalSubFilter, setApprovalSubFilter] = useState<'decided' | 'approved' | 'rejected' | 'pending'>('decided');

  // Filtering States
  const [dashDateFrom, setDashDateFrom] = useState<string>('');
  const [dashDateTo, setDashDateTo] = useState<string>('');
  const [showDashCal, setShowDashCal] = useState(false);
  const [selectedVenue, setSelectedVenue] = useState<string>('all');
  const [selectedStatus, setSelectedStatus] = useState<string>('all');

  // â”€â”€â”€ REAL TODAY â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€
  const today = useMemo(() => new Date(), []);
  const todayStr = format(today, 'yyyy-MM-dd');

  // â”€â”€â”€ FILTER LOGIC â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€
  const bookings = useMemo(() => {
    return rawBookings.filter(b => {
      const bStatus = (b.status || '').toLowerCase();
      // A booking is "in range" if its event overlaps with the selected window.
      if (dashDateFrom && b.endDate < dashDateFrom) return false;
      if (dashDateTo && b.startDate > dashDateTo) return false;
      if (selectedVenue !== 'all' && String(b.venueId) !== String(selectedVenue)) return false;

      if (selectedStatus !== 'all') {
        if (selectedStatus === 'pending') {
          if (!['pending', 'reserved'].includes(bStatus)) return false;
        } else if (selectedStatus === 'approved') {
          if (!['management_approved', 'approved'].includes(bStatus)) return false;
        } else if (selectedStatus === 'partial_paid') {
          if (bStatus !== 'partial_paid') return false;
        } else if (selectedStatus === 'confirmed') {
          if (!['paid', 'confirmed', 'completed'].includes(bStatus)) return false;
        } else if (selectedStatus === 'override') {
          if (bStatus !== 'override' && !(b.eventTitle || '').includes('VIP OVERRIDE')) return false;
        } else if (selectedStatus === 'rejected') {
          if (bStatus !== 'rejected') return false;
        } else if (selectedStatus === 'cancelled') {
          if (bStatus !== 'cancelled') return false;
        } else {
          if (bStatus !== selectedStatus) return false;
        }
      }
      return true;
    });
  }, [rawBookings, dashDateFrom, dashDateTo, selectedVenue, selectedStatus]);

  // Active bookings logic: if user explicitly selects cancelled or rejected in the status filter, include them so metrics reflect the filter!
  const activeOnlyBookings = useMemo(() => {
    if (selectedStatus === 'cancelled' || selectedStatus === 'rejected') {
      return bookings;
    }
    return bookings.filter(b => !['cancelled', 'rejected'].includes((b.status || '').toLowerCase()));
  }, [bookings, selectedStatus]);

  // â”€â”€â”€ CORE METRICS â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€
  const approvedStatuses = ['management_approved', 'approved', 'partial_paid', 'paid', 'confirmed', 'completed', 'override'];
  const rejectedStatuses = ['rejected', 'cancelled'];
  const pendingStatuses = ['pending', 'reserved'];

  const isApproved = (b: Booking) => {
    const s = (b.status || '').toLowerCase();
    return approvedStatuses.includes(s) || ((b.eventTitle || '').includes('VIP OVERRIDE') && !rejectedStatuses.includes(s));
  };

  const isRejected = (b: Booking) => {
    const s = (b.status || '').toLowerCase();
    return rejectedStatuses.includes(s);
  };

  const isPending = (b: Booking) => {
    const s = (b.status || '').toLowerCase();
    return pendingStatuses.includes(s);
  };

  const approvedBookingsList = useMemo(() => bookings.filter(isApproved), [bookings]);
  const rejectedBookingsList = useMemo(() => bookings.filter(isRejected), [bookings]);
  const pendingBookingsList = useMemo(() => bookings.filter(isPending), [bookings]);

  const confirmedCount = bookings.filter(b => ['paid', 'confirmed', 'completed'].includes((b.status || '').toLowerCase())).length;
  const pendingCount = pendingBookingsList.length;
  const completedCount = bookings.filter(b => (b.status || '').toLowerCase() === 'completed').length;
  const rejectedCount = rejectedBookingsList.length;
  const approvedCount = approvedBookingsList.length;
  const activeBookings = bookings.filter(b => !isRejected(b));

  // Total Bookings and Total Participants across all bookings in scope (not active-only)
  const totalBookingsCount = bookings.length;
  const totalParticipants = bookings.reduce((s, b) => s + (b.participantCount || 0), 0);

  // Approval Rate: Approved vs Decided (Approved + Rejected/Cancelled)
  const totalDecided = approvedCount + rejectedCount;
  const approvalRate = totalDecided > 0
    ? Math.round((approvedCount / totalDecided) * 100)
    : (bookings.length > 0 && approvedCount > 0 ? 100 : 0);

  const approvalSubText = totalDecided > 0
    ? `${approvedCount} approved · ${rejectedCount} rejected`
    : (pendingCount > 0 ? `${pendingCount} awaiting approval` : 'No bookings in period');

  const calculateAdjustedPrice = (b: Booking) => {
    let deduction = 0;

    // Technical Service Deductions
    if (b.ictAcknowledged && b.unavailableTechnicalServices && b.unavailableTechnicalServices.length > 0) {
      b.unavailableTechnicalServices.forEach(id => {
        const s = technicalServices.find(ts => String(ts.id) === String(id));
        if (s) deduction += Number(s.price || 0);
      });
    }

    // Support/Catering Service Deductions
    if (b.cateringAcknowledged && b.unavailableSupportServices && b.unavailableSupportServices.length > 0) {
      b.unavailableSupportServices.forEach(id => {
        const s = supportServices.find(ss => String(ss.id) === String(id));
        if (s) deduction += Number(s.price || 0);
      });
    }

    return Math.max(0, (b.totalPrice || 0) - deduction);
  };

  // Revenue only from active (non-cancelled, non-rejected) bookings
  const confirmedRevenueBookings = useMemo(
    () => activeOnlyBookings.filter(b => ['paid', 'confirmed', 'completed', 'approved'].includes(b.status)),
    [activeOnlyBookings]
  );

  const pendingRevenueBookings = useMemo(
    () => activeOnlyBookings.filter(b => ['reserved', 'partial_paid', 'pending'].includes(b.status)),
    [activeOnlyBookings]
  );

  const confirmedRevenue = confirmedRevenueBookings
    .reduce((sum, b) => sum + calculateAdjustedPrice(b), 0);

  const pendingRevenue = pendingRevenueBookings
    .reduce((sum, b) => sum + calculateAdjustedPrice(b), 0);

  const totalProjectedRevenue = confirmedRevenue + pendingRevenue;

  // â”€â”€â”€ 2. TODAY'S OCCUPANCY â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€
  const todayBookings = bookings.filter(b => {
    if (b.status === 'cancelled' || b.status === 'rejected') return false;
    // Check if today falls within start/end range
    if (b.startDate <= todayStr && b.endDate >= todayStr) return true;
    // Also check daily schedules
    if (b.dailySchedules?.some(ds => ds.date === todayStr)) return true;
    return false;
  });

  const todayOccupiedVenues = new Set(todayBookings.map(b => b.venueId));
  const availableVenues = venues.filter(v => v.status !== 'out_of_order');
  const occupancyRate = availableVenues.length > 0
    ? Math.round((todayOccupiedVenues.size / availableVenues.length) * 100)
    : 0;

  // â”€â”€â”€ 3. CONFLICT DETECTION â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€
  const conflicts = useMemo(() => {
    return activeBookings.filter((b1, i) =>
      activeBookings.some((b2, j) =>
        i !== j &&
        b1.venueId === b2.venueId &&
        b1.startDate === b2.startDate &&
        ((b1.startTime >= b2.startTime && b1.startTime < b2.endTime) ||
          (b2.startTime >= b1.startTime && b2.startTime < b1.endTime))
      )
    );
  }, [activeBookings]);

  const statusDistribution = useMemo(() => {
    const counts: Record<string, number> = {};
    activeOnlyBookings.forEach(b => {
      counts[b.status] = (counts[b.status] || 0) + 1;
    });
    return Object.entries(counts).map(([rawStatus, value]) => ({
      rawStatus,
      name: rawStatus.charAt(0).toUpperCase() + rawStatus.slice(1).replace(/_/g, ' '),
      value,
      color: STATUS_COLORS[rawStatus] || '#94a3b8'
    }));
  }, [activeOnlyBookings]);

  const weeklyStatusData = useMemo(() => {
    return Array.from({ length: 7 }).map((_, i) => {
      const d = addDays(today, i);
      const dateStr = format(d, 'yyyy-MM-dd');
      const dayName = format(d, 'EEE');

      const dayBookings = bookings.filter(b =>
        (b.startDate <= dateStr && b.endDate >= dateStr) ||
        (b.dailySchedules?.some(ds => ds.date === dateStr))
      );

      return {
        name: dayName,
        fullDate: dateStr,
        count: dayBookings.length,
        bookings: dayBookings
      };
    });
  }, [bookings, today]);

  const serviceDemandData = useMemo(() => {
    const allServiceIds = [
      ...bookings.flatMap(b => b.technicalServices || []),
      ...bookings.flatMap(b => b.supportServices || [])
    ];
    const serviceMap: Record<string, { id: string; fullName: string; value: number }> = {};
    allServiceIds.forEach(id => {
      const service = [...technicalServices, ...supportServices].find(s => String(s.id) === String(id));
      if (service) {
        const key = String(service.id);
        if (!serviceMap[key]) {
          serviceMap[key] = { id: key, fullName: service.name, value: 0 };
        }
        serviceMap[key].value += 1;
      }
    });
    return Object.values(serviceMap)
      .map(item => ({
        ...item,
        name: item.fullName.length > 18 ? item.fullName.substring(0, 16) + '...' : item.fullName,
      }))
      .sort((a, b) => b.value - a.value)
      .slice(0, 6);
  }, [bookings, technicalServices, supportServices]);

  const venueUsage = useMemo(() => {
    return venues
      .map(v => ({
        id: String(v.id),
        name: v.name.split(' ').slice(0, 2).join(' '),
        fullName: v.name,
        bookings: bookings.filter(b => String(b.venueId) === String(v.id) && !['cancelled', 'rejected'].includes(b.status)).length,
        capacity: v.capacity || 0,
        type: v.type,
      }))
      .filter(v => v.bookings > 0)
      .sort((a, b) => b.bookings - a.bookings);
  }, [venues, bookings]);

  const monthlyTrend = useMemo(() => {
    const todayGreg = new Date();
    const months: { name: string; fullMonth: string; bookings: number; revenue: number; monthBookings: Booking[] }[] = [];
    for (let i = 5; i >= 0; i--) {
      const d = new Date(todayGreg.getFullYear(), todayGreg.getMonth() - i, 1);
      const startStr = format(d, 'yyyy-MM-01');
      const endStr = format(new Date(d.getFullYear(), d.getMonth() + 1, 0), 'yyyy-MM-dd');

      const monthBookings = bookings.filter(b =>
        b.startDate >= startStr && b.startDate <= endStr &&
        !['cancelled', 'rejected'].includes(b.status)
      );

      months.push({
        name: format(d, 'MMM'),
        fullMonth: format(d, 'MMMM yyyy'),
        bookings: monthBookings.length,
        revenue: monthBookings.reduce((s, b) => s + (b.totalPrice || 0), 0),
        monthBookings,
      });
    }
    return months;
  }, [bookings]);

  // â”€â”€â”€ 10. PRIORITY EVENTS (Next 7 days) â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€
  // Shows all operational bookings for the next 7 days, including pending/tentative bookings
  const priorityEvents = useMemo(() => {
    const sevenDaysOut = format(addDays(today, 7), 'yyyy-MM-dd');
    const excludedStatuses = ['cancelled', 'rejected'];
    return rawBookings.filter(b => {
      const s = (b.status || '').toLowerCase();
      if (excludedStatuses.includes(s)) return false;
      if (selectedVenue !== 'all' && String(b.venueId) !== String(selectedVenue)) return false;
      if (selectedStatus !== 'all') {
        if (selectedStatus === 'pending') {
          if (!['pending', 'reserved'].includes(s)) return false;
        } else if (selectedStatus === 'approved') {
          if (!['management_approved', 'approved'].includes(s)) return false;
        } else if (selectedStatus === 'partial_paid') {
          if (s !== 'partial_paid') return false;
        } else if (selectedStatus === 'confirmed') {
          if (!['paid', 'confirmed', 'completed'].includes(s)) return false;
        } else if (selectedStatus === 'override') {
          if (s !== 'override' && !(b.eventTitle || '').includes('VIP OVERRIDE')) return false;
        } else if (selectedStatus === 'rejected') {
          return false;
        } else if (selectedStatus === 'cancelled') {
          return false;
        } else {
          if (s !== selectedStatus) return false;
        }
      }

      // Event is relevant if it spans across or touches the upcoming 7 days: [todayStr, sevenDaysOut]
      const bStart = b.startDate || '';
      const bEnd = b.endDate || bStart;
      const inRange = (bStart <= sevenDaysOut && bEnd >= todayStr) ||
        (bStart >= todayStr && bStart <= sevenDaysOut) ||
        (b.dailySchedules?.some(ds => ds.date >= todayStr && ds.date <= sevenDaysOut));

      return inRange;
    }).sort((a, b) => {
      const aDate = a.startDate || '';
      const bDate = b.startDate || '';
      const aTime = a.startTime || a.dailySchedules?.[0]?.startTime || '';
      const bTime = b.startTime || b.dailySchedules?.[0]?.startTime || '';
      return aDate.localeCompare(bDate) || aTime.localeCompare(bTime);
    });
  }, [rawBookings, selectedVenue, selectedStatus, today, todayStr]);

  // Pagination for Priority Events
  const [currentPage, setCurrentPage] = useState(1);
  const itemsPerPage = 6;
  const totalPages = Math.ceil(priorityEvents.length / itemsPerPage);

  const paginatedPriority = useMemo(() => {
    const start = (currentPage - 1) * itemsPerPage;
    return priorityEvents.slice(start, start + itemsPerPage);
  }, [priorityEvents, currentPage]);

  useEffect(() => { setCurrentPage(1); }, [priorityEvents.length]);

  // â”€â”€â”€ 9. RESOURCE BOTTLENECK â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€
  const resourceInventory: Record<string, number> = {
    'LED Screen / Display': 2, 'Livestreaming': 1,
    'Video Conferencing': 2, 'Photography': 1
  };

  const bottleneckAlerts = useMemo(() => {
    return Object.entries(resourceInventory).map(([name, limit]) => {
      const datesWithUsage = Array.from(new Set(priorityEvents.map(b => b.startDate)));
      const peakUsage = datesWithUsage.reduce((max, date) => {
        const dailyUsage = priorityEvents.filter(b =>
          b.startDate === date &&
          [...(b.technicalServices || []), ...(b.supportServices || [])].some(sid => {
            const s = [...technicalServices, ...supportServices].find(x => String(x.id) === String(sid));
            return s && s.name.includes(name);
          })
        ).length;
        return Math.max(max, dailyUsage);
      }, 0);
      return peakUsage > limit ? { name, peakUsage, limit } : null;
    }).filter(Boolean);
  }, [priorityEvents, technicalServices, supportServices]);

  // â”€â”€â”€ 11. STAFFING RECOMMENDATIONS â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€
  const staffing = useMemo(() => {
    const upcomingParticipants = priorityEvents.reduce((s, b) => s + (b.participantCount || 0), 0);
    const avgDailyParticipants = priorityEvents.length > 0 ? upcomingParticipants / 7 : 0;

    return {
      ushers: Math.max(1, Math.ceil(avgDailyParticipants / 50)),
      security: Math.max(1, Math.ceil(avgDailyParticipants / 100)),
      tech: avgDailyParticipants > 100 ? 2 : 1,
    };
  }, [priorityEvents]);

  // â”€â”€â”€ UTILITY: Gregorian Date Parts â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€
  const getGregParts = (gregStr: string) => {
    try {
      const [y, m, d] = gregStr.split('-').map(Number);
      const date = new Date(y, m - 1, d, 12);
      return { month: format(date, 'MMM'), day: d };
    } catch {
      return { month: '???', day: '??' };
    }
  };

  const getGregDateFull = (gregStr: string) => {
    try {
      const [y, m, d] = gregStr.split('-').map(Number);
      const date = new Date(y, m - 1, d, 12);
      return format(date, 'MMMM d, yyyy');
    } catch {
      return gregStr;
    }
  };

  const formatMoney = (amount: number) => {
    if (isNaN(amount) || amount === null || amount === undefined) return '0.00 ETB';
    return `${amount.toLocaleString('en-US', { minimumFractionDigits: 2, maximumFractionDigits: 2 })} ETB`;
  };

  const buildManageQuery = (tab: string, venueOverride?: string, extraStatus?: string) => {
    const params = new URLSearchParams();
    if (tab) params.set('tab', tab);
    const v = venueOverride || (selectedVenue !== 'all' ? selectedVenue : '');
    if (v) params.set('venue', v);
    if (extraStatus) params.set('status', extraStatus);
    return params.toString();
  };

  const openDrillDown = (config: DrillDownConfig, defaultApprovalTab: 'decided' | 'approved' | 'rejected' | 'pending' = 'decided') => {
    setDrillSearch('');
    setApprovalSubFilter(defaultApprovalTab);
    setDrillDown(config);
  };

  const filterSummaryText = useMemo(() => {
    const parts: string[] = [];
    if (dashDateFrom || dashDateTo) {
      parts.push(`${dashDateFrom ? getGregDateString(dashDateFrom) : 'Start'} - ${dashDateTo ? getGregDateString(dashDateTo) : 'Latest'}`);
    }
    if (selectedVenue !== 'all') {
      const vName = venues.find(v => String(v.id) === String(selectedVenue))?.name;
      if (vName) parts.push(vName);
    }
    if (selectedStatus !== 'all') {
      parts.push(`Status: ${selectedStatus.replace(/_/g, ' ')}`);
    }
    return parts.length > 0 ? parts.join(' | ') : 'All active dashboard filters';
  }, [dashDateFrom, dashDateTo, selectedVenue, selectedStatus, venues]);

  const stats = [
    {
      label: 'Total Bookings',
      value: totalBookingsCount,
      icon: <CalendarCheck className="w-6 h-6 text-emerald-400" />,
      bg: 'bg-[#112a1f]',
      border: 'border-emerald-500/20',
      sub: `${activeBookings.length} active in period`,
      onClick: () => openDrillDown({
        title: 'Total Bookings',
        subtitle: `All ${totalBookingsCount} matching records (${filterSummaryText})`,
        bookings,
        mode: 'bookings',
        manageBookingsQuery: buildManageQuery('all'),
      }),
    },
    {
      label: 'Approval Rate',
      value: `${approvalRate}%`,
      icon: <Target className="w-6 h-6 text-amber-400" />,
      bg: 'bg-[#1e1b10]',
      border: 'border-amber-500/20',
      sub: approvalSubText,
      onClick: () => openDrillDown({
        title: 'Approval Rate Breakdown',
        subtitle: `${approvalRate}% approval across ${totalDecided} decided booking${totalDecided === 1 ? '' : 's'}`,
        bookings: totalDecided > 0 ? [...approvedBookingsList, ...rejectedBookingsList] : pendingBookingsList,
        mode: 'approval',
        manageBookingsQuery: buildManageQuery(totalDecided > 0 ? 'mgmt_approved' : 'action'),
      }, totalDecided > 0 ? 'decided' : 'pending'),
    },
    {
      label: 'Total Participants',
      value: totalParticipants.toLocaleString(),
      icon: <Users className="w-6 h-6 text-blue-400" />,
      bg: 'bg-[#0f172a]',
      border: 'border-blue-500/20',
      sub: `Across ${bookings.filter(b => (b.participantCount || 0) > 0).length} events`,
      onClick: () => openDrillDown({
        title: 'Total Participants Breakdown',
        subtitle: `${totalParticipants.toLocaleString()} expected attendees (${filterSummaryText})`,
        bookings: [...bookings].sort((a, b) => (b.participantCount || 0) - (a.participantCount || 0)),
        mode: 'participants',
        manageBookingsQuery: buildManageQuery('all'),
      }),
    },
    ...(isAdmin ? [{
      label: 'Confirmed Revenue',
      value: formatMoney(confirmedRevenue),
      icon: <Banknote className="w-6 h-6 text-emerald-400" />,
      bg: 'bg-[#0d2818]',
      border: 'border-emerald-500/20',
      sub: `From ${confirmedRevenueBookings.length} approved/paid bookings`,
      onClick: () => openDrillDown({
        title: 'Confirmed Revenue Breakdown',
        subtitle: `${formatMoney(confirmedRevenue)} across ${confirmedRevenueBookings.length} approved/paid records`,
        bookings: confirmedRevenueBookings,
        mode: 'revenue',
        manageBookingsQuery: buildManageQuery('confirmed'),
      }),
    }] : []),
  ];

  // â”€â”€â”€ CUSTOM TOOLTIP â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€
  const CustomTooltip = ({ active, payload, label }: any) => {
    if (active && payload && payload.length) {
      return (
        <div className="bg-[#111827]/95 backdrop-blur-md border border-white/10 p-4 rounded-xl shadow-2xl">
          <p className="font-bold text-white mb-1">{label}</p>
          {payload.map((p: any, i: number) => (
            <p key={i} className="text-[#2ed18a] font-black text-sm">
              {p.value} {p.dataKey === 'count' ? 'Events' : p.dataKey === 'revenue' ? 'ETB' : p.dataKey === 'bookings' ? 'Bookings' : 'Requests'}
            </p>
          ))}
        </div>
      );
    }
    return null;
  };

  // â•â•â•â•â•â•â•â•â•â•â•â•â•â•â•â•â•â•â•â•â•â•â•â•â•â•â•â•â•â•â•â•â•â•â•â•â•â•â•â•â•â•â•â•â•â•â•â•â•â•â•â•â•â•â•â•â•â•â•
  // RENDER
  // â•â•â•â•â•â•â•â•â•â•â•â•â•â•â•â•â•â•â•â•â•â•â•â•â•â•â•â•â•â•â•â•â•â•â•â•â•â•â•â•â•â•â•â•â•â•â•â•â•â•â•â•â•â•â•â•â•â•â•
  return (
    <div className="pb-12">

      {activeBooking && <EventDetailsModal booking={activeBooking} onClose={() => setActiveBooking(null)} />}

      {/* Header */}
      <div className="mb-10 flex flex-col xl:flex-row xl:items-end justify-between gap-6">
        <div>
          <div className="flex flex-wrap items-center gap-3">
            <h1 className="text-3xl font-serif font-bold text-slate-900 tracking-tight">Analytics Dashboard</h1>
            <a
              href="#/reports"
              className="inline-flex items-center gap-1.5 px-3 py-1.5 rounded-xl bg-emerald-50 hover:bg-emerald-100 text-[#268053] border border-emerald-200 text-xs font-bold transition-colors"
            >
              <BarChart3 size={14} /> Utilization Reports
            </a>
          </div>
          <p className="text-slate-500 mt-2 font-medium">Real-time overview of conference center operations — <span className="text-[#268053] font-bold">{getGregDateFull(todayStr)}</span></p>
        </div>

        {/* Filter Bar */}
        <div className="bg-white p-2.5 rounded-2xl border border-slate-200 shadow-sm flex flex-wrap lg:flex-nowrap items-center gap-3 w-full xl:w-auto">
          <div className="flex items-center gap-2 pl-2 pr-3 border-r border-slate-100 text-slate-400">
            <Filter size={16} /> <span className="text-xs font-bold uppercase tracking-wider">Filters</span>
          </div>

          {/* Gregorian Calendar Range Picker */}
          <div className="relative">
            <button
              onClick={() => setShowDashCal(!showDashCal)}
              className={`flex items-center gap-2.5 px-4 py-2 rounded-xl border transition-all ${dashDateFrom || dashDateTo
                ? 'bg-emerald-50 border-emerald-200 text-emerald-700'
                : 'bg-slate-50 border-slate-100 text-slate-600 hover:border-emerald-300'
                }`}
            >
              <Calendar size={15} className={dashDateFrom || dashDateTo ? 'text-emerald-500' : 'text-slate-400'} />
              <div className="flex flex-col items-start leading-tight">
                <span className="text-[9px] font-black uppercase tracking-widest text-slate-400">Date Range</span>
                <span className="text-xs font-bold mt-0.5">
                  {dashDateFrom ? format(parseISO(dashDateFrom), 'MMM d, yyyy') : 'Start Date'}
                  <span className="mx-1 text-slate-300">â€”</span>
                  {dashDateTo ? format(parseISO(dashDateTo), 'MMM d, yyyy') : (dashDateFrom ? 'Select End' : 'End Date')}
                </span>
              </div>
              {(dashDateFrom || dashDateTo) && (
                <button onClick={e => { e.stopPropagation(); setDashDateFrom(''); setDashDateTo(''); }} className="ml-1 text-slate-400 hover:text-rose-500 transition-colors">
                  <CloseIcon size={13} />
                </button>
              )}
            </button>

            {showDashCal && (
              <>
                <div className="fixed inset-0 z-[140]" onClick={() => setShowDashCal(false)} />
                <div className="absolute top-full left-0 mt-2 z-[150] bg-white rounded-[2rem] shadow-2xl border border-slate-100 p-5 sm:p-6 animate-in fade-in zoom-in-95 duration-200 max-w-[calc(100vw-2rem)] min-w-[300px] sm:min-w-[340px]">
                  <div className="flex items-center justify-between mb-4 pb-3 border-b border-slate-100">
                    <div>
                      <h4 className="text-sm font-black text-slate-800 uppercase tracking-widest">Select Date Range</h4>
                      <div className="flex flex-wrap items-center gap-1.5 mt-1 text-[11px] font-bold">
                        <span className={`px-2 py-0.5 rounded-md ${dashDateFrom ? 'bg-emerald-50 text-emerald-700 border border-emerald-200' : 'bg-slate-100 text-slate-400'}`}>
                          Start: {dashDateFrom ? format(parseISO(dashDateFrom), 'MMM d, yyyy') : 'None'}
                        </span>
                        <span className="text-slate-300">â†’</span>
                        <span className={`px-2 py-0.5 rounded-md ${dashDateTo ? 'bg-emerald-50 text-emerald-700 border border-emerald-200' : 'bg-slate-100 text-slate-400'}`}>
                          End: {dashDateTo ? format(parseISO(dashDateTo), 'MMM d, yyyy') : 'None'}
                        </span>
                      </div>
                    </div>
                    <button onClick={() => setShowDashCal(false)} className="p-1.5 hover:bg-slate-100 rounded-full text-slate-400 shrink-0"><CloseIcon size={16} /></button>
                  </div>
                  <GregorianCalendar
                    allowPast={true}
                    selected={{
                      from: dashDateFrom ? new Date(dashDateFrom + 'T12:00:00') : undefined,
                      to: dashDateTo ? new Date(dashDateTo + 'T12:00:00') : undefined,
                    }}
                    onSelect={range => {
                      if (range.from) {
                        setDashDateFrom(format(range.from, 'yyyy-MM-dd'));
                        if (!range.to) setDashDateTo('');
                      }
                      if (range.to) {
                        setDashDateTo(format(range.to, 'yyyy-MM-dd'));
                        setShowDashCal(false);
                      }
                    }}
                  />
                  {dashDateFrom && !dashDateTo && (
                    <div className="mt-4 pt-3 border-t border-slate-100 flex gap-2 justify-end">
                      <button onClick={() => { setDashDateTo(dashDateFrom); setShowDashCal(false); }}
                        className="px-4 py-2 bg-[#268053] text-white text-xs font-black rounded-xl hover:bg-[#1b4332] transition-colors">
                        Apply Single Day
                      </button>
                      <button onClick={() => { setDashDateFrom(''); setDashDateTo(''); }}
                        className="px-4 py-2 bg-slate-100 text-slate-600 text-xs font-black rounded-xl hover:bg-slate-200 transition-colors">
                        Clear
                      </button>
                    </div>
                  )}
                </div>
              </>
            )}
          </div>

          <div className="h-6 w-px bg-slate-200 hidden sm:block" />

          <select value={selectedVenue} onChange={e => setSelectedVenue(e.target.value)}
            className="bg-slate-50 border-none text-sm font-bold text-slate-700 rounded-xl px-4 py-2 cursor-pointer outline-none focus:ring-2 focus:ring-[#268053]/20 max-w-[150px] truncate">
            <option value="all">All Venues</option>
            {venues.map(v => <option key={v.id} value={v.id}>{v.name}</option>)}
          </select>

          <select value={selectedStatus} onChange={e => setSelectedStatus(e.target.value)}
            className="bg-slate-50 border-none text-sm font-bold text-slate-700 rounded-xl px-4 py-2 cursor-pointer outline-none focus:ring-2 focus:ring-[#268053]/20">
            <option value="all">All Statuses</option>
            <option value="pending">Awaiting MoA Approval</option>
            <option value="approved">MoA Approved</option>
            <option value="partial_paid">Advance Paid</option>
            <option value="confirmed">Confirmed / Fully Paid</option>
            <option value="override">VIP Override</option>
            <option value="rejected">Rejected</option>
            <option value="cancelled">Cancelled</option>
          </select>

          {(selectedVenue !== 'all' || selectedStatus !== 'all' || dashDateFrom !== '' || dashDateTo !== '') && (
            <button
              onClick={() => { setSelectedVenue('all'); setSelectedStatus('all'); setDashDateFrom(''); setDashDateTo(''); }}
              className="flex items-center gap-1 text-xs font-bold text-rose-500 hover:text-rose-700 bg-rose-50 hover:bg-rose-100 px-3 py-2 rounded-xl transition-all"
            >
              <CloseIcon size={14} /> Clear
            </button>
          )}

        </div>
      </div>

      {/* â•â•â• TOP LEVEL METRIC CARDS â•â•â• */}
      <div className="grid gap-6 sm:grid-cols-2 lg:grid-cols-4 mb-10">
        {stats.map((s, i) => (
          <ScrollReveal key={s.label} delay={100 * i}>
            <button
              type="button"
              onClick={s.onClick}
              className={`${s.bg} w-full text-left h-full rounded-3xl p-6 shadow-[0_20px_50px_rgba(0,0,0,0.1)] border-b-4 ${s.border} hover:-translate-y-2 hover:shadow-2xl transition-all duration-500 relative overflow-hidden group cursor-pointer focus:outline-none focus:ring-2 focus:ring-emerald-400/60`}
            >
              <div className="absolute -right-10 -top-10 w-32 h-32 rounded-full bg-white/5 group-hover:bg-white/10 transition-all duration-700 pointer-events-none blur-2xl" />
              <div className="flex items-center justify-between mb-6 relative z-10">
                <div className="w-12 h-12 rounded-2xl bg-white/10 flex items-center justify-center backdrop-blur-md border border-white/10 group-hover:scale-110 transition-transform duration-500">
                  {s.icon}
                </div>
                <span className="inline-flex items-center gap-1 text-[9px] font-black uppercase tracking-widest text-white/50 group-hover:text-emerald-300 bg-white/5 group-hover:bg-white/10 px-2.5 py-1 rounded-full transition-all">
                  <span>View</span>
                  <ArrowUpRight size={11} className="group-hover:translate-x-0.5 group-hover:-translate-y-0.5 transition-transform" />
                </span>
              </div>
              <div className="relative z-10">
                <p className="text-3xl font-black text-white tracking-tight mb-1">{s.value}</p>
                <p className="text-[10px] font-black text-white/40 tracking-[0.2em] uppercase">{s.label}</p>
                <p className="text-[10px] font-bold text-white/40 mt-2 min-h-[16px]">{s.sub || ''}</p>
              </div>
            </button>
          </ScrollReveal>
        ))}
      </div>

      {/* â•â•â• ROW 2: WEEKLY FORECAST + MONTHLY TREND â•â•â• */}
      <div className="grid gap-8 lg:grid-cols-7 mb-8">

        {/* Weekly Forecast Chart */}
        <ScrollReveal className="lg:col-span-4" delay={200}>
          <div className="bg-white rounded-3xl p-8 shadow-[0_40px_80px_rgba(0,0,0,0.03)] border border-slate-100 h-full">
            <div className="flex items-center justify-between mb-8">
              <div className="flex items-center gap-4">
                <div className="w-12 h-12 rounded-2xl bg-emerald-50 text-[#268053] flex items-center justify-center">
                  <TrendingUp className="w-6 h-6" />
                </div>
                <div>
                  <h3 className="text-xl font-bold text-slate-900 tracking-tight font-serif">Weekly Booking Status</h3>
                  <p className="text-sm text-slate-500 font-medium">Breakdown of event statuses for the selected period</p>
                </div>
              </div>
              <div className="hidden sm:flex items-center gap-4">
                <div className="flex items-center gap-1.5"><div className="w-2.5 h-2.5 rounded-full bg-[#10b981]"></div><span className="text-[9px] font-black uppercase text-slate-400">Approved</span></div>
                <div className="flex items-center gap-1.5"><div className="w-2.5 h-2.5 rounded-full bg-[#f59e0b]"></div><span className="text-[9px] font-black uppercase text-slate-400">Pending</span></div>
                <div className="flex items-center gap-1.5"><div className="w-2.5 h-2.5 rounded-full bg-[#ef4444]"></div><span className="text-[9px] font-black uppercase text-slate-400">Rejected</span></div>
              </div>
            </div>
            <div className="h-[280px]">
              <ResponsiveContainer width="100%" height="100%">
                <BarChart
                  data={weeklyStatusData}
                  margin={{ top: 10, right: 10, left: -20, bottom: 0 }}
                  onClick={(data) => {
                    if (data && data.activePayload && data.activePayload.length > 0) {
                      setSelectedDayBookings(data.activePayload[0].payload);
                    }
                  }}
                >
                  <CartesianGrid strokeDasharray="3 3" vertical={false} stroke="#f1f5f9" />
                  <XAxis dataKey="name" axisLine={false} tickLine={false} tick={{ fill: '#64748b', fontSize: 11, fontWeight: 700 }} dy={10} />
                  <Tooltip content={<CustomTooltip />} />
                  <Bar dataKey="count" fill="#268053" radius={[8, 8, 0, 0]} barSize={36} animationBegin={500} className="cursor-pointer">
                    {weeklyStatusData.map((entry, index) => (
                      <Cell key={`cell-${index}`} fill={entry.count > 0 ? '#268053' : '#cbd5e1'} fillOpacity={0.9} />
                    ))}
                  </Bar>
                </BarChart>
              </ResponsiveContainer>
            </div>
          </div>
        </ScrollReveal>

        {/* Monthly Booking Trend */}
        <ScrollReveal className="lg:col-span-3" delay={300}>
          <div className="bg-white rounded-3xl p-8 shadow-[0_40px_80px_rgba(0,0,0,0.03)] border border-slate-100 flex flex-col h-full">
            <div className="mb-6 flex items-center gap-4">
              <div className="w-12 h-12 rounded-2xl bg-violet-50 text-violet-600 flex items-center justify-center">
                <BarChart3 className="w-6 h-6" />
              </div>
              <div>
                <h3 className="text-xl font-bold text-slate-900 tracking-tight font-serif">Monthly Trend</h3>
                <p className="text-sm text-slate-500 font-medium">Click a month to inspect bookings</p>
              </div>
            </div>
            <div className="flex-1 min-h-[220px]">
              <ResponsiveContainer width="100%" height="100%">
                <AreaChart
                  data={monthlyTrend}
                  margin={{ top: 10, right: 10, left: -20, bottom: 0 }}
                  className="cursor-pointer"
                  onClick={(data) => {
                    const payload = data?.activePayload?.[0]?.payload;
                    if (payload) {
                      openDrillDown({
                        title: `Bookings in ${payload.fullMonth}`,
                        subtitle: `${payload.bookings} active booking${payload.bookings === 1 ? '' : 's'} scheduled`,
                        bookings: payload.monthBookings || [],
                        mode: 'bookings',
                        manageBookingsQuery: buildManageQuery('all'),
                      });
                    }
                  }}
                >
                  <defs>
                    <linearGradient id="colorBookings" x1="0" y1="0" x2="0" y2="1">
                      <stop offset="5%" stopColor="#268053" stopOpacity={0.3} />
                      <stop offset="95%" stopColor="#268053" stopOpacity={0} />
                    </linearGradient>
                  </defs>
                  <CartesianGrid strokeDasharray="3 3" vertical={false} stroke="#f1f5f9" />
                  <XAxis dataKey="name" axisLine={false} tickLine={false} tick={{ fill: '#64748b', fontSize: 11, fontWeight: 700 }} dy={10} />
                  <Tooltip content={<CustomTooltip />} />
                  <Area type="monotone" dataKey="bookings" stroke="#268053" strokeWidth={3} fill="url(#colorBookings)" animationBegin={600} />
                </AreaChart>
              </ResponsiveContainer>
            </div>
          </div>
        </ScrollReveal>
      </div>

      {/* â•â•â• ROW 3: STATUS DISTRIBUTION + SERVICE DEMAND + RESOURCE ALERTS â•â•â• */}
      <div className="grid gap-8 lg:grid-cols-3 mb-8">

        {/* Booking Status Distribution */}
        <ScrollReveal delay={400}>
          <div className="bg-white rounded-3xl p-8 shadow-[0_40px_80px_rgba(0,0,0,0.03)] border border-slate-100 h-full">
            <div className="flex items-center gap-4 mb-6">
              <div className="w-12 h-12 rounded-2xl bg-blue-50 text-blue-600 flex items-center justify-center">
                <CalendarCheck className="w-6 h-6" />
              </div>
              <div>
                <h3 className="text-lg font-bold text-slate-900 tracking-tight font-serif">Status Overview</h3>
                <button
                  type="button"
                  onClick={() => openDrillDown({
                    title: 'All Filtered Bookings',
                    subtitle: `${totalBookingsCount} total bookings (${filterSummaryText})`,
                    bookings,
                    mode: 'bookings',
                    manageBookingsQuery: buildManageQuery('all'),
                  })}
                  className="text-xs text-[#268053] hover:underline font-bold inline-flex items-center gap-1 cursor-pointer"
                >
                  <span>{totalBookingsCount} total bookings</span>
                  <ArrowUpRight size={12} />
                </button>
              </div>
            </div>
            <div className="h-[200px]">
              <ResponsiveContainer width="100%" height="100%">
                <PieChart>
                  <Pie
                    data={statusDistribution}
                    cx="50%"
                    cy="50%"
                    innerRadius={55}
                    outerRadius={80}
                    paddingAngle={4}
                    dataKey="value"
                    className="cursor-pointer"
                    onClick={(entry: any) => {
                      const rawStatus = entry?.rawStatus || entry?.payload?.rawStatus;
                      if (!rawStatus) return;
                      const matched = activeOnlyBookings.filter(b => b.status === rawStatus);
                      const tabMap: Record<string, string> = {
                        pending: 'action', reserved: 'action', management_approved: 'mgmt_approved',
                        partial_paid: 'partial', paid: 'confirmed', confirmed: 'confirmed',
                        completed: 'confirmed', approved: 'vip', rejected: 'rejected', cancelled: 'rejected'
                      };
                      openDrillDown({
                        title: `Status: ${entry.name}`,
                        subtitle: `${matched.length} booking${matched.length === 1 ? '' : 's'} with status "${entry.name}"`,
                        bookings: matched,
                        mode: 'bookings',
                        manageBookingsQuery: buildManageQuery(tabMap[rawStatus] || 'all', undefined, rawStatus),
                      });
                    }}
                  >
                    {statusDistribution.map((entry, index) => (
                      <Cell key={`cell-${index}`} fill={entry.color} className="cursor-pointer" />
                    ))}
                  </Pie>
                  <Tooltip />
                </PieChart>
              </ResponsiveContainer>
            </div>
            <div className="mt-2 grid grid-cols-2 gap-2">
              {statusDistribution.map((s) => {
                const tabMap: Record<string, string> = {
                  pending: 'action', reserved: 'action', management_approved: 'mgmt_approved',
                  partial_paid: 'partial', paid: 'confirmed', confirmed: 'confirmed',
                  completed: 'confirmed', approved: 'vip', rejected: 'rejected', cancelled: 'rejected'
                };
                return (
                  <button
                    key={s.rawStatus}
                    type="button"
                    onClick={() => {
                      const matched = activeOnlyBookings.filter(b => b.status === s.rawStatus);
                      openDrillDown({
                        title: `Status: ${s.name}`,
                        subtitle: `${matched.length} booking${matched.length === 1 ? '' : 's'} with status "${s.name}"`,
                        bookings: matched,
                        mode: 'bookings',
                        manageBookingsQuery: buildManageQuery(tabMap[s.rawStatus] || 'all', undefined, s.rawStatus),
                      });
                    }}
                    className="flex items-center gap-2 px-2 py-1 rounded-lg hover:bg-slate-50 transition-colors text-left cursor-pointer group"
                  >
                    <div className="w-2.5 h-2.5 rounded-full shrink-0" style={{ backgroundColor: s.color }}></div>
                    <span className="text-[10px] font-bold text-slate-600 group-hover:text-[#268053] truncate">{s.name} ({s.value})</span>
                  </button>
                );
              })}
            </div>
          </div>
        </ScrollReveal>

        {/* Service Demand */}
        <ScrollReveal delay={500}>
          <div className="bg-white rounded-3xl p-8 shadow-[0_40px_80px_rgba(0,0,0,0.03)] border border-slate-100 h-full flex flex-col">
            <div className="flex items-center justify-between mb-6">
              <div className="flex items-center gap-4">
                <div className="w-12 h-12 rounded-2xl bg-amber-50 text-amber-600 flex items-center justify-center">
                  <Zap className="w-6 h-6" />
                </div>
                <div>
                  <h3 className="text-lg font-bold text-slate-900 tracking-tight font-serif">Service Demand</h3>
                  <p className="text-xs text-slate-500 font-medium">Click a service to view bookings</p>
                </div>
              </div>
              <span className="px-3 py-1 bg-amber-100 text-amber-700 text-[9px] font-black uppercase rounded-full tracking-widest">
                Trending
              </span>
            </div>

            {serviceDemandData.length === 0 ? (
              <div className="flex-1 flex flex-col items-center justify-center text-center opacity-40">
                <Zap className="w-10 h-10 text-slate-300 mb-2" />
                <p className="text-xs font-black uppercase tracking-widest text-slate-400">No service data</p>
              </div>
            ) : (
              <div className="space-y-4 mt-2">
                {serviceDemandData.map((s, i) => {
                  const maxVal = serviceDemandData[0]?.value || 1;
                  const percent = Math.round((s.value / maxVal) * 100);
                  const isTech = technicalServices.some(ts => String(ts.id) === String(s.id));

                  return (
                    <ScrollReveal key={s.id} delay={100 * i}>
                      <button
                        type="button"
                        onClick={() => {
                          const matched = bookings.filter(b =>
                            (b.technicalServices || []).some(sid => String(sid) === String(s.id)) ||
                            (b.supportServices || []).some(sid => String(sid) === String(s.id))
                          );
                          openDrillDown({
                            title: `Service Requests: ${s.fullName}`,
                            subtitle: `${matched.length} booking${matched.length === 1 ? '' : 's'} requesting ${s.fullName}`,
                            bookings: matched,
                            mode: 'bookings',
                            manageBookingsQuery: buildManageQuery('all'),
                          });
                        }}
                        className="group w-full text-left p-2 -mx-2 rounded-xl hover:bg-slate-50 transition-colors cursor-pointer"
                      >
                        <div className="flex justify-between items-end mb-2">
                          <div className="flex items-center gap-2">
                            <div className={`p-1.5 rounded-lg ${isTech ? 'bg-blue-50 text-blue-500' : 'bg-orange-50 text-orange-500'}`}>
                              {isTech ? <Activity size={12} /> : <Zap size={12} />}
                            </div>
                            <span className="text-xs font-bold text-slate-700 group-hover:text-[#268053] transition-colors">{s.name}</span>
                          </div>
                          <span className="text-[10px] font-black text-slate-400 group-hover:text-[#268053] inline-flex items-center gap-1 transition-colors">
                            <span>{s.value} Requests</span>
                            <ArrowUpRight size={11} />
                          </span>
                        </div>
                        <div className="h-2.5 bg-slate-100 rounded-full overflow-hidden relative">
                          <div
                            className="h-full rounded-full transition-all duration-1000 ease-out relative z-10"
                            style={{
                              width: `${percent}%`,
                              background: `linear-gradient(90deg, ${COLORS[i % COLORS.length]}, ${COLORS[i % COLORS.length]}dd)`
                            }}
                          >
                            <div className="absolute inset-0 bg-white/20 animate-pulse" />
                          </div>
                        </div>
                      </button>
                    </ScrollReveal>
                  );
                })}
              </div>
            )}
          </div>
        </ScrollReveal>

        {/* Live Operational Feed */}
        <ScrollReveal delay={600}>
          <div className="bg-white rounded-3xl p-8 shadow-[0_40px_80px_rgba(0,0,0,0.03)] border border-slate-100 flex flex-col h-full">
            <div className="flex items-center justify-between mb-6">
              <div className="flex items-center gap-4">
                <div className="w-12 h-12 rounded-2xl bg-indigo-50 text-indigo-600 flex items-center justify-center">
                  <Activity className="w-6 h-6" />
                </div>
                <div>
                  <h3 className="text-lg font-bold text-slate-900 tracking-tight font-serif">Operational Feed</h3>
                  <p className="text-xs text-slate-500 font-medium">Real-time system activity</p>
                </div>
              </div>
              <div className="flex items-center gap-1.5 px-3 py-1 rounded-full bg-slate-50 text-slate-500 border border-slate-100">
                <div className="w-1.5 h-1.5 rounded-full bg-indigo-500 animate-pulse" />
                <span className="text-[9px] font-black uppercase tracking-widest">Live</span>
              </div>
            </div>

            <div className="flex-1 space-y-4 overflow-y-auto mb-6 pr-1 custom-scrollbar max-h-[400px]">
              {auditLogs.length === 0 ? (
                <div className="h-full flex flex-col items-center justify-center text-center opacity-40 py-8">
                  <Activity className="w-10 h-10 text-slate-300 mb-2" />
                  <p className="text-xs font-black uppercase tracking-widest text-slate-400">No activity logs</p>
                </div>
              ) : (
                auditLogs.slice(0, 15).map((log, i) => {
                  const isCritical = log.action.includes('Delete') || log.action.includes('Reject');
                  const isSuccess = log.action.includes('Confirm') || log.action.includes('Approve');

                  return (
                    <div key={log.id || i}
                      onClick={() => window.location.hash = `#/audit-log?id=${log.id}`}
                      className="flex gap-4 group cursor-pointer hover:translate-x-1 transition-all duration-300">
                      <div className="flex flex-col items-center">
                        <div className={`w-8 h-8 rounded-full flex items-center justify-center shrink-0 border-2 border-white shadow-sm ${isCritical ? 'bg-rose-100 text-rose-600' : isSuccess ? 'bg-emerald-100 text-emerald-600' : 'bg-slate-100 text-slate-600'} group-hover:shadow-indigo-100 transition-all`}>
                          {log.action.includes('Booking') ? <Calendar size={14} /> : <User size={14} />}
                        </div>
                        {i !== auditLogs.slice(0, 15).length - 1 && <div className="w-0.5 flex-1 bg-slate-100 my-1 group-hover:bg-indigo-100 transition-colors" />}
                      </div>
                      <div className="pb-4 flex-1">
                        <p className="text-xs font-black text-slate-800 group-hover:text-indigo-600 transition-colors leading-tight">{log.action}</p>
                        <p className="text-[10px] font-medium text-slate-500 mt-0.5 line-clamp-2 leading-relaxed">{log.details}</p>
                        <p className="text-[9px] font-black text-slate-400 uppercase mt-1 tracking-wider">
                          {log.full_name || 'System'} â€¢ {toEthTime(log.timestamp)}
                        </p>
                      </div>
                    </div>
                  );
                })
              )}
            </div>


          </div>
        </ScrollReveal>
      </div>

      {/* â•â•â• ROW 4: UPCOMING EVENTS LIST â•â•â• */}
      <div className="bg-white rounded-3xl p-8 shadow-[0_40px_80px_rgba(0,0,0,0.03)] border border-slate-100 mb-8" style={{ animation: 'fade-in-up 0.6s cubic-bezier(0.16,1,0.3,1) 900ms both' }}>
        <div className="flex items-center justify-between mb-8 pb-4 border-b border-slate-100">
          <div className="flex items-center gap-4">
            <div className="w-12 h-12 rounded-2xl bg-emerald-50 text-[#268053] flex items-center justify-center">
              <Clock className="w-6 h-6" />
            </div>
            <div>
              <h3 className="text-xl font-bold text-slate-900 tracking-tight font-serif">Upcoming 7 Days: Operational Focus</h3>
              <p className="text-sm text-slate-500 font-medium">Events requiring room setup and team coordination</p>
            </div>
          </div>
          <span onClick={() => window.location.hash = '#/calendar'} className="text-[11px] font-black uppercase text-[#268053] tracking-widest flex items-center gap-2 cursor-pointer hover:underline">
            {priorityEvents.length} Events <ArrowRight className="w-4 h-4" />
          </span>
        </div>

        {priorityEvents.length === 0 ? (
          <div className="py-20 text-center bg-slate-50/50 rounded-3xl border border-dashed border-slate-200">
            <Calendar className="w-12 h-12 text-slate-200 mx-auto mb-4" />
            <p className="text-sm font-bold text-slate-400">No events scheduled in the next 7 days.</p>
          </div>
        ) : (
          <>
            <div className="grid gap-4 md:grid-cols-2">
              {paginatedPriority.map(b => {
                const venue = venues.find(v => v.id === b.venueId);
                const s = (b.status || '').toLowerCase();
                const isPendingOrTentative = ['pending', 'reserved'].includes(s);
                const isMgmtApproved = s === 'management_approved';
                const isAdvancePaid = s === 'partial_paid';
                const isPaidOrConfirmed = ['paid', 'confirmed', 'completed'].includes(s);
                const isOverride = s === 'approved' || s === 'override' || (b.eventTitle || '').includes('VIP OVERRIDE');

                const greg = getGregParts(b.startDate);
                const isConflict = conflicts.some(c => c.id === b.id);
                const daysAway = differenceInDays(new Date(b.startDate), today);
                const daysLabel = daysAway < 0 ? 'Ongoing' : daysAway === 0 ? 'Today' : daysAway === 1 ? 'Tomorrow' : `${daysAway}d away`;

                const dateBoxClass = isPendingOrTentative
                  ? 'bg-amber-100 text-amber-700 border-amber-500/20'
                  : isMgmtApproved
                    ? 'bg-teal-100 text-teal-700 border-teal-500/20'
                    : isAdvancePaid
                      ? 'bg-blue-100 text-blue-700 border-blue-500/20'
                      : isOverride
                        ? 'bg-purple-100 text-purple-700 border-purple-500/20'
                        : 'bg-emerald-100 text-emerald-700 border-emerald-500/20';

                return (
                  <div key={b.id} onClick={(e) => {
                    e.stopPropagation(); setActiveBooking(b);
                  }} className={`flex items-center gap-5 p-5 rounded-2xl transition-all duration-300 group cursor-pointer border ${isConflict ? 'bg-red-50/50 border-red-100 hover:border-red-200' : isPendingOrTentative ? 'bg-amber-50/20 border-amber-100/60 hover:bg-white hover:shadow-xl hover:border-amber-300' : 'bg-[#f8fafc] border-transparent hover:bg-white hover:shadow-xl hover:border-emerald-100'}`}>
                    <div className={`w-14 h-14 rounded-2xl flex flex-col items-center justify-center shrink-0 border-b-4 ${dateBoxClass}`}>
                      <span className="text-[9px] font-black uppercase leading-none mb-0.5">{greg.month}</span>
                      <span className="text-xl font-black leading-none">{greg.day}</span>
                    </div>
                    <div className="flex-1 min-w-0">
                      <div className="flex items-center gap-2 mb-1 flex-wrap">
                        <p className="font-black text-slate-900 group-hover:text-[#268053] transition-colors truncate text-sm">{b.eventTitle}</p>
                        {isPendingOrTentative && (
                          <span className="px-2 py-0.5 bg-amber-500 text-white text-[8px] font-black rounded-full animate-pulse shrink-0">
                            PENDING / TENTATIVE
                          </span>
                        )}
                        {isMgmtApproved && (
                          <span className="px-2 py-0.5 bg-teal-600 text-white text-[8px] font-black rounded-full shrink-0">
                            MOA APPROVED
                          </span>
                        )}
                        {isAdvancePaid && (
                          <span className="px-2 py-0.5 bg-blue-600 text-white text-[8px] font-black rounded-full shrink-0">
                            ADVANCE PAID
                          </span>
                        )}
                        {isPaidOrConfirmed && (
                          <span className="px-2 py-0.5 bg-emerald-600 text-white text-[8px] font-black rounded-full shrink-0">
                            CONFIRMED
                          </span>
                        )}
                        {isOverride && (
                          <span className="px-2 py-0.5 bg-purple-600 text-white text-[8px] font-black rounded-full shrink-0">
                            VIP OVERRIDE
                          </span>
                        )}
                        {(b.isOverride || b.is_override) && (
                          <span className="px-2 py-0.5 bg-orange-600 text-white text-[8px] font-black rounded-full shrink-0">
                            OVERRIDE BOOKING
                          </span>
                        )}
                        {isConflict && (
                          <span className="px-2 py-0.5 bg-red-600 text-white text-[8px] font-black rounded-full shrink-0">
                            CONFLICT
                          </span>
                        )}
                      </div>
                      <div className="flex items-center gap-3 flex-wrap">
                        <div className="flex items-center gap-1 text-[10px] font-bold text-slate-500">
                          <Building2 className="w-3 h-3" /> {venue?.name || 'Unknown'}
                        </div>
                        <div className="flex items-center gap-1 text-[10px] font-bold text-slate-500">
                          <Users className="w-3 h-3" /> {b.participantCount} Max
                        </div>
                        <div className="flex items-center gap-1 text-[10px] font-bold text-slate-500">
                          <Clock className="w-3 h-3" /> {toEthTime(b.startTime)} â€“ {toEthTime(b.endTime)}
                        </div>
                      </div>
                    </div>
                    <div className="hidden sm:flex flex-col items-end shrink-0">
                      <span className={`text-[10px] font-black uppercase tracking-wider px-2 py-0.5 rounded-full ${daysAway < 0 ? 'bg-indigo-100 text-indigo-700' :
                        daysAway === 0 ? 'bg-red-100 text-red-700' :
                          daysAway <= 2 ? 'bg-amber-100 text-amber-700' :
                            'bg-slate-100 text-slate-600'
                        }`}>
                        {daysLabel}
                      </span>
                      {b.totalPrice ? (
                        <span className={`text-[10px] font-bold mt-1 ${isPendingOrTentative ? 'text-amber-700' : 'text-emerald-600'}`}>
                          ETB {b.totalPrice.toLocaleString()}
                        </span>
                      ) : null}
                    </div>
                  </div>
                );
              })}
            </div>

            {totalPages > 1 && (
              <div className="flex items-center justify-between bg-slate-50 px-6 py-4 rounded-2xl border border-slate-100 mt-6">
                <p className="text-[10px] font-black text-slate-400 uppercase tracking-widest">
                  Showing <span className="text-slate-900">{Math.min(priorityEvents.length, (currentPage - 1) * itemsPerPage + 1)}-{Math.min(priorityEvents.length, currentPage * itemsPerPage)}</span> of {priorityEvents.length}
                </p>
                <div className="flex gap-2">
                  <Button variant="outline" size="sm" disabled={currentPage === 1} onClick={() => setCurrentPage(p => p - 1)} className="rounded-lg h-8 w-8 p-0 border-slate-200 text-slate-500 hover:text-[#268053] hover:border-[#268053]/50 disabled:opacity-30 transition-all shadow-sm">
                    <ChevronLeft size={14} />
                  </Button>
                  {[...Array(totalPages)].map((_, i) => (
                    <Button key={i + 1} variant="outline" size="sm" onClick={() => setCurrentPage(i + 1)} className={`rounded-lg h-8 w-8 p-0 text-[10px] font-black transition-all ${currentPage === i + 1 ? "bg-[#268053] text-white border-transparent shadow-md" : "border-slate-200 text-slate-500 hover:text-slate-900 hover:bg-white"}`}>
                      {i + 1}
                    </Button>
                  ))}
                  <Button variant="outline" size="sm" disabled={currentPage === totalPages} onClick={() => setCurrentPage(p => p + 1)} className="rounded-lg h-8 w-8 p-0 border-slate-200 text-slate-500 hover:text-[#268053] hover:border-[#268053]/50 disabled:opacity-30 transition-all shadow-sm">
                    <ChevronRight size={14} />
                  </Button>
                </div>
              </div>
            )}
          </>
        )}
      </div>

      {/* â•â•â• ROW 5: VENUE POPULARITY + CAPACITY â•â•â• */}
      <div className="grid gap-8 lg:grid-cols-2">
        <div className="bg-white rounded-3xl p-8 shadow-[0_40px_80px_rgba(0,0,0,0.03)] border border-slate-100" style={{ animation: 'fade-in-up 0.6s cubic-bezier(0.16,1,0.3,1) 1000ms both' }}>
          <div className="flex items-center justify-between gap-4 mb-6">
            <div className="flex items-center gap-4">
              <div className="w-12 h-12 rounded-2xl bg-emerald-50 text-[#268053] flex items-center justify-center">
                <Building2 className="w-6 h-6" />
              </div>
              <div>
                <h3 className="text-xl font-bold text-slate-900 tracking-tight font-serif">Venue Popularity</h3>
                <p className="text-xs text-slate-500 font-medium">Click a hall to inspect its bookings</p>
              </div>
            </div>
          </div>
          <div className="h-[250px]">
            <ResponsiveContainer width="100%" height="100%">
              <PieChart>
                <Pie
                  data={venueUsage}
                  cx="50%"
                  cy="50%"
                  innerRadius={55}
                  outerRadius={80}
                  paddingAngle={5}
                  dataKey="bookings"
                  className="cursor-pointer"
                  onClick={(entry: any) => {
                    const vId = entry?.id || entry?.payload?.id;
                    const vName = entry?.fullName || entry?.payload?.fullName || entry?.name;
                    if (!vId) return;
                    const matched = bookings.filter(b => String(b.venueId) === String(vId) && !['cancelled', 'rejected'].includes(b.status));
                    openDrillDown({
                      title: `Venue Bookings: ${vName}`,
                      subtitle: `${matched.length} active booking${matched.length === 1 ? '' : 's'} at ${vName}`,
                      bookings: matched,
                      mode: 'bookings',
                      manageBookingsQuery: buildManageQuery('all', String(vId)),
                    });
                  }}
                >
                  {venueUsage.map((entry, index) => (
                    <Cell key={`cell-${index}`} fill={COLORS[index % COLORS.length]} className="cursor-pointer" />
                  ))}
                </Pie>
                <Tooltip />
              </PieChart>
            </ResponsiveContainer>
          </div>
          <div className="mt-4 grid grid-cols-2 gap-2">
            {venueUsage.slice(0, 6).map((v, i) => (
              <button
                key={v.id}
                type="button"
                onClick={() => {
                  const matched = bookings.filter(b => String(b.venueId) === String(v.id) && !['cancelled', 'rejected'].includes(b.status));
                  openDrillDown({
                    title: `Venue Bookings: ${v.fullName}`,
                    subtitle: `${matched.length} active booking${matched.length === 1 ? '' : 's'} at ${v.fullName}`,
                    bookings: matched,
                    mode: 'bookings',
                    manageBookingsQuery: buildManageQuery('all', String(v.id)),
                  });
                }}
                className="flex items-center gap-2 px-2 py-1 rounded-lg hover:bg-slate-50 transition-colors text-left cursor-pointer group"
              >
                <div className="w-2.5 h-2.5 rounded-full shrink-0" style={{ backgroundColor: COLORS[i % COLORS.length] }}></div>
                <span className="text-[10px] font-bold text-slate-600 group-hover:text-[#268053] truncate">{v.name} ({v.bookings})</span>
              </button>
            ))}
          </div>
        </div>

        {/* Capacity & Scaling */}
        <div className="bg-[#0f172a] rounded-3xl p-8 shadow-2xl relative overflow-hidden flex flex-col justify-center" style={{ animation: 'fade-in-up 0.6s cubic-bezier(0.16,1,0.3,1) 1100ms both' }}>
          <div className="absolute top-0 right-0 w-64 h-64 bg-white/5 rounded-full -mr-20 -mt-20 blur-3xl" />
          <div className="flex items-center justify-between mb-8 relative z-10">
            <div>
              <h3 className="text-2xl font-serif font-bold text-white">Venue Utilization</h3>
              <p className="text-slate-400 text-sm mt-1">Real-time occupancy across all halls</p>
            </div>
            <button
              type="button"
              onClick={() => openDrillDown({
                title: "Today's Venue Utilization",
                subtitle: `${occupancyRate}% rate — ${todayOccupiedVenues.size} of ${availableVenues.length} halls occupied today (${todayBookings.length} event${todayBookings.length === 1 ? '' : 's'})`,
                bookings: todayBookings,
                mode: 'bookings',
                manageBookingsQuery: buildManageQuery('all'),
              })}
              className="text-right group cursor-pointer rounded-2xl px-3 py-2 -mr-3 hover:bg-white/10 transition-colors"
            >
              <p className="text-3xl font-black text-emerald-400 group-hover:text-emerald-300 transition-colors">{occupancyRate}%</p>
              <p className="text-[9px] font-black text-slate-400 group-hover:text-white uppercase tracking-widest inline-flex items-center gap-1">
                <span>Today's Rate</span>
                <ArrowUpRight size={10} />
              </p>
            </button>
          </div>

          <div className="space-y-4 relative z-10">
            {venues.filter(v => v.status !== 'out_of_order').slice(0, 5).map(venue => {
              const venueTodayBookings = todayBookings.filter(b => String(b.venueId) === String(venue.id));
              const venueBookingCount = venueTodayBookings.length;
              const isOccupied = venueBookingCount > 0;
              return (
                <button
                  key={venue.id}
                  type="button"
                  onClick={() => {
                    const fallbackAllVenue = bookings.filter(b => String(b.venueId) === String(venue.id) && !['cancelled', 'rejected'].includes((b.status || '').toLowerCase()));
                    openDrillDown({
                      title: isOccupied ? `Today at ${venue.name}` : `Schedule History: ${venue.name}`,
                      subtitle: isOccupied
                        ? `${venueBookingCount} active event${venueBookingCount === 1 ? '' : 's'} occupying ${venue.name} today`
                        : `Currently available today — showing ${fallbackAllVenue.length} booking${fallbackAllVenue.length === 1 ? '' : 's'} in current filter`,
                      bookings: isOccupied ? venueTodayBookings : fallbackAllVenue,
                      mode: 'bookings',
                      manageBookingsQuery: buildManageQuery('all', String(venue.id)),
                    });
                  }}
                  className="w-full text-left group cursor-pointer rounded-xl p-1.5 -mx-1.5 hover:bg-white/5 transition-colors"
                >
                  <div className="flex justify-between text-[10px] font-black uppercase mb-1.5">
                    <span className="text-slate-400 group-hover:text-white transition-colors truncate mr-4">{venue.name}</span>
                    <span className={`${isOccupied ? 'text-amber-400' : 'text-emerald-400'} inline-flex items-center gap-1 shrink-0`}>
                      <span>{isOccupied ? `${venueBookingCount} Event${venueBookingCount > 1 ? 's' : ''}` : 'Available'}</span>
                      <ArrowUpRight size={10} className="opacity-60 group-hover:opacity-100" />
                    </span>
                  </div>
                  <div className="h-1.5 bg-white/5 rounded-full overflow-hidden">
                    <div
                      className={`h-full rounded-full transition-all duration-1000 ${isOccupied ? 'bg-amber-500' : 'bg-emerald-500/30'}`}
                      style={{ width: isOccupied ? '100%' : '10%' }}
                    ></div>
                  </div>
                </button>
              );
            })}
          </div>

          {/* Today's Revenue Summary */}
          <div className="mt-8 pt-6 border-t border-white/5 relative z-10 grid grid-cols-2 gap-4">
            <button
              type="button"
              onClick={() => openDrillDown({
                title: 'Confirmed Revenue Breakdown',
                subtitle: `${formatMoney(confirmedRevenue)} across ${confirmedRevenueBookings.length} approved/paid bookings`,
                bookings: confirmedRevenueBookings,
                mode: 'revenue',
                manageBookingsQuery: buildManageQuery('confirmed'),
              })}
              className="bg-white/5 hover:bg-white/10 rounded-2xl p-4 text-center border border-white/5 hover:border-emerald-400/40 transition-all cursor-pointer group"
            >
              <p className="text-xl font-black text-white group-hover:text-emerald-300 transition-colors mb-0.5">{formatMoney(confirmedRevenue)}</p>
              <p className="text-[9px] font-black text-slate-400 group-hover:text-white uppercase tracking-widest inline-flex items-center justify-center gap-1">
                <span>Confirmed Revenue</span>
                <ArrowUpRight size={10} />
              </p>
            </button>
            <button
              type="button"
              onClick={() => openDrillDown({
                title: 'Pending Revenue Breakdown',
                subtitle: `${formatMoney(pendingRevenue)} across ${pendingRevenueBookings.length} pending / advance-paid bookings`,
                bookings: pendingRevenueBookings,
                mode: 'revenue',
                manageBookingsQuery: buildManageQuery('action'),
              })}
              className="bg-white/5 hover:bg-white/10 rounded-2xl p-4 text-center border border-white/5 hover:border-amber-400/40 transition-all cursor-pointer group"
            >
              <p className="text-xl font-black text-amber-400 group-hover:text-amber-300 transition-colors mb-0.5">{formatMoney(pendingRevenue)}</p>
              <p className="text-[9px] font-black text-slate-400 group-hover:text-white uppercase tracking-widest inline-flex items-center justify-center gap-1">
                <span>Pending Revenue</span>
                <ArrowUpRight size={10} />
              </p>
            </button>
          </div>
        </div>
      </div>

      {/* Popup for Daily Events */}
      {selectedDayBookings && (
        <div className="fixed inset-0 z-[110] flex items-center justify-center p-4 bg-slate-900/60 backdrop-blur-sm animate-in fade-in duration-300" onClick={() => setSelectedDayBookings(null)}>
          <div className="bg-white w-full max-w-2xl rounded-3xl shadow-2xl overflow-hidden flex flex-col max-h-[80vh] border border-slate-200" onClick={e => e.stopPropagation()}>
            <div className="p-6 border-b border-slate-100 flex items-center justify-between bg-slate-50">
              <div>
                <h3 className="text-xl font-serif font-bold text-slate-900">Events on {format(parseISO(selectedDayBookings.fullDate), 'MMMM d, yyyy')}</h3>
                <p className="text-sm font-medium text-slate-500">{selectedDayBookings.bookings.length} events scheduled for {selectedDayBookings.name}</p>
              </div>
              <button onClick={() => setSelectedDayBookings(null)} className="w-10 h-10 rounded-full bg-white border border-slate-200 text-slate-500 flex items-center justify-center hover:bg-slate-100 transition-all shadow-sm">
                <CloseIcon size={20} />
              </button>
            </div>
            <div className="p-6 overflow-y-auto space-y-4 custom-scrollbar bg-white">
              {selectedDayBookings.bookings.length === 0 ? (
                <div className="py-20 text-center">
                  <Calendar className="w-12 h-12 text-slate-200 mx-auto mb-4" />
                  <p className="text-slate-400 font-medium italic">No events scheduled for this day.</p>
                </div>
              ) : (
                selectedDayBookings.bookings.map(b => {
                  const bDept = (b.organizerOrganization || (b as any).organization || (b as any).organizer_organization || '').trim();
                  return (
                    <div
                      key={b.id}
                      onClick={() => setActiveBooking(b)}
                      className="p-5 rounded-2xl border border-slate-100 bg-white hover:border-emerald-300 hover:shadow-md transition-all flex flex-col sm:flex-row sm:items-center justify-between gap-4 group cursor-pointer"
                    >
                      <div className="flex items-center gap-4">
                        <div className="w-10 h-10 rounded-xl bg-emerald-50 text-[#268053] flex items-center justify-center border border-emerald-100 group-hover:scale-110 transition-transform">
                          <Building2 size={20} />
                        </div>
                        <div>
                          <p className="font-bold text-slate-900 group-hover:text-[#268053] transition-colors leading-tight">{b.eventTitle}</p>
                          {bDept && bDept !== 'Protected' && (
                            <p className="text-xs font-bold text-[#1b5e3a] flex items-start gap-1 mt-0.5">
                              <Building2 size={12} className="text-[#268053] shrink-0 mt-0.5" />
                              <span className="break-words leading-tight">{bDept}</span>
                            </p>
                          )}
                          <div className="flex items-center gap-3 mt-1">
                            <span className="text-[10px] font-bold text-slate-400 flex items-center gap-1"><Clock size={10} /> {toEthTime(b.startTime)} - {toEthTime(b.endTime)}</span>
                            <span className="text-[10px] font-bold text-slate-400 flex items-center gap-1"><Building size={10} /> {venues.find(v => String(v.id) === String(b.venueId))?.name || b.venueName}</span>
                          </div>
                        </div>
                      </div>
                      <StatusBadge status={b.status as any} />
                    </div>
                  );
                })
              )}
            </div>
            <div className="p-4 bg-slate-50 border-t border-slate-100 flex justify-end">
              <button onClick={() => setSelectedDayBookings(null)} className="px-6 py-2.5 bg-white border border-slate-200 rounded-xl text-xs font-black text-slate-700 hover:bg-slate-100 transition-all">Close</button>
            </div>
          </div>
        </div>
      )}

      {/* Drill-Down Record Set Modal */}
      {drillDown && (() => {
        const baseList = drillDown.mode === 'approval'
          ? (approvalSubFilter === 'approved'
            ? approvedBookingsList
            : approvalSubFilter === 'rejected'
              ? rejectedBookingsList
              : approvalSubFilter === 'pending'
                ? pendingBookingsList
                : [...approvedBookingsList, ...rejectedBookingsList])
          : drillDown.bookings;

        const q = drillSearch.trim().toLowerCase();
        const visibleRecords = q
          ? baseList.filter(b => {
              const vName = venues.find(v => String(v.id) === String(b.venueId))?.name || b.venueName || '';
              const dept = (b.organizerOrganization || (b as any).organization || (b as any).organizer_organization || '');
              return `${b.id} moa-bkg-${b.id} ${b.eventTitle} ${b.organizerName} ${dept} ${vName}`.toLowerCase().includes(q);
            })
          : baseList;

        const visibleParticipants = visibleRecords.reduce((sum, b) => sum + (b.participantCount || 0), 0);
        const visibleRevenue = visibleRecords.reduce((sum, b) => sum + calculateAdjustedPrice(b), 0);

        return (
          <div className="fixed inset-0 z-[110] flex items-center justify-center p-4 bg-slate-900/60 backdrop-blur-sm animate-in fade-in duration-300" onClick={() => setDrillDown(null)}>
            <div className="bg-white w-full max-w-4xl rounded-3xl shadow-2xl overflow-hidden flex flex-col max-h-[88vh] border border-slate-200" onClick={e => e.stopPropagation()}>
              {/* Modal Header */}
              <div className="p-6 border-b border-slate-100 flex flex-col sm:flex-row sm:items-center justify-between gap-4 bg-slate-50">
                <div>
                  <div className="flex items-center gap-2.5 flex-wrap">
                    <h3 className="text-xl font-serif font-bold text-slate-900">{drillDown.title}</h3>
                    <span className="px-2.5 py-0.5 rounded-full text-[10px] font-black uppercase tracking-wider bg-emerald-100 text-[#1b5e3a]">
                      {visibleRecords.length} {visibleRecords.length === 1 ? 'Record' : 'Records'}
                    </span>
                  </div>
                  <p className="text-xs sm:text-sm font-medium text-slate-500 mt-1">{drillDown.subtitle}</p>
                </div>
                <div className="flex items-center gap-2 self-end sm:self-center">
                  {canOpenManageBookings && drillDown.manageBookingsQuery && (
                    <button
                      type="button"
                      onClick={() => {
                        const target = `#/manage-bookings?${drillDown.manageBookingsQuery}`;
                        setDrillDown(null);
                        window.location.hash = target;
                      }}
                      className="px-4 py-2 rounded-xl bg-[#268053] hover:bg-[#1b5e3a] text-white text-xs font-black flex items-center gap-1.5 shadow-sm transition-all"
                    >
                      <span>Open in Manage Bookings</span>
                      <ArrowUpRight size={14} />
                    </button>
                  )}
                  <button onClick={() => setDrillDown(null)} className="w-10 h-10 rounded-full bg-white border border-slate-200 text-slate-500 flex items-center justify-center hover:bg-slate-100 transition-all shadow-sm">
                    <CloseIcon size={20} />
                  </button>
                </div>
              </div>

              {/* Sub-filters, Search & Calculated Summary Strip */}
              <div className="px-6 py-4 bg-white border-b border-slate-100 space-y-3">
                {drillDown.mode === 'approval' && (
                  <div className="flex flex-wrap gap-2">
                    {[
                      { id: 'decided', label: `All Decided (${totalDecided})` },
                      { id: 'approved', label: `Approved (${approvedCount})` },
                      { id: 'rejected', label: `Rejected / Cancelled (${rejectedCount})` },
                      { id: 'pending', label: `Pending (${pendingCount})` },
                    ].map(tab => (
                      <button
                        key={tab.id}
                        type="button"
                        onClick={() => setApprovalSubFilter(tab.id as any)}
                        className={`px-3 py-1.5 rounded-xl text-xs font-black transition-all ${
                          approvalSubFilter === tab.id
                            ? 'bg-[#268053] text-white shadow-sm'
                            : 'bg-slate-100 text-slate-600 hover:bg-slate-200'
                        }`}
                      >
                        {tab.label}
                      </button>
                    ))}
                  </div>
                )}

                <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-3">
                  <div className="relative flex-1">
                    <Search size={15} className="absolute left-3.5 top-1/2 -translate-y-1/2 text-slate-400" />
                    <input
                      type="text"
                      value={drillSearch}
                      onChange={e => setDrillSearch(e.target.value)}
                      placeholder="Filter records by title, Ref (MOA-BKG-), department, organizer, or venue..."
                      className="w-full bg-slate-50 border border-slate-200 rounded-xl pl-9 pr-8 py-2 text-xs font-bold text-slate-800 placeholder-slate-400 focus:outline-none focus:ring-2 focus:ring-[#268053]/20 focus:border-[#268053]"
                    />
                    {drillSearch && (
                      <button type="button" onClick={() => setDrillSearch('')} className="absolute right-2.5 top-1/2 -translate-y-1/2 text-slate-400 hover:text-slate-600">
                        <CloseIcon size={14} />
                      </button>
                    )}
                  </div>

                  <div className="flex items-center gap-3 text-[11px] font-black text-slate-600 shrink-0">
                    <span className="px-3 py-1.5 rounded-xl bg-blue-50 text-blue-700 border border-blue-100 inline-flex items-center gap-1.5">
                      <Users size={13} />
                      {visibleParticipants.toLocaleString()} Participants
                    </span>
                    {isAdmin && (
                      <span className="px-3 py-1.5 rounded-xl bg-emerald-50 text-[#1b5e3a] border border-emerald-100 inline-flex items-center gap-1.5">
                        <Banknote size={13} />
                        {formatMoney(visibleRevenue)}
                      </span>
                    )}
                  </div>
                </div>
              </div>

              {/* Records List */}
              <div className="p-6 overflow-y-auto space-y-3 custom-scrollbar bg-slate-50/40 flex-1">
                {visibleRecords.length === 0 ? (
                  <div className="py-16 text-center bg-white rounded-2xl border border-dashed border-slate-200">
                    <Calendar className="w-12 h-12 text-slate-200 mx-auto mb-3" />
                    <p className="text-slate-500 font-bold text-sm">No matching bookings in this subset.</p>
                    <p className="text-slate-400 text-xs mt-1">Try clearing the search query or adjusting dashboard filters.</p>
                  </div>
                ) : (
                  visibleRecords.map(b => {
                    const venueName = venues.find(v => String(v.id) === String(b.venueId))?.name || b.venueName || 'Unknown Venue';
                    const dept = (b.organizerOrganization || (b as any).organization || (b as any).organizer_organization || '').trim();
                    const adjustedPrice = calculateAdjustedPrice(b);
                    const hasDeduction = adjustedPrice < Number(b.totalPrice || 0);

                    return (
                      <div
                        key={b.id}
                        onClick={() => setActiveBooking(b)}
                        className="p-4 sm:p-5 rounded-2xl border border-slate-200/80 bg-white hover:border-[#268053]/50 hover:shadow-md transition-all flex flex-col md:flex-row md:items-center justify-between gap-4 group cursor-pointer"
                      >
                        <div className="flex items-start gap-3.5 min-w-0">
                          <div className="w-10 h-10 rounded-xl bg-emerald-50 text-[#268053] flex items-center justify-center border border-emerald-100 shrink-0 mt-0.5 group-hover:scale-105 transition-transform">
                            <Building2 size={18} />
                          </div>
                          <div className="min-w-0 space-y-1">
                            <div className="flex items-center gap-2 flex-wrap">
                              <span className="font-mono text-[10px] font-bold bg-slate-100 text-slate-600 px-2 py-0.5 rounded">
                                MOA-BKG-{b.id}
                              </span>
                              <p className="font-bold text-sm text-slate-900 group-hover:text-[#268053] transition-colors leading-snug break-words">
                                {b.eventTitle}
                              </p>
                            </div>
                            {dept && dept !== 'Protected' && (
                              <p className="text-xs font-bold text-[#1b5e3a] flex items-center gap-1.5">
                                <Building2 size={12} className="text-[#268053] shrink-0" />
                                <span className="break-words">{dept}</span>
                              </p>
                            )}
                            <div className="flex items-center gap-3 flex-wrap text-[11px] font-semibold text-slate-500">
                              <span className="flex items-center gap-1">
                                <Calendar size={11} className="text-slate-400" />
                                {b.startDate === b.endDate ? getGregDateString(b.startDate) : `${getGregDateString(b.startDate)} - ${getGregDateString(b.endDate)}`}
                              </span>
                              <span className="flex items-center gap-1">
                                <Clock size={11} className="text-slate-400" />
                                {toEthTime(b.startTime)} - {toEthTime(b.endTime)}
                              </span>
                              <span className="flex items-center gap-1">
                                <Building size={11} className="text-slate-400" />
                                {venueName}
                              </span>
                              {b.organizerName && b.organizerName !== 'Private Booking' && (
                                <span className="flex items-center gap-1">
                                  <User size={11} className="text-slate-400" />
                                  {b.organizerName}
                                </span>
                              )}
                            </div>
                          </div>
                        </div>

                        <div className="flex items-center justify-between md:justify-end gap-3 shrink-0 pt-2 md:pt-0 border-t md:border-t-0 border-slate-100">
                          <div className="text-left md:text-right">
                            <div className="text-xs font-black text-slate-700">
                              {(b.participantCount || 0).toLocaleString()} Guests
                            </div>
                            {isAdmin && (
                              <div className="text-xs font-black text-[#268053]">
                                {formatMoney(adjustedPrice)}
                                {hasDeduction && (
                                  <span className="ml-1 text-[9px] font-bold text-amber-600 uppercase">(Adjusted)</span>
                                )}
                              </div>
                            )}
                          </div>
                          <StatusBadge status={b.status as any} />
                        </div>
                      </div>
                    );
                  })
                )}
              </div>

              <div className="p-4 bg-slate-50 border-t border-slate-100 flex items-center justify-between">
                <span className="text-[11px] font-medium text-slate-400">
                  Click any booking row to open full reservation details
                </span>
                <button onClick={() => setDrillDown(null)} className="px-6 py-2 bg-white border border-slate-200 rounded-xl text-xs font-black text-slate-700 hover:bg-slate-100 transition-all">
                  Close
                </button>
              </div>
            </div>
          </div>
        );
      })()}

    </div>
  );
}
