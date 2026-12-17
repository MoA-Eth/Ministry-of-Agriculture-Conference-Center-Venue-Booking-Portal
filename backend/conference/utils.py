import html
import logging
from email.utils import parseaddr

from django.conf import settings
from django.core.mail import EmailMultiAlternatives, get_connection

from .models import EmailTemplate

logger = logging.getLogger(__name__)


def _resolve_from_email():
    configured = (getattr(settings, 'DEFAULT_FROM_EMAIL', '') or '').strip()
    if configured:
        return configured
    host_user = (getattr(settings, 'EMAIL_HOST_USER', '') or '').strip()
    return f"MoA Conference Center <{host_user}>" if host_user else 'noreply@moa.gov.et'


def _is_valid_email(value):
    _, addr = parseaddr(str(value or '').strip())
    return bool(addr and '@' in addr and '.' in addr.split('@', 1)[1])


def get_event_management_emails():
    """
    Gather all Event Management Team email addresses:
    all active SystemUser/User accounts with role='event_management' PLUS
    configured shared mailbox addresses (e.g. moacc-events@moa.gov.et).
    """
    from .models import SystemUser
    from django.contrib.auth.models import User

    candidates = []
    candidates.extend(
        SystemUser.objects.filter(role='event_management')
        .exclude(email='')
        .values_list('email', flat=True)
    )
    candidates.extend(
        User.objects.filter(system_profile__role='event_management', is_active=True)
        .exclude(email='')
        .values_list('email', flat=True)
    )

    configured_list = getattr(settings, 'EVENT_MANAGEMENT_EMAILS', None)
    if configured_list:
        if isinstance(configured_list, str):
            candidates.extend(e.strip() for e in configured_list.split(','))
        else:
            candidates.extend(configured_list)

    legacy_single = getattr(settings, 'EVENT_MANAGEMENT_EMAIL', None)
    if legacy_single:
        candidates.append(legacy_single)

    if not configured_list and not legacy_single:
        candidates.append('moacc-events@moa.gov.et')

    seen = set()
    to_emails = []
    for raw in candidates:
        addr = str(raw or '').strip()
        if not addr or not _is_valid_email(addr):
            continue
        key = addr.lower()
        if key not in seen:
            seen.add(key)
            to_emails.append(addr)
    return to_emails


def send_automated_email(booking, trigger_type):
    """
    Sends a professional HTML email based on stored templates.
    Triggers: pending, management_approved, management_rejected, partial_paid,
    paid, approved, rejected, cancelled, completed, dates_amended
    """
    try:
        template = EmailTemplate.objects.filter(trigger=trigger_type).first()
        if not template:
            default_subjects = {
                'cancelled': 'Booking Cancelled: {event} (Ref: {ref})',
                'rejected': 'Booking Request Declined: {event}',
                'management_approved': 'Request Approved by MoA Management: {event}',
                'management_rejected': 'Booking Request Declined by MoA Management: {event}',
                'pending': 'Request Received: {event}',
                'paid': 'Booking Confirmed (Fully Paid): {event}',
                'approved': 'VIP Booking Approved: {event}',
                'dates_amended': 'Booking Dates Updated: {event} (Ref: {ref})',
            }
            default_bodies = {
                'cancelled': (
                    'Dear {name},\n\nYour booking for "{event}" at {venue} (Ref: {ref}) has been cancelled.\n\n'
                    'Cancellation Reason:\n{reason}\n\n'
                    'If you have any questions or require an alternate scheduling arrangement, please contact the Ministry of Agriculture Events team.'
                ),
                'management_rejected': (
                    'Dear {name},\n\nWe regret to inform you that your booking request for {event} could not be approved by Ministry of Agriculture Management.\n\n'
                    'Reason Provided: {reason}\n\n'
                    'Please contact the MoA Events team if you need further clarification.'
                ),
                'rejected': 'Dear {name},\n\nWe regret to inform you that your booking request for {event} could not be accommodated.\n\nReason: {reason}',
                'dates_amended': (
                    'Dear {name},\n\nThe scheduled dates for your booking "{event}" at {venue} (Ref: {ref}) have been amended by the Event Management team.\n\n'
                    'Updated Booking Period: {dates}\n\n'
                    'Please review the updated schedule in your portal. Contact the Ministry of Agriculture Events team if you have any questions.'
                ),
            }
            if trigger_type in default_subjects:
                class DummyTemplate:
                    subject = default_subjects[trigger_type]
                    body = default_bodies.get(trigger_type, 'Booking update for {event}. Status: {status}.\nReason: {reason}')
                template = DummyTemplate()
            else:
                logger.warning("No database template found for trigger '%s'", trigger_type)
                return False

        reason_text = (booking.rejection_reason or '').strip()
        date_range_str = (
            booking.start_date.strftime('%B %d, %Y')
            if booking.start_date == booking.end_date
            else f"{booking.start_date.strftime('%B %d, %Y')} - {booking.end_date.strftime('%B %d, %Y')}"
        )
        placeholders = {
            '{name}': booking.organizer_name,
            '{event}': booking.event_title,
            '{venue}': booking.venue.name,
            '{date}': booking.start_date.strftime('%B %d, %Y'),
            '{start_date}': booking.start_date.strftime('%B %d, %Y'),
            '{end_date}': booking.end_date.strftime('%B %d, %Y'),
            '{dates}': date_range_str,
            '{ref}': f"MOA-BKG-{booking.id}",
            '{status}': booking.get_status_display(),
            '{reason}': reason_text or 'No specific reason provided.',
        }

        subject = template.subject
        body_text = template.body
        for key, value in placeholders.items():
            subject = subject.replace(key, str(value))
            body_text = body_text.replace(key, str(value))

        if trigger_type == 'cancelled' and '{reason}' not in template.body:
            if reason_text:
                body_text += f"\n\nCancellation Reason:\n{reason_text}"
            else:
                body_text += "\n\nCancellation Reason:\nNo specific reason provided."

        if not _is_valid_email(booking.organizer_email):
            logger.warning("Skipping '%s' email: invalid organizer email '%s'", trigger_type, booking.organizer_email)
            return False

        body_html = _build_html_email(subject, body_text, booking, trigger_type)
        reply_to = [settings.EMAIL_HOST_USER] if _is_valid_email(getattr(settings, 'EMAIL_HOST_USER', '')) else None

        msg = EmailMultiAlternatives(
            subject=subject,
            body=body_text,
            from_email=_resolve_from_email(),
            to=[booking.organizer_email],
            reply_to=reply_to,
        )
        msg.attach_alternative(body_html, "text/html")
        msg.send(fail_silently=False)

        logger.info("Email '%s' sent to %s", trigger_type, booking.organizer_email)
        return True

    except Exception as e:
        logger.exception("[SMTP ERROR] Failed to send '%s' to %s: %s", trigger_type, getattr(booking, 'organizer_email', ''), e)
        return False


def _build_html_email(subject, body_text, booking, trigger_type):
    """
    Wraps the body in an Outlook- and Gmail-compatible branded HTML template.
    Uses standard 6-digit hex colors (avoiding 8-digit RGBA hex strings that Outlook ignores).
    """
    styles = {
        'pending': ('#d97706', '#fef3c7', 'Request Received'),
        'management_approved': ('#0d9488', '#ccfbf1', 'Ministry Approved'),
        'management_rejected': ('#b45309', '#fef3c7', 'Ministry Rejected'),
        'partial_paid': ('#2563eb', '#dbeafe', 'First Payment Confirmed'),
        'paid': ('#059669', '#d1fae5', 'Fully Confirmed'),
        'approved': ('#7c3aed', '#ede9fe', 'VIP Priority Approved'),
        'rejected': ('#dc2626', '#fee2e2', 'Booking Not Possible'),
        'cancelled': ('#475569', '#f1f5f9', 'Booking Cancelled'),
        'completed': ('#1e293b', '#e2e8f0', 'Event Concluded'),
        'dates_amended': ('#0d9488', '#ccfbf1', 'Schedule Amended'),
        'event_mgmt_notification': ('#0d9488', '#ccfbf1', 'Ministry Approved'),
        'event_mgmt_rejection_notification': ('#dc2626', '#fee2e2', 'Ministry Rejected'),
    }
    accent, badge_bg, default_label = styles.get(
        trigger_type, ('#268053', '#d1fae5', trigger_type.replace('_', ' ').title())
    )

    body_paragraphs = ''.join(
        f'<p style="margin:0 0 16px 0; font-size:15px; line-height:1.7; color:#374151;">{html.escape(line)}</p>'
        for line in body_text.split('\n') if line.strip()
    )

    escaped_subject = html.escape(subject)
    escaped_title = html.escape(booking.event_title or '')
    escaped_venue = html.escape(booking.venue.name if booking.venue else '')
    reason_text = html.escape(booking.rejection_reason or 'No specific reason provided.')

    reason_block = ''
    if trigger_type in ('cancelled', 'rejected', 'management_rejected', 'event_mgmt_rejection_notification'):
        reason_heading = 'Cancellation Reason' if trigger_type == 'cancelled' else 'Rejection Reason'
        reason_block = f'''<tr>
            <td style="padding: 14px 0 0 0; border-top: 1px solid #edf2f7;">
                <div style="font-size: 11px; color: #b91c1c; margin-bottom: 6px; font-weight: 800; text-transform: uppercase; letter-spacing: 0.5px;">{reason_heading}</div>
                <div style="font-size: 13px; color: #450a0a; font-weight: 600; line-height: 1.5; background-color: #fef2f2; padding: 12px 16px; border-left: 3px solid #ef4444;">{reason_text}</div>
            </td>
        </tr>'''

    return f"""
<!DOCTYPE html>
<html lang="en" xmlns="http://www.w3.org/1999/xhtml">
<head>
    <meta charset="utf-8">
    <meta name="viewport" content="width=device-width">
    <meta http-equiv="X-UA-Compatible" content="IE=edge">
    <title>{escaped_subject}</title>
    <style>
        @media screen and (max-width: 600px) {{
            .email-container {{ width: 100% !important; }}
            .mobile-padding {{ padding: 25px 20px !important; }}
        }}
    </style>
</head>
<body style="margin: 0; padding: 0 !important; background-color: #f4f7f5; font-family: 'Segoe UI', Arial, Helvetica, sans-serif;">
    <center style="width: 100%; background-color: #f4f7f5; padding: 40px 0;">
        <!--[if mso | IE]>
        <table role="presentation" border="0" cellpadding="0" cellspacing="0" width="600" align="center">
        <tr><td>
        <![endif]-->
        <div style="max-width: 600px; margin: 0 auto; background-color: #ffffff; border-radius: 16px; overflow: hidden;" class="email-container">
            <table role="presentation" cellspacing="0" cellpadding="0" border="0" width="100%">
                <tr>
                    <td style="background-color: #1b4332; padding: 36px 40px; text-align: center;" class="mobile-padding">
                        <div style="font-size: 10px; font-weight: 800; color: #8cbaa2; text-transform: uppercase; letter-spacing: 3px; margin-bottom: 10px;">Ministry of Agriculture &bull; Ethiopia</div>
                        <h1 style="margin: 0; font-size: 24px; color: #ffffff; font-weight: 800;">MoA Conference Center</h1>
                    </td>
                </tr>
            </table>

            <table role="presentation" cellspacing="0" cellpadding="0" border="0" width="100%">
                <tr>
                    <td style="padding: 36px 40px 20px 40px; text-align: center;" class="mobile-padding">
                        <div style="display: inline-block; background-color: {badge_bg}; color: {accent}; font-size: 12px; font-weight: 800; text-transform: uppercase; letter-spacing: 1.5px; padding: 10px 22px; border-radius: 999px; margin-bottom: 26px;">
                            {default_label}
                        </div>
                        <div style="font-size: 16px; line-height: 1.6; color: #374151; text-align: left;">
                            {body_paragraphs}
                        </div>
                    </td>
                </tr>
            </table>

            <table role="presentation" cellspacing="0" cellpadding="0" border="0" width="100%">
                <tr>
                    <td style="padding: 16px 40px 36px 40px;" class="mobile-padding">
                        <table role="presentation" cellspacing="0" cellpadding="0" border="0" width="100%" style="background-color: #f9fafb; border: 1px solid #edf2f7;">
                            <tr>
                                <td style="padding: 26px;">
                                    <h3 style="margin: 0 0 18px 0; font-size: 14px; font-weight: 800; color: #1a202c; text-transform: uppercase; letter-spacing: 1px; border-bottom: 2px solid {accent}; display: inline-block; padding-bottom: 4px;">Booking Summary</h3>
                                    <table role="presentation" cellspacing="0" cellpadding="0" border="0" width="100%">
                                        <tr>
                                            <td style="padding: 10px 0; border-bottom: 1px solid #edf2f7;">
                                                <div style="font-size: 12px; color: #718096; margin-bottom: 3px; font-weight: 600;">Reference Number</div>
                                                <div style="font-size: 14px; color: #1a202c; font-weight: 800;">MOA-BKG-{booking.id}</div>
                                            </td>
                                        </tr>
                                        <tr>
                                            <td style="padding: 10px 0; border-bottom: 1px solid #edf2f7;">
                                                <div style="font-size: 12px; color: #718096; margin-bottom: 3px; font-weight: 600;">Event Name</div>
                                                <div style="font-size: 14px; color: #1a202c; font-weight: 800;">{escaped_title}</div>
                                            </td>
                                        </tr>
                                        <tr>
                                            <td style="padding: 10px 0;">
                                                <div style="font-size: 12px; color: #718096; margin-bottom: 3px; font-weight: 600;">Venue</div>
                                                <div style="font-size: 14px; color: #1a202c; font-weight: 800;">{escaped_venue}</div>
                                            </td>
                                        </tr>
                                        {reason_block}
                                    </table>
                                </td>
                            </tr>
                        </table>
                    </td>
                </tr>
            </table>

            <table role="presentation" cellspacing="0" cellpadding="0" border="0" width="100%">
                <tr>
                    <td style="padding: 0 40px 36px 40px; text-align: left;" class="mobile-padding">
                        <div style="font-size: 13px; color: #718096; line-height: 1.6; border-left: 4px solid #cbd5e0; padding-left: 16px;">
                            <strong>Need help?</strong> If you have questions regarding this booking, please contact the ICT/Event Management team at the Ministry of Agriculture.
                        </div>
                    </td>
                </tr>
            </table>

            <table role="presentation" cellspacing="0" cellpadding="0" border="0" width="100%">
                <tr>
                    <td style="background-color: #f8fafc; padding: 26px 40px; text-align: center; border-top: 1px solid #edf2f7;">
                        <p style="margin: 0; font-size: 12px; color: #94a3b8; font-weight: 600;">Ministry of Agriculture &bull; Addis Ababa, Ethiopia</p>
                        <p style="margin: 6px 0 0 0; font-size: 11px; color: #cbd5e1;">&copy; 2026 MoA Conference Management System</p>
                    </td>
                </tr>
            </table>
        </div>
        <!--[if mso | IE]>
        </td></tr>
        </table>
        <![endif]-->
    </center>
</body>
</html>
"""


def log_action(user, action, details, request=None):
    """Records an administrative action in the AuditLog."""
    from .models import AuditLog

    ip_address = None
    if request:
        x_forwarded_for = request.META.get('HTTP_X_FORWARDED_FOR')
        if x_forwarded_for:
            ip_address = x_forwarded_for.split(',')[0]
        else:
            ip_address = request.META.get('REMOTE_ADDR')

    AuditLog.objects.create(
        user=user if user and user.is_authenticated else None,
        action=action,
        details=details,
        ip_address=ip_address,
    )


def _send_per_recipient(subject, body_text, body_html, to_emails):
    """
    Send one message per recipient over a shared SMTP connection so that a single
    rejected or unreachable address cannot block delivery to Outlook/MoA recipients.
    """
    from_email = _resolve_from_email()
    reply_to = [settings.EMAIL_HOST_USER] if _is_valid_email(getattr(settings, 'EMAIL_HOST_USER', '')) else None
    sent_recipients = []
    failed_recipients = []

    try:
        connection = get_connection(fail_silently=False)
        connection.open()
    except Exception as conn_exc:
        logger.exception("[EVENT MGMT EMAIL] Failed to open SMTP connection: %s", conn_exc)
        return sent_recipients, [(addr, str(conn_exc)) for addr in to_emails]

    try:
        for recipient in to_emails:
            try:
                msg = EmailMultiAlternatives(
                    subject=subject,
                    body=body_text,
                    from_email=from_email,
                    to=[recipient],
                    reply_to=reply_to,
                    connection=connection,
                )
                msg.attach_alternative(body_html, "text/html")
                msg.send(fail_silently=False)
                sent_recipients.append(recipient)
            except Exception as rec_exc:
                logger.warning("[EVENT MGMT EMAIL] Failed sending to %s: %s", recipient, rec_exc)
                failed_recipients.append((recipient, str(rec_exc)))
    finally:
        try:
            connection.close()
        except Exception:
            pass

    return sent_recipients, failed_recipients


def send_event_management_decision_email(booking, decision='approved', acted_by=None):
    """
    Sends an email notification to all Event Management Team recipients
    (including moacc-events@moa.gov.et / configured EVENT_MANAGEMENT_EMAILS)
    whenever Ministry Leadership approves or rejects a booking.
    """
    try:
        from django.utils import timezone

        is_rejected = (decision == 'rejected')
        trigger = 'event_mgmt_rejection_notification' if is_rejected else 'event_mgmt_notification'

        to_emails = get_event_management_emails()
        if not to_emails:
            logger.warning("[EVENT MGMT EMAIL] No valid Event Management email addresses found.")
            return False

        officer = acted_by or getattr(booking, 'management_approved_by', None)
        officer_name = 'Ministry Leadership'
        if officer:
            try:
                officer_name = officer.system_profile.name
            except Exception:
                officer_name = officer.get_full_name() or officer.username

        action_time = (getattr(booking, 'management_approved_at', None) or timezone.now()).strftime('%B %d, %Y at %I:%M %p UTC')

        date_str = (
            booking.start_date.strftime('%B %d, %Y')
            if booking.start_date == booking.end_date
            else f"{booking.start_date.strftime('%B %d, %Y')} to {booking.end_date.strftime('%B %d, %Y')}"
        )
        tech_list = ", ".join([s.name for s in booking.technical_services.all()]) or "None"
        supp_list = ", ".join([s.name for s in booking.support_services.all()]) or "None"
        reason_text = (booking.rejection_reason or '').strip()

        if is_rejected:
            default_subject = "Ministry Rejected Booking: {event} (Ref: MOA-BKG-{ref})"
            default_body = (
                "Dear Event Management Team,\n\n"
                "The booking request for \"{event}\" at {venue} on {date} has been rejected by Ministry Leadership ({officer}).\n\n"
                "Reason Provided: {reason}\n\n"
                "This slot has been released. Please log in to the portal for full details."
            )
            status_label = 'Rejected by MoA Management'
        else:
            default_subject = "Ministry Approved Booking: {event} (Ref: MOA-BKG-{ref})"
            default_body = (
                "Dear Event Management Team,\n\n"
                "The booking request for \"{event}\" has been reviewed and approved by Ministry Leadership ({officer}).\n\n"
                "The request is now ready for Event Management review, scheduling verification, service coordination, and payment processing. Please log in to the portal to manage this booking."
            )
            status_label = 'Approved by MoA Management'

        try:
            tmpl = EmailTemplate.objects.get(trigger=trigger)
            raw_subject = tmpl.subject
            raw_body = tmpl.body
        except EmailTemplate.DoesNotExist:
            raw_subject = default_subject
            raw_body = default_body

        placeholders = {
            '{name}': booking.organizer_name,
            '{event}': booking.event_title,
            '{venue}': booking.venue.name,
            '{date}': date_str,
            '{ref}': str(booking.id),
            '{status}': status_label,
            '{reason}': reason_text or 'No specific reason provided.',
            '{officer}': officer_name,
            '{approval_time}': action_time,
            '{org}': booking.organization or 'N/A',
            '{tech}': tech_list,
            '{support}': supp_list,
            '{attendees}': str(booking.participant_count),
        }
        subject = raw_subject
        body_text = raw_body
        for key, value in placeholders.items():
            subject = subject.replace(key, str(value))
            body_text = body_text.replace(key, str(value))

        body_html = _build_html_email(subject, body_text, booking, trigger)
        sent, failed = _send_per_recipient(subject, body_text, body_html, to_emails)

        if sent:
            logger.info("[EVENT MGMT EMAIL OK] '%s' sent to %s for MOA-BKG-%s", trigger, sent, booking.id)
        if failed:
            logger.warning("[EVENT MGMT EMAIL PARTIAL] Failures for MOA-BKG-%s: %s", booking.id, failed)
        return len(sent) > 0

    except Exception as e:
        logger.exception("[EVENT MGMT EMAIL ERROR] Failed to send '%s' to Event Management: %s", decision, e)
        return False


def send_event_management_approval_email(booking, approved_by=None):
    """Send Event Management notification when Ministry Leadership approves a booking."""
    return send_event_management_decision_email(booking, decision='approved', acted_by=approved_by)


def send_event_management_rejection_email(booking, rejected_by=None):
    """Send Event Management notification when Ministry Leadership rejects a booking."""
    return send_event_management_decision_email(booking, decision='rejected', acted_by=rejected_by)
