import { useState, useMemo, useEffect } from 'react';
import {
  X,
  Search,
  Calendar,
  Clock,
  Users,
  Building2,
  Banknote,
  Wrench,
  CheckCircle2,
  ArrowUpRight,
  ChevronLeft,
  Layers,
} from 'lucide-react';

export interface PeriodBookingItem {
  booking_id: number;
  ref_id: string;
  event_title: string;
  venue_id: number;
  venue_name: string;
  venue_capacity: number;
  department: string;
  booking_type?: 'internal' | 'external';
  user_key?: string;
  organizer_name: string;
  organizer_email?: string;
  start_date: string;
  end_date: string;
  start_time?: string;
  end_time?: string;
  period_dates?: string[];
  period_hours?: number;
  status: string;
  status_group?: string;
  is_override?: boolean;
  override_note?: string;
  participant_count: number;
  capacity_utilization_pct: number;
  booking_total: number;
  period_projected: number;
  period_collected: number;
  period_outstanding: number;
}

export interface VenueOccupancyItem {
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
}

export interface RevenueTimelineItem {
  key: string;
  label: string;
  collected: number;
  outstanding: number;
  projected: number;
  bookings: number;
}

export type ReportDrillDownConfig =
  | {
      kind: 'bookings';
      title: string;
      subtitle: string;
      bookings: PeriodBookingItem[];
      manageQuery?: string;
    }
  | {
      kind: 'venues';
      title: string;
      subtitle: string;
      venues: VenueOccupancyItem[];
    }
  | {
      kind: 'downtime';
      title: string;
      subtitle: string;
      venues: VenueOccupancyItem[];
    }
  | {
      kind: 'timeline';
      title: string;
      subtitle: string;
      timeline: RevenueTimelineItem[];
      quarterly?: Array<{ label: string; collected: number; outstanding: number; projected: number; bookings: number }>;
      semiAnnual?: Array<{ label: string; collected: number; outstanding: number; projected: number; bookings: number }>;
    }
  | {
      kind: 'single_booking';
      title: string;
      subtitle: string;
      booking: PeriodBookingItem;
    };

interface ReportDrillDownModalProps {
  config: ReportDrillDownConfig | null;
  onClose: () => void;
  onSelectVenue?: (venue: VenueOccupancyItem) => void;
}

const formatEtb = (val: number | undefined | null) =>
  `ETB ${Number(val || 0).toLocaleString('en-US', { minimumFractionDigits: 2, maximumFractionDigits: 2 })}`;

export default function ReportDrillDownModal({
  config,
  onClose,
  onSelectVenue,
}: ReportDrillDownModalProps) {
  const [search, setSearch] = useState('');
  const [inspectedBooking, setInspectedBooking] = useState<PeriodBookingItem | null>(null);

  useEffect(() => {
    setSearch('');
    setInspectedBooking(null);
  }, [config]);

  useEffect(() => {
    if (!config) return;
    const onKey = (e: KeyboardEvent) => {
      if (e.key === 'Escape') {
        if (inspectedBooking) setInspectedBooking(null);
        else onClose();
      }
    };
    window.addEventListener('keydown', onKey);
    return () => window.removeEventListener('keydown', onKey);
  }, [config, inspectedBooking, onClose]);

  const filteredBookings = useMemo(() => {
    if (!config || config.kind !== 'bookings') return [];
    const q = search.trim().toLowerCase();
    if (!q) return config.bookings;
    return config.bookings.filter((b) =>
      `${b.ref_id} ${b.event_title} ${b.venue_name} ${b.department} ${b.organizer_name} ${b.status}`
        .toLowerCase()
        .includes(q)
    );
  }, [config, search]);

  const filteredVenues = useMemo(() => {
    if (!config || (config.kind !== 'venues' && config.kind !== 'downtime')) return [];
    const q = search.trim().toLowerCase();
    if (!q) return config.venues;
    return config.venues.filter((v) =>
      `${v.venue_name} ${v.venue_type} ${v.operational_status}`.toLowerCase().includes(q)
    );
  }, [config, search]);

  if (!config) return null;

  const activeSingle = config.kind === 'single_booking' ? config.booking : inspectedBooking;

  return (
    <div
      className="fixed inset-0 z-[120] flex items-center justify-center p-4 bg-slate-900/60 backdrop-blur-sm animate-in fade-in duration-200 print:hidden"
      onClick={onClose}
    >
      <div
        className="bg-white w-full max-w-5xl rounded-3xl shadow-2xl overflow-hidden flex flex-col max-h-[88vh] border border-slate-200"
        onClick={(e) => e.stopPropagation()}
      >
        {/* Modal Header */}
        <div className="bg-gradient-to-r from-[#112a1f] via-[#1b4332] to-[#268053] p-6 text-white flex flex-col sm:flex-row sm:items-center justify-between gap-4 shrink-0">
          <div className="min-w-0">
            <div className="flex items-center gap-2 flex-wrap">
              {inspectedBooking && config.kind === 'bookings' && (
                <button
                  type="button"
                  onClick={() => setInspectedBooking(null)}
                  className="inline-flex items-center gap-1 px-2.5 py-1 rounded-lg bg-white/15 hover:bg-white/25 text-xs font-bold mr-1"
                >
                  <ChevronLeft size={14} /> Back
                </button>
              )}
              <h3 className="text-xl font-black tracking-tight truncate">
                {activeSingle ? activeSingle.event_title : config.title}
              </h3>
              {config.kind === 'bookings' && !activeSingle && (
                <span className="px-2.5 py-0.5 rounded-full text-[10px] font-black uppercase tracking-wider bg-emerald-400/20 text-emerald-200 border border-emerald-400/30">
                  {filteredBookings.length} {filteredBookings.length === 1 ? 'Record' : 'Records'}
                </span>
              )}
            </div>
            <p className="text-xs sm:text-sm text-emerald-100/80 mt-1">
              {activeSingle ? `${activeSingle.ref_id} • ${activeSingle.venue_name}` : config.subtitle}
            </p>
          </div>
          <div className="flex items-center gap-2 shrink-0">
            {config.kind === 'bookings' && config.manageQuery && !activeSingle && (
              <a
                href={`#/manage-bookings?${config.manageQuery}`}
                onClick={onClose}
                className="px-3.5 py-2 rounded-xl bg-white/15 hover:bg-white/25 text-white text-xs font-black flex items-center gap-1.5 transition-all"
              >
                <span>Open in Manage Bookings</span>
                <ArrowUpRight size={14} />
              </a>
            )}
            <button
              type="button"
              aria-label="Close detail modal"
              onClick={onClose}
              className="w-9 h-9 rounded-full bg-white/15 hover:bg-white/25 text-white flex items-center justify-center transition-colors"
            >
              <X size={18} />
            </button>
          </div>
        </div>

        {/* Single Booking Detail View */}
        {activeSingle ? (
          <div className="p-6 overflow-y-auto space-y-5 text-xs">
            <div className="grid grid-cols-1 md:grid-cols-3 gap-4">
              <div className="bg-slate-50 border border-slate-200 rounded-2xl p-4 space-y-2">
                <p className="text-[10px] font-black uppercase tracking-widest text-slate-400">Schedule & Venue</p>
                <p className="font-black text-sm text-slate-900 flex items-center gap-1.5">
                  <Building2 size={14} className="text-[#268053]" /> {activeSingle.venue_name}
                </p>
                <p className="text-slate-700 font-bold flex items-center gap-1.5">
                  <Calendar size={13} className="text-slate-400" />
                  {activeSingle.start_date === activeSingle.end_date
                    ? activeSingle.start_date
                    : `${activeSingle.start_date} – ${activeSingle.end_date}`}
                </p>
                {(activeSingle.start_time || activeSingle.end_time) && (
                  <p className="text-slate-600 flex items-center gap-1.5">
                    <Clock size={13} className="text-slate-400" />
                    {activeSingle.start_time || '08:30'} – {activeSingle.end_time || '17:30'}
                    {activeSingle.period_hours !== undefined && ` (${activeSingle.period_hours}h in period)`}
                  </p>
                )}
                <p className="text-[11px] font-black uppercase text-[#268053] pt-1">
                  Status: {activeSingle.status.replace(/_/g, ' ')}
                </p>
              </div>

              <div className="bg-slate-50 border border-slate-200 rounded-2xl p-4 space-y-2">
                <p className="text-[10px] font-black uppercase tracking-widest text-slate-400">Organizer & Participation</p>
                <p className="font-bold text-slate-900">{activeSingle.organizer_name}</p>
                {activeSingle.organizer_email && (
                  <p className="text-slate-500">{activeSingle.organizer_email}</p>
                )}
                <p className="text-slate-700 font-semibold">
                  {activeSingle.department}
                  {activeSingle.booking_type && (
                    <span
                      className={`ml-1.5 px-1.5 py-0.5 rounded text-[9px] font-black uppercase ${
                        activeSingle.booking_type === 'internal'
                          ? 'bg-emerald-100 text-emerald-700'
                          : 'bg-blue-100 text-blue-700'
                      }`}
                    >
                      {activeSingle.booking_type}
                    </span>
                  )}
                </p>
                <p className="text-slate-800 font-black flex items-center gap-1.5 pt-1">
                  <Users size={13} className="text-blue-600" />
                  {activeSingle.participant_count.toLocaleString()} participants
                  {activeSingle.venue_capacity > 0 &&
                    ` (${activeSingle.capacity_utilization_pct}% of ${activeSingle.venue_capacity} capacity)`}
                </p>
              </div>

              <div className="bg-emerald-50/70 border border-emerald-200 rounded-2xl p-4 space-y-2">
                <p className="text-[10px] font-black uppercase tracking-widest text-emerald-700">Financial Summary</p>
                <div className="flex justify-between">
                  <span className="text-slate-600">Booking Total:</span>
                  <span className="font-bold text-slate-900">{formatEtb(activeSingle.booking_total)}</span>
                </div>
                <div className="flex justify-between">
                  <span className="text-slate-600">Period Projected:</span>
                  <span className="font-bold text-slate-900">{formatEtb(activeSingle.period_projected)}</span>
                </div>
                <div className="flex justify-between">
                  <span className="text-emerald-700 font-bold">Period Collected:</span>
                  <span className="font-black text-[#268053]">{formatEtb(activeSingle.period_collected)}</span>
                </div>
                <div className="flex justify-between">
                  <span className="text-amber-700 font-bold">Period Outstanding:</span>
                  <span className="font-black text-amber-700">{formatEtb(activeSingle.period_outstanding)}</span>
                </div>
              </div>
            </div>

            <div className="flex justify-end pt-2 border-t border-slate-100">
              <a
                href={`#/manage-bookings?tab=all&q=${encodeURIComponent(activeSingle.ref_id)}`}
                onClick={onClose}
                className="px-4 py-2 rounded-xl bg-[#268053] hover:bg-[#1b5e3a] text-white font-bold text-xs inline-flex items-center gap-1.5"
              >
                <span>Open in Manage Bookings</span>
                <ArrowUpRight size={14} />
              </a>
            </div>
          </div>
        ) : config.kind === 'bookings' ? (
          <>
            {/* Search & Summary Strip */}
            <div className="px-6 py-4 border-b border-slate-100 bg-slate-50/60 space-y-3 shrink-0">
              <div className="relative">
                <Search className="w-4 h-4 text-slate-400 absolute left-3 top-1/2 -translate-y-1/2" />
                <input
                  type="text"
                  value={search}
                  onChange={(e) => setSearch(e.target.value)}
                  placeholder="Search bookings by ref ID, event, venue, department, organizer, or status..."
                  className="w-full pl-9 pr-3 py-2 text-xs font-bold bg-white border border-slate-200 rounded-xl outline-none focus:ring-2 focus:ring-[#268053]/20 focus:border-[#268053]"
                />
              </div>
              <div className="flex flex-wrap gap-3 text-xs">
                <div className="px-3 py-1.5 rounded-lg bg-white border border-slate-200 font-bold text-slate-700 flex items-center gap-1.5">
                  <Layers size={13} className="text-[#268053]" />
                  {filteredBookings.length} booking(s)
                </div>
                <div className="px-3 py-1.5 rounded-lg bg-white border border-slate-200 font-bold text-slate-700 flex items-center gap-1.5">
                  <Clock size={13} className="text-blue-600" />
                  {filteredBookings.reduce((s, b) => s + (b.period_hours || 0), 0).toFixed(1)}h booked
                </div>
                <div className="px-3 py-1.5 rounded-lg bg-white border border-slate-200 font-bold text-slate-700 flex items-center gap-1.5">
                  <Users size={13} className="text-indigo-600" />
                  {filteredBookings.reduce((s, b) => s + (b.participant_count || 0), 0).toLocaleString()} participants
                </div>
                <div className="px-3 py-1.5 rounded-lg bg-emerald-50 border border-emerald-200 font-black text-[#268053] flex items-center gap-1.5">
                  <Banknote size={13} />
                  Col: {formatEtb(filteredBookings.reduce((s, b) => s + (b.period_collected || 0), 0))}
                </div>
              </div>
            </div>

            <div className="overflow-auto flex-1">
              <table className="w-full text-left text-xs">
                <thead className="bg-slate-50 text-[10px] font-black uppercase tracking-wider text-slate-500 border-b border-slate-200 sticky top-0">
                  <tr>
                    <th className="px-4 py-3">Ref ID</th>
                    <th className="px-4 py-3">Event & Department</th>
                    <th className="px-4 py-3">Venue</th>
                    <th className="px-4 py-3">Dates & Hours</th>
                    <th className="px-4 py-3">Status</th>
                    <th className="px-4 py-3 text-right">Participants</th>
                    <th className="px-4 py-3 text-right">Collected / Total</th>
                  </tr>
                </thead>
                <tbody className="divide-y divide-slate-100">
                  {filteredBookings.length === 0 ? (
                    <tr>
                      <td colSpan={7} className="px-4 py-12 text-center text-slate-400">
                        No matching bookings found.
                      </td>
                    </tr>
                  ) : (
                    filteredBookings.map((b) => (
                      <tr
                        key={b.booking_id}
                        onClick={() => setInspectedBooking(b)}
                        className="hover:bg-emerald-50/40 cursor-pointer transition-colors"
                      >
                        <td className="px-4 py-2.5 font-mono font-bold text-[#268053]">{b.ref_id}</td>
                        <td className="px-4 py-2.5">
                          <p className="font-bold text-slate-900">
                            {b.event_title}
                            {b.is_override && (
                              <span className="ml-1.5 px-1.5 py-0.5 rounded bg-orange-100 text-orange-800 border border-orange-300 text-[9px] font-black uppercase">
                                Override Booking
                              </span>
                            )}
                          </p>
                          <p className="text-[10px] text-slate-500">
                            {b.department} &bull; {b.organizer_name}
                          </p>
                        </td>
                        <td className="px-4 py-2.5 text-slate-700 font-medium">{b.venue_name}</td>
                        <td className="px-4 py-2.5 text-slate-600 whitespace-nowrap">
                          {b.start_date === b.end_date ? b.start_date : `${b.start_date} – ${b.end_date}`}
                          {b.period_hours !== undefined && b.period_hours > 0 && (
                            <span className="block text-[10px] text-slate-400">{b.period_hours}h in period</span>
                          )}
                        </td>
                        <td className="px-4 py-2.5 uppercase text-[10px] font-black text-slate-600">
                          {b.status.replace(/_/g, ' ')}
                        </td>
                        <td className="px-4 py-2.5 text-right font-bold text-slate-800">
                          {b.participant_count.toLocaleString()}
                        </td>
                        <td className="px-4 py-2.5 text-right">
                          <span className="font-black text-[#268053]">{formatEtb(b.period_collected)}</span>
                          <span className="block text-[10px] text-slate-400">of {formatEtb(b.booking_total)}</span>
                        </td>
                      </tr>
                    ))
                  )}
                </tbody>
              </table>
            </div>
          </>
        ) : config.kind === 'venues' ? (
          <>
            <div className="px-6 py-4 border-b border-slate-100 bg-slate-50/60 shrink-0">
              <div className="relative">
                <Search className="w-4 h-4 text-slate-400 absolute left-3 top-1/2 -translate-y-1/2" />
                <input
                  type="text"
                  value={search}
                  onChange={(e) => setSearch(e.target.value)}
                  placeholder="Filter venues..."
                  className="w-full pl-9 pr-3 py-2 text-xs font-bold bg-white border border-slate-200 rounded-xl outline-none"
                />
              </div>
            </div>
            <div className="overflow-auto flex-1">
              <table className="w-full text-left text-xs">
                <thead className="bg-slate-50 text-[10px] font-black uppercase text-slate-500 border-b border-slate-200 sticky top-0">
                  <tr>
                    <th className="px-4 py-3">Venue</th>
                    <th className="px-4 py-3 text-right">Bookings</th>
                    <th className="px-4 py-3 text-right">Booked / Avail Hrs</th>
                    <th className="px-4 py-3 text-right">Occupancy</th>
                    <th className="px-4 py-3 text-right">Avg / Peak Cap Fill</th>
                    <th className="px-4 py-3 text-right">Availability</th>
                  </tr>
                </thead>
                <tbody className="divide-y divide-slate-100">
                  {filteredVenues.map((v) => (
                    <tr
                      key={v.venue_id}
                      onClick={() => onSelectVenue?.(v)}
                      className="hover:bg-emerald-50/40 cursor-pointer transition-colors"
                    >
                      <td className="px-4 py-3">
                        <p className="font-bold text-slate-900">{v.venue_name}</p>
                        <p className="text-[10px] text-slate-400">{v.venue_type} &bull; Cap {v.capacity}</p>
                      </td>
                      <td className="px-4 py-3 text-right font-bold">{v.booking_count}</td>
                      <td className="px-4 py-3 text-right">
                        {v.booked_hours}h / {v.available_hours}h ({v.booked_days}d)
                      </td>
                      <td className="px-4 py-3 text-right font-black text-[#268053]">{v.occupancy_rate_pct}%</td>
                      <td className="px-4 py-3 text-right font-bold text-blue-700">
                        {v.capacity_utilization_pct}% / {v.peak_capacity_pct}%
                      </td>
                      <td className="px-4 py-3 text-right font-bold">{v.availability_pct}%</td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
          </>
        ) : config.kind === 'downtime' ? (
          <div className="p-6 overflow-y-auto space-y-3 flex-1">
            {filteredVenues.map((v) => (
              <div
                key={v.venue_id}
                onClick={() => onSelectVenue?.(v)}
                className="p-4 rounded-2xl border border-slate-200 hover:border-[#268053]/40 bg-slate-50/60 hover:bg-white cursor-pointer transition-all"
              >
                <div className="flex flex-wrap items-center justify-between gap-2 mb-2">
                  <div>
                    <h4 className="text-sm font-black text-slate-900">{v.venue_name}</h4>
                    <p className="text-[11px] text-slate-500">{v.venue_type} &bull; Cleaning Window: {v.cleaning_window}</p>
                  </div>
                  <div className="flex items-center gap-2">
                    {v.operational_status === 'out_of_order' ? (
                      <span className="px-2.5 py-1 rounded-full text-[10px] font-black uppercase bg-rose-100 text-rose-700">
                        Out of Order
                      </span>
                    ) : (
                      <span className="px-2.5 py-1 rounded-full text-[10px] font-black uppercase bg-emerald-100 text-emerald-700 inline-flex items-center gap-1">
                        <CheckCircle2 size={11} /> Vacant ({v.availability_pct}% Avail.)
                      </span>
                    )}
                  </div>
                </div>
                <div className="grid grid-cols-2 sm:grid-cols-4 gap-2 text-xs mt-2">
                  <div className="bg-white rounded-xl p-2.5 border border-slate-200/70">
                    <span className="text-[10px] font-bold uppercase text-slate-400 block">Available Operating</span>
                    <span className="font-black text-slate-900">{v.available_hours}h</span>
                  </div>
                  <div className="bg-white rounded-xl p-2.5 border border-slate-200/70">
                    <span className="text-[10px] font-bold uppercase text-slate-400 block">Cleaning Downtime</span>
                    <span className="font-black text-slate-700">{v.cleaning_hours}h</span>
                  </div>
                  <div className="bg-white rounded-xl p-2.5 border border-slate-200/70">
                    <span className="text-[10px] font-bold uppercase text-slate-400 block">Maint. Exceptions</span>
                    <span className="font-black text-amber-700">{v.maintenance_hours}h ({v.maintenance_events_count})</span>
                  </div>
                  <div className="bg-white rounded-xl p-2.5 border border-slate-200/70">
                    <span className="text-[10px] font-bold uppercase text-slate-400 block">Out-of-Order Hrs</span>
                    <span className="font-black text-rose-700">{v.out_of_order_hours}h</span>
                  </div>
                </div>
                {v.maintenance_dates.length > 0 && (
                  <div className="mt-2 pt-2 border-t border-slate-200/60 flex flex-wrap gap-1.5">
                    <span className="text-[10px] font-black uppercase text-amber-700 flex items-center gap-1 mr-1">
                      <Wrench size={11} /> Maintenance Windows:
                    </span>
                    {v.maintenance_dates.map((md, idx) => (
                      <span key={idx} className="px-2 py-0.5 rounded bg-amber-50 border border-amber-200 text-[10px] font-bold text-amber-800">
                        {md.date} ({md.start_time}–{md.end_time}, {md.hours}h)
                      </span>
                    ))}
                  </div>
                )}
              </div>
            ))}
          </div>
        ) : (
          <div className="p-6 overflow-y-auto space-y-5 flex-1">
            <table className="w-full text-left text-xs">
              <thead className="bg-slate-50 text-[10px] font-black uppercase text-slate-500 border-b border-slate-200">
                <tr>
                  <th className="px-4 py-3">Period Segment</th>
                  <th className="px-4 py-3 text-right">Bookings</th>
                  <th className="px-4 py-3 text-right">Collected</th>
                  <th className="px-4 py-3 text-right">Outstanding</th>
                  <th className="px-4 py-3 text-right">Projected</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-slate-100">
                {config.timeline.map((row) => (
                  <tr key={row.key}>
                    <td className="px-4 py-2.5 font-bold text-slate-900">{row.label}</td>
                    <td className="px-4 py-2.5 text-right font-bold">{row.bookings}</td>
                    <td className="px-4 py-2.5 text-right font-black text-[#268053]">{formatEtb(row.collected)}</td>
                    <td className="px-4 py-2.5 text-right font-bold text-amber-700">{formatEtb(row.outstanding)}</td>
                    <td className="px-4 py-2.5 text-right font-black text-slate-900">{formatEtb(row.projected)}</td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        )}
      </div>
    </div>
  );
}
