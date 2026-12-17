"""
Facility utilization and venue occupancy reporting engine.
"""
from collections import defaultdict
from datetime import date, datetime, time, timedelta
import calendar

from django.utils import timezone

from .models import Booking, Department, MaintenanceUpdate, Venue


INTERNAL_DEPARTMENT_CATEGORIES = {'executive_office', 'department', 'project'}


ACTIVE_BOOKING_STATUSES = {
    'pending',
    'reserved',
    'management_approved',
    'partial_paid',
    'paid',
    'confirmed',
    'approved',
    'completed',
}

APPROVED_GROUP_STATUSES = {
    'management_approved',
    'partial_paid',
    'paid',
    'confirmed',
    'approved',
}

CONFIRMED_STATUSES = {'partial_paid', 'paid', 'confirmed', 'approved', 'completed'}

DAY_NAMES = ['Mon', 'Tue', 'Wed', 'Thu', 'Fri', 'Sat', 'Sun']
OPERATING_START = time(8, 30)
OPERATING_END = time(17, 30)
OPERATING_HOURS_PER_DAY = 9.0


def _duration_hours(start_t: time, end_t: time) -> float:
    dt1 = datetime.combine(date(2000, 1, 1), start_t)
    dt2 = datetime.combine(date(2000, 1, 1), end_t)
    secs = max(0.0, (dt2 - dt1).total_seconds())
    return secs / 3600.0


def _overlap_hours(s1: time, e1: time, s2: time, e2: time) -> float:
    start_max = max(s1, s2)
    end_min = min(e1, e2)
    if end_min <= start_max:
        return 0.0
    return _duration_hours(start_max, end_min)


def _compute_booking_revenue_split(booking: Booking):
    """Return (adjusted_total, collected, outstanding) for an active booking."""
    status_key = (booking.status or 'pending').lower()
    if status_key not in ACTIVE_BOOKING_STATUSES:
        return 0.0, 0.0, 0.0

    adjusted_total = float(booking.get_adjusted_total_price())
    if status_key in ('paid', 'confirmed', 'completed'):
        return adjusted_total, adjusted_total, 0.0
    if status_key == 'partial_paid':
        collected = round(adjusted_total * 0.5, 2)
        outstanding = round(max(0.0, adjusted_total - collected), 2)
        return adjusted_total, collected, outstanding
    return adjusted_total, 0.0, adjusted_total


def _build_revenue_timeline(period: str, period_start: date, period_end: date, active_entries: list):
    """Build sub-period revenue timeline (collected vs outstanding vs projected)."""
    buckets = []
    bucket_map = {}

    if period == 'daily':
        key = period_start.strftime('%Y-%m-%d')
        bucket_map[key] = {
            'key': key,
            'label': period_start.strftime('%b %d, %Y'),
            'collected': 0.0,
            'outstanding': 0.0,
            'projected': 0.0,
            'bookings': 0,
        }
        buckets.append(bucket_map[key])
        key_for_date = lambda d: d.strftime('%Y-%m-%d')
    elif period == 'weekly':
        for i in range(7):
            d = period_start + timedelta(days=i)
            key = d.strftime('%Y-%m-%d')
            entry = {
                'key': key,
                'label': d.strftime('%a %d'),
                'collected': 0.0,
                'outstanding': 0.0,
                'projected': 0.0,
                'bookings': 0,
            }
            bucket_map[key] = entry
            buckets.append(entry)
        key_for_date = lambda d: d.strftime('%Y-%m-%d')
    elif period == 'monthly':
        last_day = period_end.day
        week_ranges = [(1, 7), (8, 14), (15, 21), (22, 28)]
        if last_day >= 29:
            week_ranges.append((29, last_day))
        for idx, (s_day, e_day) in enumerate(week_ranges, start=1):
            e_clamped = min(e_day, last_day)
            key = f"W{idx}"
            entry = {
                'key': key,
                'label': f"Wk {idx} ({s_day}–{e_clamped})",
                'collected': 0.0,
                'outstanding': 0.0,
                'projected': 0.0,
                'bookings': 0,
            }
            bucket_map[key] = entry
            buckets.append(entry)
        key_for_date = lambda d: f"W{min(5, (d.day - 1) // 7 + 1)}"
    elif period == 'custom' and (period_end - period_start).days <= 30:
        cur = period_start
        while cur <= period_end:
            key = cur.strftime('%Y-%m-%d')
            entry = {
                'key': key,
                'label': cur.strftime('%b %d'),
                'collected': 0.0,
                'outstanding': 0.0,
                'projected': 0.0,
                'bookings': 0,
            }
            bucket_map[key] = entry
            buckets.append(entry)
            cur += timedelta(days=1)
        key_for_date = lambda d: d.strftime('%Y-%m-%d')
    else:
        # quarterly, semi_annual, annual, or multi-month custom range -> monthly buckets
        cur = date(period_start.year, period_start.month, 1)
        while cur <= period_end:
            key = cur.strftime('%Y-%m')
            entry = {
                'key': key,
                'label': cur.strftime('%b') if period_start.year == period_end.year else cur.strftime('%b %Y'),
                'collected': 0.0,
                'outstanding': 0.0,
                'projected': 0.0,
                'bookings': 0,
            }
            bucket_map[key] = entry
            buckets.append(entry)
            if cur.month == 12:
                cur = date(cur.year + 1, 1, 1)
            else:
                cur = date(cur.year, cur.month + 1, 1)
        key_for_date = lambda d: d.strftime('%Y-%m')

    for entry in active_entries:
        total_b_days = entry['total_booking_days']
        per_day_col = entry['collected'] / total_b_days
        per_day_out = entry['outstanding'] / total_b_days
        per_day_proj = entry['adjusted_total'] / total_b_days
        touched = set()
        for d in entry['period_dates']:
            bk = key_for_date(d)
            if bk in bucket_map:
                bucket_map[bk]['collected'] += per_day_col
                bucket_map[bk]['outstanding'] += per_day_out
                bucket_map[bk]['projected'] += per_day_proj
                touched.add(bk)
        for bk in touched:
            bucket_map[bk]['bookings'] += 1

    for b in buckets:
        b['collected'] = round(b['collected'], 2)
        b['outstanding'] = round(b['outstanding'], 2)
        b['projected'] = round(b['projected'], 2)
    return buckets


def _build_period_comparisons(anchor: date, venue_ids: list):
    """Compare realized & projected revenue across all 6 period granularities for the anchor date."""
    period_defs = []
    for p_key in ('daily', 'weekly', 'monthly', 'quarterly', 'semi_annual', 'annual'):
        p_start, p_end, p_label = resolve_period_bounds(p_key, anchor)
        period_defs.append({
            'period': p_key,
            'label': p_label,
            'start_date': p_start,
            'end_date': p_end,
            'collected': 0.0,
            'outstanding': 0.0,
            'projected': 0.0,
            'bookings': 0,
        })

    min_start = min(pd['start_date'] for pd in period_defs)
    max_end = max(pd['end_date'] for pd in period_defs)

    comp_bookings = (
        Booking.objects.select_related('venue')
        .prefetch_related('unavailable_technical_services', 'unavailable_support_services')
        .filter(
            venue_id__in=venue_ids,
            status__in=ACTIVE_BOOKING_STATUSES,
            start_date__lte=max_end,
            end_date__gte=min_start,
        )
    )

    for cb in comp_bookings:
        intervals = _extract_intervals(cb)
        if not intervals:
            continue
        total_b_days = max(1, len(intervals))
        adj_total, collected, outstanding = _compute_booking_revenue_split(cb)
        for pd in period_defs:
            p_start, p_end = pd['start_date'], pd['end_date']
            clipped = sum(1 for d in intervals.keys() if p_start <= d <= p_end)
            if clipped > 0:
                share = clipped / total_b_days
                pd['collected'] += collected * share
                pd['outstanding'] += outstanding * share
                pd['projected'] += adj_total * share
                pd['bookings'] += 1

    return [
        {
            'period': pd['period'],
            'label': pd['label'],
            'start_date': pd['start_date'].strftime('%Y-%m-%d'),
            'end_date': pd['end_date'].strftime('%Y-%m-%d'),
            'collected': round(pd['collected'], 2),
            'outstanding': round(pd['outstanding'], 2),
            'projected': round(pd['projected'], 2),
            'bookings': pd['bookings'],
        }
        for pd in period_defs
    ]


def resolve_period_bounds(period: str, anchor: date):
    """Resolve (start_date, end_date, label) for daily/weekly/monthly/quarterly/semi_annual/annual."""
    p = (period or 'monthly').lower().strip()
    if p == 'daily':
        return anchor, anchor, anchor.strftime('%b %d, %Y')
    if p == 'weekly':
        start = anchor - timedelta(days=anchor.weekday())
        end = start + timedelta(days=6)
        return start, end, f"Week of {start.strftime('%b %d')} – {end.strftime('%b %d, %Y')}"
    if p == 'quarterly':
        quarter = (anchor.month - 1) // 3 + 1
        start_month = (quarter - 1) * 3 + 1
        end_month = start_month + 2
        start = date(anchor.year, start_month, 1)
        end = date(anchor.year, end_month, calendar.monthrange(anchor.year, end_month)[1])
        return start, end, f"Q{quarter} {anchor.year} ({start.strftime('%b')}–{end.strftime('%b')})"
    if p in ('semi_annual', 'semi-annual', 'semiannual'):
        if anchor.month <= 6:
            start = date(anchor.year, 1, 1)
            end = date(anchor.year, 6, 30)
            label = f"H1 {anchor.year} (Jan–Jun)"
        else:
            start = date(anchor.year, 7, 1)
            end = date(anchor.year, 12, 31)
            label = f"H2 {anchor.year} (Jul–Dec)"
        return start, end, label
    if p == 'annual':
        start = date(anchor.year, 1, 1)
        end = date(anchor.year, 12, 31)
        return start, end, f"Annual {anchor.year}"

    # Default: monthly
    last_day = calendar.monthrange(anchor.year, anchor.month)[1]
    start = date(anchor.year, anchor.month, 1)
    end = date(anchor.year, anchor.month, last_day)
    return start, end, anchor.strftime('%B %Y')


def _extract_intervals(booking: Booking):
    """Extract per-date (start_time, end_time) intervals for a booking."""
    from .views import BookingViewSet

    return BookingViewSet._extract_daily_intervals(
        booking.start_date,
        booking.end_date,
        booking.start_time,
        booking.end_time,
        booking.daily_schedules,
    )


def build_utilization_report(
    period: str = 'monthly',
    anchor_date: date | None = None,
    start_date_override: date | None = None,
    end_date_override: date | None = None,
    venue_id: str | None = None,
):
    anchor = anchor_date or start_date_override or timezone.localdate()
    normalized_period = (period or 'monthly').lower().strip()
    if start_date_override and end_date_override:
        period_start = start_date_override
        period_end = end_date_override
        normalized_period = 'custom' if normalized_period != 'daily' else 'daily'
        period_label = (
            period_start.strftime('%b %d, %Y')
            if period_start == period_end
            else f"{period_start.strftime('%b %d, %Y')} – {period_end.strftime('%b %d, %Y')}"
        )
    else:
        period_start, period_end, period_label = resolve_period_bounds(normalized_period, anchor)

    total_days = max(1, (period_end - period_start).days + 1)

    venues_qs = Venue.objects.all().order_by('id')
    if venue_id and str(venue_id).lower() != 'all':
        venues_qs = venues_qs.filter(id=venue_id)
    venues = list(venues_qs)
    venue_ids = [v.id for v in venues]

    # Build lookup of internal Ministry departments & projects
    internal_dept_map = {
        d.name.strip().lower(): (d.name.strip(), d.category)
        for d in Department.objects.filter(is_active=True)
        if d.category in INTERNAL_DEPARTMENT_CATEGORIES and d.name
    }

    # Fetch bookings overlapping [period_start, period_end]
    bookings_qs = (
        Booking.objects.select_related('venue', 'user', 'user__system_profile')
        .prefetch_related('unavailable_technical_services', 'unavailable_support_services')
        .filter(venue_id__in=venue_ids, start_date__lte=period_end, end_date__gte=period_start)
        .order_by('-start_date', '-created_at')
    )
    bookings = list(bookings_qs)

    # Fetch maintenance updates in period
    maintenance_qs = MaintenanceUpdate.objects.filter(
        venue_id__in=venue_ids,
        date__gte=period_start,
        date__lte=period_end,
    ).select_related('venue')
    maint_by_venue = defaultdict(list)
    for m in maintenance_qs:
        maint_by_venue[m.venue_id].append(m)

    # Initialize per-venue accumulators
    venue_stats = {}
    for v in venues:
        cleaning_daily_h = _duration_hours(v.cleaning_start, v.cleaning_end) if (v.cleaning_start and v.cleaning_end) else 0.0
        cleaning_operating_overlap = _overlap_hours(v.cleaning_start, v.cleaning_end, OPERATING_START, OPERATING_END) if (v.cleaning_start and v.cleaning_end) else 0.0
        maint_records = maint_by_venue.get(v.id, [])
        maint_total_h = sum(_duration_hours(m.start_time, m.end_time) for m in maint_records)
        maint_operating_overlap = sum(_overlap_hours(m.start_time, m.end_time, OPERATING_START, OPERATING_END) for m in maint_records)

        base_operating_h = total_days * max(0.0, OPERATING_HOURS_PER_DAY - cleaning_operating_overlap)
        is_ooo = v.status == 'out_of_order'
        available_h = 0.0 if is_ooo else max(0.0, base_operating_h - maint_operating_overlap)
        out_of_order_h = base_operating_h if is_ooo else 0.0
        downtime_h = round(maint_total_h + out_of_order_h, 2)
        availability_pct = 0.0 if is_ooo else (
            round((available_h / base_operating_h) * 100, 1) if base_operating_h > 0 else 100.0
        )

        venue_stats[v.id] = {
            'venue_id': v.id,
            'venue_name': v.name,
            'venue_type': v.type,
            'capacity': v.capacity or 0,
            'operational_status': v.status,
            'cleaning_window': f"{v.cleaning_start.strftime('%H:%M')}–{v.cleaning_end.strftime('%H:%M')}" if (v.cleaning_start and v.cleaning_end) else '06:00–08:00',
            'cleaning_hours': round(cleaning_daily_h * total_days, 2),
            'maintenance_events_count': len(maint_records),
            'maintenance_hours': round(maint_total_h, 2),
            'out_of_order_hours': round(out_of_order_h, 2),
            'maintenance_downtime_hours': downtime_h,
            'maintenance_dates': [
                {
                    'date': m.date.strftime('%Y-%m-%d'),
                    'start_time': m.start_time.strftime('%H:%M'),
                    'end_time': m.end_time.strftime('%H:%M'),
                    'hours': round(_duration_hours(m.start_time, m.end_time), 2),
                }
                for m in sorted(maint_records, key=lambda x: x.date)
            ],
            'available_hours': round(available_h, 2),
            'availability_pct': availability_pct,
            'booking_count': 0,
            'confirmed_count': 0,
            'booked_days_set': set(),
            'booked_hours': 0.0,
            'total_participants': 0,
            'max_participants': 0,
        }

    # Status summary & aggregation containers
    detailed_status_counts = defaultdict(int)
    grouped_status_counts = {
        'pending': 0,
        'approved': 0,
        'rejected': 0,
        'cancelled': 0,
        'completed': 0,
    }

    dept_stats = {}
    user_stats = {}
    participants_per_event = []

    day_of_week_stats = {i: {'day': DAY_NAMES[i], 'day_index': i, 'booking_days': 0, 'booked_hours': 0.0, 'participants': 0} for i in range(7)}
    date_stats = defaultdict(lambda: {'bookings': 0, 'booked_hours': 0.0, 'participants': 0})
    hour_slot_stats = {h: {'hour': f"{h:02d}:00", 'label': f"{h:02d}:00–{h + 1:02d}:00", 'sessions': 0} for h in range(7, 21)}
    daypart_stats = {
        'morning': {'slot': 'Morning (08:30–12:00)', 'sessions': 0},
        'afternoon': {'slot': 'Afternoon (12:00–17:30)', 'sessions': 0},
        'evening': {'slot': 'Evening (17:30+)', 'sessions': 0},
    }

    total_active_bookings = 0
    total_participants = 0
    revenue_active_entries = []
    revenue_by_venue_map = {
        v.id: {
            'venue_id': v.id,
            'venue_name': v.name,
            'venue_type': v.type,
            'booking_count': 0,
            'paid_bookings_count': 0,
            'collected_revenue': 0.0,
            'outstanding_revenue': 0.0,
            'projected_revenue': 0.0,
        }
        for v in venues
    }
    revenue_by_dept_map = {}
    revenue_ledger = []
    all_period_bookings = []
    origin_summary = {
        'internal': {
            'total_bookings': 0,
            'active_bookings': 0,
            'confirmed_bookings': 0,
            'booked_hours': 0.0,
            'total_participants': 0,
            'collected_revenue': 0.0,
            'projected_revenue': 0.0,
        },
        'external': {
            'total_bookings': 0,
            'active_bookings': 0,
            'confirmed_bookings': 0,
            'booked_hours': 0.0,
            'total_participants': 0,
            'collected_revenue': 0.0,
            'projected_revenue': 0.0,
        },
    }
    internal_org_map = {}
    external_org_map = {}
    origin_by_venue_map = {
        v.id: {
            'venue_id': v.id,
            'venue_name': v.name,
            'internal_bookings': 0,
            'external_bookings': 0,
            'internal_hours': 0.0,
            'external_hours': 0.0,
        }
        for v in venues
    }

    for b in bookings:
        status_key = (b.status or 'pending').lower()
        detailed_status_counts[status_key] += 1

        raw_org = (b.organization or '').strip()
        dept_match = internal_dept_map.get(raw_org.lower())
        if dept_match:
            booking_type = 'internal'
            dept_name = dept_match[0]
            dept_category = dept_match[1]
        else:
            booking_type = 'external'
            dept_name = raw_org or 'Unspecified External Organization'
            dept_category = 'external'

        origin_summary[booking_type]['total_bookings'] += 1
        origin_org_map = internal_org_map if booking_type == 'internal' else external_org_map
        if dept_name not in origin_org_map:
            origin_org_map[dept_name] = {
                'organization': dept_name,
                'category': dept_category,
                'booking_count': 0,
                'active_count': 0,
                'confirmed_count': 0,
                'booked_hours': 0.0,
                'total_participants': 0,
                'collected_revenue': 0.0,
                'projected_revenue': 0.0,
            }
        origin_org_map[dept_name]['booking_count'] += 1

        if status_key in ('pending', 'reserved'):
            grouped_status_counts['pending'] += 1
            status_group = 'pending'
        elif status_key in APPROVED_GROUP_STATUSES:
            grouped_status_counts['approved'] += 1
            status_group = 'approved'
        elif status_key == 'rejected':
            grouped_status_counts['rejected'] += 1
            status_group = 'rejected'
        elif status_key == 'cancelled':
            grouped_status_counts['cancelled'] += 1
            status_group = 'cancelled'
        elif status_key == 'completed':
            grouped_status_counts['completed'] += 1
            status_group = 'completed'
        else:
            status_group = 'pending'

        if b.user_id:
            u_key_all = f"user-{b.user_id}"
            try:
                u_name_all = b.user.system_profile.name
            except Exception:
                u_name_all = b.organizer_name or b.user.get_full_name() or b.user.username
            u_email_all = b.user.email or b.organizer_email or ''
        else:
            norm_email_all = (b.organizer_email or '').strip().lower()
            u_key_all = f"guest-{norm_email_all or b.organizer_name}"
            u_name_all = b.organizer_name or 'Guest Organizer'
            u_email_all = b.organizer_email or ''

        if status_key not in ACTIVE_BOOKING_STATUSES:
            v_cap_inactive = b.venue.capacity or 0
            pax_inactive = b.participant_count or 0
            all_period_bookings.append({
                'booking_id': b.id,
                'ref_id': f"MOA-BKG-{b.id}",
                'event_title': b.event_title,
                'venue_id': b.venue_id,
                'venue_name': b.venue.name,
                'venue_capacity': v_cap_inactive,
                'department': dept_name,
                'booking_type': booking_type,
                'user_key': u_key_all,
                'organizer_name': u_name_all,
                'organizer_email': u_email_all,
                'start_date': b.start_date.strftime('%Y-%m-%d'),
                'end_date': b.end_date.strftime('%Y-%m-%d'),
                'start_time': b.start_time.strftime('%H:%M') if b.start_time else '08:30',
                'end_time': b.end_time.strftime('%H:%M') if b.end_time else '17:30',
                'period_dates': [],
                'period_hours': 0.0,
                'status': status_key,
                'status_group': status_group,
                'is_override': bool(b.is_override),
                'override_note': b.override_note or '',
                'participant_count': pax_inactive,
                'capacity_utilization_pct': round((pax_inactive / v_cap_inactive) * 100, 1) if v_cap_inactive > 0 else 0.0,
                'booking_total': float(b.get_adjusted_total_price()),
                'period_projected': 0.0,
                'period_collected': 0.0,
                'period_outstanding': 0.0,
            })
            continue

        # Compute clipped intervals inside [period_start, period_end]
        intervals_by_date = _extract_intervals(b)
        clipped_days = 0
        clipped_hours = 0.0
        period_dates = []
        for d, slots in intervals_by_date.items():
            if not (period_start <= d <= period_end):
                continue
            clipped_days += 1
            period_dates.append(d)
            if b.venue_id in venue_stats:
                venue_stats[b.venue_id]['booked_days_set'].add(d)

            day_hours = 0.0
            for st_t, et_t in slots:
                dur = _duration_hours(st_t, et_t)
                day_hours += dur

                # Hourly peak slot accumulation
                for h in range(7, 21):
                    slot_start = time(h, 0)
                    slot_end = time(h + 1, 0)
                    if st_t < slot_end and et_t > slot_start:
                        hour_slot_stats[h]['sessions'] += 1

                if st_t < time(12, 0) and et_t > time(8, 30):
                    daypart_stats['morning']['sessions'] += 1
                if st_t < time(17, 30) and et_t > time(12, 0):
                    daypart_stats['afternoon']['sessions'] += 1
                if et_t > time(17, 30):
                    daypart_stats['evening']['sessions'] += 1

            clipped_hours += day_hours
            dow = d.weekday()
            day_of_week_stats[dow]['booking_days'] += 1
            day_of_week_stats[dow]['booked_hours'] += day_hours
            day_of_week_stats[dow]['participants'] += b.participant_count or 0

            d_str = d.strftime('%Y-%m-%d')
            date_stats[d_str]['bookings'] += 1
            date_stats[d_str]['booked_hours'] += day_hours
            date_stats[d_str]['participants'] += b.participant_count or 0

        if clipped_days == 0:
            # Booking dates overlapped via start/end but custom daily_schedules didn't fall inside window
            continue

        total_active_bookings += 1
        pax = b.participant_count or 0
        total_participants += pax
        is_confirmed = status_key in CONFIRMED_STATUSES

        # Venue stats
        if b.venue_id in venue_stats:
            vs = venue_stats[b.venue_id]
            vs['booking_count'] += 1
            if is_confirmed:
                vs['confirmed_count'] += 1
            vs['booked_hours'] += clipped_hours
            vs['total_participants'] += pax
            vs['max_participants'] = max(vs['max_participants'], pax)

        # Department stats
        if dept_name not in dept_stats:
            dept_stats[dept_name] = {
                'department': dept_name,
                'booking_type': booking_type,
                'booking_count': 0,
                'confirmed_count': 0,
                'booked_hours': 0.0,
                'total_participants': 0,
            }
        dept_stats[dept_name]['booking_count'] += 1
        if is_confirmed:
            dept_stats[dept_name]['confirmed_count'] += 1
        dept_stats[dept_name]['booked_hours'] += clipped_hours
        dept_stats[dept_name]['total_participants'] += pax

        # User stats
        if b.user_id:
            u_key = f"user-{b.user_id}"
            try:
                u_name = b.user.system_profile.name
            except Exception:
                u_name = b.organizer_name or b.user.get_full_name() or b.user.username
            u_email = b.user.email or b.organizer_email or ''
        else:
            norm_email = (b.organizer_email or '').strip().lower()
            u_key = f"guest-{norm_email or b.organizer_name}"
            u_name = b.organizer_name or 'Guest Organizer'
            u_email = b.organizer_email or ''

        if u_key not in user_stats:
            user_stats[u_key] = {
                'user_key': u_key,
                'name': u_name,
                'email': u_email,
                'department': dept_name,
                'booking_count': 0,
                'confirmed_count': 0,
                'booked_hours': 0.0,
                'total_participants': 0,
            }
        user_stats[u_key]['booking_count'] += 1
        if is_confirmed:
            user_stats[u_key]['confirmed_count'] += 1
        user_stats[u_key]['booked_hours'] += clipped_hours
        user_stats[u_key]['total_participants'] += pax

        v_cap = b.venue.capacity or 0
        participants_per_event.append({
            'booking_id': b.id,
            'ref_id': f"MOA-BKG-{b.id}",
            'event_title': b.event_title,
            'venue_id': b.venue_id,
            'venue_name': b.venue.name,
            'venue_capacity': v_cap,
            'department': dept_name,
            'booking_type': booking_type,
            'organizer_name': u_name,
            'start_date': b.start_date.strftime('%Y-%m-%d'),
            'end_date': b.end_date.strftime('%Y-%m-%d'),
            'status': status_key,
            'is_override': bool(b.is_override),
            'override_note': b.override_note or '',
            'participant_count': pax,
            'capacity_utilization_pct': round((pax / v_cap) * 100, 1) if v_cap > 0 else 0.0,
        })

        # Revenue attribution (pro-rated if a multi-day booking crosses period boundary)
        total_b_days = max(1, len(intervals_by_date))
        rev_share = clipped_days / total_b_days
        adj_total, b_collected, b_outstanding = _compute_booking_revenue_split(b)
        p_projected = round(adj_total * rev_share, 2)
        p_collected = round(b_collected * rev_share, 2)
        p_outstanding = round(b_outstanding * rev_share, 2)

        # Internal vs External active & revenue metrics
        origin_summary[booking_type]['active_bookings'] += 1
        if is_confirmed:
            origin_summary[booking_type]['confirmed_bookings'] += 1
        origin_summary[booking_type]['booked_hours'] += clipped_hours
        origin_summary[booking_type]['total_participants'] += pax
        origin_summary[booking_type]['collected_revenue'] += p_collected
        origin_summary[booking_type]['projected_revenue'] += p_projected

        origin_org_entry = origin_org_map[dept_name]
        origin_org_entry['active_count'] += 1
        if is_confirmed:
            origin_org_entry['confirmed_count'] += 1
        origin_org_entry['booked_hours'] += clipped_hours
        origin_org_entry['total_participants'] += pax
        origin_org_entry['collected_revenue'] += p_collected
        origin_org_entry['projected_revenue'] += p_projected

        if b.venue_id in origin_by_venue_map:
            ov = origin_by_venue_map[b.venue_id]
            if booking_type == 'internal':
                ov['internal_bookings'] += 1
                ov['internal_hours'] += clipped_hours
            else:
                ov['external_bookings'] += 1
                ov['external_hours'] += clipped_hours

        revenue_active_entries.append({
            'total_booking_days': total_b_days,
            'period_dates': period_dates,
            'adjusted_total': adj_total,
            'collected': b_collected,
            'outstanding': b_outstanding,
        })

        if b.venue_id in revenue_by_venue_map:
            rv = revenue_by_venue_map[b.venue_id]
            rv['booking_count'] += 1
            if status_key in ('paid', 'confirmed', 'completed'):
                rv['paid_bookings_count'] += 1
            rv['collected_revenue'] += p_collected
            rv['outstanding_revenue'] += p_outstanding
            rv['projected_revenue'] += p_projected

        if dept_name not in revenue_by_dept_map:
            revenue_by_dept_map[dept_name] = {
                'department': dept_name,
                'booking_count': 0,
                'collected_revenue': 0.0,
                'outstanding_revenue': 0.0,
                'projected_revenue': 0.0,
            }
        rd = revenue_by_dept_map[dept_name]
        rd['booking_count'] += 1
        rd['collected_revenue'] += p_collected
        rd['outstanding_revenue'] += p_outstanding
        rd['projected_revenue'] += p_projected

        revenue_ledger.append({
            'booking_id': b.id,
            'ref_id': f"MOA-BKG-{b.id}",
            'event_title': b.event_title,
            'venue_id': b.venue_id,
            'venue_name': b.venue.name,
            'department': dept_name,
            'booking_type': booking_type,
            'organizer_name': u_name,
            'start_date': b.start_date.strftime('%Y-%m-%d'),
            'end_date': b.end_date.strftime('%Y-%m-%d'),
            'status': status_key,
            'is_override': bool(b.is_override),
            'override_note': b.override_note or '',
            'period_share_pct': round(rev_share * 100, 1),
            'booking_total': round(adj_total, 2),
            'period_projected': p_projected,
            'period_collected': p_collected,
            'period_outstanding': p_outstanding,
        })

        all_period_bookings.append({
            'booking_id': b.id,
            'ref_id': f"MOA-BKG-{b.id}",
            'event_title': b.event_title,
            'venue_id': b.venue_id,
            'venue_name': b.venue.name,
            'venue_capacity': v_cap,
            'department': dept_name,
            'booking_type': booking_type,
            'user_key': u_key,
            'organizer_name': u_name,
            'organizer_email': u_email,
            'start_date': b.start_date.strftime('%Y-%m-%d'),
            'end_date': b.end_date.strftime('%Y-%m-%d'),
            'start_time': b.start_time.strftime('%H:%M') if b.start_time else '08:30',
            'end_time': b.end_time.strftime('%H:%M') if b.end_time else '17:30',
            'period_dates': [pd.strftime('%Y-%m-%d') for pd in period_dates],
            'period_hours': round(clipped_hours, 2),
            'status': status_key,
            'status_group': status_group,
            'is_override': bool(b.is_override),
            'override_note': b.override_note or '',
            'participant_count': pax,
            'capacity_utilization_pct': round((pax / v_cap) * 100, 1) if v_cap > 0 else 0.0,
            'booking_total': round(adj_total, 2),
            'period_projected': p_projected,
            'period_collected': p_collected,
            'period_outstanding': p_outstanding,
        })

    # Busiest months: cover the period's months if multi-month, else all 12 months of anchor's year
    if period_start.year == period_end.year and period_start.month == period_end.month:
        months_scope_label = f"Year {anchor.year}"
        m_start = date(anchor.year, 1, 1)
        m_end = date(anchor.year, 12, 31)
        month_bookings_qs = (
            Booking.objects.filter(
                venue_id__in=venue_ids,
                status__in=ACTIVE_BOOKING_STATUSES,
                start_date__lte=m_end,
                end_date__gte=m_start,
            )
            .only('start_date', 'end_date', 'start_time', 'end_time', 'daily_schedules', 'participant_count')
        )
        month_iter_list = [date(anchor.year, m, 1) for m in range(1, 13)]
    else:
        months_scope_label = period_label
        m_start, m_end = period_start, period_end
        month_bookings_qs = [b for b in bookings if (b.status or '').lower() in ACTIVE_BOOKING_STATUSES]
        month_iter_list = []
        cur_m = date(period_start.year, period_start.month, 1)
        while cur_m <= period_end:
            month_iter_list.append(cur_m)
            if cur_m.month == 12:
                cur_m = date(cur_m.year + 1, 1, 1)
            else:
                cur_m = date(cur_m.year, cur_m.month + 1, 1)

    month_buckets = {
        d.strftime('%Y-%m'): {
            'month_key': d.strftime('%Y-%m'),
            'month': d.strftime('%b %Y') if len(month_iter_list) > 12 else d.strftime('%b'),
            'full_month': d.strftime('%B %Y'),
            'bookings': 0,
            'booked_hours': 0.0,
            'participants': 0,
        }
        for d in month_iter_list
    }
    for mb in month_bookings_qs:
        mb_intervals = _extract_intervals(mb)
        touched_months = set()
        for d, slots in mb_intervals.items():
            if not (m_start <= d <= m_end):
                continue
            mk = d.strftime('%Y-%m')
            if mk in month_buckets:
                touched_months.add(mk)
                for st_t, et_t in slots:
                    month_buckets[mk]['booked_hours'] += _duration_hours(st_t, et_t)
        for mk in touched_months:
            month_buckets[mk]['bookings'] += 1
            month_buckets[mk]['participants'] += mb.participant_count or 0

    busiest_months = [
        {**v, 'booked_hours': round(v['booked_hours'], 1)}
        for v in month_buckets.values()
    ]

    # Finalize venue occupancy rows
    venue_occupancy = []
    total_booked_hours = 0.0
    total_available_hours = 0.0
    total_booked_venue_days = 0
    total_cleaning_hours = 0.0
    total_maint_downtime_hours = 0.0

    for vs in venue_stats.values():
        booked_days = len(vs.pop('booked_days_set'))
        booked_h = round(vs['booked_hours'], 2)
        avail_h = vs['available_hours']
        occ_pct = min(100.0, round((booked_h / avail_h) * 100, 1)) if avail_h > 0 else 0.0

        b_count = vs['booking_count']
        cap = vs['capacity']
        avg_pax = round(vs['total_participants'] / b_count, 1) if b_count > 0 else 0.0
        cap_util_pct = round((avg_pax / cap) * 100, 1) if (cap > 0 and b_count > 0) else 0.0
        peak_cap_pct = round((vs['max_participants'] / cap) * 100, 1) if (cap > 0 and b_count > 0) else 0.0

        vs['booked_days'] = booked_days
        vs['booked_hours'] = booked_h
        vs['occupancy_rate_pct'] = occ_pct
        vs['avg_participants_per_event'] = avg_pax
        vs['capacity_utilization_pct'] = cap_util_pct
        vs['peak_capacity_pct'] = peak_cap_pct

        venue_occupancy.append(vs)

        total_booked_hours += booked_h
        total_available_hours += avail_h
        total_booked_venue_days += booked_days
        total_cleaning_hours += vs['cleaning_hours']
        total_maint_downtime_hours += vs['maintenance_downtime_hours']

    overall_utilization_pct = (
        min(100.0, round((total_booked_hours / total_available_hours) * 100, 1))
        if total_available_hours > 0
        else 0.0
    )

    most_booked_venues = sorted(
        venue_occupancy,
        key=lambda x: (x['booking_count'], x['booked_hours']),
        reverse=True,
    )

    top_departments = sorted(
        [
            {**d, 'booked_hours': round(d['booked_hours'], 1)}
            for d in dept_stats.values()
        ],
        key=lambda x: (x['booking_count'], x['booked_hours']),
        reverse=True,
    )

    top_users = sorted(
        [
            {**u, 'booked_hours': round(u['booked_hours'], 1)}
            for u in user_stats.values()
        ],
        key=lambda x: (x['booking_count'], x['booked_hours']),
        reverse=True,
    )

    busiest_days_of_week = [
        {**d, 'booked_hours': round(d['booked_hours'], 1)}
        for d in day_of_week_stats.values()
    ]

    busiest_dates = sorted(
        [
            {
                'date': k,
                'bookings': v['bookings'],
                'booked_hours': round(v['booked_hours'], 1),
                'participants': v['participants'],
            }
            for k, v in date_stats.items()
        ],
        key=lambda x: (x['bookings'], x['booked_hours']),
        reverse=True,
    )[:10]

    total_all_bookings = len(bookings)
    status_labels = {
        'pending': 'Pending MoA Approval',
        'reserved': 'Reserved (Legacy)',
        'management_approved': 'MoA Approved',
        'partial_paid': 'Advance Paid',
        'paid': 'Fully Paid',
        'confirmed': 'Confirmed',
        'approved': 'VIP Approved',
        'rejected': 'Rejected',
        'cancelled': 'Cancelled',
        'completed': 'Completed',
    }
    detailed_status = [
        {
            'status': k,
            'label': status_labels.get(k, k.replace('_', ' ').title()),
            'count': v,
            'percentage': round((v / total_all_bookings) * 100, 1) if total_all_bookings > 0 else 0.0,
        }
        for k, v in detailed_status_counts.items()
        if v > 0
    ]

    vacant_count = sum(1 for v in venues if v.status != 'out_of_order')
    ooo_count = sum(1 for v in venues if v.status == 'out_of_order')

    total_rev_collected = round(sum(r['collected_revenue'] for r in revenue_by_venue_map.values()), 2)
    total_rev_outstanding = round(sum(r['outstanding_revenue'] for r in revenue_by_venue_map.values()), 2)
    total_rev_projected = round(sum(r['projected_revenue'] for r in revenue_by_venue_map.values()), 2)

    revenue_by_venue = sorted(
        [
            {
                **r,
                'collected_revenue': round(r['collected_revenue'], 2),
                'outstanding_revenue': round(r['outstanding_revenue'], 2),
                'projected_revenue': round(r['projected_revenue'], 2),
                'revenue_share_pct': round((r['projected_revenue'] / total_rev_projected) * 100, 1)
                if total_rev_projected > 0
                else 0.0,
            }
            for r in revenue_by_venue_map.values()
        ],
        key=lambda x: (x['projected_revenue'], x['collected_revenue']),
        reverse=True,
    )

    revenue_by_department = sorted(
        [
            {
                **d,
                'collected_revenue': round(d['collected_revenue'], 2),
                'outstanding_revenue': round(d['outstanding_revenue'], 2),
                'projected_revenue': round(d['projected_revenue'], 2),
            }
            for d in revenue_by_dept_map.values()
        ],
        key=lambda x: (x['projected_revenue'], x['collected_revenue']),
        reverse=True,
    )

    revenue_timeline = _build_revenue_timeline(
        normalized_period, period_start, period_end, revenue_active_entries
    )
    period_comparisons = _build_period_comparisons(anchor, venue_ids)

    # Quarterly & Semi-Annual rollups for the selected period when applicable
    quarterly_breakdown = []
    semi_annual_breakdown = []
    if normalized_period in ('semi_annual', 'annual') or (
        normalized_period == 'custom' and (period_end - period_start).days > 62
    ):
        q_buckets = defaultdict(lambda: {'collected': 0.0, 'outstanding': 0.0, 'projected': 0.0, 'bookings': 0})
        h_buckets = defaultdict(lambda: {'collected': 0.0, 'outstanding': 0.0, 'projected': 0.0, 'bookings': 0})
        for entry in revenue_active_entries:
            t_days = entry['total_booking_days']
            touched_q = set()
            touched_h = set()
            for d in entry['period_dates']:
                q_num = (d.month - 1) // 3 + 1
                h_num = 1 if d.month <= 6 else 2
                qk = f"Q{q_num} {d.year}"
                hk = f"H{h_num} {d.year}"
                q_buckets[qk]['collected'] += entry['collected'] / t_days
                q_buckets[qk]['outstanding'] += entry['outstanding'] / t_days
                q_buckets[qk]['projected'] += entry['adjusted_total'] / t_days
                h_buckets[hk]['collected'] += entry['collected'] / t_days
                h_buckets[hk]['outstanding'] += entry['outstanding'] / t_days
                h_buckets[hk]['projected'] += entry['adjusted_total'] / t_days
                touched_q.add(qk)
                touched_h.add(hk)
            for qk in touched_q:
                q_buckets[qk]['bookings'] += 1
            for hk in touched_h:
                h_buckets[hk]['bookings'] += 1

        quarterly_breakdown = [
            {
                'label': k,
                'collected': round(v['collected'], 2),
                'outstanding': round(v['outstanding'], 2),
                'projected': round(v['projected'], 2),
                'bookings': v['bookings'],
            }
            for k, v in sorted(q_buckets.items())
        ]
        semi_annual_breakdown = [
            {
                'label': k,
                'collected': round(v['collected'], 2),
                'outstanding': round(v['outstanding'], 2),
                'projected': round(v['projected'], 2),
                'bookings': v['bookings'],
            }
            for k, v in sorted(h_buckets.items())
        ]

    return {
        'summary': {
            'period': normalized_period,
            'period_label': period_label,
            'start_date': period_start.strftime('%Y-%m-%d'),
            'end_date': period_end.strftime('%Y-%m-%d'),
            'total_days': total_days,
            'overall_utilization_pct': overall_utilization_pct,
            'total_booked_hours': round(total_booked_hours, 1),
            'total_available_hours': round(total_available_hours, 1),
            'total_booked_venue_days': total_booked_venue_days,
            'total_bookings': total_all_bookings,
            'active_bookings': total_active_bookings,
            'total_participants': total_participants,
            'avg_participants_per_event': round(total_participants / total_active_bookings, 1) if total_active_bookings > 0 else 0.0,
            'vacant_venues': vacant_count,
            'out_of_order_venues': ooo_count,
            'total_venues': len(venues),
            'total_cleaning_hours': round(total_cleaning_hours, 1),
            'total_maintenance_downtime_hours': round(total_maint_downtime_hours, 1),
        },
        'venue_occupancy': venue_occupancy,
        'most_booked_venues': most_booked_venues,
        'top_departments': top_departments,
        'top_users': top_users,
        'participants_per_event': participants_per_event,
        'all_period_bookings': all_period_bookings,
        'peak_periods': {
            'busiest_days_of_week': busiest_days_of_week,
            'busiest_dates': busiest_dates,
            'busiest_months_scope': months_scope_label,
            'busiest_months': busiest_months,
            'busiest_time_slots': list(hour_slot_stats.values()),
            'dayparts': list(daypart_stats.values()),
        },
        'status_summary': {
            'total': total_all_bookings,
            'grouped': grouped_status_counts,
            'detailed': detailed_status,
        },
        'internal_vs_external': {
            'summary': {
                'internal_bookings': origin_summary['internal']['total_bookings'],
                'internal_active_bookings': origin_summary['internal']['active_bookings'],
                'internal_confirmed_bookings': origin_summary['internal']['confirmed_bookings'],
                'internal_pct': round((origin_summary['internal']['total_bookings'] / total_all_bookings) * 100, 1)
                if total_all_bookings > 0
                else 0.0,
                'internal_booked_hours': round(origin_summary['internal']['booked_hours'], 1),
                'internal_participants': origin_summary['internal']['total_participants'],
                'internal_collected_revenue': round(origin_summary['internal']['collected_revenue'], 2),
                'internal_projected_revenue': round(origin_summary['internal']['projected_revenue'], 2),
                'external_bookings': origin_summary['external']['total_bookings'],
                'external_active_bookings': origin_summary['external']['active_bookings'],
                'external_confirmed_bookings': origin_summary['external']['confirmed_bookings'],
                'external_pct': round((origin_summary['external']['total_bookings'] / total_all_bookings) * 100, 1)
                if total_all_bookings > 0
                else 0.0,
                'external_booked_hours': round(origin_summary['external']['booked_hours'], 1),
                'external_participants': origin_summary['external']['total_participants'],
                'external_collected_revenue': round(origin_summary['external']['collected_revenue'], 2),
                'external_projected_revenue': round(origin_summary['external']['projected_revenue'], 2),
            },
            'internal_organizations': sorted(
                [
                    {
                        **o,
                        'booked_hours': round(o['booked_hours'], 1),
                        'collected_revenue': round(o['collected_revenue'], 2),
                        'projected_revenue': round(o['projected_revenue'], 2),
                    }
                    for o in internal_org_map.values()
                ],
                key=lambda x: (x['booking_count'], x['booked_hours']),
                reverse=True,
            ),
            'external_organizations': sorted(
                [
                    {
                        **o,
                        'booked_hours': round(o['booked_hours'], 1),
                        'collected_revenue': round(o['collected_revenue'], 2),
                        'projected_revenue': round(o['projected_revenue'], 2),
                    }
                    for o in external_org_map.values()
                ],
                key=lambda x: (x['booking_count'], x['booked_hours']),
                reverse=True,
            ),
            'by_venue': [
                {
                    **ov,
                    'internal_hours': round(ov['internal_hours'], 1),
                    'external_hours': round(ov['external_hours'], 1),
                }
                for ov in origin_by_venue_map.values()
            ],
        },
        'revenue': {
            'summary': {
                'collected_revenue': total_rev_collected,
                'outstanding_revenue': total_rev_outstanding,
                'projected_revenue': total_rev_projected,
                'collection_rate_pct': round((total_rev_collected / total_rev_projected) * 100, 1)
                if total_rev_projected > 0
                else 0.0,
                'avg_revenue_per_booking': round(total_rev_projected / total_active_bookings, 2)
                if total_active_bookings > 0
                else 0.0,
            },
            'timeline': revenue_timeline,
            'period_comparisons': period_comparisons,
            'quarterly_breakdown': quarterly_breakdown,
            'semi_annual_breakdown': semi_annual_breakdown,
            'by_venue': revenue_by_venue,
            'by_department': revenue_by_department,
            'ledger': revenue_ledger,
        },
    }
