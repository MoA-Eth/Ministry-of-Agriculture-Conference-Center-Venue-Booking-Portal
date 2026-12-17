"""Excel template generation and high-throughput bulk import for historical booking records."""

import csv
import io
import re
from collections import defaultdict
from datetime import date, datetime, time, timedelta
from decimal import Decimal

import openpyxl
from django.db import transaction
from openpyxl.styles import Alignment, Font, PatternFill
from openpyxl.utils import get_column_letter

from .models import Booking, BookingStatus, Venue

TEMPLATE_COLUMNS = [
    'Starting Date',
    'Ending Date',
    'Department Requesting the Booking',
    'Estimated Number of Attendees',
    'Select a Venue(s)',
    'Select the required Time Slot(s)',
    'Contact Person',
    'Name',
    'Event/Activity Title',
]

HEADER_ALIASES = {
    'starting date': 'starting_date',
    'start date': 'starting_date',
    'date from': 'starting_date',
    'from date': 'starting_date',
    'ending date': 'ending_date',
    'end date': 'ending_date',
    'date to': 'ending_date',
    'to date': 'ending_date',
    'department requesting the booking': 'department',
    'department requesting': 'department',
    'requesting department': 'department',
    'department': 'department',
    'organization': 'department',
    'estimated number of attendees': 'attendees',
    'estimated attendees': 'attendees',
    'number of attendees': 'attendees',
    'attendees': 'attendees',
    'participants': 'attendees',
    'select a venue s': 'venues',
    'select a venue': 'venues',
    'select venue s': 'venues',
    'venue s': 'venues',
    'venue': 'venues',
    'venues': 'venues',
    'select the required time slot s': 'time_slots',
    'select required time slot s': 'time_slots',
    'time slot s': 'time_slots',
    'time slot': 'time_slots',
    'time slots': 'time_slots',
    'contact person': 'contact_person',
    'contact person phone': 'contact_person',
    'contact number': 'contact_person',
    'phone': 'contact_person',
    'phone number': 'contact_person',
    'email': 'contact_person',
    'contact email': 'contact_person',
    'contact person name': 'name',
    'contact person full name': 'name',
    'contact name': 'name',
    'full name': 'name',
    'organizer name': 'name',
    'requester name': 'name',
    'name': 'name',
    'event activity title': 'event_title',
    'event title': 'event_title',
    'activity title': 'event_title',
    'event': 'event_title',
}

ALLOWED_IMPORT_STATUSES = {
    BookingStatus.COMPLETED,
    BookingStatus.PAID,
    BookingStatus.APPROVED,
    BookingStatus.MANAGEMENT_APPROVED,
    BookingStatus.PENDING,
}

ACTIVE_CONFLICT_STATUSES = {
    BookingStatus.PENDING,
    BookingStatus.MANAGEMENT_APPROVED,
    BookingStatus.PARTIAL_PAID,
    BookingStatus.PAID,
    BookingStatus.APPROVED,
    BookingStatus.COMPLETED,
}

VENUE_PROFILE_ALIASES = {
    'auditorium': 'abol hall',
    'main auditorium': 'abol hall',
    '90 person meeting room': 'adey hall',
    '90-person meeting room': 'adey hall',
    'syndicate room': 'adey hall a',
}

MAX_CONSECUTIVE_EMPTY_ROWS = 100


def _normalize_header(value):
    text = str(value or '').strip().lower()
    text = re.sub(r'[^a-z0-9]+', ' ', text).strip()
    return text


def _map_headers(header_row):
    col_map = {}
    for col_idx, cell in enumerate(header_row):
        norm = _normalize_header(cell)
        if not norm:
            continue
        canonical = HEADER_ALIASES.get(norm)
        if not canonical and 'contact' in norm and 'name' in norm:
            canonical = 'name'
        elif not canonical and 'contact' in norm and 'person' in norm:
            canonical = 'contact_person'
        if canonical and canonical not in col_map:
            col_map[canonical] = col_idx
    return col_map


def build_historical_template_workbook():
    """Return bytes of an .xlsx workbook matching the 9 historical booking columns."""
    wb = openpyxl.Workbook()
    ws = wb.active
    ws.title = 'Historical Bookings'
    ws.freeze_panes = 'A2'

    header_fill = PatternFill(start_color='1B5E3A', end_color='1B5E3A', fill_type='solid')
    header_font = Font(color='FFFFFF', bold=True, size=11)
    header_alignment = Alignment(horizontal='center', vertical='center', wrap_text=True)

    ws.append(TEMPLATE_COLUMNS)
    ws.row_dimensions[1].height = 30
    for col_idx in range(1, len(TEMPLATE_COLUMNS) + 1):
        cell = ws.cell(row=1, column=col_idx)
        cell.fill = header_fill
        cell.font = header_font
        cell.alignment = header_alignment

    all_venue_names = list(Venue.objects.order_by('id').values_list('name', flat=True))
    first_venue = all_venue_names[0] if all_venue_names else 'Abol Hall'
    second_venue = all_venue_names[1] if len(all_venue_names) > 1 else first_venue

    sample_rows = [
        [
            '2025-11-12',
            '2025-11-13',
            'Crop Development Directorate',
            180,
            first_venue,
            '08:30 - 17:30',
            '+251911223344 / abebe.b@moa.gov.et',
            'Abebe Bikila',
            'Annual National Seed Sector Consultative Workshop',
        ],
        [
            '2025-12-03',
            '2025-12-03',
            'Natural Resource Management Directorate',
            65,
            second_venue,
            '09:00 AM - 04:30 PM',
            'tigist.h@moa.gov.et',
            'Tigist Hailu',
            'Watershed Rehabilitation Technical Review Meeting',
        ],
    ]
    for row in sample_rows:
        ws.append(row)

    column_widths = [16, 16, 34, 28, 24, 28, 32, 22, 40]
    for idx, width in enumerate(column_widths, start=1):
        ws.column_dimensions[get_column_letter(idx)].width = width

    guide = wb.create_sheet(title='Reference Guide')
    guide.append(['Field', 'Expected Format & Notes'])
    guide.cell(row=1, column=1).font = Font(bold=True)
    guide.cell(row=1, column=2).font = Font(bold=True)

    venue_names = ', '.join(all_venue_names) or 'Abol Hall, Adey Hall, Adey Hall A'
    guide_rows = [
        ['Starting Date', 'YYYY-MM-DD, DD/MM/YYYY, MM/DD/YYYY, DD.MM.YYYY, or native Excel Date cell.'],
        ['Ending Date', 'Same date formats as Starting Date. Leave blank to default to Starting Date.'],
        ['Department Requesting the Booking', 'Requesting Ministry office, directorate, project, or external organization.'],
        ['Estimated Number of Attendees', 'Whole number of attendees (e.g. 120). Blank/TBD imports as 0 with a warning.'],
        ['Select a Venue(s)', f'Single or comma/semicolon-separated venue names. Registered venues: {venue_names}'],
        ['Select the required Time Slot(s)', 'e.g. "08:30 - 17:30", "08:30 AM - 05:30 PM", "Full Day", "Morning", or "Afternoon".'],
        ['Contact Person', 'Phone number, email address, or secondary contact details for the event.'],
        ['Name', 'Primary organizer or focal person full name (also accepts a combined "Contact Person Name" column).'],
        ['Event/Activity Title', 'Title of the historical conference, workshop, or meeting.'],
    ]
    for r in guide_rows:
        guide.append(r)
    guide.column_dimensions['A'].width = 34
    guide.column_dimensions['B'].width = 82

    buffer = io.BytesIO()
    wb.save(buffer)
    return buffer.getvalue()


def _parse_excel_date(value):
    if value is None or str(value).strip() == '':
        return None
    if isinstance(value, datetime):
        return value.date()
    if isinstance(value, date):
        return value
    if isinstance(value, (int, float)):
        return (datetime(1899, 12, 30) + timedelta(days=int(value))).date()

    raw = str(value).strip()
    date_part = raw.split('T')[0].strip()
    if re.match(r'^\d{4}[-/\.]\d{1,2}[-/\.]\d{1,2}\s+\d{1,2}:\d{2}', date_part):
        date_part = date_part.split(' ')[0]

    for fmt in (
        '%Y-%m-%d',
        '%Y/%m/%d',
        '%Y.%m.%d',
        '%d/%m/%Y',
        '%d-%m-%Y',
        '%d.%m.%Y',
        '%m/%d/%Y',
        '%m-%d-%Y',
        '%b %d, %Y',
        '%B %d, %Y',
        '%d %b %Y',
        '%d %B %Y',
        '%d-%b-%Y',
    ):
        try:
            return datetime.strptime(date_part, fmt).date()
        except ValueError:
            continue
    raise ValueError(f"Unrecognized date '{raw}'. Use YYYY-MM-DD or standard Excel date.")


def _parse_time_token(token):
    token = token.strip().upper()
    for fmt in ('%I:%M %p', '%I:%M%p', '%I %p', '%I%p', '%H:%M:%S', '%H:%M'):
        try:
            return datetime.strptime(token, fmt).time()
        except ValueError:
            continue
    raise ValueError(f"Unrecognized time '{token}'")


def _parse_time_slot(raw_value):
    if isinstance(raw_value, datetime):
        st = raw_value.time().replace(second=0, microsecond=0)
        et = time(17, 30) if st < time(17, 0) else time(23, 59)
        return st, et, 'Single start time provided; defaulted end time.'
    if isinstance(raw_value, time):
        st = raw_value.replace(second=0, microsecond=0)
        et = time(17, 30) if st < time(17, 0) else time(23, 59)
        return st, et, 'Single start time provided; defaulted end time.'

    raw = str(raw_value or '').strip()
    if not raw:
        return time(8, 30), time(17, 30), ''

    normalized = raw.replace('\u2013', '-').replace('\u2014', '-')
    lowered = normalized.lower()

    has_morning = 'morning' in lowered
    has_afternoon = 'afternoon' in lowered
    if ('full day' in lowered or 'all day' in lowered or 'whole day' in lowered) or (has_morning and has_afternoon):
        return time(8, 30), time(17, 30), ''
    if (has_morning or 'half day' in lowered) and '-' not in normalized and 'to' not in lowered:
        return time(8, 30), time(12, 30), ''
    if has_afternoon and '-' not in normalized and 'to' not in lowered:
        return time(13, 30), time(17, 30), ''

    matches = re.findall(r'\b\d{1,2}(?::\d{2}){1,2}\s*(?:AM|PM)?|\b\d{1,2}\s*(?:AM|PM)\b', normalized, flags=re.IGNORECASE)
    if len(matches) >= 2:
        parsed_times = [_parse_time_token(m) for m in matches]
        if len(matches) == 2:
            st, et = parsed_times[0], parsed_times[1]
            # Handle 12-hour entries written without AM/PM like "08:30 - 05:30" or "09:00 - 04:00"
            if (
                et <= st
                and 'AM' not in normalized.upper()
                and 'PM' not in normalized.upper()
                and 1 <= et.hour <= 8
            ):
                et = et.replace(hour=et.hour + 12)
            if et <= st:
                raise ValueError(f"End time must be after start time in slot '{raw}'.")
            return st, et, ''
        st = min(parsed_times)
        et = max(parsed_times)
        if et <= st:
            raise ValueError(f"End time must be after start time in slot '{raw}'.")
        return st, et, ''

    if len(matches) == 1:
        st = _parse_time_token(matches[0])
        et = time(17, 30) if st < time(17, 0) else time(23, 59)
        return st, et, f"Single time '{raw}' parsed as {st.strftime('%H:%M')} - {et.strftime('%H:%M')}."

    raise ValueError(f"Unrecognized time slot '{raw}'. Use e.g. '08:30 - 17:30' or 'Full Day'.")


def _parse_attendees(value):
    if value is None:
        return 0, 'Attendees missing; defaulted to 0.'
    raw_str = str(value).strip()
    if raw_str == '' or raw_str.lower() in ('n/a', 'na', 'tbd', 'none', '-', '--', 'unknown'):
        return 0, 'Attendees missing/TBD; defaulted to 0.'
    if isinstance(value, bool):
        raise ValueError('Invalid attendee count.')
    if isinstance(value, (int, float)):
        count = int(round(value))
        if count < 0:
            raise ValueError('Attendees cannot be negative.')
        return count, ''
    if raw_str.startswith('-'):
        raise ValueError('Attendees cannot be negative.')
    digits = re.search(r'\d+', raw_str.replace(',', ''))
    if not digits:
        raise ValueError(f"Invalid attendee count '{value}'.")
    return int(digits.group(0)), ''


def _resolve_single_venue(token, venues_by_lower, venues_by_compact):
    key = re.sub(r'\s+', ' ', token.strip().lower())
    v = venues_by_lower.get(key)
    if v is not None:
        return v
    alias_target = VENUE_PROFILE_ALIASES.get(key)
    if alias_target and alias_target in venues_by_lower:
        return venues_by_lower[alias_target]
    compact_key = re.sub(r'[^a-z0-9]+', '', key)
    return venues_by_compact.get(compact_key)


def _resolve_venues(raw_venues, venues_by_lower, venues_by_compact):
    raw = str(raw_venues or '').strip()
    if not raw:
        raise ValueError('Select a Venue(s) is required.')

    exact = _resolve_single_venue(raw, venues_by_lower, venues_by_compact)
    if exact:
        return [exact]

    tokens = [part.strip() for part in re.split(r'[,;\n/]+', raw) if part.strip()]
    resolved = []
    missing = []
    for token in tokens:
        v = _resolve_single_venue(token, venues_by_lower, venues_by_compact)
        if v is None:
            missing.append(token)
        elif v not in resolved:
            resolved.append(v)

    if missing:
        available = ', '.join(v.name for v in venues_by_lower.values())
        raise ValueError(f"Unknown venue(s): {', '.join(missing)}. Available: {available}")
    return resolved


def _extract_contact_details(contact_person, name_val):
    contact_str = str(contact_person or '').strip()
    name_str = str(name_val or '').strip()

    email_match = re.search(r'[A-Za-z0-9._%+-]+@[A-Za-z0-9.-]+\.[A-Za-z]{2,}', contact_str)
    if not email_match and name_str:
        email_match = re.search(r'[A-Za-z0-9._%+-]+@[A-Za-z0-9.-]+\.[A-Za-z]{2,}', name_str)
    organizer_email = email_match.group(0) if email_match else 'historical-import@moa.gov.et'

    phone_match = re.search(r'(\+?\d[\d\s\-()]{6,20}\d)', contact_str)
    if not phone_match and name_str:
        phone_match = re.search(r'(\+?\d[\d\s\-()]{6,20}\d)', name_str)
    organizer_phone = phone_match.group(1).strip()[:30] if phone_match else ''

    cleaned_name = name_str
    if not cleaned_name and contact_str:
        cleaned = re.sub(r'[A-Za-z0-9._%+-]+@[A-Za-z0-9.-]+\.[A-Za-z]{2,}', '', contact_str)
        cleaned = re.sub(r'\+?\d[\d\s\-()]{6,20}\d', '', cleaned)
        cleaned = re.sub(r'^[\s/|,-]+|[\s/|,-]+$', '', cleaned).strip()
        cleaned_name = cleaned or contact_str

    organizer_name = (cleaned_name or 'Historical Organizer')[:200]
    return organizer_name, organizer_email, organizer_phone, contact_str or name_str


def _extract_rows_from_sheet(ws):
    extracted = []
    seen_non_empty = False
    consecutive_empty = 0

    for row in ws.iter_rows(values_only=True):
        row_list = list(row)
        is_non_empty = any(cell is not None and str(cell).strip() != '' for cell in row_list)
        if is_non_empty:
            seen_non_empty = True
            consecutive_empty = 0
            extracted.append(row_list)
        elif seen_non_empty:
            consecutive_empty += 1
            if consecutive_empty >= MAX_CONSECUTIVE_EMPTY_ROWS:
                break
            extracted.append(row_list)
    return extracted


def _find_header_and_rows(uploaded_file):
    filename = (getattr(uploaded_file, 'name', '') or '').lower()
    raw_bytes = uploaded_file.read()
    if hasattr(uploaded_file, 'seek'):
        uploaded_file.seek(0)

    required_keys = {'starting_date', 'department', 'venues', 'event_title'}

    if filename.endswith('.csv'):
        text = raw_bytes.decode('utf-8-sig', errors='replace')
        rows = list(csv.reader(io.StringIO(text)))
        if not rows:
            raise ValueError('The uploaded file is empty.')
        for idx, row in enumerate(rows[:25]):
            col_map = _map_headers(row)
            if len(col_map) >= 3 and (required_keys & set(col_map.keys())):
                return rows, idx, col_map
        for idx, row in enumerate(rows):
            if any(cell is not None and str(cell).strip() != '' for cell in row):
                return rows, idx, _map_headers(row)
        raise ValueError('No header row found in the uploaded CSV file.')

    if not (filename.endswith('.xlsx') or filename.endswith('.xlsm')):
        raise ValueError('Unsupported file format. Please upload an Excel (.xlsx) or CSV (.csv) file.')

    wb = openpyxl.load_workbook(io.BytesIO(raw_bytes), data_only=True, read_only=True)
    try:
        sheets_to_check = [wb.active] + [s for s in wb.worksheets if s != wb.active]
        fallback = None
        for sheet in sheets_to_check:
            if sheet is None:
                continue
            rows = _extract_rows_from_sheet(sheet)
            if not rows:
                continue
            for idx, row in enumerate(rows[:25]):
                col_map = _map_headers(row)
                if len(col_map) >= 4 and required_keys.issubset(set(col_map.keys())):
                    return rows, idx, col_map
                if fallback is None and any(cell is not None and str(cell).strip() != '' for cell in row):
                    fallback = (rows, idx, col_map)
        if fallback is not None:
            return fallback
        raise ValueError('The uploaded workbook is empty.')
    finally:
        wb.close()


def process_historical_upload(
    uploaded_file,
    import_status=BookingStatus.COMPLETED,
    skip_conflict_check=True,
    dry_run=False,
    import_mode='strict',
    skip_duplicates=True,
):
    """
    Parse, validate, and bulk-insert historical booking records from Excel/CSV.
    Optimized with O(1) prefetched conflict/duplicate checks and batched bulk_create for 500+ rows.
    """
    if import_status not in ALLOWED_IMPORT_STATUSES:
        raise ValueError('Invalid status selected for historical import.')
    if import_mode not in ('strict', 'skip_invalid'):
        raise ValueError("Invalid import mode. Use 'strict' or 'skip_invalid'.")

    rows, header_idx, col_map = _find_header_and_rows(uploaded_file)

    required_fields = [
        ('starting_date', 'Starting Date'),
        ('department', 'Department Requesting the Booking'),
        ('venues', 'Select a Venue(s)'),
        ('event_title', 'Event/Activity Title'),
    ]
    missing_cols = [label for key, label in required_fields if key not in col_map]
    if missing_cols:
        raise ValueError(
            f"Missing required column(s): {', '.join(missing_cols)}. Please download and use the official Excel template."
        )

    all_venues = list(Venue.objects.all().order_by('id'))
    venues_by_lower = {re.sub(r'\s+', ' ', v.name.strip().lower()): v for v in all_venues}
    venues_by_compact = {re.sub(r'[^a-z0-9]+', '', v.name.strip().lower()): v for v in all_venues}

    candidate_records = []
    errors = []
    total_rows_scanned = 0

    for offset, row in enumerate(rows[header_idx + 1:]):
        row_num = header_idx + 2 + offset
        if not any(cell is not None and str(cell).strip() != '' for cell in row):
            continue
        total_rows_scanned += 1

        def _get(key):
            c_idx = col_map.get(key)
            if c_idx is None or c_idx >= len(row):
                return None
            return row[c_idx]

        try:
            start_dt = _parse_excel_date(_get('starting_date'))
            if start_dt is None:
                raise ValueError('Starting Date is required.')

            end_raw = _get('ending_date')
            end_dt = _parse_excel_date(end_raw) if (end_raw is not None and str(end_raw).strip() != '') else start_dt
            if end_dt < start_dt:
                raise ValueError(f"Ending Date ({end_dt}) cannot be earlier than Starting Date ({start_dt}).")

            department = str(_get('department') or '').strip()
            if not department:
                raise ValueError('Department Requesting the Booking is required.')

            attendees, att_warning = _parse_attendees(_get('attendees'))
            venue_objs = _resolve_venues(_get('venues'), venues_by_lower, venues_by_compact)
            start_t, end_t, slot_warning = _parse_time_slot(_get('time_slots'))
            organizer_name, organizer_email, organizer_phone, contact_raw = _extract_contact_details(
                _get('contact_person'), _get('name')
            )

            full_title = str(_get('event_title') or '').strip()
            if not full_title:
                raise ValueError('Event/Activity Title is required.')

            schedules = []
            cursor = start_dt
            is_all_day = start_t == time(8, 30) and end_t == time(17, 30)
            st_fmt = start_t.strftime('%H:%M')
            et_fmt = end_t.strftime('%H:%M')
            while cursor <= end_dt:
                schedules.append({
                    'date': cursor.isoformat(),
                    'startTime': st_fmt,
                    'endTime': et_fmt,
                    'allDay': is_all_day,
                })
                cursor += timedelta(days=1)

            num_days = max(1, len(schedules))
            for venue_obj in venue_objs:
                warnings = []
                if att_warning:
                    warnings.append(att_warning)
                if slot_warning:
                    warnings.append(slot_warning)
                if venue_obj.capacity is not None and attendees > venue_obj.capacity:
                    warnings.append(f"Attendees ({attendees}) exceed venue capacity ({venue_obj.capacity}).")

                daily_rate = venue_obj.price or Decimal('0.00')
                total_price = daily_rate * Decimal(num_days)
                desc_parts = ['Migrated historical booking record.']
                if contact_raw:
                    desc_parts.append(f"Contact Person: {contact_raw}")
                if len(full_title) > 200:
                    desc_parts.append(f"Full Title: {full_title}")

                candidate_records.append({
                    'row_number': row_num,
                    'venue': venue_obj,
                    'event_title': full_title[:200],
                    'event_description': '\n'.join(desc_parts),
                    'organizer_name': organizer_name,
                    'organizer_email': organizer_email,
                    'organizer_phone': organizer_phone,
                    'organization': department[:255],
                    'start_date': start_dt,
                    'end_date': end_dt,
                    'start_time': start_t,
                    'end_time': end_t,
                    'daily_schedules': schedules,
                    'participant_count': attendees,
                    'status': import_status,
                    'venue_daily_rate': daily_rate,
                    'service_fees': Decimal('0.00'),
                    'total_price': total_price,
                    'contact_raw': contact_raw,
                    'warnings': warnings,
                })
        except ValueError as exc:
            errors.append({'row_number': row_num, 'error': str(exc)})

    # Prefetch existing bookings once across the entire spreadsheet date window for O(1) duplicate & conflict checks
    existing_duplicate_keys = set()
    active_by_venue = defaultdict(list)

    if candidate_records:
        min_start = min(r['start_date'] for r in candidate_records)
        max_end = max(r['end_date'] for r in candidate_records)
        touched_venue_ids = {r['venue'].id for r in candidate_records}

        overlapping_qs = Booking.objects.filter(
            venue_id__in=touched_venue_ids,
            start_date__lte=max_end,
            end_date__gte=min_start,
        ).only('venue_id', 'start_date', 'end_date', 'event_title', 'status')

        for b in overlapping_qs:
            existing_duplicate_keys.add((b.venue_id, b.start_date, b.end_date, (b.event_title or '').strip().lower()))
            if not skip_conflict_check and b.status in ACTIVE_CONFLICT_STATUSES:
                active_by_venue[b.venue_id].append((b.start_date, b.end_date, b.event_title))

    seen_batch_duplicates = set()
    records_to_create = []
    preview_rows = []
    skipped_duplicate_count = 0
    warning_count = 0

    for rec in candidate_records:
        venue_obj = rec['venue']
        dup_key = (venue_obj.id, rec['start_date'], rec['end_date'], rec['event_title'].strip().lower())
        is_duplicate = dup_key in existing_duplicate_keys or dup_key in seen_batch_duplicates

        if not skip_conflict_check and not is_duplicate:
            conflict_title = None
            for ex_start, ex_end, ex_title in active_by_venue[venue_obj.id]:
                if ex_start <= rec['end_date'] and ex_end >= rec['start_date']:
                    conflict_title = ex_title
                    break
            if conflict_title is not None:
                errors.append({
                    'row_number': rec['row_number'],
                    'error': f"Schedule conflict in {venue_obj.name} with '{conflict_title}'.",
                })
                continue
            active_by_venue[venue_obj.id].append((rec['start_date'], rec['end_date'], rec['event_title']))

        if is_duplicate and skip_duplicates:
            skipped_duplicate_count += 1
        else:
            seen_batch_duplicates.add(dup_key)
            records_to_create.append(rec)

        row_warnings = list(rec['warnings'])
        if is_duplicate:
            row_warnings.append(
                'Duplicate event skipped.' if skip_duplicates else 'Duplicate venue/date/title exists in system.'
            )

        warning_text = ' '.join(row_warnings)
        if warning_text:
            warning_count += 1

        preview_rows.append({
            'row_number': rec['row_number'],
            'starting_date': rec['start_date'].isoformat(),
            'ending_date': rec['end_date'].isoformat(),
            'department': rec['organization'],
            'attendees': rec['participant_count'],
            'venue_name': venue_obj.name,
            'time_slot': f"{rec['start_time'].strftime('%H:%M')} - {rec['end_time'].strftime('%H:%M')}",
            'contact_person': rec['contact_raw'],
            'name': rec['organizer_name'],
            'event_title': rec['event_title'],
            'is_duplicate': is_duplicate,
            'will_skip': is_duplicate and skip_duplicates,
            'warning': warning_text,
        })

    created_ids = []
    should_commit = (
        not dry_run
        and records_to_create
        and (import_mode == 'skip_invalid' or not errors)
    )
    if should_commit:
        booking_instances = [
            Booking(
                venue=rec['venue'],
                event_title=rec['event_title'],
                event_description=rec['event_description'],
                organizer_name=rec['organizer_name'],
                organizer_email=rec['organizer_email'],
                organizer_phone=rec['organizer_phone'],
                organization=rec['organization'],
                start_date=rec['start_date'],
                end_date=rec['end_date'],
                start_time=rec['start_time'],
                end_time=rec['end_time'],
                daily_schedules=rec['daily_schedules'],
                participant_count=rec['participant_count'],
                status=rec['status'],
                venue_daily_rate=rec['venue_daily_rate'],
                service_fees=rec['service_fees'],
                total_price=rec['total_price'],
            )
            for rec in records_to_create
        ]
        with transaction.atomic():
            created = Booking.objects.bulk_create(booking_instances, batch_size=250)
            created_ids = [b.id for b in created if b.id is not None]

    return {
        'dry_run': dry_run,
        'import_mode': import_mode,
        'total_rows_scanned': total_rows_scanned,
        'valid_rows': len(records_to_create),
        'duplicate_rows': skipped_duplicate_count,
        'skipped_duplicate_count': skipped_duplicate_count,
        'skipped_error_count': len(errors) if (not dry_run and import_mode == 'skip_invalid') else 0,
        'warning_count': warning_count,
        'created_count': len(records_to_create) if should_commit else 0,
        'created_ids': created_ids,
        'preview_rows': preview_rows,
        'errors': errors,
    }
