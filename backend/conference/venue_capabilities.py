"""Canonical venue-specific technical capability profiles and sync helper."""

from decimal import Decimal

VENUE_TECHNICAL_CAPABILITIES = (
    'LED screen, wireless microphones, and related accessories',
    'Video conferencing facilities',
    'Chairperson unit microphones (moderator functionality required)',
    'Video and audio recording',
    'Electronic voting facilities',
    'Smart screen connectivity',
    'Wireless microphones',
)

VENUE_PROFILE_CAPABILITIES = {
    'auditorium': [
        'LED screen, wireless microphones, and related accessories',
        'Video conferencing facilities',
        'Chairperson unit microphones (moderator functionality required)',
        'Video and audio recording',
        'Electronic voting facilities',
    ],
    'meeting_90': [
        'LED screen, wireless microphones, and related accessories',
        'Video conferencing facilities',
        'Video and audio recording',
    ],
    'syndicate': [
        'Smart screen connectivity',
        'Wireless microphones',
        'Video and audio recording',
    ],
}


def resolve_venue_profile(venue_name, capacity=None):
    """Map a venue record to its technical capability profile key, if any."""
    name = (venue_name or '').strip().lower()
    if not name:
        return None

    if (
        name in ('abol hall', 'auditorium', 'main auditorium')
        or 'abol' in name
        or ('auditorium' in name and 'adey' not in name)
    ):
        return 'auditorium'

    if (
        name in ('adey hall', '90-person meeting room')
        or '90-person' in name
        or (capacity == 90 and 'adey' in name)
    ):
        return 'meeting_90'

    if (
        'syndicate' in name
        or name in ('adey hall a', 'adey hall b', 'lamebora hall', 'lamebora hall a', 'lamebora hall b')
    ):
        return 'syndicate'

    return None


def sync_venue_technical_capabilities(technical_service_model, venue_model):
    """Ensure canonical venue technical capabilities exist and map them to matching venues."""
    service_ids_by_name = {}
    for cap_name in VENUE_TECHNICAL_CAPABILITIES:
        service, _ = technical_service_model.objects.get_or_create(
            name=cap_name,
            defaults={'price': Decimal('0.00')},
        )
        service_ids_by_name[cap_name] = str(service.id)

    for venue in venue_model.objects.all():
        profile = resolve_venue_profile(venue.name, venue.capacity)
        if profile is None:
            continue
        venue.included_services = [
            service_ids_by_name[cap_name]
            for cap_name in VENUE_PROFILE_CAPABILITIES[profile]
        ]
        venue.save(update_fields=['included_services'])
