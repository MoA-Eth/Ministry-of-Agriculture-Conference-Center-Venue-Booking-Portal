import { useState, useEffect, useMemo } from 'react';
import { useApp } from '@/lib/app-context';
import { Booking, DailySchedule } from '@/lib/types';
import { format, addDays, differenceInCalendarDays, parseISO } from 'date-fns';
import {
  CalendarCog,
  Clock,
  Calendar,
  X,
  AlertCircle,
  Sparkles,
  Building,
  RotateCcw,
  ChevronDown,
  ChevronUp,
} from 'lucide-react';
import { Button } from './ui/button';

interface ExtendReservationModalProps {
  booking: Booking | null;
  isOpen: boolean;
  onClose: () => void;
  onSuccess?: () => void;
}

const buildDateRangeList = (startStr: string, endStr: string): string[] => {
  if (!startStr || !endStr || endStr < startStr) return [];
  const dates: string[] = [];
  let cur = parseISO(startStr);
  const end = parseISO(endStr);
  while (cur <= end && dates.length < 60) {
    dates.push(format(cur, 'yyyy-MM-dd'));
    cur = addDays(cur, 1);
  }
  return dates;
};

const normalizeSchedules = (
  existing: DailySchedule[],
  startDate: string,
  endDate: string,
  defaultStartTime: string,
  defaultEndTime: string
): DailySchedule[] => {
  const dates = buildDateRangeList(startDate, endDate);
  const byDate = new Map(existing.map((ds) => [ds.date, ds]));
  return dates.map((d) => {
    const prev = byDate.get(d);
    if (prev) {
      return {
        date: d,
        startTime: prev.allDay ? '08:30' : (prev.startTime || defaultStartTime),
        endTime: prev.allDay ? '17:30' : (prev.endTime || defaultEndTime),
        allDay: Boolean(prev.allDay),
      };
    }
    return {
      date: d,
      startTime: defaultStartTime,
      endTime: defaultEndTime,
      allDay: false,
    };
  });
};

export default function ExtendReservationModal({
  booking,
  isOpen,
  onClose,
  onSuccess,
}: ExtendReservationModalProps) {
  const { amendBookingDates, venues, toEthTime } = useApp();

  const [newStartDate, setNewStartDate] = useState<string>('');
  const [newEndDate, setNewEndDate] = useState<string>('');
  const [newStartTime, setNewStartTime] = useState<string>('');
  const [newEndTime, setNewEndTime] = useState<string>('');
  const [dailySchedules, setDailySchedules] = useState<DailySchedule[]>([]);
  const [showPerDayEditor, setShowPerDayEditor] = useState(false);
  const [reason, setReason] = useState<string>('');
  const [isSubmitting, setIsSubmitting] = useState(false);
  const [errorMsg, setErrorMsg] = useState<string | null>(null);

  const origStartDate = booking?.startDate || booking?.start_date || '';
  const origEndDate = booking?.endDate || booking?.end_date || origStartDate;
  const origStartTime = (booking?.startTime || booking?.start_time || '08:30').slice(0, 5);
  const origEndTime = (booking?.endTime || booking?.end_time || '17:30').slice(0, 5);
  const origSchedules = useMemo<DailySchedule[]>(() => {
    if (!booking?.dailySchedules || !Array.isArray(booking.dailySchedules)) return [];
    return booking.dailySchedules.map((ds) => ({
      date: ds.date,
      startTime: ds.allDay ? '08:30' : (ds.startTime || origStartTime),
      endTime: ds.allDay ? '17:30' : (ds.endTime || origEndTime),
      allDay: Boolean(ds.allDay),
    }));
  }, [booking, origStartTime, origEndTime]);

  useEffect(() => {
    if (booking) {
      setNewStartDate(origStartDate);
      setNewEndDate(origEndDate);
      setNewStartTime(origStartTime);
      setNewEndTime(origEndTime);
      setDailySchedules(
        origSchedules.length > 0
          ? normalizeSchedules(origSchedules, origStartDate, origEndDate, origStartTime, origEndTime)
          : []
      );
      setShowPerDayEditor(false);
      setReason('');
      setErrorMsg(null);
    }
  }, [booking, isOpen, origStartDate, origEndDate, origStartTime, origEndTime, origSchedules]);

  // Keep dailySchedules synchronized whenever the date range changes
  useEffect(() => {
    if (!newStartDate || !newEndDate || newEndDate < newStartDate) return;
    if (dailySchedules.length === 0 && !showPerDayEditor) return;
    setDailySchedules((prev) =>
      normalizeSchedules(prev, newStartDate, newEndDate, newStartTime || '08:30', newEndTime || '17:30')
    );
  }, [newStartDate, newEndDate, showPerDayEditor]);

  const venue = venues.find((v) => v.id?.toString() === (booking?.venueId || booking?.venue)?.toString());

  const { prevDays, newDays, dayDiff, prevTotal, estimatedTotal, priceDiff, dailyRate } = useMemo(() => {
    const pDays =
      origStartDate && origEndDate && origEndDate >= origStartDate
        ? Math.max(1, differenceInCalendarDays(parseISO(origEndDate), parseISO(origStartDate)) + 1)
        : 1;
    const nDays =
      newStartDate && newEndDate && newEndDate >= newStartDate
        ? Math.max(1, differenceInCalendarDays(parseISO(newEndDate), parseISO(newStartDate)) + 1)
        : pDays;
    const diff = nDays - pDays;
    const rate = Number(booking?.venueDailyRate || 0) > 0
      ? Number(booking?.venueDailyRate)
      : Number(venue?.price || 0);
    const pTotal = Number(booking?.totalPrice ?? booking?.total_price ?? 0);
    const pDiff = rate > 0 ? rate * diff : 0;
    const eTotal = rate > 0 && diff !== 0 ? Math.max(0, pTotal + pDiff) : pTotal;
    return {
      prevDays: pDays,
      newDays: nDays,
      dayDiff: diff,
      prevTotal: pTotal,
      estimatedTotal: eTotal,
      priceDiff: pDiff,
      dailyRate: rate,
    };
  }, [origStartDate, origEndDate, newStartDate, newEndDate, booking, venue]);

  if (!isOpen || !booking) return null;

  const shiftDate = (dateStr: string, delta: number): string => {
    try {
      return format(addDays(parseISO(dateStr), delta), 'yyyy-MM-dd');
    } catch {
      return dateStr;
    }
  };

  const shiftTime = (timeStr: string, deltaMinutes: number): string => {
    const [h, m] = (timeStr || '08:30').split(':').map(Number);
    const total = Math.max(0, Math.min(23 * 60 + 59, (h || 0) * 60 + (m || 0) + deltaMinutes));
    const nh = Math.floor(total / 60).toString().padStart(2, '0');
    const nm = (total % 60).toString().padStart(2, '0');
    return `${nh}:${nm}`;
  };

  const applyQuickPreset = (
    type: 'endPlus1' | 'endPlus2' | 'endMinus1' | 'startMinus1' | 'startPlus1' | 'endPlus1h' | 'endMinus1h' | 'reset'
  ) => {
    setErrorMsg(null);
    if (type === 'endPlus1') {
      setNewEndDate(shiftDate(newEndDate || origEndDate, 1));
    } else if (type === 'endPlus2') {
      setNewEndDate(shiftDate(newEndDate || origEndDate, 2));
    } else if (type === 'endMinus1') {
      const candidate = shiftDate(newEndDate || origEndDate, -1);
      if (candidate >= newStartDate) setNewEndDate(candidate);
    } else if (type === 'startMinus1') {
      setNewStartDate(shiftDate(newStartDate || origStartDate, -1));
    } else if (type === 'startPlus1') {
      const candidate = shiftDate(newStartDate || origStartDate, 1);
      if (candidate <= newEndDate) setNewStartDate(candidate);
    } else if (type === 'endPlus1h') {
      const nextTime = shiftTime(newEndTime || origEndTime, 60);
      setNewEndTime(nextTime);
      if (dailySchedules.length === 1) {
        setDailySchedules((prev) => prev.map((d) => ({ ...d, endTime: nextTime, allDay: false })));
      }
    } else if (type === 'endMinus1h') {
      const nextTime = shiftTime(newEndTime || origEndTime, -60);
      if (newStartDate !== newEndDate || nextTime > newStartTime) {
        setNewEndTime(nextTime);
        if (dailySchedules.length === 1) {
          setDailySchedules((prev) => prev.map((d) => ({ ...d, endTime: nextTime, allDay: false })));
        }
      }
    } else if (type === 'reset') {
      setNewStartDate(origStartDate);
      setNewEndDate(origEndDate);
      setNewStartTime(origStartTime);
      setNewEndTime(origEndTime);
      setDailySchedules(
        origSchedules.length > 0
          ? normalizeSchedules(origSchedules, origStartDate, origEndDate, origStartTime, origEndTime)
          : []
      );
    }
  };

  const updatePerDayField = (index: number, field: keyof DailySchedule, value: string | boolean) => {
    setErrorMsg(null);
    setDailySchedules((prev) => {
      const copy = [...prev];
      if (field === 'allDay') {
        const checked = Boolean(value);
        copy[index] = {
          ...copy[index],
          allDay: checked,
          startTime: checked ? '08:30' : copy[index].startTime,
          endTime: checked ? '17:30' : copy[index].endTime,
        };
      } else {
        copy[index] = { ...copy[index], [field]: value, allDay: false };
      }
      return copy;
    });
  };

  const togglePerDayEditor = () => {
    if (!showPerDayEditor && dailySchedules.length === 0 && newStartDate && newEndDate && newEndDate >= newStartDate) {
      setDailySchedules(
        normalizeSchedules([], newStartDate, newEndDate, newStartTime || '08:30', newEndTime || '17:30')
      );
    }
    setShowPerDayEditor((v) => !v);
  };

  const handleConfirm = async () => {
    setErrorMsg(null);

    if (!newStartDate || !newEndDate) {
      setErrorMsg('Please specify both a start date and an end date.');
      return;
    }

    if (newEndDate < newStartDate) {
      setErrorMsg(`End date (${newEndDate}) cannot be earlier than start date (${newStartDate}).`);
      return;
    }

    if (newStartDate === newEndDate && newStartTime && newEndTime && newEndTime <= newStartTime) {
      setErrorMsg('End time must be after start time for single-day bookings.');
      return;
    }

    const activeSchedules =
      dailySchedules.length > 0
        ? normalizeSchedules(dailySchedules, newStartDate, newEndDate, newStartTime || '08:30', newEndTime || '17:30')
        : undefined;

    if (activeSchedules) {
      for (const ds of activeSchedules) {
        if (!ds.startTime || !ds.endTime || ds.endTime <= ds.startTime) {
          setErrorMsg(`End time must be after start time on ${ds.date}.`);
          return;
        }
      }
    }

    const schedulesChanged =
      JSON.stringify(activeSchedules || []) !== JSON.stringify(origSchedules || []);
    const hasChanged =
      newStartDate !== origStartDate ||
      newEndDate !== origEndDate ||
      newStartTime !== origStartTime ||
      newEndTime !== origEndTime ||
      schedulesChanged;

    if (!hasChanged) {
      setErrorMsg('Please modify at least one date, time, or daily schedule entry before saving.');
      return;
    }

    setIsSubmitting(true);
    try {
      await amendBookingDates(booking.id, {
        newStartDate,
        newEndDate,
        newStartTime,
        newEndTime,
        dailySchedules: activeSchedules,
        reason: reason.trim() || undefined,
      });
      if (onSuccess) onSuccess();
      onClose();
    } catch (err: any) {
      setErrorMsg(err.message || 'Failed to amend booking dates.');
    } finally {
      setIsSubmitting(false);
    }
  };

  const canReduceEnd = Boolean(newStartDate && newEndDate && newEndDate > newStartDate);
  const canMoveStartForward = Boolean(newStartDate && newEndDate && newStartDate < newEndDate);

  return (
    <div
      className="fixed inset-0 z-[120] bg-black/60 backdrop-blur-sm flex items-center justify-center p-4 animate-in fade-in duration-200"
      onClick={onClose}
    >
      <div
        className="bg-white rounded-3xl max-w-xl w-full shadow-2xl overflow-hidden border border-slate-100 animate-in zoom-in-95 duration-200"
        onClick={(e) => e.stopPropagation()}
      >
        {/* Header */}
        <div className="bg-gradient-to-r from-[#111827] via-[#1b5e3a] to-[#268053] p-6 text-white relative">
          <button
            onClick={onClose}
            className="absolute top-5 right-5 w-8 h-8 rounded-full bg-white/10 hover:bg-white/20 text-white flex items-center justify-center transition-colors"
            aria-label="Close"
          >
            <X size={18} />
          </button>
          <div className="flex items-center gap-2 mb-2">
            <span className="p-1.5 rounded-lg bg-emerald-500/20 text-emerald-300 border border-emerald-400/30">
              <CalendarCog size={16} />
            </span>
            <span className="text-[10px] font-black uppercase tracking-widest text-emerald-200">
              Event Management &bull; Date Amendment
            </span>
          </div>
          <h2 className="text-xl font-bold tracking-tight text-white line-clamp-1">
            Amend Booking Dates
          </h2>
          <p className="text-xs text-emerald-100/80 mt-1 line-clamp-1">
            MOA-BKG-{booking.id} &bull; {booking.eventTitle}
          </p>
        </div>

        {/* Content */}
        <div className="p-6 space-y-5 max-h-[75vh] overflow-y-auto custom-scrollbar">
          {/* Current schedule banner */}
          <div className="bg-slate-50 border border-slate-200/80 rounded-2xl p-4">
            <div className="flex items-center justify-between text-[10px] font-black uppercase tracking-wider text-slate-400 mb-2">
              <span>Current Reservation ({prevDays} {prevDays === 1 ? 'Day' : 'Days'})</span>
              <span className="font-mono text-slate-600">MOA-BKG-{booking.id}</span>
            </div>
            <div className="grid grid-cols-2 gap-3 text-xs">
              <div className="bg-white p-2.5 rounded-xl border border-slate-200/60">
                <span className="text-[9px] font-bold text-slate-400 uppercase tracking-tight block mb-0.5">
                  Current Start
                </span>
                <span className="font-bold text-slate-800 flex items-center gap-1">
                  <Calendar size={12} className="text-[#268053]" />
                  {origStartDate} &bull; {toEthTime(origStartTime)}
                </span>
              </div>
              <div className="bg-white p-2.5 rounded-xl border border-slate-200/60">
                <span className="text-[9px] font-bold text-slate-400 uppercase tracking-tight block mb-0.5">
                  Current End
                </span>
                <span className="font-bold text-slate-800 flex items-center gap-1">
                  <Clock size={12} className="text-[#268053]" />
                  {origEndDate} &bull; {toEthTime(origEndTime)}
                </span>
              </div>
            </div>
            {venue && (
              <div className="mt-2.5 pt-2 border-t border-slate-200/50 flex items-center gap-1.5 text-xs text-slate-600 font-bold">
                <Building size={12} className="text-slate-400" />
                <span>Facility: {venue.name}</span>
              </div>
            )}
          </div>

          {/* Error Message */}
          {errorMsg && (
            <div className="p-3 rounded-xl bg-rose-50 border border-rose-200 text-rose-800 text-xs font-medium flex items-start gap-2 animate-in fade-in">
              <AlertCircle size={16} className="text-rose-600 shrink-0 mt-0.5" />
              <span className="flex-1 leading-snug">{errorMsg}</span>
            </div>
          )}

          {/* Quick Amendment Presets */}
          <div>
            <div className="flex items-center justify-between mb-2">
              <label className="text-[10px] font-black uppercase tracking-widest text-slate-400">
                Quick Extend / Reduce Presets
              </label>
              <button
                type="button"
                onClick={() => applyQuickPreset('reset')}
                className="text-[10px] font-bold text-slate-500 hover:text-slate-800 flex items-center gap-1"
              >
                <RotateCcw size={11} /> Reset
              </button>
            </div>
            <div className="flex flex-wrap gap-1.5">
              <button
                type="button"
                onClick={() => applyQuickPreset('endPlus1')}
                className="px-2.5 py-1.5 rounded-lg bg-emerald-50 text-emerald-800 border border-emerald-200 text-xs font-bold hover:bg-emerald-100 transition-all shadow-sm active:scale-95"
              >
                End +1 Day
              </button>
              <button
                type="button"
                onClick={() => applyQuickPreset('endPlus2')}
                className="px-2.5 py-1.5 rounded-lg bg-emerald-50 text-emerald-800 border border-emerald-200 text-xs font-bold hover:bg-emerald-100 transition-all shadow-sm active:scale-95"
              >
                End +2 Days
              </button>
              <button
                type="button"
                disabled={!canReduceEnd}
                onClick={() => applyQuickPreset('endMinus1')}
                className="px-2.5 py-1.5 rounded-lg bg-amber-50 text-amber-800 border border-amber-200 text-xs font-bold hover:bg-amber-100 transition-all shadow-sm active:scale-95 disabled:opacity-40 disabled:cursor-not-allowed"
              >
                End -1 Day
              </button>
              <button
                type="button"
                onClick={() => applyQuickPreset('startMinus1')}
                className="px-2.5 py-1.5 rounded-lg bg-emerald-50 text-emerald-800 border border-emerald-200 text-xs font-bold hover:bg-emerald-100 transition-all shadow-sm active:scale-95"
              >
                Start -1 Day
              </button>
              <button
                type="button"
                disabled={!canMoveStartForward}
                onClick={() => applyQuickPreset('startPlus1')}
                className="px-2.5 py-1.5 rounded-lg bg-amber-50 text-amber-800 border border-amber-200 text-xs font-bold hover:bg-amber-100 transition-all shadow-sm active:scale-95 disabled:opacity-40 disabled:cursor-not-allowed"
              >
                Start +1 Day
              </button>
              <button
                type="button"
                onClick={() => applyQuickPreset('endPlus1h')}
                className="px-2.5 py-1.5 rounded-lg bg-blue-50 text-blue-800 border border-blue-200 text-xs font-bold hover:bg-blue-100 transition-all shadow-sm active:scale-95"
              >
                +1 Hour
              </button>
              <button
                type="button"
                onClick={() => applyQuickPreset('endMinus1h')}
                className="px-2.5 py-1.5 rounded-lg bg-blue-50 text-blue-800 border border-blue-200 text-xs font-bold hover:bg-blue-100 transition-all shadow-sm active:scale-95"
              >
                -1 Hour
              </button>
            </div>
          </div>

          {/* Amended Start & End Date Inputs */}
          <div className="grid grid-cols-1 sm:grid-cols-2 gap-4">
            <div>
              <label className="text-[10px] font-black uppercase tracking-widest text-slate-500 block mb-1.5">
                Amended Start Date
              </label>
              <input
                type="date"
                aria-label="Amended Start Date"
                value={newStartDate}
                onChange={(e) => {
                  const val = e.target.value;
                  setNewStartDate(val);
                  if (newEndDate && val > newEndDate) {
                    setNewEndDate(val);
                  }
                  setErrorMsg(null);
                }}
                className="w-full text-xs sm:text-sm font-bold text-slate-800 bg-white border border-slate-300 rounded-xl px-3 py-2.5 focus:outline-none focus:ring-2 focus:ring-[#268053]/20 focus:border-[#268053] shadow-sm"
              />
            </div>

            <div>
              <label className="text-[10px] font-black uppercase tracking-widest text-slate-500 block mb-1.5">
                Amended End Date
              </label>
              <input
                type="date"
                aria-label="Amended End Date"
                min={newStartDate}
                value={newEndDate}
                onChange={(e) => {
                  setNewEndDate(e.target.value);
                  setErrorMsg(null);
                }}
                className="w-full text-xs sm:text-sm font-bold text-slate-800 bg-white border border-slate-300 rounded-xl px-3 py-2.5 focus:outline-none focus:ring-2 focus:ring-[#268053]/20 focus:border-[#268053] shadow-sm"
              />
            </div>

            <div>
              <label className="text-[10px] font-black uppercase tracking-widest text-slate-500 block mb-1.5">
                Daily Start Time
              </label>
              <input
                type="time"
                aria-label="Daily Start Time"
                value={newStartTime}
                onChange={(e) => {
                  const val = e.target.value;
                  setNewStartTime(val);
                  if (dailySchedules.length === 1) {
                    setDailySchedules((prev) => prev.map((d) => ({ ...d, startTime: val, allDay: false })));
                  }
                  setErrorMsg(null);
                }}
                className="w-full text-xs sm:text-sm font-bold text-slate-800 bg-white border border-slate-300 rounded-xl px-3 py-2.5 focus:outline-none focus:ring-2 focus:ring-[#268053]/20 focus:border-[#268053] shadow-sm"
              />
            </div>

            <div>
              <label className="text-[10px] font-black uppercase tracking-widest text-slate-500 block mb-1.5">
                Daily End Time
              </label>
              <input
                type="time"
                aria-label="Daily End Time"
                value={newEndTime}
                onChange={(e) => {
                  const val = e.target.value;
                  setNewEndTime(val);
                  if (dailySchedules.length === 1) {
                    setDailySchedules((prev) => prev.map((d) => ({ ...d, endTime: val, allDay: false })));
                  }
                  setErrorMsg(null);
                }}
                className="w-full text-xs sm:text-sm font-bold text-slate-800 bg-white border border-slate-300 rounded-xl px-3 py-2.5 focus:outline-none focus:ring-2 focus:ring-[#268053]/20 focus:border-[#268053] shadow-sm"
              />
            </div>
          </div>

          {/* Per-day schedule editor toggle */}
          {newStartDate && newEndDate && newEndDate >= newStartDate && (
            <div className="border border-slate-200 rounded-2xl overflow-hidden">
              <button
                type="button"
                onClick={togglePerDayEditor}
                className="w-full px-4 py-2.5 bg-slate-50 hover:bg-slate-100 flex items-center justify-between text-xs font-bold text-slate-700 transition-colors"
              >
                <span>Per-Day Schedule ({newDays} {newDays === 1 ? 'Day' : 'Days'})</span>
                {showPerDayEditor ? <ChevronUp size={15} /> : <ChevronDown size={15} />}
              </button>

              {showPerDayEditor && (
                <div className="p-3 bg-white space-y-2 max-h-48 overflow-y-auto custom-scrollbar border-t border-slate-100">
                  {dailySchedules.map((ds, idx) => (
                    <div
                      key={ds.date}
                      className="flex flex-wrap items-center justify-between gap-2 bg-slate-50 px-3 py-2 rounded-xl border border-slate-200/70 text-xs"
                    >
                      <span className="font-bold text-slate-700 min-w-[92px]">{ds.date}</span>
                      <div className="flex items-center gap-2">
                        <input
                          type="time"
                          disabled={ds.allDay}
                          value={ds.startTime}
                          onChange={(e) => updatePerDayField(idx, 'startTime', e.target.value)}
                          className="text-xs font-bold bg-white border border-slate-200 rounded-lg px-2 py-1 disabled:opacity-50"
                        />
                        <span className="text-slate-400">–</span>
                        <input
                          type="time"
                          disabled={ds.allDay}
                          value={ds.endTime}
                          onChange={(e) => updatePerDayField(idx, 'endTime', e.target.value)}
                          className="text-xs font-bold bg-white border border-slate-200 rounded-lg px-2 py-1 disabled:opacity-50"
                        />
                        <label className="flex items-center gap-1 text-[11px] font-semibold text-slate-600 cursor-pointer ml-1">
                          <input
                            type="checkbox"
                            checked={Boolean(ds.allDay)}
                            onChange={(e) => updatePerDayField(idx, 'allDay', e.target.checked)}
                            className="rounded border-slate-300 text-[#268053]"
                          />
                          All Day
                        </label>
                      </div>
                    </div>
                  ))}
                </div>
              )}
            </div>
          )}

          {/* Impact Summary */}
          <div className="bg-slate-50 border border-slate-200 rounded-2xl p-3.5 text-xs space-y-1.5">
            <div className="flex items-center justify-between">
              <span className="font-bold text-slate-500">Duration Impact:</span>
              <span
                className={`font-black ${
                  dayDiff > 0
                    ? 'text-emerald-700'
                    : dayDiff < 0
                    ? 'text-amber-700'
                    : 'text-slate-700'
                }`}
              >
                {prevDays} {prevDays === 1 ? 'day' : 'days'} &rarr; {newDays} {newDays === 1 ? 'day' : 'days'}{' '}
                {dayDiff > 0
                  ? `(+${dayDiff} Extended)`
                  : dayDiff < 0
                  ? `(${dayDiff} Reduced)`
                  : '(Same Duration)'}
              </span>
            </div>
            {dailyRate > 0 && (
              <div className="flex items-center justify-between pt-1 border-t border-slate-200/60">
                <span className="font-bold text-slate-500">Estimated Total:</span>
                <span className="font-black text-slate-800">
                  ETB {estimatedTotal.toLocaleString(undefined, { minimumFractionDigits: 2 })}
                  {priceDiff !== 0 && (
                    <span className={`ml-1.5 text-[11px] ${priceDiff > 0 ? 'text-emerald-700' : 'text-amber-700'}`}>
                      ({priceDiff > 0 ? '+' : ''}
                      {priceDiff.toLocaleString(undefined, { minimumFractionDigits: 2 })})
                    </span>
                  )}
                </span>
              </div>
            )}
          </div>

          {/* Amendment Reason / Note */}
          <div>
            <label className="text-[10px] font-black uppercase tracking-widest text-slate-500 block mb-1.5">
              Amendment Reason <span className="text-slate-400 font-normal">(Optional note for audit log)</span>
            </label>
            <textarea
              rows={2}
              value={reason}
              onChange={(e) => setReason(e.target.value)}
              placeholder="e.g. Organizer requested shortening by 1 day, or extending conference schedule..."
              className="w-full text-xs sm:text-sm bg-white border border-slate-200 rounded-xl p-3 focus:outline-none focus:ring-2 focus:ring-[#268053]/20 focus:border-[#268053] resize-none shadow-sm"
            />
          </div>

          {/* Audit Safe Info */}
          <div className="text-[11px] text-slate-500 bg-emerald-50/50 border border-emerald-100 rounded-xl p-3 flex items-start gap-2">
            <Sparkles size={14} className="text-[#268053] shrink-0 mt-0.5" />
            <span className="leading-relaxed">
              <strong>Conflict-Free Amendment:</strong> Extending or reducing dates updates the reservation in place,
              verifies venue availability for the new period, recalculates venue fees, and preserves the original booking record.
            </span>
          </div>
        </div>

        {/* Footer */}
        <div className="bg-slate-50 p-4 sm:p-5 border-t border-slate-100 flex items-center justify-end gap-3">
          <Button
            type="button"
            variant="outline"
            disabled={isSubmitting}
            onClick={onClose}
            className="rounded-xl font-bold text-xs sm:text-sm border-slate-200 text-slate-700 hover:bg-slate-100"
          >
            Cancel
          </Button>
          <Button
            type="button"
            disabled={isSubmitting}
            onClick={handleConfirm}
            className="bg-[#268053] hover:bg-[#1b5e3a] text-white rounded-xl font-bold text-xs sm:text-sm px-5 shadow-md flex items-center gap-1.5"
          >
            {isSubmitting ? (
              <>
                <div className="w-3.5 h-3.5 border-2 border-white/30 border-t-white rounded-full animate-spin" />
                <span>Saving Amendment...</span>
              </>
            ) : (
              <>
                <CalendarCog size={15} />
                <span>Save Date Amendment</span>
              </>
            )}
          </Button>
        </div>
      </div>
    </div>
  );
}
