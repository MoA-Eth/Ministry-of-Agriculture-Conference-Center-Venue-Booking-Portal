from django.db import migrations, models


def seed_event_mgmt_rejection_template(apps, schema_editor):
    EmailTemplate = apps.get_model('conference', 'EmailTemplate')
    EmailTemplate.objects.get_or_create(
        trigger='event_mgmt_rejection_notification',
        defaults={
            'subject': 'Ministry Rejected Booking: {event} (Ref: MOA-BKG-{ref})',
            'body': (
                'Dear Event Management Team,\n\n'
                'The booking request for "{event}" at {venue} on {date} has been rejected by Ministry Leadership ({officer}).\n\n'
                'Reason Provided: {reason}\n\n'
                'This slot has been released. Please log in to the portal for full details.'
            ),
        },
    )


def noop_reverse(apps, schema_editor):
    pass


class Migration(migrations.Migration):

    dependencies = [
        ('conference', '0015_venue_technical_capabilities'),
    ]

    operations = [
        migrations.AlterField(
            model_name='emailtemplate',
            name='trigger',
            field=models.CharField(
                choices=[
                    ('pending', 'Booking Received (Pending)'),
                    ('management_approved', 'Approved by MoA Management'),
                    ('management_rejected', 'Rejected by MoA Management'),
                    ('partial_paid', 'Advance Payment Confirmed'),
                    ('paid', 'Full Payment Confirmed'),
                    ('approved', 'VIP Override Approved'),
                    ('rejected', 'Booking Rejected / Overridden'),
                    ('cancelled', 'Booking Cancelled'),
                    ('completed', 'Event Completed'),
                    ('reminder_24h', '24h Event Reminder'),
                    ('reminder_48h_pay', '48h Payment Expiration'),
                    ('last_day', 'Meeting Conclusion'),
                    ('event_mgmt_notification', 'Event Mgmt Team — Approval Alert'),
                    ('event_mgmt_rejection_notification', 'Event Mgmt Team — Rejection Alert'),
                ],
                max_length=50,
                unique=True,
            ),
        ),
        migrations.RunPython(seed_event_mgmt_rejection_template, reverse_code=noop_reverse),
    ]
