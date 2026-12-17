from datetime import date, time
from decimal import Decimal
import io
from unittest.mock import patch

import openpyxl
from django.contrib.auth.models import User
from django.core.files.uploadedfile import SimpleUploadedFile
from rest_framework.test import APITestCase

from conference.historical_import import TEMPLATE_COLUMNS

from conference.models import AuditLog, Booking, Department, MaintenanceUpdate, Notification, SystemUser, TechnicalService, Venue
from conference.venue_capabilities import VENUE_PROFILE_CAPABILITIES, sync_venue_technical_capabilities


class BookingDateAmendmentTests(APITestCase):
    def setUp(self):
        self.venue = Venue.objects.create(
            name="Main Auditorium",
            type="Theatre/Auditorium",
            capacity=200,
            best_for="Conferences",
            price=Decimal("2000.00"),
            status="vacant",
        )
        self.em_user = User.objects.create_user(username="em@moa.gov.et", email="em@moa.gov.et", password="pass")
        SystemUser.objects.create(user=self.em_user, name="Event Manager", email="em@moa.gov.et", role="event_management")

        self.org_user = User.objects.create_user(username="org@moa.gov.et", email="org@moa.gov.et", password="pass")
        SystemUser.objects.create(user=self.org_user, name="Organizer", email="org@moa.gov.et", role="organizer")

        self.booking = Booking.objects.create(
            user=self.org_user,
            venue=self.venue,
            event_title="Agri Summit",
            organizer_name="Organizer",
            organizer_email="org@moa.gov.et",
            organization="MoA",
            start_date=date(2026, 12, 10),
            end_date=date(2026, 12, 12),
            start_time=time(9, 0),
            end_time=time(17, 0),
            daily_schedules=[
                {"date": "2026-12-10", "startTime": "09:00", "endTime": "17:00", "allDay": False},
                {"date": "2026-12-11", "startTime": "09:00", "endTime": "17:00", "allDay": False},
                {"date": "2026-12-12", "startTime": "09:00", "endTime": "17:00", "allDay": False},
            ],
            participant_count=80,
            status="management_approved",
            venue_daily_rate=Decimal("0.00"),
            service_fees=Decimal("500.00"),
            total_price=Decimal("6500.00"),
        )

    @patch("conference.views.BookingViewSet._trigger_email")
    def test_event_management_can_extend_booking_dates(self, mock_email):
        self.client.force_authenticate(user=self.em_user)
        resp = self.client.post(
            f"/api/bookings/{self.booking.id}/amend_dates/",
            {
                "new_start_date": "2026-12-10",
                "new_end_date": "2026-12-14",
                "reason": "Added two workshop days",
            },
            format="json",
        )
        self.assertEqual(resp.status_code, 200)
        self.booking.refresh_from_db()
        self.assertEqual(self.booking.start_date, date(2026, 12, 10))
        self.assertEqual(self.booking.end_date, date(2026, 12, 14))
        self.assertEqual(len(self.booking.daily_schedules), 5)
        self.assertEqual(self.booking.total_price, Decimal("10500.00"))
        self.assertTrue(AuditLog.objects.filter(action="Booking Dates Amended (Extended)").exists())
        self.assertTrue(Notification.objects.filter(recipient=self.org_user, title="Booking Period Extended").exists())
        mock_email.assert_called_once_with(self.booking, "dates_amended")

    @patch("conference.views.BookingViewSet._trigger_email")
    def test_event_management_can_reduce_booking_dates_and_trim_schedules(self, mock_email):
        self.client.force_authenticate(user=self.em_user)
        resp = self.client.patch(
            f"/api/bookings/{self.booking.id}/amend_dates/",
            {
                "new_start_date": "2026-12-11",
                "new_end_date": "2026-12-11",
                "reason": "Shortened to single day",
            },
            format="json",
        )
        self.assertEqual(resp.status_code, 200)
        self.booking.refresh_from_db()
        self.assertEqual(self.booking.start_date, date(2026, 12, 11))
        self.assertEqual(self.booking.end_date, date(2026, 12, 11))
        self.assertEqual(
            self.booking.daily_schedules,
            [{"date": "2026-12-11", "startTime": "09:00", "endTime": "17:00", "allDay": False}],
        )
        self.assertEqual(self.booking.total_price, Decimal("2500.00"))
        self.assertTrue(AuditLog.objects.filter(action="Booking Dates Amended (Reduced)").exists())
        self.assertTrue(Notification.objects.filter(recipient=self.org_user, title="Booking Period Reduced").exists())

    @patch("conference.views.BookingViewSet._trigger_email")
    def test_blocks_conflicting_date_amendment(self, mock_email):
        Booking.objects.create(
            venue=self.venue,
            event_title="Other Confirmed Event",
            organizer_name="Other",
            organizer_email="other@moa.gov.et",
            organization="MoA",
            start_date=date(2026, 12, 13),
            end_date=date(2026, 12, 13),
            start_time=time(10, 0),
            end_time=time(15, 0),
            participant_count=30,
            status="paid",
            total_price=Decimal("2000.00"),
        )
        self.client.force_authenticate(user=self.em_user)
        resp = self.client.post(
            f"/api/bookings/{self.booking.id}/amend_dates/",
            {"new_end_date": "2026-12-13"},
            format="json",
        )
        self.assertEqual(resp.status_code, 400)
        self.assertIn("Schedule conflict on 2026-12-13", resp.json()["error"])
        mock_email.assert_not_called()

    def test_organizer_cannot_amend_booking_dates(self):
        self.client.force_authenticate(user=self.org_user)
        resp = self.client.post(
            f"/api/bookings/{self.booking.id}/amend_dates/",
            {"new_end_date": "2026-12-14"},
            format="json",
        )
        self.assertEqual(resp.status_code, 403)


class UtilizationReportTests(APITestCase):
    def setUp(self):
        self.hall = Venue.objects.create(
            name="Grand Hall",
            type="Theatre/Auditorium",
            capacity=100,
            best_for="Summits",
            price=Decimal("3000.00"),
            status="vacant",
        )
        self.boardroom = Venue.objects.create(
            name="Exec Boardroom",
            type="Boardroom",
            capacity=20,
            best_for="Meetings",
            price=Decimal("1000.00"),
            status="out_of_order",
        )
        self.em_user = User.objects.create_user(username="em2@moa.gov.et", email="em2@moa.gov.et", password="pass")
        SystemUser.objects.create(user=self.em_user, name="EM Officer", email="em2@moa.gov.et", role="event_management")

        self.org_user = User.objects.create_user(username="alice@moa.gov.et", email="alice@moa.gov.et", password="pass")
        SystemUser.objects.create(user=self.org_user, name="Alice T", email="alice@moa.gov.et", role="organizer")

        Department.objects.create(name="Crop Development Directorate", category="executive_office", is_active=True)
        Department.objects.create(name="Finance Office", category="executive_office", is_active=True)

        # 2-day paid booking in Grand Hall: Dec 8-9, 2026 (09:00-13:00 -> 4h/day = 8h total)
        Booking.objects.create(
            user=self.org_user,
            venue=self.hall,
            event_title="Seed Policy Forum",
            organizer_name="Alice T",
            organizer_email="alice@moa.gov.et",
            organization="Crop Development Directorate",
            start_date=date(2026, 12, 8),
            end_date=date(2026, 12, 9),
            start_time=time(9, 0),
            end_time=time(13, 0),
            participant_count=80,
            status="paid",
            total_price=Decimal("6000.00"),
        )
        # Completed booking in Grand Hall: Dec 10, 2026 (14:00-17:00 -> 3h)
        Booking.objects.create(
            user=self.org_user,
            venue=self.hall,
            event_title="Soil Review",
            organizer_name="Alice T",
            organizer_email="alice@moa.gov.et",
            organization="Crop Development Directorate",
            start_date=date(2026, 12, 10),
            end_date=date(2026, 12, 10),
            start_time=time(14, 0),
            end_time=time(17, 0),
            participant_count=40,
            status="completed",
            total_price=Decimal("3000.00"),
        )
        # Pending booking in Exec Boardroom: Dec 11, 2026 (09:00-11:00 -> 2h)
        Booking.objects.create(
            venue=self.boardroom,
            event_title="Budget Briefing",
            organizer_name="Bob K",
            organizer_email="bob@moa.gov.et",
            organization="Finance Office",
            start_date=date(2026, 12, 11),
            end_date=date(2026, 12, 11),
            start_time=time(9, 0),
            end_time=time(11, 0),
            participant_count=15,
            status="pending",
            total_price=Decimal("1000.00"),
        )
        # Cancelled and rejected bookings
        Booking.objects.create(
            venue=self.hall,
            event_title="Cancelled Workshop",
            organizer_name="Bob K",
            organizer_email="bob@moa.gov.et",
            organization="Finance Office",
            start_date=date(2026, 12, 12),
            end_date=date(2026, 12, 12),
            start_time=time(9, 0),
            end_time=time(12, 0),
            participant_count=50,
            status="cancelled",
            total_price=Decimal("3000.00"),
        )
        Booking.objects.create(
            venue=self.hall,
            event_title="Rejected Gala",
            organizer_name="Bob K",
            organizer_email="bob@moa.gov.et",
            organization="Finance Office",
            start_date=date(2026, 12, 13),
            end_date=date(2026, 12, 13),
            start_time=time(9, 0),
            end_time=time(12, 0),
            participant_count=50,
            status="rejected",
            total_price=Decimal("3000.00"),
        )
        # Maintenance exception on Grand Hall during operating hours (Dec 14, 09:00-11:00 -> 2h)
        MaintenanceUpdate.objects.create(
            venue=self.hall,
            date=date(2026, 12, 14),
            start_time=time(9, 0),
            end_time=time(11, 0),
        )

    def test_monthly_utilization_report_metrics(self):
        self.client.force_authenticate(user=self.em_user)
        resp = self.client.get("/api/reports/utilization/?period=monthly&anchor_date=2026-12-08")
        self.assertEqual(resp.status_code, 200)
        data = resp.json()

        self.assertEqual(data["summary"]["start_date"], "2026-12-01")
        self.assertEqual(data["summary"]["end_date"], "2026-12-31")
        self.assertEqual(data["summary"]["total_bookings"], 5)
        self.assertEqual(data["summary"]["active_bookings"], 3)
        self.assertEqual(data["summary"]["total_participants"], 135)
        self.assertEqual(data["summary"]["vacant_venues"], 1)
        self.assertEqual(data["summary"]["out_of_order_venues"], 1)

        # Status summary
        self.assertEqual(
            data["status_summary"]["grouped"],
            {"pending": 1, "approved": 1, "rejected": 1, "cancelled": 1, "completed": 1},
        )

        # Top department & user
        self.assertEqual(data["top_departments"][0]["department"], "Crop Development Directorate")
        self.assertEqual(data["top_departments"][0]["booking_count"], 2)
        self.assertEqual(data["top_users"][0]["name"], "Alice T")
        self.assertEqual(data["top_users"][0]["booking_count"], 2)

        # Venue occupancy & capacity utilization for Grand Hall
        hall_row = next(v for v in data["venue_occupancy"] if v["venue_name"] == "Grand Hall")
        self.assertEqual(hall_row["booking_count"], 2)
        self.assertEqual(hall_row["booked_hours"], 11.0)
        self.assertEqual(hall_row["maintenance_events_count"], 1)
        self.assertEqual(hall_row["maintenance_hours"], 2.0)
        self.assertEqual(hall_row["avg_participants_per_event"], 60.0)
        self.assertEqual(hall_row["capacity_utilization_pct"], 60.0)
        self.assertEqual(hall_row["peak_capacity_pct"], 80.0)

        # Out-of-order venue availability
        board_row = next(v for v in data["venue_occupancy"] if v["venue_name"] == "Exec Boardroom")
        self.assertEqual(board_row["availability_pct"], 0.0)

        # Participants per event & peak periods
        self.assertEqual(len(data["participants_per_event"]), 3)
        self.assertEqual(len(data["all_period_bookings"]), 5)
        self.assertEqual(len(data["peak_periods"]["busiest_days_of_week"]), 7)
        self.assertEqual(len(data["peak_periods"]["busiest_months"]), 12)
        self.assertTrue(any(s["sessions"] > 0 for s in data["peak_periods"]["busiest_time_slots"]))

    def test_all_period_filters_and_venue_filter(self):
        self.client.force_authenticate(user=self.em_user)
        expected_ranges = {
            "daily": ("2026-12-08", "2026-12-08"),
            "weekly": ("2026-12-07", "2026-12-13"),
            "monthly": ("2026-12-01", "2026-12-31"),
            "quarterly": ("2026-10-01", "2026-12-31"),
            "semi_annual": ("2026-07-01", "2026-12-31"),
            "annual": ("2026-01-01", "2026-12-31"),
        }
        for period, (exp_start, exp_end) in expected_ranges.items():
            resp = self.client.get(
                f"/api/reports/utilization/?period={period}&anchor_date=2026-12-08&venue_id={self.hall.id}"
            )
            self.assertEqual(resp.status_code, 200)
            payload = resp.json()
            self.assertEqual(payload["summary"]["start_date"], exp_start)
            self.assertEqual(payload["summary"]["end_date"], exp_end)
            self.assertEqual(len(payload["venue_occupancy"]), 1)
            self.assertEqual(payload["venue_occupancy"][0]["venue_id"], self.hall.id)

        # Custom date range filter
        custom_resp = self.client.get(
            f"/api/reports/utilization/?period=custom&start_date=2026-12-08&end_date=2026-12-10&venue_id={self.hall.id}"
        )
        self.assertEqual(custom_resp.status_code, 200)
        custom_payload = custom_resp.json()
        self.assertEqual(custom_payload["summary"]["period"], "custom")
        self.assertEqual(custom_payload["summary"]["start_date"], "2026-12-08")
        self.assertEqual(custom_payload["summary"]["end_date"], "2026-12-10")
        self.assertEqual(custom_payload["summary"]["total_days"], 3)
        self.assertEqual(len(custom_payload["revenue"]["timeline"]), 3)

        # Single-date start_date override without explicit end_date defaults to that single day
        single_resp = self.client.get("/api/reports/utilization/?start_date=2026-12-08")
        self.assertEqual(single_resp.status_code, 200)
        self.assertEqual(single_resp.json()["summary"]["start_date"], "2026-12-08")
        self.assertEqual(single_resp.json()["summary"]["end_date"], "2026-12-08")

        # Invalid range validation
        bad_range = self.client.get("/api/reports/utilization/?period=custom&start_date=2026-12-10&end_date=2026-12-08")
        self.assertEqual(bad_range.status_code, 400)

    def test_organizer_cannot_access_utilization_reports(self):
        self.client.force_authenticate(user=self.org_user)
        resp = self.client.get("/api/reports/utilization/")
        self.assertEqual(resp.status_code, 403)

    def test_revenue_report_breakdowns_and_proration(self):
        # Add an advance-paid (50% collected) booking in December
        Booking.objects.create(
            user=self.org_user,
            venue=self.hall,
            event_title="Advance Deposit Gala",
            organizer_name="Alice T",
            organizer_email="alice@moa.gov.et",
            organization="Crop Development Directorate",
            start_date=date(2026, 12, 15),
            end_date=date(2026, 12, 15),
            start_time=time(9, 0),
            end_time=time(17, 0),
            participant_count=50,
            status="partial_paid",
            total_price=Decimal("4000.00"),
        )
        self.client.force_authenticate(user=self.em_user)

        # Monthly check
        resp_m = self.client.get("/api/reports/utilization/?period=monthly&anchor_date=2026-12-08")
        self.assertEqual(resp_m.status_code, 200)
        rev_m = resp_m.json()["revenue"]
        # Collected: 6000 (paid) + 3000 (completed) + 2000 (50% of 4000 partial_paid) = 11000
        # Outstanding: 1000 (pending) + 2000 (remaining 50% partial_paid) = 3000
        self.assertEqual(rev_m["summary"]["collected_revenue"], 11000.0)
        self.assertEqual(rev_m["summary"]["outstanding_revenue"], 3000.0)
        self.assertEqual(rev_m["summary"]["projected_revenue"], 14000.0)
        self.assertEqual(len(rev_m["period_comparisons"]), 6)

        # Daily pro-ration on 2026-12-08 (half of 2-day 6000.00 paid booking = 3000.0)
        daily_comp = next(p for p in rev_m["period_comparisons"] if p["period"] == "daily")
        self.assertEqual(daily_comp["collected"], 3000.0)

        # Annual rollups include quarterly & semi-annual breakdowns
        resp_a = self.client.get("/api/reports/utilization/?period=annual&anchor_date=2026-12-08")
        self.assertEqual(resp_a.status_code, 200)
        rev_a = resp_a.json()["revenue"]
        self.assertEqual(len(rev_a["timeline"]), 12)
        self.assertTrue(any(q["label"] == "Q4 2026" and q["collected"] == 11000.0 for q in rev_a["quarterly_breakdown"]))
        self.assertTrue(any(h["label"] == "H2 2026" and h["collected"] == 11000.0 for h in rev_a["semi_annual_breakdown"]))

    def test_internal_and_external_booking_classification(self):
        # Add an external organization booking
        Booking.objects.create(
            venue=self.hall,
            event_title="FAO Regional Workshop",
            organizer_name="Dr. Sara",
            organizer_email="sara@fao.org",
            organization="FAO Ethiopia",
            start_date=date(2026, 12, 16),
            end_date=date(2026, 12, 16),
            start_time=time(9, 0),
            end_time=time(12, 0),
            participant_count=60,
            status="paid",
            total_price=Decimal("3000.00"),
        )
        self.client.force_authenticate(user=self.em_user)
        resp = self.client.get("/api/reports/utilization/?period=monthly&anchor_date=2026-12-08")
        self.assertEqual(resp.status_code, 200)
        ie = resp.json()["internal_vs_external"]

        # 5 internal bookings (Crop Dev x2 + Finance x3 including cancelled/rejected), 1 external (FAO)
        self.assertEqual(ie["summary"]["internal_bookings"], 5)
        self.assertEqual(ie["summary"]["internal_active_bookings"], 3)
        self.assertEqual(ie["summary"]["external_bookings"], 1)
        self.assertEqual(ie["summary"]["external_active_bookings"], 1)
        self.assertEqual(ie["summary"]["external_booked_hours"], 3.0)
        self.assertEqual(ie["summary"]["external_collected_revenue"], 3000.0)
        self.assertEqual(ie["external_organizations"][0]["organization"], "FAO Ethiopia")
        self.assertTrue(any(o["organization"] == "Crop Development Directorate" for o in ie["internal_organizations"]))


class OverrideBookingIndicatorTests(APITestCase):
    def setUp(self):
        self.venue = Venue.objects.create(
            name="Ministerial Hall",
            type="Theatre/Auditorium",
            capacity=120,
            best_for="Conferences",
            price=Decimal("2500.00"),
            status="vacant",
        )
        self.em_user = User.objects.create_user(username="em_ovr@moa.gov.et", email="em_ovr@moa.gov.et", password="pass")
        SystemUser.objects.create(user=self.em_user, name="Event Management Officer", email="em_ovr@moa.gov.et", role="event_management")

        self.sys_user = User.objects.create_user(username="sys_ovr@moa.gov.et", email="sys_ovr@moa.gov.et", password="pass")
        SystemUser.objects.create(user=self.sys_user, name="Sys Admin", email="sys_ovr@moa.gov.et", role="system_admin")

        self.lead_user = User.objects.create_user(username="lead_ovr@moa.gov.et", email="lead_ovr@moa.gov.et", password="pass")
        SystemUser.objects.create(user=self.lead_user, name="Leadership", email="lead_ovr@moa.gov.et", role="leadership")

        self.org_user = User.objects.create_user(username="org_ovr@moa.gov.et", email="org_ovr@moa.gov.et", password="pass")
        SystemUser.objects.create(user=self.org_user, name="Organizer", email="org_ovr@moa.gov.et", role="organizer")

        self.booking = Booking.objects.create(
            user=self.org_user,
            venue=self.venue,
            event_title="Minister's Office Sector Briefing",
            organizer_name="Organizer",
            organizer_email="org_ovr@moa.gov.et",
            organization="Minister's Office",
            start_date=date(2026, 12, 20),
            end_date=date(2026, 12, 20),
            start_time=time(9, 0),
            end_time=time(13, 0),
            participant_count=60,
            status="paid",
            total_price=Decimal("2500.00"),
        )

    def test_event_management_can_assign_and_remove_override_indicator(self):
        self.client.force_authenticate(user=self.em_user)
        assign_resp = self.client.patch(
            f"/api/bookings/{self.booking.id}/set_override/",
            {
                "is_override": True,
                "override_note": "Approved by Minister's Office; displaced prior booking to Room B.",
            },
            format="json",
        )
        self.assertEqual(assign_resp.status_code, 200)
        payload = assign_resp.json()
        self.assertTrue(payload["is_override"])
        self.assertEqual(payload["override_note"], "Approved by Minister's Office; displaced prior booking to Room B.")
        self.assertEqual(payload["override_marked_by_name"], "Event Management Officer")

        self.booking.refresh_from_db()
        self.assertTrue(self.booking.is_override)
        self.assertEqual(self.booking.override_marked_by, self.em_user)
        self.assertIsNotNone(self.booking.override_marked_at)
        self.assertTrue(AuditLog.objects.filter(action="Booking Override Indicator Assigned").exists())

        # Remove indicator
        remove_resp = self.client.patch(
            f"/api/bookings/{self.booking.id}/set_override/",
            {"is_override": False},
            format="json",
        )
        self.assertEqual(remove_resp.status_code, 200)
        self.booking.refresh_from_db()
        self.assertFalse(self.booking.is_override)
        self.assertEqual(self.booking.override_note, "")
        self.assertIsNone(self.booking.override_marked_by)
        self.assertIsNone(self.booking.override_marked_at)
        self.assertTrue(AuditLog.objects.filter(action="Booking Override Indicator Removed").exists())

    def test_only_event_management_team_can_assign_or_remove_override_indicator(self):
        for unauthorized_user in (self.sys_user, self.lead_user, self.org_user):
            self.client.force_authenticate(user=unauthorized_user)
            resp = self.client.patch(
                f"/api/bookings/{self.booking.id}/set_override/",
                {"is_override": True, "override_note": "Unauthorized attempt"},
                format="json",
            )
            self.assertEqual(resp.status_code, 403)

        self.booking.refresh_from_db()
        self.assertFalse(self.booking.is_override)

    def test_direct_booking_patch_cannot_bypass_override_permission(self):
        self.client.force_authenticate(user=self.sys_user)
        resp = self.client.patch(
            f"/api/bookings/{self.booking.id}/",
            {"is_override": True, "override_note": "Bypass attempt"},
            format="json",
        )
        self.assertEqual(resp.status_code, 200)
        self.booking.refresh_from_db()
        self.assertFalse(self.booking.is_override)


class VenueTechnicalRequirementsTests(APITestCase):
    def setUp(self):
        self.auditorium = Venue.objects.create(
            name="Abol Hall",
            type="Cinema",
            capacity=850,
            best_for="Large conferences",
            price=Decimal("5000.00"),
            status="vacant",
        )
        self.meeting_90 = Venue.objects.create(
            name="Adey Hall",
            type="Theatre/Auditorium",
            capacity=90,
            best_for="Mid-size trainings",
            price=Decimal("2500.00"),
            status="vacant",
        )
        self.syndicate = Venue.objects.create(
            name="Adey Hall A",
            type="Theatre/Auditorium",
            capacity=50,
            best_for="Breakout sessions",
            price=Decimal("1500.00"),
            status="vacant",
        )
        sync_venue_technical_capabilities(TechnicalService, Venue)
        self.auditorium.refresh_from_db()
        self.meeting_90.refresh_from_db()
        self.syndicate.refresh_from_db()

        self.org_user = User.objects.create_user(username="org2@moa.gov.et", email="org2@moa.gov.et", password="pass")
        SystemUser.objects.create(user=self.org_user, name="Organizer Two", email="org2@moa.gov.et", role="organizer")

    def _service_names(self, id_list):
        by_id = {str(s.id): s.name for s in TechnicalService.objects.all()}
        return [by_id[str(sid)] for sid in id_list]

    def test_sync_assigns_exact_capabilities_to_each_venue_profile(self):
        self.assertEqual(
            self._service_names(self.auditorium.included_services),
            VENUE_PROFILE_CAPABILITIES["auditorium"],
        )
        self.assertEqual(
            self._service_names(self.meeting_90.included_services),
            VENUE_PROFILE_CAPABILITIES["meeting_90"],
        )
        self.assertEqual(
            self._service_names(self.syndicate.included_services),
            VENUE_PROFILE_CAPABILITIES["syndicate"],
        )

    @patch("conference.views.BookingViewSet._trigger_email")
    def test_booking_allows_supported_and_blocks_unsupported_venue_capabilities(self, mock_email):
        self.client.force_authenticate(user=self.org_user)
        smart_screen = TechnicalService.objects.get(name="Smart screen connectivity")
        voting = TechnicalService.objects.get(name="Electronic voting facilities")
        recording = TechnicalService.objects.get(name="Video and audio recording")

        # Valid request for Syndicate Room (Smart screen connectivity + Video and audio recording)
        ok_resp = self.client.post(
            "/api/bookings/",
            {
                "venue": self.syndicate.id,
                "event_title": "Syndicate Working Session",
                "organizer_name": "Organizer Two",
                "organizer_email": "org2@moa.gov.et",
                "organizer_phone": "+251911000111",
                "organization": "MoA Planning",
                "start_date": "2026-12-28",
                "end_date": "2026-12-28",
                "start_time": "09:00",
                "end_time": "12:00",
                "daily_schedules": [
                    {"date": "2026-12-28", "startTime": "09:00", "endTime": "12:00", "allDay": False}
                ],
                "participant_count": 30,
                "technical_services": [smart_screen.id, recording.id],
            },
            format="json",
        )
        self.assertEqual(ok_resp.status_code, 201)
        self.assertEqual(set(ok_resp.json()["technical_services"]), {smart_screen.id, recording.id})

        # Invalid request: Electronic voting is NOT available in Syndicate Room
        bad_resp = self.client.post(
            "/api/bookings/",
            {
                "venue": self.syndicate.id,
                "event_title": "Invalid Voting Request",
                "organizer_name": "Organizer Two",
                "organizer_email": "org2@moa.gov.et",
                "organizer_phone": "+251911000111",
                "organization": "MoA Planning",
                "start_date": "2026-12-29",
                "end_date": "2026-12-29",
                "start_time": "09:00",
                "end_time": "12:00",
                "daily_schedules": [
                    {"date": "2026-12-29", "startTime": "09:00", "endTime": "12:00", "allDay": False}
                ],
                "participant_count": 20,
                "technical_services": [voting.id],
            },
            format="json",
        )
        self.assertEqual(bad_resp.status_code, 400)
        self.assertIn("technical_services", bad_resp.json())


class HistoricalBookingImportTests(APITestCase):
    def setUp(self):
        self.abol = Venue.objects.create(
            name="Abol Hall",
            type="Cinema",
            capacity=850,
            best_for="Large conferences",
            price=Decimal("4000.00"),
            status="vacant",
        )
        self.adey = Venue.objects.create(
            name="Adey Hall",
            type="Theatre/Auditorium",
            capacity=90,
            best_for="Workshops",
            price=Decimal("2000.00"),
            status="vacant",
        )
        self.em_user = User.objects.create_user(username="em_imp@moa.gov.et", email="em_imp@moa.gov.et", password="pass")
        SystemUser.objects.create(user=self.em_user, name="Event Mgr", email="em_imp@moa.gov.et", role="event_management")

        self.org_user = User.objects.create_user(username="org_imp@moa.gov.et", email="org_imp@moa.gov.et", password="pass")
        SystemUser.objects.create(user=self.org_user, name="Organizer", email="org_imp@moa.gov.et", role="organizer")

    def _build_excel_file(self, rows, filename="historical.xlsx"):
        wb = openpyxl.Workbook()
        ws = wb.active
        ws.append(TEMPLATE_COLUMNS)
        for r in rows:
            ws.append(r)
        buf = io.BytesIO()
        wb.save(buf)
        return SimpleUploadedFile(
            filename,
            buf.getvalue(),
            content_type="application/vnd.openxmlformats-officedocument.spreadsheetml.sheet",
        )

    def test_download_template_contains_exact_columns_and_restricts_access(self):
        self.client.force_authenticate(user=self.org_user)
        forbidden = self.client.get("/api/bookings/import_template/")
        self.assertEqual(forbidden.status_code, 403)

        self.client.force_authenticate(user=self.em_user)
        resp = self.client.get("/api/bookings/import_template/")
        self.assertEqual(resp.status_code, 200)
        wb = openpyxl.load_workbook(io.BytesIO(resp.content))
        headers = [cell.value for cell in wb.active[1]]
        self.assertEqual(headers, TEMPLATE_COLUMNS)

    def test_bulk_import_preview_and_commit_multi_venue_historical_rows(self):
        self.client.force_authenticate(user=self.em_user)
        rows = [
            [
                "2025-10-05",
                "2025-10-06",
                "Livestock Development Sector",
                250,
                "Abol Hall",
                "08:30 - 17:30",
                "+251911223344 / dawit@moa.gov.et",
                "Dawit Bekele",
                "Past Livestock Sector Summit",
            ],
            [
                date(2025, 11, 20),
                date(2025, 11, 20),
                "Extension Directorate",
                70,
                "Abol Hall, Adey Hall",
                "09:00 AM - 04:00 PM",
                "+251922000111",
                "Hanna Tadesse",
                "Extension Coordination Plenary",
            ],
        ]

        # Dry run first
        dry_file = self._build_excel_file(rows, "dry.xlsx")
        dry_resp = self.client.post(
            "/api/bookings/bulk_import/",
            {"file": dry_file, "default_status": "completed", "dry_run": "true"},
            format="multipart",
        )
        self.assertEqual(dry_resp.status_code, 200)
        self.assertEqual(dry_resp.json()["valid_rows"], 3)
        self.assertEqual(Booking.objects.count(), 0)

        # Actual import
        commit_file = self._build_excel_file(rows, "commit.xlsx")
        commit_resp = self.client.post(
            "/api/bookings/bulk_import/",
            {"file": commit_file, "default_status": "completed", "dry_run": "false"},
            format="multipart",
        )
        self.assertEqual(commit_resp.status_code, 201)
        self.assertEqual(commit_resp.json()["created_count"], 3)
        self.assertEqual(Booking.objects.count(), 3)

        summit = Booking.objects.get(event_title="Past Livestock Sector Summit")
        self.assertEqual(summit.status, "completed")
        self.assertEqual(summit.organization, "Livestock Development Sector")
        self.assertEqual(summit.organizer_name, "Dawit Bekele")
        self.assertEqual(summit.organizer_email, "dawit@moa.gov.et")
        self.assertEqual(len(summit.daily_schedules), 2)
        self.assertEqual(summit.total_price, Decimal("8000.00"))
        self.assertTrue(AuditLog.objects.filter(action="Historical Bookings Bulk Imported").exists())

    def test_bulk_import_rejects_invalid_rows_atomically(self):
        self.client.force_authenticate(user=self.em_user)
        bad_rows = [
            [
                "2025-10-05",
                "2025-10-05",
                "Planning Office",
                40,
                "Abol Hall",
                "08:30 - 17:30",
                "+251911000000",
                "Mekdes Ali",
                "Valid Row",
            ],
            [
                "2025-10-07",
                "2025-10-07",
                "Planning Office",
                40,
                "NonExistent Hall",
                "08:30 - 17:30",
                "+251911000000",
                "Mekdes Ali",
                "Invalid Venue Row",
            ],
        ]
        bad_file = self._build_excel_file(bad_rows, "bad.xlsx")
        resp = self.client.post(
            "/api/bookings/bulk_import/",
            {"file": bad_file, "dry_run": "false"},
            format="multipart",
        )
        self.assertEqual(resp.status_code, 400)
        self.assertEqual(len(resp.json()["errors"]), 1)
        self.assertEqual(Booking.objects.count(), 0)

    def test_bulk_import_maps_contact_person_name_header_to_organizer_name(self):
        self.client.force_authenticate(user=self.em_user)
        wb = openpyxl.Workbook()
        ws = wb.active
        ws.append([
            "Starting Date",
            "Ending Date",
            "Department Requesting the Booking",
            "Estimated Number of Attendees",
            "Select a Venue(s)",
            "Select the required Time Slot(s)",
            "Contact Person Name",
            "Event/Activity Title",
        ])
        ws.append([
            "2025-09-18",
            "2025-09-18",
            "Horticulture Development Directorate",
            55,
            "Abol Hall",
            "08:30 - 17:30",
            "Selamawit Tadesse",
            "Avocado Project Review",
        ])
        buf = io.BytesIO()
        wb.save(buf)
        upload = SimpleUploadedFile(
            "contact_person_name.xlsx",
            buf.getvalue(),
            content_type="application/vnd.openxmlformats-officedocument.spreadsheetml.sheet",
        )

        resp = self.client.post(
            "/api/bookings/bulk_import/",
            {"file": upload, "default_status": "completed", "dry_run": "false"},
            format="multipart",
        )
        self.assertEqual(resp.status_code, 201)
        booking = Booking.objects.get(event_title="Avocado Project Review")
        self.assertEqual(booking.organizer_name, "Selamawit Tadesse")

    def test_bulk_import_500_rows_batch_create_and_duplicate_skip(self):
        from datetime import timedelta

        self.client.force_authenticate(user=self.em_user)
        base_day = date(2024, 1, 1)
        rows = []
        for idx in range(500):
            ev_day = base_day + timedelta(days=idx)
            rows.append([
                ev_day.isoformat(),
                ev_day.isoformat(),
                f"Directorate {(idx % 5) + 1}",
                50 + (idx % 30),
                "Abol Hall" if idx % 2 == 0 else "Adey Hall",
                "08:30 - 05:30" if idx % 3 == 0 else "Full Day",
                "+251911223344",
                f"Coordinator {idx + 1}",
                f"Historical Event #{idx + 1}",
            ])

        batch_file = self._build_excel_file(rows, "500_rows.xlsx")
        resp = self.client.post(
            "/api/bookings/bulk_import/",
            {"file": batch_file, "default_status": "completed", "dry_run": "false"},
            format="multipart",
        )
        self.assertEqual(resp.status_code, 201)
        payload = resp.json()
        self.assertEqual(payload["total_rows_scanned"], 500)
        self.assertEqual(payload["created_count"], 500)
        self.assertEqual(Booking.objects.count(), 500)

        # Re-uploading the same 500-row sheet skips all 500 as duplicates
        reupload = self._build_excel_file(rows, "500_rows_again.xlsx")
        dup_resp = self.client.post(
            "/api/bookings/bulk_import/",
            {"file": reupload, "default_status": "completed", "dry_run": "true", "skip_duplicates": "true"},
            format="multipart",
        )
        self.assertEqual(dup_resp.status_code, 200)
        self.assertEqual(dup_resp.json()["duplicate_rows"], 500)
        self.assertEqual(dup_resp.json()["valid_rows"], 0)

    def test_bulk_import_skip_invalid_mode_commits_valid_rows(self):
        self.client.force_authenticate(user=self.em_user)
        rows = [
            [
                "2025-10-05",
                "2025-10-05",
                "Planning Office",
                "TBD",
                "Abol Hall",
                "Morning",
                "Mekdes Ali",
                "Mekdes Ali",
                "Valid Partial Mode Event",
            ],
            [
                "2025-10-07",
                "2025-10-07",
                "Planning Office",
                40,
                "Unknown Hall XYZ",
                "08:30 - 17:30",
                "Mekdes Ali",
                "Mekdes Ali",
                "Broken Row",
            ],
        ]
        partial_file = self._build_excel_file(rows, "partial.xlsx")
        resp = self.client.post(
            "/api/bookings/bulk_import/",
            {
                "file": partial_file,
                "default_status": "completed",
                "import_mode": "skip_invalid",
                "dry_run": "false",
            },
            format="multipart",
        )
        self.assertEqual(resp.status_code, 201)
        data = resp.json()
        self.assertEqual(data["created_count"], 1)
        self.assertEqual(data["skipped_error_count"], 1)
        self.assertEqual(len(data["errors"]), 1)
        created = Booking.objects.get(event_title="Valid Partial Mode Event")
        self.assertEqual(created.participant_count, 0)


class OfficialLetterUploadTests(APITestCase):
    def setUp(self):
        self.venue = Venue.objects.create(
            name="Abol Hall",
            type="Cinema",
            capacity=850,
            best_for="Conferences",
            price=Decimal("4000.00"),
            status="vacant",
        )
        self.org_user = User.objects.create_user(username="docorg@moa.gov.et", email="docorg@moa.gov.et", password="pass")
        SystemUser.objects.create(user=self.org_user, name="Doc Organizer", email="docorg@moa.gov.et", role="organizer")

    @patch("conference.views.BookingViewSet._trigger_email")
    def test_booking_accepts_word_document_and_rejects_unsupported_extension(self, mock_email):
        self.client.force_authenticate(user=self.org_user)
        docx_file = SimpleUploadedFile(
            "official_request.docx",
            b"PK\x03\x04dummy-docx-content",
            content_type="application/vnd.openxmlformats-officedocument.wordprocessingml.document",
        )
        resp = self.client.post(
            "/api/bookings/",
            {
                "venue": self.venue.id,
                "event_title": "Word Letter Event",
                "organizer_name": "Doc Organizer",
                "organizer_email": "docorg@moa.gov.et",
                "organizer_phone": "+251911223344",
                "organization": "MoA Crop Directorate",
                "start_date": "2027-01-15",
                "end_date": "2027-01-15",
                "start_time": "08:30",
                "end_time": "12:30",
                "participant_count": 50,
                "letter_attachment": docx_file,
            },
            format="multipart",
        )
        self.assertEqual(resp.status_code, 201)
        self.assertTrue(resp.json()["letter_attachment"].endswith(".docx"))

        bad_file = SimpleUploadedFile(
            "notes.txt",
            b"plain text",
            content_type="text/plain",
        )
        bad_resp = self.client.post(
            "/api/bookings/",
            {
                "venue": self.venue.id,
                "event_title": "Bad Attachment Event",
                "organizer_name": "Doc Organizer",
                "organizer_email": "docorg@moa.gov.et",
                "organizer_phone": "+251911223344",
                "organization": "MoA Crop Directorate",
                "start_date": "2027-01-16",
                "end_date": "2027-01-16",
                "start_time": "08:30",
                "end_time": "12:30",
                "participant_count": 50,
                "letter_attachment": bad_file,
            },
            format="multipart",
        )
        self.assertEqual(bad_resp.status_code, 400)
        self.assertIn("letter_attachment", bad_resp.json())


class LeadershipEventManagementNotificationTests(APITestCase):
    def setUp(self):
        self.venue = Venue.objects.create(
            name="Abol Hall",
            type="Cinema",
            capacity=850,
            best_for="Conferences",
            price=Decimal("4000.00"),
            status="vacant",
        )
        self.lead_user = User.objects.create_user(
            username="lead_notif@moa.gov.et",
            email="lead_notif@moa.gov.et",
            password="pass",
        )
        SystemUser.objects.create(
            user=self.lead_user,
            name="Ministry Leader",
            email="lead_notif@moa.gov.et",
            role="leadership",
        )

        self.em_user = User.objects.create_user(
            username="em_notif@moa.gov.et",
            email="em_notif@moa.gov.et",
            password="pass",
        )
        SystemUser.objects.create(
            user=self.em_user,
            name="Event Management Officer",
            email="em_notif@moa.gov.et",
            role="event_management",
        )

        self.org_user = User.objects.create_user(
            username="org_notif@moa.gov.et",
            email="org_notif@moa.gov.et",
            password="pass",
        )
        SystemUser.objects.create(
            user=self.org_user,
            name="Event Organizer",
            email="org_notif@moa.gov.et",
            role="organizer",
        )

        self.booking_approve = Booking.objects.create(
            user=self.org_user,
            venue=self.venue,
            event_title="National Soil Forum",
            organizer_name="Event Organizer",
            organizer_email="org_notif@moa.gov.et",
            organization="Soil Directorate",
            start_date=date(2027, 2, 10),
            end_date=date(2027, 2, 10),
            start_time=time(9, 0),
            end_time=time(17, 0),
            participant_count=120,
            status="pending",
            total_price=Decimal("4000.00"),
        )
        self.booking_reject = Booking.objects.create(
            user=self.org_user,
            venue=self.venue,
            event_title="Deferred Seeds Forum",
            organizer_name="Event Organizer",
            organizer_email="org_notif@moa.gov.et",
            organization="Crop Directorate",
            start_date=date(2027, 2, 12),
            end_date=date(2027, 2, 12),
            start_time=time(9, 0),
            end_time=time(17, 0),
            participant_count=80,
            status="pending",
            total_price=Decimal("4000.00"),
        )

    @patch("conference.views.BookingViewSet._trigger_email")
    def test_leadership_approval_notifies_event_management_and_moacc_events(self, mock_trigger_email):
        from django.core import mail
        from django.test import override_settings

        self.client.force_authenticate(user=self.lead_user)
        with override_settings(
            EMAIL_BACKEND="django.core.mail.backends.locmem.EmailBackend",
            EVENT_MANAGEMENT_EMAILS=["moacc-events@moa.gov.et"],
        ):
            resp = self.client.patch(
                f"/api/bookings/{self.booking_approve.id}/approve_management/",
                {},
                format="json",
            )
            self.assertEqual(resp.status_code, 200)

            recipients = [addr for msg in mail.outbox for addr in msg.to]
            self.assertIn("em_notif@moa.gov.et", recipients)
            self.assertIn("moacc-events@moa.gov.et", recipients)
            self.assertIn("National Soil Forum", mail.outbox[0].subject)
            mock_trigger_email.assert_called_once_with(self.booking_approve, "management_approved")

    @patch("conference.views.BookingViewSet._trigger_email")
    def test_leadership_rejection_notifies_event_management_email_and_in_app(self, mock_trigger_email):
        from django.core import mail
        from django.test import override_settings

        self.client.force_authenticate(user=self.lead_user)
        with override_settings(
            EMAIL_BACKEND="django.core.mail.backends.locmem.EmailBackend",
            EVENT_MANAGEMENT_EMAILS=["moacc-events@moa.gov.et"],
        ):
            resp = self.client.patch(
                f"/api/bookings/{self.booking_reject.id}/reject_management/",
                {"rejection_reason": "Hall reserved for Ministerial Assembly."},
                format="json",
            )
            self.assertEqual(resp.status_code, 200)

            recipients = [addr for msg in mail.outbox for addr in msg.to]
            self.assertIn("em_notif@moa.gov.et", recipients)
            self.assertIn("moacc-events@moa.gov.et", recipients)
            self.assertIn("Deferred Seeds Forum", mail.outbox[0].subject)
            self.assertIn("Hall reserved for Ministerial Assembly.", mail.outbox[0].body)
            self.assertTrue(
                Notification.objects.filter(
                    role_target="event_management",
                    title="Booking Rejected by MoA Management",
                ).exists()
            )
            mock_trigger_email.assert_called_once_with(self.booking_reject, "management_rejected")

    def test_per_recipient_delivery_isolates_failed_recipient(self):
        from conference.utils import send_event_management_rejection_email

        sent_to = []

        def selective_send(self_msg, fail_silently=False):
            if self_msg.to == ["em_notif@moa.gov.et"]:
                raise RuntimeError("Simulated bounce")
            sent_to.extend(self_msg.to)
            return 1

        self.booking_reject.rejection_reason = "Conflict with high-level briefing."
        with patch("django.core.mail.EmailMultiAlternatives.send", new=selective_send):
            with patch("conference.utils.get_connection") as mock_conn:
                mock_conn.return_value.open.return_value = True
                result = send_event_management_rejection_email(self.booking_reject, rejected_by=self.lead_user)

        self.assertTrue(result)
        self.assertEqual(sent_to, ["moacc-events@moa.gov.et"])


class UserManagementTests(APITestCase):
    def setUp(self):
        self.admin_user = User.objects.create_user(
            username="sys_um@moa.gov.et",
            email="sys_um@moa.gov.et",
            password="AdminPass123!",
            is_staff=True,
        )
        SystemUser.objects.create(
            user=self.admin_user,
            name="Admin Um",
            email="sys_um@moa.gov.et",
            role="system_admin",
        )

    def test_create_user_normalizes_email_allows_login_and_links_orphan_user(self):
        self.client.force_authenticate(user=self.admin_user)

        # Mixed-case email should normalize to lowercase so LoginView works
        create_resp = self.client.post(
            "/api/users/",
            {
                "name": "  Mekdes Kebede  ",
                "email": "Mekdes.K@MoA.gov.et",
                "role": "event_management",
                "password": "Password123!",
            },
            format="json",
        )
        self.assertEqual(create_resp.status_code, 201)
        self.assertEqual(create_resp.json()["email"], "mekdes.k@moa.gov.et")
        self.assertEqual(create_resp.json()["name"], "Mekdes Kebede")
        self.assertTrue(create_resp.json()["has_login"])

        # Login with created account
        self.client.force_authenticate(user=None)
        login_resp = self.client.post(
            "/api/auth/login/",
            {"email": "mekdes.k@moa.gov.et", "password": "Password123!"},
            format="json",
        )
        self.assertEqual(login_resp.status_code, 200)
        self.assertEqual(login_resp.json()["user"]["role"], "event_management")

        # Duplicate check is case-insensitive
        self.client.force_authenticate(user=self.admin_user)
        dup_resp = self.client.post(
            "/api/users/",
            {
                "name": "Mekdes Dup",
                "email": "MEKDES.K@MOA.GOV.ET",
                "role": "organizer",
                "password": "Password123!",
            },
            format="json",
        )
        self.assertEqual(dup_resp.status_code, 400)
        self.assertIn("email", dup_resp.json())

        # Existing orphan auth.User without SystemUser profile should re-link cleanly
        orphan = User.objects.create_user(
            username="orphan@moa.gov.et",
            email="orphan@moa.gov.et",
            password="OldPassword123!",
            is_staff=True,
            is_superuser=True,
        )
        orphan_resp = self.client.post(
            "/api/users/",
            {
                "name": "Recovered Admin",
                "email": "orphan@moa.gov.et",
                "role": "system_admin",
                "password": "NewPassword123!",
            },
            format="json",
        )
        self.assertEqual(orphan_resp.status_code, 201)
        su = SystemUser.objects.get(email="orphan@moa.gov.et")
        self.assertEqual(su.user_id, orphan.id)
        orphan.refresh_from_db()
        self.assertTrue(orphan.check_password("NewPassword123!"))
