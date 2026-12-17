from django.core.management.base import BaseCommand
from conference.models import TechnicalService, SupportService, EmailTemplate, Venue
from conference.venue_capabilities import sync_venue_technical_capabilities

class Command(BaseCommand):
    help = 'Seeds technical services, support services, and official email templates'

    def handle(self, *args, **options):
        # 1. SEED TECHNICAL SERVICES
        self.stdout.write('Seeding technical services...')
        ts_prices = {
            'Internet Access': 100.00, 'HDMI Connection': 50.00, 'Wireless Sharing': 75.00,
            'LED Screen / Display': 500.00, 'Microphone': 150.00, 'Sound System': 300.00,
            'Video Conferencing': 400.00, 'Photography': 1000.00, 'Meeting Recording': 200.00,
            'Livestreaming': 800.00, 'Interpretation System': 1500.00, 'Voting System': 600.00
        }
        for name, price in ts_prices.items():
            TechnicalService.objects.update_or_create(
                name=name, defaults={'price': price}
            )
        sync_venue_technical_capabilities(TechnicalService, Venue)

        # 2. SEED SUPPORT SERVICES
        self.stdout.write('Seeding support services...')
        ss_names = ['Stationery', 'Coffee Break', 'Lunch Catering', 'Water Service', 'Security Support']
        for name in ss_names:
            SupportService.objects.update_or_create(name=name, defaults={'price': 150.00})

        # 3. SEED ALL NEW EMAIL TEMPLATES
        self.stdout.write('Seeding professional email templates...')
        templates = [
            {'trigger': 'pending', 'subject': 'Request Received: {event}', 'body': 'Dear {name},\n\nWe have received your booking request for {event} at {venue} on {date}. Your reference ID is {ref}.\n\nYour request is currently pending administrative review by the Ministry of Agriculture Leadership. You will be notified once the status is updated.'},
            {'trigger': 'management_approved', 'subject': 'Request Approved by MoA Management: {event}', 'body': 'Dear {name},\n\nYour booking request for {event} at {venue} on {date} has been reviewed and approved by Ministry of Agriculture Management.\n\nYour request has now been forwarded to the Event Management team for processing. Please note that your booking is not fully confirmed until payment is processed or further instructions are provided.'},
            {'trigger': 'management_rejected', 'subject': 'Booking Request Declined by MoA Management: {event}', 'body': 'Dear {name},\n\nWe regret to inform you that your booking request for {event} could not be approved by Ministry of Agriculture Management.\n\nReason Provided: {reason}\n\nWe apologize for any inconvenience. Please contact the MoA Events team if you need further clarification.'},
            {'trigger': 'partial_paid', 'subject': 'Advance Payment Confirmed: {event}', 'body': 'Dear {name},\n\nWe have successfully received your advance payment for {event} (Ref: {ref}). Your booking is now conditionally secured.\n\nPlease ensure the remaining balance is settled prior to the event.'},
            {'trigger': 'paid', 'subject': 'Booking Confirmed (Fully Paid): {event}', 'body': 'Dear {name},\n\nThank you for your full payment. Your booking for {event} at {venue} on {date} is now officially confirmed. We look forward to hosting you.'},
            {'trigger': 'approved', 'subject': 'VIP Booking Approved: {event}', 'body': 'Dear {name},\n\nYour VIP priority booking request for {event} at {venue} on {date} has been approved. This time slot is securely reserved for your event.'},
            {'trigger': 'rejected', 'subject': 'Booking Request Rejected: {event}', 'body': 'Dear {name},\n\nWe regret to inform you that your booking request for {event} could not be accommodated. This time slot may have been overridden by a high-priority state event or there is a scheduling conflict.\n\nReason Provided: {reason}\n\nWe apologize for the inconvenience.'},
            {'trigger': 'cancelled', 'subject': 'Booking Cancelled: {event}', 'body': 'Dear {name},\n\nYour booking for {event} (Ref: {ref}) has been cancelled.\n\nCancellation Reason:\n{reason}\n\nIf you have any questions or require an alternate scheduling arrangement, please contact the Ministry of Agriculture Events team.'},
            {'trigger': 'completed', 'subject': 'Thank You: {event} Concluded', 'body': 'Dear {name},\n\nYour event "{event}" at {venue} has successfully concluded. Thank you for choosing the Ministry of Agriculture Conference Center.\n\nWe hope the facility and services met your highest expectations. We look forward to hosting you again.'},
            {'trigger': 'reminder_24h', 'subject': 'Reminder: Your Event Starts Tomorrow!', 'body': 'Dear {name},\n\nThis is a friendly reminder that your event "{event}" at {venue} is scheduled to begin tomorrow. Please ensure all preparations are in place.'},
            {'trigger': 'reminder_48h_pay', 'subject': 'Action Required: Pending Payment for {event}', 'body': 'Dear {name},\n\nYour booking for {event} (Ref: {ref}) is currently pending payment. Please note that unconfirmed bookings may be automatically released or overridden. Kindly complete your payment to secure the venue.'},
            {'trigger': 'last_day', 'subject': 'Event Conclusion: {event}', 'body': 'Dear {name},\n\nToday marks the conclusion of your scheduled event "{event}". We kindly remind you to ensure all personal belongings and external equipment are cleared from the venue. Thank you.'},
            {'trigger': 'event_mgmt_notification', 'subject': 'Ministry Approved Booking: {event} (Ref: MOA-BKG-{ref})', 'body': 'Dear Event Management Team,\n\nThe booking request for "{event}" has been reviewed and approved by Ministry Leadership ({officer}).\n\nThe request is now ready for Event Management review, scheduling verification, service coordination, and payment processing. Please log in to the portal to manage this booking.'},
            {'trigger': 'event_mgmt_rejection_notification', 'subject': 'Ministry Rejected Booking: {event} (Ref: MOA-BKG-{ref})', 'body': 'Dear Event Management Team,\n\nThe booking request for "{event}" at {venue} on {date} has been rejected by Ministry Leadership ({officer}).\n\nReason Provided: {reason}\n\nThis slot has been released. Please log in to the portal for full details.'},
        ]

        for t in templates:
            EmailTemplate.objects.update_or_create(
                trigger=t['trigger'],
                defaults={'subject': t['subject'], 'body': t['body']}
            )

        self.stdout.write(self.style.SUCCESS('Successfully seeded Technical Services, Support Services, and Email Templates!'))
