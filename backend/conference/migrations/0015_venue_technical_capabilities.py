from django.db import migrations

from conference.venue_capabilities import sync_venue_technical_capabilities


def apply_venue_technical_capabilities(apps, schema_editor):
    TechnicalService = apps.get_model('conference', 'TechnicalService')
    Venue = apps.get_model('conference', 'Venue')
    sync_venue_technical_capabilities(TechnicalService, Venue)


def noop_reverse(apps, schema_editor):
    pass


class Migration(migrations.Migration):

    dependencies = [
        ('conference', '0014_booking_override_indicator'),
    ]

    operations = [
        migrations.RunPython(apply_venue_technical_capabilities, reverse_code=noop_reverse),
    ]
