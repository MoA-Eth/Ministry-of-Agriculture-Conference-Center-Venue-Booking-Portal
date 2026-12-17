import { useState, useEffect, useMemo } from 'react';
import { useApp } from '@/lib/app-context';
import { format, startOfWeek, endOfWeek, addDays, subDays, addWeeks, subWeeks } from 'date-fns';
import { Booking } from '@/lib/types';
import { Calendar as CalendarIcon, CalendarDays, CalendarRange, ChevronLeft, ChevronRight, MapPin, User, CheckCircle2, Clock, Star, X as CloseIcon, Building, Building2, Mail, Phone, Clock3, AlertCircle, XCircle, FileText, Users, RefreshCw, Ban, CalendarPlus, ShieldAlert } from 'lucide-react';
import ExtendReservationModal from './ExtendReservationModal';

const GREG_MONTHS = ['January', 'February', 'March', 'April', 'May', 'June', 'July', 'August', 'September', 'October', 'November', 'December'];
const GREG_DAYS = ["Sun", "Mon", "Tue", "Wed", "Thu", "Fri", "Sat"];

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

// --- Status Logic ---

const adminStatusConfig = {
  pending: { label: 'Pending Action', color: 'text-amber-700', bg: 'bg-amber-50', border: 'border-amber-200', borderLeft: 'border-l-amber-500', icon: <Clock3 size={12} className="shrink-0 text-amber-600" /> },
  management_approved: { label: 'MoA Approved', color: 'text-[#1b5e3a]', bg: 'bg-emerald-50/60', border: 'border-emerald-200', borderLeft: 'border-l-[#1b5e3a]', icon: <CheckCircle2 size={12} className="shrink-0 text-[#1b5e3a]" /> },
  partial_paid: { label: 'Advance Paid', color: 'text-blue-700', bg: 'bg-blue-50', border: 'border-blue-200', borderLeft: 'border-l-blue-500', icon: <Clock size={12} className="shrink-0 text-blue-600" /> },
  paid: { label: 'Paid', color: 'text-emerald-700', bg: 'bg-emerald-50', border: 'border-emerald-200', borderLeft: 'border-l-[#268053]', icon: <CheckCircle2 size={12} className="shrink-0 text-emerald-600" /> },
  confirmed: { label: 'Confirmed', color: 'text-emerald-700', bg: 'bg-emerald-50', border: 'border-emerald-200', borderLeft: 'border-l-[#268053]', icon: <CheckCircle2 size={12} className="shrink-0 text-emerald-600" /> },
  approved: { label: 'VIP Override', color: 'text-purple-700', bg: 'bg-purple-50', border: 'border-purple-200', borderLeft: 'border-l-purple-500', icon: <Star size={12} className="shrink-0 text-purple-600" /> },
  completed: { label: 'Completed', color: 'text-slate-800', bg: 'bg-slate-200', border: 'border-slate-400', borderLeft: 'border-l-slate-600', icon: <CheckCircle2 size={12} className="shrink-0 text-slate-600" /> },
  rejected: { label: 'Rejected', color: 'text-red-700', bg: 'bg-red-50', border: 'border-red-200', borderLeft: 'border-l-red-500', icon: <XCircle size={12} className="shrink-0 text-red-600" /> },
  cancelled: { label: 'Cancelled', color: 'text-slate-500', bg: 'bg-slate-50', border: 'border-slate-200', borderLeft: 'border-l-slate-400', icon: <AlertCircle size={12} className="shrink-0 text-slate-500" /> }
};

const userStatusConfig = {
  tentative: { label: 'Tentative / Pending', color: 'text-amber-700', bg: 'bg-amber-50', border: 'border-amber-200', borderLeft: 'border-l-amber-500', icon: <Clock size={12} className="shrink-0 text-amber-600" /> },
  confirmed: { label: 'Confirmed', color: 'text-emerald-700', bg: 'bg-emerald-50', border: 'border-emerald-200', borderLeft: 'border-l-[#268053]', icon: <CheckCircle2 size={12} className="shrink-0 text-emerald-600" /> },
  cancelled: { label: 'Cancelled', color: 'text-slate-500', bg: 'bg-slate-50', border: 'border-slate-200', borderLeft: 'border-l-slate-400', icon: <AlertCircle size={12} className="shrink-0 text-slate-500" /> }
};

const getStatusProps = (status: string, isAdmin: boolean) => {
  const s = status?.toLowerCase() || '';
  if (isAdmin) {
    return adminStatusConfig[s as keyof typeof adminStatusConfig] || adminStatusConfig.pending;
  } else {
    if (['paid', 'approved', 'completed', 'confirmed'].includes(s)) return userStatusConfig.confirmed;
    if (['pending', 'management_approved', 'partial_paid'].includes(s)) return userStatusConfig.tentative;
    return userStatusConfig.cancelled;
  }
};

const StatusBadge = ({ status }: { status: string }) => {
  const cfg = getStatusProps(status, true);
  return (
    <span className={`inline-flex items-center gap-1.5 px-3 py-1 rounded-full text-xs font-black uppercase tracking-wider shadow-sm ${cfg.bg} ${cfg.color} ${cfg.border} border`}>
      {cfg.icon}
      {cfg.label}
    </span>
  );
};

// Helper to resolve per-day timeslot from a booking + a specific dateStr
function resolveTimeslot(b: Booking, dateStr: string) {
  let schedules: any[] = Array.isArray(b.dailySchedules) ? b.dailySchedules : [];
  if (typeof b.dailySchedules === 'string') {
    try { schedules = JSON.parse(b.dailySchedules as any); } catch { schedules = []; }
  }
  const ds = schedules.find((s: any) => (s?.date || '').startsWith(dateStr));
  const startTime = ds ? (ds.allDay ? '08:30' : (ds.startTime || b.startTime || '')) : (b.startTime || '');
  const endTime   = ds ? (ds.allDay ? '17:30' : (ds.endTime   || b.endTime   || '')) : (b.endTime   || '');
  const isAllDay  = Boolean(ds?.allDay);
  return { startTime, endTime, isAllDay };
}

// --- Modal Component ---

function EventDetailsModal({ booking, onClose, toEthTime }: { booking: Booking, onClose: () => void, toEthTime: (t: any) => string }) {
  const { venues, technicalServices, supportServices, user, role, token, cancelBooking, setBookingOverride } = useApp();
  const venue = venues.find(v => v.id?.toString() === booking.venueId?.toString());
  const isStaff = Boolean(token) && ['system_admin', 'event_management', 'admin_finance', 'leadership'].includes(role || '');
  const isEventMgmtOrAdmin = Boolean(token) && ['system_admin', 'event_management'].includes(role || '');
  const isEventManagementTeam = Boolean(token) && role === 'event_management';
  const isOverrideMarked = Boolean(booking.isOverride || booking.is_override);
  const isMyBooking = Boolean(token) && Boolean(user) && (
    booking.userId?.toString() === user?.id?.toString() ||
    booking.organizerEmail?.toLowerCase() === user?.email?.toLowerCase()
  );
  const canSeePrivateDetails = isStaff || isMyBooking;
  const dept = (booking.organizerOrganization || (booking as any).organization || (booking as any).organizer_organization || '').trim();
  const isBookingPast = Boolean(booking.endDate && booking.endDate < format(new Date(), 'yyyy-MM-dd'));

  const [isConfirmingCancel, setIsConfirmingCancel] = useState(false);
  const [cancelReason, setCancelReason] = useState('');
  const [isSubmittingCancel, setIsSubmittingCancel] = useState(false);
  const [isExtending, setIsExtending] = useState(false);
  const [isEditingOverride, setIsEditingOverride] = useState(false);
  const [overrideNoteInput, setOverrideNoteInput] = useState(booking.overrideNote || booking.override_note || '');
  const [isSubmittingOverride, setIsSubmittingOverride] = useState(false);

  const handleSaveOverride = async (targetOverride: boolean) => {
    setIsSubmittingOverride(true);
    try {
      await setBookingOverride(booking.id, targetOverride, overrideNoteInput.trim());
      setIsEditingOverride(false);
      onClose();
    } catch {
      // Toast handled in context
    } finally {
      setIsSubmittingOverride(false);
    }
  };

  const canCancel = isEventMgmtOrAdmin || (role === 'organizer' && isMyBooking && ['pending', 'reserved'].includes((booking.status || '').toLowerCase()));

  const handleExecuteCancel = async () => {
    setIsSubmittingCancel(true);
    try {
      await cancelBooking(booking.id, cancelReason.trim());
      setIsConfirmingCancel(false);
      onClose();
    } catch (err) {
      // Toast already shown
    } finally {
      setIsSubmittingCancel(false);
    }
  };

  return (
    <div className="fixed inset-0 z-50 bg-black/60 backdrop-blur-sm flex items-center justify-center p-4 sm:p-6 animate-in fade-in duration-200" onClick={onClose}>
      <div className="bg-white rounded-2xl sm:rounded-3xl max-w-4xl w-full max-h-[90vh] flex flex-col shadow-2xl overflow-hidden border border-slate-100" onClick={e => e.stopPropagation()}>

        {/* Banner Header */}
        <div className="bg-gradient-to-r from-[#111827] via-[#1b5e3a] to-[#268053] p-6 sm:p-8 text-white relative shrink-0">
          <div className="absolute inset-0 opacity-10" style={{ backgroundImage: `radial-gradient(circle at 1px 1px, white 1px, transparent 0)`, backgroundSize: '24px 24px' }} />
          <button onClick={onClose} className="absolute top-4 right-4 sm:top-6 sm:right-6 w-8 h-8 sm:w-10 sm:h-10 rounded-full bg-black/20 hover:bg-black/40 text-white backdrop-blur-md flex items-center justify-center transition-all z-20">
            <CloseIcon size={20} />
          </button>
          <div className="relative z-10 pr-12 pt-2 sm:pt-4">
            <div className="flex items-center gap-2 flex-wrap">
              <StatusBadge status={booking.status} />
              {isOverrideMarked && (
                <span className="inline-flex items-center gap-1.5 px-3 py-1 rounded-full text-xs font-black uppercase tracking-wider bg-orange-100 text-orange-800 border border-orange-300 shadow-sm">
                  <ShieldAlert size={13} className="text-orange-600" />
                  Override Booking
                </span>
              )}
              <span className="inline-flex items-center px-2.5 py-1 rounded-full text-xs font-mono font-bold bg-white/20 text-white border border-white/25 shadow-sm">
                Ref: MOA-BKG-{booking.id}
              </span>
              {isBookingPast && (
                <span className="inline-flex items-center px-2.5 py-1 rounded-full text-xs font-bold uppercase tracking-wider bg-black/25 text-emerald-200 border border-white/20 shadow-sm">
                  Historical Record
                </span>
              )}
            </div>
            <div className="mt-3 sm:mt-4">
              <h2 className="text-lg sm:text-2xl md:text-3xl font-serif font-black text-white tracking-tight drop-shadow-sm uppercase leading-snug break-words px-4 py-2.5 bg-white/10 backdrop-blur-md rounded-2xl border border-white/15 inline-block max-w-full">
                {booking.eventTitle}
              </h2>
            </div>
          </div>
        </div>

        {/* Override Booking Indicator Editor (Strictly Event Management Team) */}
        {isEditingOverride && isEventManagementTeam && (
          <div className="p-4 sm:p-6 bg-orange-50/90 border-b border-orange-200 animate-in fade-in duration-200">
            <div className="flex items-start gap-3 mb-3">
              <div className="w-9 h-9 rounded-xl bg-orange-100 text-orange-700 flex items-center justify-center shrink-0 mt-0.5">
                <ShieldAlert size={18} />
              </div>
              <div className="flex-1">
                <h3 className="text-sm sm:text-base font-black text-orange-950">
                  {isOverrideMarked ? 'Update or Remove Override Booking Indicator' : 'Assign Override Booking Indicator'}
                </h3>
                <p className="text-xs text-orange-800 font-medium mt-0.5">
                  Flag bookings (including non-VIP bookings approved through the Minister&apos;s Office) that took precedence over previously confirmed reservations.
                </p>
              </div>
            </div>
            <div className="mb-3">
              <label className="text-[10px] font-black text-orange-900 uppercase tracking-widest block mb-1">
                Override Note <span className="font-normal text-orange-600">(Optional)</span>
              </label>
              <textarea
                rows={2}
                value={overrideNoteInput}
                onChange={e => setOverrideNoteInput(e.target.value)}
                placeholder="e.g. Approved through Minister's Office; displaced existing booking to Hall B..."
                className="w-full text-xs sm:text-sm bg-white border border-orange-200 rounded-xl p-3 focus:outline-none focus:ring-2 focus:ring-orange-500/20 focus:border-orange-500 resize-none shadow-inner"
              />
            </div>
            <div className="flex flex-wrap items-center justify-between gap-2">
              {isOverrideMarked ? (
                <button
                  type="button"
                  disabled={isSubmittingOverride}
                  onClick={() => handleSaveOverride(false)}
                  className="px-4 py-2 rounded-xl text-xs font-bold text-rose-700 bg-white border border-rose-200 hover:bg-rose-50 transition-all shadow-sm"
                >
                  Remove Override Indicator
                </button>
              ) : <div />}
              <div className="flex items-center gap-2 ml-auto">
                <button
                  type="button"
                  disabled={isSubmittingOverride}
                  onClick={() => setIsEditingOverride(false)}
                  className="px-4 py-2 rounded-xl text-xs font-bold text-slate-700 bg-white border border-slate-200 hover:bg-slate-100 transition-all shadow-sm"
                >
                  Cancel
                </button>
                <button
                  type="button"
                  disabled={isSubmittingOverride}
                  onClick={() => handleSaveOverride(true)}
                  className="px-5 py-2 rounded-xl text-xs font-black text-white bg-orange-600 hover:bg-orange-700 transition-all shadow-md"
                >
                  {isSubmittingOverride ? 'Saving...' : (isOverrideMarked ? 'Update Override Note' : 'Mark as Override Booking')}
                </button>
              </div>
            </div>
          </div>
        )}

        {/* Cancellation Confirmation Bar */}
        {isConfirmingCancel && (
          <div className="p-4 sm:p-6 bg-rose-50/90 border-b border-rose-200 animate-in fade-in duration-200">
            <div className="flex items-start gap-3 mb-3">
              <div className="w-9 h-9 rounded-xl bg-rose-100 text-rose-700 flex items-center justify-center shrink-0 mt-0.5">
                <Ban size={18} />
              </div>
              <div className="flex-1">
                <h3 className="text-sm sm:text-base font-black text-rose-950">Cancel Booking Reservation</h3>
                <p className="text-xs text-rose-800 font-medium mt-0.5">
                  This will release the venue time slot for this booking. The reservation record will be safely retained in the database for audit tracking and history.
                </p>
              </div>
            </div>
            <div className="mb-3">
              <label className="text-[10px] font-black text-rose-900 uppercase tracking-widest block mb-1">
                Cancellation Reason <span className="font-normal text-rose-600">(Optional)</span>
              </label>
              <textarea
                rows={2}
                value={cancelReason}
                onChange={e => setCancelReason(e.target.value)}
                placeholder="Specify cancellation reason (e.g. Organizer requested cancellation, conference postponed, room conflict)..."
                className="w-full text-xs sm:text-sm bg-white border border-rose-200 rounded-xl p-3 focus:outline-none focus:ring-2 focus:ring-rose-500/20 focus:border-rose-500 resize-none shadow-inner"
              />
            </div>
            <div className="flex items-center justify-end gap-2.5">
              <button
                type="button"
                disabled={isSubmittingCancel}
                onClick={() => setIsConfirmingCancel(false)}
                className="px-4 py-2 rounded-xl text-xs font-bold text-slate-700 bg-white border border-slate-200 hover:bg-slate-100 transition-all shadow-sm"
              >
                Nevermind
              </button>
              <button
                type="button"
                disabled={isSubmittingCancel}
                onClick={handleExecuteCancel}
                className="px-5 py-2 rounded-xl text-xs font-black text-white bg-rose-600 hover:bg-rose-700 transition-all shadow-md flex items-center gap-1.5"
              >
                {isSubmittingCancel ? (
                  <>
                    <div className="w-3.5 h-3.5 border-2 border-white/30 border-t-white rounded-full animate-spin" />
                    <span>Cancelling...</span>
                  </>
                ) : (
                  <>
                    <Ban size={14} />
                    <span>Confirm Cancellation</span>
                  </>
                )}
              </button>
            </div>
          </div>
        )}

        {/* Modal Content */}
        <div className="flex-1 overflow-y-auto p-4 sm:p-8 font-sans custom-scrollbar">
          <div className="grid grid-cols-1 md:grid-cols-2 lg:grid-cols-3 gap-6 sm:gap-8">

            {/* Column 1: Date, Time & Venue */}
            <div className="space-y-6">
              <div>
                <label className="text-[10px] font-black text-slate-400 uppercase tracking-widest block mb-3">Event Date & Time</label>
                <div className="space-y-3">
                  <div className="flex items-center gap-3 sm:gap-4 bg-slate-50 p-3 sm:p-4 rounded-xl border border-slate-100">
                    <div className="w-8 h-8 sm:w-10 sm:h-10 rounded-lg bg-white shadow-sm flex items-center justify-center text-[#268053] shrink-0"><CalendarIcon size={18} /></div>
                    <div className="min-w-0">
                      <p className="text-xs sm:text-sm font-black text-slate-900 leading-none mb-1 truncate">
                        {booking.startDate === booking.endDate
                          ? getGregDateString(booking.startDate)
                          : `${getGregDateString(booking.startDate).split(',')[0]} — ${getGregDateString(booking.endDate)}`}
                      </p>
                      <p className="text-[9px] sm:text-[10px] font-bold text-slate-400 uppercase tracking-tight">Booking Duration</p>
                    </div>
                  </div>
                  <div className="flex items-start gap-3 sm:gap-4 bg-slate-50 p-3 sm:p-4 rounded-xl border border-slate-100">
                    <div className="w-8 h-8 sm:w-10 sm:h-10 rounded-lg bg-white shadow-sm flex items-center justify-center text-[#268053] shrink-0 mt-0.5"><Clock size={18} /></div>
                    <div className="min-w-0 flex-1">
                      <p className="text-xs sm:text-sm font-black text-emerald-800 leading-none mb-1">
                        {toEthTime(booking.startTime)} - {toEthTime(booking.endTime)}
                      </p>
                      <p className="text-[9px] sm:text-[10px] font-bold text-slate-400 uppercase tracking-tight">Access Schedule Timeslot</p>
                      {booking.dailySchedules && booking.dailySchedules.length > 1 && (
                        <div className="mt-2.5 pt-2 border-t border-slate-200/60 space-y-1">
                          {booking.dailySchedules.map((ds: any, idx: number) => (
                            <div key={idx} className="flex items-center justify-between text-[10px] text-slate-600 font-medium">
                              <span>{getGregDateString(ds.date)}:</span>
                              <span className="font-bold text-[#1b5e3a]">
                                {ds.allDay ? 'All Day (08:30 AM – 05:30 PM)' : `${toEthTime(ds.startTime || booking.startTime)} - ${toEthTime(ds.endTime || booking.endTime)}`}
                              </span>
                            </div>
                          ))}
                        </div>
                      )}
                    </div>
                  </div>
                </div>
              </div>

              <div>
                <label className="text-[10px] font-black text-slate-400 uppercase tracking-widest block mb-3">Venue & Capacity</label>
                <div className="flex items-start gap-3 sm:gap-4">
                  <div className="w-8 h-8 sm:w-10 sm:h-10 rounded-lg bg-emerald-50 flex items-center justify-center text-emerald-600 shrink-0"><Building size={18} /></div>
                  <div className="min-w-0">
                    <p className="text-sm sm:text-base font-black text-slate-900 leading-tight mb-1 sm:mb-2 uppercase tracking-tight truncate">{venue?.name || 'Unknown Venue'}</p>
                    <div className="flex items-center gap-1.5 sm:gap-2 text-slate-500 font-bold text-[10px] sm:text-xs">
                      <Users size={14} className="text-[#268053]" />
                      <span className="truncate">{venue?.capacity ? `${venue.capacity} Venue Capacity` : `${booking.participantCount} Expected Guests`}</span>
                    </div>
                  </div>
                </div>
              </div>

              {canSeePrivateDetails && (
                <div>
                  <label className="text-[10px] font-black text-slate-400 uppercase tracking-widest block mb-3">Audit & Tracking</label>
                  <div className="bg-slate-50 p-3 sm:p-4 rounded-xl border border-slate-100 text-[11px] text-slate-600 space-y-2">
                    <div className="flex justify-between items-center pb-1.5 border-b border-slate-200/60">
                      <span className="text-slate-400 font-bold uppercase text-[9px] tracking-wider">Reference ID</span>
                      <span className="font-mono font-bold text-slate-900">MOA-BKG-{booking.id}</span>
                    </div>
                    {booking.createdAt && (
                      <div className="flex justify-between items-center">
                        <span className="text-slate-400 font-bold uppercase text-[9px] tracking-wider">Submission Date</span>
                        <span className="font-medium text-slate-700">{getGregDateString(booking.createdAt.split('T')[0])}</span>
                      </div>
                    )}
                    {booking.managementApprovedBy && (
                      <div className="flex justify-between items-center">
                        <span className="text-slate-400 font-bold uppercase text-[9px] tracking-wider">Management Approval</span>
                        <span className="font-semibold text-[#1b5e3a]">{booking.managementApprovedBy}</span>
                      </div>
                    )}
                    {booking.totalPrice !== undefined && Number(booking.totalPrice) > 0 && (
                      <div className="flex justify-between items-center pt-1.5 border-t border-slate-200/60">
                        <span className="text-slate-400 font-bold uppercase text-[9px] tracking-wider">Total Amount</span>
                        <span className="font-bold text-emerald-700">{Number(booking.totalPrice).toLocaleString()} ETB</span>
                      </div>
                    )}
                  </div>
                </div>
              )}
            </div>

            {/* Column 2: Organizer / Reservation Briefing + Description */}
            <div className="space-y-6">
              {canSeePrivateDetails ? (
                <div>
                  <label className="text-[10px] font-black text-slate-400 uppercase tracking-widest block mb-3">Booking Department & Contact</label>
                  <div className="space-y-3 bg-slate-50 p-4 sm:p-5 rounded-xl border border-slate-100">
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
                      <div className="w-6 h-6 rounded-full bg-white flex items-center justify-center text-slate-400 shrink-0"><User size={14} /></div>
                      <span className="text-xs sm:text-sm font-bold text-slate-700 truncate">{booking.organizerName}</span>
                    </div>
                    <div className="flex items-center gap-3">
                      <div className="w-6 h-6 rounded-full bg-white flex items-center justify-center text-slate-400 shrink-0"><Mail size={14} /></div>
                      <span className="text-[10px] sm:text-xs font-semibold text-slate-500 truncate">{booking.organizerEmail}</span>
                    </div>
                    {booking.organizerPhone && (
                      <div className="flex items-center gap-3">
                        <div className="w-6 h-6 rounded-full bg-white flex items-center justify-center text-slate-400 shrink-0"><Phone size={14} /></div>
                        <span className="text-[10px] sm:text-xs font-semibold text-slate-500 truncate">{booking.organizerPhone}</span>
                      </div>
                    )}
                  </div>
                </div>
              ) : (
                <div>
                  <label className="text-[10px] font-black text-slate-400 uppercase tracking-widest block mb-3">Reservation Briefing</label>
                  <div className="space-y-3 bg-slate-50 p-4 sm:p-5 rounded-xl border border-slate-100">
                    {dept && dept !== 'Protected' && (
                      <div className="flex items-start gap-3 pb-2.5 border-b border-slate-200/70">
                        <div className="w-7 h-7 rounded-lg bg-emerald-100 text-[#1b5e3a] flex items-center justify-center shrink-0 mt-0.5">
                          <Building2 size={15} />
                        </div>
                        <div className="min-w-0 flex-1">
                          <p className="text-xs font-black text-slate-800 break-words leading-snug">{dept}</p>
                          <p className="text-[9px] sm:text-[10px] text-emerald-700 font-bold uppercase tracking-tight">Booking Department</p>
                        </div>
                      </div>
                    )}
                    <div className="flex items-center gap-3">
                      <div className="w-7 h-7 rounded-lg bg-emerald-100 text-[#268053] flex items-center justify-center shrink-0"><Clock size={15} /></div>
                      <div className="min-w-0">
                        <p className="text-xs font-black text-slate-800">Reserved Timeslot</p>
                        <p className="text-[10px] font-bold text-emerald-700">{toEthTime(booking.startTime)} – {toEthTime(booking.endTime)}</p>
                      </div>
                    </div>
                    <div className="flex items-center gap-3">
                      <div className="w-7 h-7 rounded-lg bg-slate-200 text-slate-600 flex items-center justify-center shrink-0"><Building size={15} /></div>
                      <div className="min-w-0">
                        <p className="text-xs font-black text-slate-800">{venue?.name || 'Selected Venue'}</p>
                        <p className="text-[10px] text-slate-500 font-medium">Secured Facility Allocation</p>
                      </div>
                    </div>
                  </div>
                </div>
              )}

              <div>
                <label className="text-[10px] font-black text-slate-400 uppercase tracking-widest block mb-2">Event Overview</label>
                <div className="bg-[#f8fafc] p-3 sm:p-4 rounded-xl border border-slate-100 h-24 sm:h-28 overflow-y-auto custom-scrollbar">
                  <p className="text-xs sm:text-sm font-medium text-slate-600 leading-relaxed italic">
                    {booking.eventDescription ? `"${booking.eventDescription}"` : 'No description provided.'}
                  </p>
                </div>
              </div>
            </div>

            {/* Column 3: Services / Timeslot Status */}
            {canSeePrivateDetails ? (
              <div className="space-y-6">
                <div>
                  <label className="text-[10px] font-black text-slate-400 uppercase tracking-widest block mb-3">Requested Services</label>
                  <div className="bg-slate-50 p-4 rounded-xl border border-slate-100">
                    {(!booking.technicalServices?.length && !booking.supportServices?.length) ? (
                      <p className="text-slate-400 italic text-xs sm:text-sm">No extra services requested.</p>
                    ) : (
                      <div className="flex flex-wrap gap-1.5">
                        {booking.technicalServices.map(id => {
                          const s = technicalServices.find(x => x.id === id);
                          return s ? <span key={id} className="inline-flex px-2 py-1 rounded bg-white border border-slate-200 text-slate-700 text-[9px] sm:text-[10px] font-bold shadow-sm">{s.name}</span> : null;
                        })}
                        {booking.supportServices.map(id => {
                          const s = supportServices.find(x => x.id === id);
                          return s ? <span key={id} className="inline-flex px-2 py-1 rounded bg-white border border-slate-200 text-slate-700 text-[9px] sm:text-[10px] font-bold shadow-sm">{s.name}</span> : null;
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
                        <div className="w-8 h-8 rounded bg-emerald-100 flex items-center justify-center text-[#268053] shrink-0"><FileText size={16} /></div>
                        <div className="min-w-0">
                          <p className="font-bold text-[#268053] text-[10px] sm:text-xs truncate">Official Request Letter</p>
                          <p className="text-[9px] sm:text-[10px] text-emerald-600">View PDF</p>
                        </div>
                      </div>
                    </a>
                  </div>
                )}
              </div>
            ) : (
              <div className="space-y-6">
                <div>
                  <label className="text-[10px] font-black text-slate-400 uppercase tracking-widest block mb-3">Timeslot Status</label>
                  <div className="bg-emerald-50/50 p-4 sm:p-5 rounded-xl border border-emerald-100 space-y-2">
                    <p className="text-xs sm:text-sm font-bold text-emerald-900">
                      {isBookingPast ? 'Concluded Booking' : 'Scheduled Booking'}
                    </p>
                    <p className="text-[11px] sm:text-xs text-slate-600 leading-relaxed">
                      {isBookingPast
                        ? 'This event has concluded. Historical record is preserved on the calendar for reference, operational tracking, and auditing.'
                        : 'This venue is currently reserved for the indicated timeslot. To book this facility for an available time, please proceed to the booking portal.'}
                    </p>
                  </div>
                </div>
              </div>
            )}
          </div>
        </div>

        <div className="p-4 sm:p-6 bg-slate-50 border-t border-slate-100 shrink-0 flex flex-col sm:flex-row items-center justify-between gap-3">
          <div className="flex flex-wrap items-center gap-2.5 w-full sm:w-auto">
            {isEventManagementTeam && !isEditingOverride && (
              <button
                type="button"
                onClick={() => {
                  setOverrideNoteInput(booking.overrideNote || booking.override_note || '');
                  setIsEditingOverride(true);
                }}
                className="w-full sm:w-auto px-5 py-2.5 rounded-xl text-xs sm:text-sm font-bold text-orange-800 bg-orange-50 border border-orange-200 hover:bg-orange-100 transition-all flex items-center justify-center gap-2 shadow-sm"
              >
                <ShieldAlert size={15} className="text-orange-600" />
                {isOverrideMarked ? 'Manage Override' : 'Mark Override'}
              </button>
            )}

            {isEventMgmtOrAdmin && !['cancelled', 'rejected'].includes((booking.status || '').toLowerCase()) && (
              <button
                type="button"
                onClick={() => setIsExtending(true)}
                className="w-full sm:w-auto px-5 py-2.5 rounded-xl text-xs sm:text-sm font-bold text-white bg-[#268053] hover:bg-[#1b5e3a] transition-all flex items-center justify-center gap-2 shadow-sm active:scale-95"
              >
                <CalendarPlus size={15} />
                Amend Booking Dates
              </button>
            )}

            {canCancel && booking.status !== 'cancelled' && !isConfirmingCancel ? (
              <button
                type="button"
                onClick={() => setIsConfirmingCancel(true)}
                className="w-full sm:w-auto px-5 py-2.5 rounded-xl text-xs sm:text-sm font-bold text-rose-700 bg-rose-50 border border-rose-200 hover:bg-rose-100 hover:border-rose-300 transition-all flex items-center justify-center gap-2 shadow-sm"
              >
                <Ban size={15} className="text-rose-600" />
                Cancel Booking (Retain Record)
              </button>
            ) : (
              booking.status === 'cancelled' ? (
                <span className="text-xs font-bold text-slate-500 uppercase tracking-wider flex items-center gap-1.5">
                  <AlertCircle size={14} className="text-slate-400" /> Booking is Cancelled (Record Retained)
                </span>
              ) : null
            )}
          </div>

          <button onClick={onClose} className="w-full sm:w-auto px-8 py-2.5 bg-white border border-slate-200 rounded-xl text-xs sm:text-sm font-black text-slate-700 hover:bg-slate-100 hover:border-slate-300 transition-all shadow-sm">
            Close Modal
          </button>
        </div>

        {/* Extend Reservation Modal */}
        <ExtendReservationModal
          booking={booking}
          isOpen={isExtending}
          onClose={() => setIsExtending(false)}
          onSuccess={() => {
            setIsExtending(false);
            onClose();
          }}
        />
      </div>
    </div>
  );
}

function formatWeekRangeTitle(weekStart: Date, weekEnd: Date): string {
  const sameYear = weekStart.getFullYear() === weekEnd.getFullYear();
  const sameMonth = sameYear && weekStart.getMonth() === weekEnd.getMonth();
  if (sameMonth) {
    return `${format(weekStart, 'MMMM d')} – ${format(weekEnd, 'd, yyyy')}`;
  }
  if (sameYear) {
    return `${format(weekStart, 'MMM d')} – ${format(weekEnd, 'MMM d, yyyy')}`;
  }
  return `${format(weekStart, 'MMM d, yyyy')} – ${format(weekEnd, 'MMM d, yyyy')}`;
}

interface CalendarBookingCardProps {
  booking: Booking;
  dateStr: string;
  isPastDay: boolean;
  isStaff: boolean;
  venueName: string;
  isMyBooking: boolean;
  toEthTime: (t: any) => string;
  onSelect: (b: Booking) => void;
  variant?: 'month' | 'week' | 'day';
}

function CalendarBookingCard({
  booking: b,
  dateStr,
  isPastDay,
  isStaff,
  venueName,
  isMyBooking,
  toEthTime,
  onSelect,
  variant = 'month',
}: CalendarBookingCardProps) {
  const cfg = getStatusProps(b.status, isStaff);
  const { startTime, endTime, isAllDay } = resolveTimeslot(b, dateStr);
  const timeslotLabel = isAllDay
    ? 'All Day'
    : (startTime && endTime ? `${toEthTime(startTime)} - ${toEthTime(endTime)}` : '');
  const dept = (b.organizerOrganization || (b as any).organization || (b as any).organizer_organization || '').trim();
  const isWeekOrDay = variant === 'week' || variant === 'day';
  const isOverrideMarked = Boolean(b.isOverride || b.is_override);

  return (
    <div
      onClick={(e) => { e.stopPropagation(); onSelect(b); }}
      className={`${isWeekOrDay ? 'p-2.5 sm:p-3 rounded-xl border border-l-[4px] gap-1.5' : 'px-1.5 sm:px-2 py-1 sm:py-1.5 rounded border border-l-[3px] sm:border-l-[4px] gap-[1px] sm:gap-0.5'} shadow-sm flex flex-col transition-all cursor-pointer hover:-translate-y-px hover:shadow-md ${cfg.bg} ${cfg.border} ${cfg.borderLeft} ${isPastDay ? 'opacity-90 hover:opacity-100' : ''}`}
    >
      {/* Status label & booking reference */}
      <div className={`flex items-center justify-between gap-1 font-black ${isWeekOrDay ? 'text-[9px] sm:text-[10px]' : 'text-[8px] sm:text-[10px]'} uppercase tracking-wider ${cfg.color} opacity-90`}>
        <span className="flex items-center gap-1 truncate">
          {cfg.icon}
          <span className="truncate">{cfg.label}</span>
        </span>
        <span className="font-mono text-[8px] sm:text-[9px] text-slate-500 font-bold shrink-0 bg-white/80 px-1 py-px rounded" title={`Booking Ref: MOA-BKG-${b.id}`}>
          MOA-BKG-{b.id}
        </span>
      </div>

      {/* Timeslot badge — visible to ALL users */}
      <div className="flex flex-wrap items-center gap-1">
        {timeslotLabel && (
          <div className="flex items-center gap-1 text-[9px] sm:text-[10px] font-black text-[#1b5e3a] bg-white/90 px-1.5 py-0.5 rounded border border-emerald-200/80 w-fit max-w-full">
            <Clock size={9} className="shrink-0 text-[#268053]" />
            <span className="truncate">{timeslotLabel}</span>
          </div>
        )}
        {isOverrideMarked && (
          <span
            className="inline-flex items-center gap-0.5 text-[8px] sm:text-[9px] font-black uppercase tracking-wider bg-orange-100 text-orange-800 px-1.5 py-0.5 rounded border border-orange-300"
            title={b.overrideNote || 'Override Booking'}
          >
            <ShieldAlert size={9} className="shrink-0 text-orange-600" />
            Override Booking
          </span>
        )}
      </div>

      {/* Event title — bold and above department / organizer */}
      <div className={`font-bold ${isWeekOrDay ? 'text-xs sm:text-sm' : 'text-xs sm:text-[13px]'} text-slate-900 leading-snug break-words mt-0.5`} style={{ fontWeight: 700 }}>
        {b.eventTitle}
      </div>

      {/* Venue & Participants row (inline in weekly/daily view to reduce vertical height) */}
      {isWeekOrDay ? (
        <div className="flex flex-wrap items-center gap-1.5 mt-0.5">
          <div className="flex items-center gap-1 text-[10px] font-bold text-slate-600 bg-white/75 px-1.5 py-0.5 rounded border border-slate-200/70 max-w-full">
            <MapPin size={10} className="shrink-0 text-[#268053]" />
            <span className="truncate">{venueName}</span>
          </div>
          {b.participantCount != null && Number(b.participantCount) > 0 && (
            <div className="flex items-center gap-1 text-[9px] font-bold text-slate-600 bg-slate-100/80 px-1.5 py-0.5 rounded border border-slate-200/70 shrink-0" title={`${b.participantCount} participants expected`}>
              <Users size={9} className="shrink-0 text-slate-500" />
              <span>{b.participantCount}</span>
            </div>
          )}
        </div>
      ) : (
        b.participantCount != null && Number(b.participantCount) > 0 && (
          <div className="flex items-center gap-1 text-[8px] sm:text-[9px] font-bold text-slate-600 bg-slate-100/80 px-1.5 py-0.5 rounded border border-slate-200/70 w-fit max-w-full mt-[1px]" title={`${b.participantCount} participants expected`}>
            <Users size={8} className="shrink-0 text-slate-500 sm:w-[10px] sm:h-[10px]" />
            <span>{b.participantCount} Participants</span>
          </div>
        )
      )}

      {/* Booking Department — on top of organizer name */}
      {dept && dept !== 'Protected' && (
        <div
          className="flex items-start gap-1 text-[8px] sm:text-[9px] font-bold text-[#1b5e3a] bg-emerald-50/80 px-1.5 py-0.5 rounded border border-emerald-200/60 mt-[1px]"
          title={`Department: ${dept}`}
        >
          <Building2 size={8} className="shrink-0 text-[#268053] sm:w-[9px] sm:h-[9px] mt-0.5" />
          <span className="break-words leading-tight">{dept}</span>
        </div>
      )}

      {/* Organizer name — staff and own bookings only */}
      {(isStaff || isMyBooking) && b.organizerName && b.organizerName !== 'Private Booking' && (
        <div className="flex items-center gap-1 font-medium text-[9px] text-slate-600 truncate mt-[1px]">
          <User size={10} className="shrink-0 opacity-60 text-slate-500 hidden sm:block" />
          <span className="truncate">{b.organizerName}</span>
        </div>
      )}

      {/* Venue (in monthly view, shown at bottom as before) */}
      {!isWeekOrDay && (
        <div className={`flex items-center gap-1 mt-[1px] sm:mt-0.5 text-[8px] sm:text-[9px] font-bold opacity-80 ${isStaff ? 'sm:pl-3.5 text-slate-500' : 'text-slate-600'}`}>
          <MapPin size={8} className="shrink-0 sm:w-[10px] sm:h-[10px]" />
          <span className="truncate">{venueName}</span>
        </div>
      )}
    </div>
  );
}

// --- Main View ---

export default function CalendarView() {
  const { bookings, venues, role, token, user, toEthTime, refreshData } = useApp();
  const [selectedVenue, setSelectedVenue] = useState<string>('all');
  const [activeBooking, setActiveBooking] = useState<Booking | null>(null);
  const [isRefreshing, setIsRefreshing] = useState(false);
  const [viewMode, setViewMode] = useState<'month' | 'week' | 'day'>('month');

  const isStaff = Boolean(token) && ['system_admin', 'event_management', 'admin_finance', 'leadership'].includes(role || '');

  useEffect(() => {
    refreshData();
    const timer = setInterval(() => { refreshData(); }, 20000);
    return () => clearInterval(timer);
  }, [refreshData]);

  const handleManualRefresh = () => {
    setIsRefreshing(true);
    refreshData();
    setTimeout(() => setIsRefreshing(false), 600);
  };

  const now = new Date();
  const [view, setView] = useState({ year: now.getFullYear(), month: now.getMonth() });
  const [weekAnchor, setWeekAnchor] = useState<Date>(() => new Date(now.getFullYear(), now.getMonth(), now.getDate(), 12, 0, 0));

  const handleSwitchViewMode = (mode: 'month' | 'week' | 'day') => {
    if (mode === viewMode) return;
    if (mode === 'week' || mode === 'day') {
      if (viewMode === 'month') {
        const todayRef = new Date();
        const isViewingCurrentMonth = view.year === todayRef.getFullYear() && view.month === todayRef.getMonth();
        const anchor = isViewingCurrentMonth
          ? new Date(todayRef.getFullYear(), todayRef.getMonth(), todayRef.getDate(), 12, 0, 0)
          : new Date(view.year, view.month, 1, 12, 0, 0);
        setWeekAnchor(anchor);
      }
    } else {
      setView({ year: weekAnchor.getFullYear(), month: weekAnchor.getMonth() });
    }
    setViewMode(mode);
  };

  const openDayViewForDate = (targetDate: Date) => {
    const noonDate = new Date(targetDate.getFullYear(), targetDate.getMonth(), targetDate.getDate(), 12, 0, 0);
    setWeekAnchor(noonDate);
    setView({ year: noonDate.getFullYear(), month: noonDate.getMonth() });
    setViewMode('day');
  };

  const prevMonth = () => setView(v => v.month === 0 ? { year: v.year - 1, month: 11 } : { ...v, month: v.month - 1 });
  const nextMonth = () => setView(v => v.month === 11 ? { year: v.year + 1, month: 0 } : { ...v, month: v.month + 1 });

  const prevWeek = () => {
    const next = subWeeks(weekAnchor, 1);
    setWeekAnchor(next);
    setView({ year: next.getFullYear(), month: next.getMonth() });
  };

  const nextWeek = () => {
    const next = addWeeks(weekAnchor, 1);
    setWeekAnchor(next);
    setView({ year: next.getFullYear(), month: next.getMonth() });
  };

  const prevDay = () => {
    const next = subDays(weekAnchor, 1);
    setWeekAnchor(next);
    setView({ year: next.getFullYear(), month: next.getMonth() });
  };

  const nextDay = () => {
    const next = addDays(weekAnchor, 1);
    setWeekAnchor(next);
    setView({ year: next.getFullYear(), month: next.getMonth() });
  };

  const goToToday = () => {
    const t = new Date();
    const noonToday = new Date(t.getFullYear(), t.getMonth(), t.getDate(), 12, 0, 0);
    setView({ year: t.getFullYear(), month: t.getMonth() });
    setWeekAnchor(noonToday);
  };

  const daysInMonth = new Date(view.year, view.month + 1, 0).getDate();
  const firstDayGreg = new Date(view.year, view.month, 1, 12, 0, 0);
  const startOffset = firstDayGreg.getDay();

  const calendarDays = Array.from({ length: daysInMonth }, (_, i) => {
    const day = i + 1;
    const gregDate = new Date(view.year, view.month, day, 12, 0, 0);
    return { day, gregDate };
  });

  const weekStart = useMemo(() => startOfWeek(weekAnchor, { weekStartsOn: 0 }), [weekAnchor]);
  const weekEnd = useMemo(() => endOfWeek(weekAnchor, { weekStartsOn: 0 }), [weekAnchor]);
  const weekDays = useMemo(
    () => Array.from({ length: 7 }, (_, i) => addDays(weekStart, i)),
    [weekStart]
  );

  const todayStr = format(new Date(), 'yyyy-MM-dd');

  const getBookingsForDate = (dateStr: string) => {
    return bookings
      .filter(b => {
        let matchesDate = b.startDate <= dateStr && b.endDate >= dateStr;
        let schedules: any[] = Array.isArray(b.dailySchedules) ? b.dailySchedules : [];
        if (typeof b.dailySchedules === 'string') {
          try { schedules = JSON.parse(b.dailySchedules as any); } catch { schedules = []; }
        }
        if (Array.isArray(schedules) && schedules.length > 0) {
          matchesDate = schedules.some((s: any) => (s?.date || '').startsWith(dateStr));
        }
        const matchVenue = selectedVenue === 'all' || b.venueId?.toString() === selectedVenue;
        const bStatus = (b.status || '').trim().toLowerCase();
        const validStatus = (isStaff
          ? ['pending', 'management_approved', 'partial_paid', 'paid', 'approved', 'completed', 'confirmed', 'cancelled']
          : ['pending', 'management_approved', 'partial_paid', 'paid', 'approved', 'completed', 'confirmed']
        ).includes(bStatus);
        return matchesDate && matchVenue && validStatus;
      })
      .sort((a, b) => {
        const tA = resolveTimeslot(a, dateStr).startTime || '';
        const tB = resolveTimeslot(b, dateStr).startTime || '';
        return tA.localeCompare(tB);
      });
  };

  const weekTotalEvents = useMemo(() => {
    if (viewMode !== 'week') return 0;
    const uniqueIds = new Set<string>();
    weekDays.forEach(d => {
      const ds = format(d, 'yyyy-MM-dd');
      getBookingsForDate(ds).forEach(b => uniqueIds.add(String(b.id)));
    });
    return uniqueIds.size;
  }, [viewMode, weekDays, bookings, selectedVenue, isStaff]);

  const anchorDateStr = format(weekAnchor, 'yyyy-MM-dd');
  const dayViewBookings = useMemo(
    () => (viewMode === 'day' ? getBookingsForDate(anchorDateStr) : []),
    [viewMode, anchorDateStr, bookings, selectedVenue, isStaff]
  );

  const isViewingCurrentPeriod = useMemo(() => {
    if (viewMode === 'month') {
      return view.year === now.getFullYear() && view.month === now.getMonth();
    }
    if (viewMode === 'day') {
      return anchorDateStr === todayStr;
    }
    return weekDays.some(d => format(d, 'yyyy-MM-dd') === todayStr);
  }, [viewMode, view.year, view.month, weekDays, anchorDateStr, todayStr]);

  return (
    <div className="pb-12" style={{ animation: 'fade-in-up 0.6s cubic-bezier(0.16,1,0.3,1) both' }}>

      {activeBooking && (
        <EventDetailsModal
          booking={activeBooking}
          onClose={() => setActiveBooking(null)}
          toEthTime={toEthTime}
        />
      )}

      {/* Header */}
      <div className="mb-6 sm:mb-8 flex flex-col lg:flex-row lg:items-end justify-between gap-4 sm:gap-6">
        <div>
          <h1 className="text-2xl sm:text-3xl font-serif font-black text-slate-900 tracking-tight flex items-center gap-2 sm:gap-3">
            <CalendarIcon className="w-6 h-6 sm:w-8 sm:h-8 text-[#268053]" /> Master Schedule
          </h1>
          <p className="text-xs sm:text-sm text-slate-500 font-medium mt-1 sm:mt-2">
            Full Master Schedule viewing all pending and confirmed events across monthly, weekly, and daily views.
          </p>
        </div>

        <div className="flex flex-col sm:flex-row items-start sm:items-center gap-3 sm:gap-4 w-full lg:w-auto flex-wrap justify-end">
          {isStaff ? (
            <div className="flex flex-wrap items-center gap-2 sm:gap-3 text-[9px] sm:text-[10px] font-black uppercase tracking-wider bg-white px-3 sm:px-4 py-2 sm:py-2.5 rounded-xl border border-slate-200 shadow-sm w-full sm:w-auto">
              <span className="flex items-center gap-1.5 text-amber-700 whitespace-nowrap"><span className="w-2 h-2 sm:w-2.5 sm:h-2.5 rounded bg-amber-500" /> Pending</span>
              <span className="flex items-center gap-1.5 text-[#1b5e3a] whitespace-nowrap"><span className="w-2 h-2 sm:w-2.5 sm:h-2.5 rounded bg-[#1b5e3a]" /> MoA Approved</span>
              <span className="flex items-center gap-1.5 text-blue-700 whitespace-nowrap"><span className="w-2 h-2 sm:w-2.5 sm:h-2.5 rounded bg-blue-500" /> Advance Paid</span>
              <span className="flex items-center gap-1.5 text-emerald-700 whitespace-nowrap"><span className="w-2 h-2 sm:w-2.5 sm:h-2.5 rounded bg-[#268053]" /> Fully Paid</span>
              <span className="flex items-center gap-1.5 text-purple-700 whitespace-nowrap"><span className="w-2 h-2 sm:w-2.5 sm:h-2.5 rounded bg-purple-500" /> VIP</span>
              <span className="flex items-center gap-1.5 text-orange-700 whitespace-nowrap"><span className="w-2 h-2 sm:w-2.5 sm:h-2.5 rounded bg-orange-500" /> Override</span>
              <span className="flex items-center gap-1.5 text-slate-700 whitespace-nowrap"><span className="w-2 h-2 sm:w-2.5 sm:h-2.5 rounded bg-slate-500" /> Completed</span>
            </div>
          ) : (
            <div className="flex items-center gap-3 sm:gap-4 text-[9px] sm:text-[10px] font-black uppercase tracking-wider bg-white px-4 sm:px-5 py-2 sm:py-2.5 rounded-xl border border-slate-200 shadow-sm w-full sm:w-auto justify-center">
              <span className="flex items-center gap-1.5 sm:gap-2 text-amber-700"><span className="w-2 h-2 sm:w-2.5 sm:h-2.5 rounded bg-amber-500" /> Tentative</span>
              <span className="flex items-center gap-1.5 sm:gap-2 text-emerald-700"><span className="w-2 h-2 sm:w-2.5 sm:h-2.5 rounded bg-[#268053]" /> Confirmed</span>
            </div>
          )}

          <div className="flex flex-wrap items-center gap-2 w-full sm:w-auto">
            {/* Monthly / Weekly / Daily View Toggle */}
            <div className="inline-flex items-center bg-white border border-slate-200 rounded-xl p-1 shadow-sm shrink-0" role="tablist" aria-label="Calendar View Mode">
              <button
                type="button"
                role="tab"
                aria-selected={viewMode === 'month'}
                onClick={() => handleSwitchViewMode('month')}
                className={`flex items-center gap-1.5 px-3 py-1.5 rounded-lg text-xs font-black transition-all ${
                  viewMode === 'month'
                    ? 'bg-[#268053] text-white shadow-sm'
                    : 'text-slate-600 hover:text-slate-900 hover:bg-slate-50'
                }`}
              >
                <CalendarDays size={14} />
                <span>Monthly</span>
              </button>
              <button
                type="button"
                role="tab"
                aria-selected={viewMode === 'week'}
                onClick={() => handleSwitchViewMode('week')}
                className={`flex items-center gap-1.5 px-3 py-1.5 rounded-lg text-xs font-black transition-all ${
                  viewMode === 'week'
                    ? 'bg-[#268053] text-white shadow-sm'
                    : 'text-slate-600 hover:text-slate-900 hover:bg-slate-50'
                }`}
              >
                <CalendarRange size={14} />
                <span>Weekly</span>
              </button>
              <button
                type="button"
                role="tab"
                aria-selected={viewMode === 'day'}
                onClick={() => handleSwitchViewMode('day')}
                className={`flex items-center gap-1.5 px-3 py-1.5 rounded-lg text-xs font-black transition-all ${
                  viewMode === 'day'
                    ? 'bg-[#268053] text-white shadow-sm'
                    : 'text-slate-600 hover:text-slate-900 hover:bg-slate-50'
                }`}
              >
                <Clock size={14} />
                <span>Daily</span>
              </button>
            </div>

            <div className="relative group flex-1 sm:w-auto shrink-0">
              <MapPin className="absolute left-3 top-1/2 -translate-y-1/2 w-4 h-4 text-slate-400 group-focus-within:text-[#268053]" />
              <select
                value={selectedVenue}
                onChange={e => setSelectedVenue(e.target.value)}
                className="w-full sm:w-48 text-xs sm:text-sm font-bold text-slate-700 border border-slate-200 rounded-xl pl-9 pr-8 py-2.5 bg-white shadow-sm focus:outline-none focus:border-[#268053] appearance-none cursor-pointer"
              >
                <option value="all">All Venues</option>
                {venues.map(v => <option key={v.id} value={v.id}>{v.name}</option>)}
              </select>
            </div>
            <button
              onClick={handleManualRefresh}
              title="Refresh calendar schedule"
              className="flex items-center gap-1.5 px-3.5 py-2.5 bg-white border border-slate-200 hover:border-[#268053] hover:text-[#268053] text-slate-700 rounded-xl text-xs font-bold transition-all shadow-sm active:scale-95 shrink-0"
            >
              <RefreshCw size={14} className={isRefreshing ? 'animate-spin text-[#268053]' : ''} />
              <span className="hidden sm:inline">Refresh</span>
            </button>
          </div>
        </div>
      </div>

      {/* Calendar Grid */}
      <div className="bg-white rounded-2xl shadow-xl border border-slate-200 overflow-hidden flex flex-col">

        {/* Nav Bar */}
        <div className="bg-[#111827] text-white px-4 sm:px-6 py-3 sm:py-4 flex items-center justify-between gap-2 shrink-0">
          <button
            onClick={viewMode === 'month' ? prevMonth : (viewMode === 'week' ? prevWeek : prevDay)}
            title={viewMode === 'month' ? 'Previous Month' : (viewMode === 'week' ? 'Previous Week' : 'Previous Day')}
            className="w-8 h-8 sm:w-10 sm:h-10 rounded-full flex items-center justify-center hover:bg-white/10 transition-colors shrink-0"
          >
            <ChevronLeft size={20} className="sm:w-6 sm:h-6" />
          </button>

          <div className="flex items-center justify-center gap-2.5 sm:gap-3 flex-wrap text-center">
            <h2 className="text-base sm:text-2xl font-black tracking-widest uppercase">
              {viewMode === 'month'
                ? `${GREG_MONTHS[view.month]} ${view.year}`
                : viewMode === 'week'
                ? formatWeekRangeTitle(weekStart, weekEnd)
                : format(weekAnchor, 'EEEE, MMMM d, yyyy')}
            </h2>
            {viewMode === 'week' && (
              <span className="inline-flex items-center px-2.5 py-0.5 rounded-full text-[10px] sm:text-xs font-bold bg-emerald-500/20 text-emerald-300 border border-emerald-400/30">
                {weekTotalEvents} {weekTotalEvents === 1 ? 'Event' : 'Events'}
              </span>
            )}
            {viewMode === 'day' && (
              <>
                <span className="inline-flex items-center px-2.5 py-0.5 rounded-full text-[10px] sm:text-xs font-bold bg-emerald-500/20 text-emerald-300 border border-emerald-400/30">
                  {dayViewBookings.length} {dayViewBookings.length === 1 ? 'Event' : 'Events'}
                </span>
                <input
                  type="date"
                  aria-label="Jump to date"
                  value={anchorDateStr}
                  onChange={(e) => {
                    if (!e.target.value) return;
                    const [y, m, d] = e.target.value.split('-').map(Number);
                    if (y && m && d) {
                      openDayViewForDate(new Date(y, m - 1, d, 12, 0, 0));
                    }
                  }}
                  className="bg-white/10 border border-white/20 rounded-lg px-2 py-1 text-xs font-bold text-white outline-none cursor-pointer"
                />
              </>
            )}
            {!isViewingCurrentPeriod && (
              <button
                type="button"
                onClick={goToToday}
                className="px-2.5 py-1 rounded-lg text-[10px] sm:text-xs font-bold bg-white/10 hover:bg-white/20 text-white border border-white/20 transition-all"
              >
                Today
              </button>
            )}
          </div>

          <button
            onClick={viewMode === 'month' ? nextMonth : (viewMode === 'week' ? nextWeek : nextDay)}
            title={viewMode === 'month' ? 'Next Month' : (viewMode === 'week' ? 'Next Week' : 'Next Day')}
            className="w-8 h-8 sm:w-10 sm:h-10 rounded-full flex items-center justify-center hover:bg-white/10 transition-colors shrink-0"
          >
            <ChevronRight size={20} className="sm:w-6 sm:h-6" />
          </button>
        </div>

        {viewMode === 'month' ? (
          <div className="overflow-x-auto custom-scrollbar w-full">
            <div className="min-w-[900px] lg:min-w-full flex flex-col">

              {/* Day headers */}
              <div className="grid grid-cols-7 bg-slate-50 border-b border-slate-200">
                {GREG_DAYS.map(d => (
                  <div key={d} className="text-center py-2 sm:py-3 text-[10px] sm:text-xs font-black text-slate-500 uppercase tracking-widest border-r border-slate-200 last:border-0">
                    {d}
                  </div>
                ))}
              </div>

              {/* Grid boxes */}
              <div className="grid grid-cols-7 bg-slate-200 gap-px">

                {Array.from({ length: startOffset }).map((_, i) => (
                  <div key={`pad-${i}`} className="min-h-[120px] sm:min-h-[160px] bg-[#f8fafc]/80" />
                ))}

                {calendarDays.map(({ day, gregDate }) => {
                  const dateStr = format(gregDate, 'yyyy-MM-dd');
                  const isPastDay = dateStr < todayStr;
                  const isToday = dateStr === todayStr;
                  const dayBookings = getBookingsForDate(dateStr);

                  return (
                    <div
                      key={day}
                      className={`min-h-[120px] sm:min-h-[160px] p-1.5 sm:p-2 flex flex-col transition-colors group ${
                        isToday ? 'bg-emerald-50/30 ring-1 ring-inset ring-emerald-300/50' : (isPastDay ? 'bg-slate-50/70' : 'bg-white')
                      }`}
                    >
                      <button
                        type="button"
                        onClick={() => openDayViewForDate(gregDate)}
                        title={`Open Daily View for ${format(gregDate, 'EEE, MMM d, yyyy')}`}
                        className="w-full flex items-center justify-between gap-1 mb-1 sm:mb-2 hover:bg-emerald-50/70 rounded-lg px-1 py-0.5 transition-colors cursor-pointer"
                      >
                        <span
                          className={`text-[9px] sm:text-[10px] font-black uppercase tracking-wider ${
                            isToday ? 'text-[#268053]' : (isPastDay ? 'text-slate-400' : 'text-slate-400 group-hover:text-slate-600')
                          }`}
                        >
                          {format(gregDate, 'EEE')}
                        </span>
                        <span
                          className={`text-xs sm:text-sm font-black transition-colors ${
                            isToday
                              ? 'w-6 h-6 rounded-full bg-[#268053] text-white flex items-center justify-center shadow-sm text-xs'
                              : (isPastDay ? 'text-slate-400' : 'text-slate-600 group-hover:text-slate-900')
                          }`}
                        >
                          {day}
                        </span>
                      </button>

                      <div className="flex-1 space-y-1 sm:space-y-1.5 overflow-y-auto custom-scrollbar pr-1">
                        {dayBookings.map(b => {
                          const venueInfo = venues.find(v => v.id?.toString() === b.venueId?.toString());
                          const venueName = venueInfo?.name || 'Unknown Venue';
                          const isMyBooking = Boolean(token) && Boolean(user) && (
                            b.userId?.toString() === user?.id?.toString() ||
                            b.organizerEmail?.toLowerCase() === user?.email?.toLowerCase()
                          );

                          return (
                            <CalendarBookingCard
                              key={b.id}
                              booking={b}
                              dateStr={dateStr}
                              isPastDay={isPastDay}
                              isStaff={isStaff}
                              venueName={venueName}
                              isMyBooking={isMyBooking}
                              toEthTime={toEthTime}
                              onSelect={setActiveBooking}
                              variant="month"
                            />
                          );
                        })}
                      </div>
                    </div>
                  );
                })}
              </div>
            </div>
          </div>
        ) : viewMode === 'week' ? (
          /* Weekly View — 7 day columns in a single clean row on desktop, responsive on smaller screens, no cramped inner box scrollbars */
          <div className="w-full">
            <div className="grid grid-cols-1 md:grid-cols-2 lg:grid-cols-7 bg-slate-200 gap-px">
              {weekDays.map((gregDate) => {
                const dateStr = format(gregDate, 'yyyy-MM-dd');
                const isPastDay = dateStr < todayStr;
                const isToday = dateStr === todayStr;
                const dayBookings = getBookingsForDate(dateStr);

                return (
                  <div
                    key={dateStr}
                    className={`flex flex-col min-h-[220px] lg:min-h-[380px] transition-colors ${
                      isToday
                        ? 'bg-emerald-50/25 ring-1 ring-inset ring-emerald-300/60'
                        : (isPastDay ? 'bg-slate-50/70' : 'bg-white')
                    }`}
                  >
                    {/* Day Column Header */}
                    <div
                      className={`px-3 py-2.5 border-b flex items-center justify-between gap-2 ${
                        isToday
                          ? 'bg-emerald-50 border-emerald-200'
                          : 'bg-slate-50 border-slate-200'
                      }`}
                    >
                      <button
                        type="button"
                        onClick={() => openDayViewForDate(gregDate)}
                        title={`Open Daily View for ${format(gregDate, 'EEE, MMM d, yyyy')}`}
                        className="flex items-center gap-2 min-w-0 hover:opacity-80 cursor-pointer"
                      >
                        <span
                          className={`text-[10px] font-black uppercase tracking-widest ${
                            isToday ? 'text-[#1b5e3a]' : 'text-slate-500'
                          }`}
                        >
                          {format(gregDate, 'EEE')}
                        </span>
                        <span
                          className={`text-sm font-black ${
                            isToday
                              ? 'px-2 py-0.5 rounded-full bg-[#268053] text-white text-xs shadow-sm'
                              : (isPastDay ? 'text-slate-400' : 'text-slate-800')
                          }`}
                        >
                          {format(gregDate, 'MMM d')}
                        </span>
                      </button>

                      {dayBookings.length > 0 && (
                        <span
                          className={`px-2 py-0.5 rounded-full text-[10px] font-black shrink-0 ${
                            isToday
                              ? 'bg-emerald-200/70 text-[#1b5e3a]'
                              : 'bg-slate-200/80 text-slate-600'
                          }`}
                        >
                          {dayBookings.length}
                        </span>
                      )}
                    </div>

                    {/* Day Events — stacked cleanly with no internal scrollbar */}
                    <div className="flex-1 p-2 space-y-2">
                      {dayBookings.length === 0 ? (
                        <div className="h-full min-h-[120px] flex items-center justify-center text-center px-2">
                          <span className="text-[11px] font-medium text-slate-400 italic">
                            No events scheduled
                          </span>
                        </div>
                      ) : (
                        dayBookings.map(b => {
                          const venueInfo = venues.find(v => v.id?.toString() === b.venueId?.toString());
                          const venueName = venueInfo?.name || 'Unknown Venue';
                          const isMyBooking = Boolean(token) && Boolean(user) && (
                            b.userId?.toString() === user?.id?.toString() ||
                            b.organizerEmail?.toLowerCase() === user?.email?.toLowerCase()
                          );

                          return (
                            <CalendarBookingCard
                              key={b.id}
                              booking={b}
                              dateStr={dateStr}
                              isPastDay={isPastDay}
                              isStaff={isStaff}
                              venueName={venueName}
                              isMyBooking={isMyBooking}
                              toEthTime={toEthTime}
                              onSelect={setActiveBooking}
                              variant="week"
                            />
                          );
                        })
                      )}
                    </div>
                  </div>
                );
              })}
            </div>
          </div>
        ) : (
          /* Daily View — Hourly timeline + full chronological booking cards for the selected day */
          <div className="w-full p-4 sm:p-6 space-y-6 bg-slate-50/40">
            {/* Day Summary Strip */}
            <div className="flex flex-wrap items-center justify-between gap-3 bg-white border border-slate-200 rounded-2xl p-4 shadow-sm">
              <div className="flex flex-wrap items-center gap-4 text-xs">
                <div className="flex items-center gap-2">
                  <span className="px-2.5 py-1 rounded-lg bg-emerald-50 text-[#268053] font-black uppercase tracking-wider border border-emerald-200">
                    {format(weekAnchor, 'EEE')}
                  </span>
                  <span className="font-black text-slate-900 text-sm">
                    {format(weekAnchor, 'MMMM d, yyyy')}
                  </span>
                </div>
                <span className="text-slate-300 hidden sm:inline">|</span>
                <span className="font-bold text-slate-700">
                  {dayViewBookings.length} {dayViewBookings.length === 1 ? 'Event' : 'Events'} Scheduled
                </span>
                <span className="text-slate-300 hidden sm:inline">|</span>
                <span className="font-bold text-slate-600 flex items-center gap-1">
                  <Users size={14} className="text-[#268053]" />
                  {dayViewBookings.reduce((sum, b) => sum + Number(b.participantCount || 0), 0).toLocaleString()} Expected Participants
                </span>
              </div>
              <div className="flex items-center gap-2 text-xs text-slate-500 font-semibold">
                <span>
                  {new Set(dayViewBookings.map(b => b.venueId?.toString())).size} of {venues.length} venues active
                </span>
              </div>
            </div>

            {dayViewBookings.length === 0 ? (
              <div className="bg-white border border-dashed border-slate-300 rounded-2xl p-12 text-center">
                <CalendarIcon className="w-10 h-10 mx-auto text-slate-300 mb-3" />
                <p className="text-sm font-bold text-slate-700">No events scheduled for {format(weekAnchor, 'EEEE, MMM d, yyyy')}</p>
                <p className="text-xs text-slate-400 mt-1">All selected facilities are currently open on this date.</p>
              </div>
            ) : (
              <div className="grid grid-cols-1 lg:grid-cols-12 gap-6">
                {/* Hourly Timeline (08:00 - 18:00) */}
                <div className="lg:col-span-5 bg-white border border-slate-200 rounded-2xl overflow-hidden shadow-sm">
                  <div className="px-4 py-3 bg-slate-50 border-b border-slate-200">
                    <h3 className="text-xs font-black uppercase tracking-wider text-slate-700">Hourly Schedule (08:00 – 18:00)</h3>
                  </div>
                  <div className="divide-y divide-slate-100">
                    {Array.from({ length: 11 }, (_, idx) => idx + 8).map((hour) => {
                      const hourLabel = `${hour.toString().padStart(2, '0')}:00`;
                      const slotStartMin = hour * 60;
                      const slotEndMin = (hour + 1) * 60;
                      const hourEvents = dayViewBookings.filter((b) => {
                        const { startTime, endTime, isAllDay } = resolveTimeslot(b, anchorDateStr);
                        if (isAllDay) return hour >= 8 && hour < 18;
                        const [sh, sm] = (startTime || '08:30').split(':').map(Number);
                        const [eh, em] = (endTime || '17:30').split(':').map(Number);
                        const stMin = (sh || 8) * 60 + (sm || 0);
                        const etMin = (eh || 17) * 60 + (em || 30);
                        return stMin < slotEndMin && etMin > slotStartMin;
                      });

                      return (
                        <div key={hour} className="flex items-stretch min-h-[48px]">
                          <div className="w-20 shrink-0 px-3 py-2 bg-slate-50/70 border-r border-slate-100 text-[11px] font-bold text-slate-500 flex items-center">
                            {toEthTime(hourLabel)}
                          </div>
                          <div className="flex-1 p-1.5 flex flex-wrap items-center gap-1.5">
                            {hourEvents.length === 0 ? (
                              <span className="text-[11px] text-slate-300 px-2">—</span>
                            ) : (
                              hourEvents.map((b) => {
                                const venueInfo = venues.find(v => v.id?.toString() === b.venueId?.toString());
                                const cfg = getStatusProps(b.status, isStaff);
                                return (
                                  <button
                                    key={`${hour}-${b.id}`}
                                    type="button"
                                    onClick={() => setActiveBooking(b)}
                                    className={`px-2 py-1 rounded-lg border text-[11px] font-bold truncate max-w-full text-left transition-all hover:shadow-sm ${cfg.bg} ${cfg.border} ${cfg.color}`}
                                    title={`${b.eventTitle} @ ${venueInfo?.name || 'Venue'}`}
                                  >
                                    {b.eventTitle} <span className="opacity-75 font-normal">({venueInfo?.name || 'Venue'})</span>
                                  </button>
                                );
                              })
                            )}
                          </div>
                        </div>
                      );
                    })}
                  </div>
                </div>

                {/* Detailed Day Event Cards */}
                <div className="lg:col-span-7 space-y-3">
                  <div className="flex items-center justify-between px-1">
                    <h3 className="text-xs font-black uppercase tracking-wider text-slate-700">
                      Scheduled Events ({dayViewBookings.length})
                    </h3>
                  </div>
                  <div className="space-y-3">
                    {dayViewBookings.map((b) => {
                      const venueInfo = venues.find(v => v.id?.toString() === b.venueId?.toString());
                      const venueName = venueInfo?.name || 'Unknown Venue';
                      const isMyBooking = Boolean(token) && Boolean(user) && (
                        b.userId?.toString() === user?.id?.toString() ||
                        b.organizerEmail?.toLowerCase() === user?.email?.toLowerCase()
                      );
                      const isPastDay = anchorDateStr < todayStr;

                      return (
                        <CalendarBookingCard
                          key={b.id}
                          booking={b}
                          dateStr={anchorDateStr}
                          isPastDay={isPastDay}
                          isStaff={isStaff}
                          venueName={venueName}
                          isMyBooking={isMyBooking}
                          toEthTime={toEthTime}
                          onSelect={setActiveBooking}
                          variant="day"
                        />
                      );
                    })}
                  </div>
                </div>
              </div>
            )}
          </div>
        )}
      </div>
    </div>
  );
}
