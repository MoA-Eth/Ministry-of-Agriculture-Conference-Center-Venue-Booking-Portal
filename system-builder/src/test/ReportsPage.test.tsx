import { describe, it, expect, vi, beforeEach } from "vitest";
import { render, screen, fireEvent, waitFor } from "@testing-library/react";
import ReportsPage from "@/components/ReportsPage";

vi.mock("@/lib/app-context", () => ({
  API_BASE: "http://localhost:8000/api",
  useApp: () => ({
    token: "test-token",
    venues: [
      { id: "1", name: "Grand Hall", type: "Theatre/Auditorium", capacity: 100, bestFor: "", price: 3000, status: "vacant", included_services: [] },
    ],
  }),
}));

vi.mock("recharts", async () => {
  const React = await import("react");
  const Box = ({ children }: { children?: React.ReactNode }) => <div>{children}</div>;
  return {
    ResponsiveContainer: Box,
    BarChart: Box,
    Bar: Box,
    XAxis: Box,
    YAxis: Box,
    Tooltip: Box,
    PieChart: Box,
    Pie: Box,
    Cell: Box,
    CartesianGrid: Box,
    AreaChart: Box,
    Area: Box,
  };
});

const mockReportResponse = {
  summary: {
    period: "monthly",
    period_label: "December 2026",
    start_date: "2026-12-01",
    end_date: "2026-12-31",
    total_days: 31,
    overall_utilization_pct: 42.5,
    total_booked_hours: 118.5,
    total_available_hours: 279,
    total_booked_venue_days: 15,
    total_bookings: 12,
    active_bookings: 9,
    total_participants: 540,
    avg_participants_per_event: 60,
    vacant_venues: 1,
    out_of_order_venues: 0,
    total_venues: 1,
    total_cleaning_hours: 62,
    total_maintenance_downtime_hours: 4,
  },
  venue_occupancy: [
    {
      venue_id: 1,
      venue_name: "Grand Hall",
      venue_type: "Theatre/Auditorium",
      capacity: 100,
      operational_status: "vacant",
      cleaning_window: "06:00–08:00",
      cleaning_hours: 62,
      maintenance_events_count: 1,
      maintenance_hours: 4,
      out_of_order_hours: 0,
      maintenance_downtime_hours: 4,
      maintenance_dates: [],
      available_hours: 275,
      availability_pct: 98.6,
      booking_count: 9,
      confirmed_count: 7,
      booked_days: 15,
      booked_hours: 118.5,
      occupancy_rate_pct: 43.1,
      total_participants: 540,
      avg_participants_per_event: 60,
      max_participants: 95,
      capacity_utilization_pct: 60,
      peak_capacity_pct: 95,
    },
  ],
  most_booked_venues: [],
  top_departments: [
    { department: "Crop Directorate", booking_count: 5, confirmed_count: 4, booked_hours: 50, total_participants: 300 },
  ],
  top_users: [
    { user_key: "user-1", name: "Abebe Bikila", email: "abebe@moa.gov.et", department: "Crop Directorate", booking_count: 5, confirmed_count: 4, booked_hours: 50, total_participants: 300 },
  ],
  participants_per_event: [
    {
      booking_id: 101,
      ref_id: "MOA-BKG-101",
      event_title: "Seed Summit",
      venue_id: 1,
      venue_name: "Grand Hall",
      venue_capacity: 100,
      department: "Crop Directorate",
      organizer_name: "Abebe Bikila",
      start_date: "2026-12-08",
      end_date: "2026-12-09",
      status: "paid",
      participant_count: 85,
      capacity_utilization_pct: 85,
      booking_type: "internal",
    },
  ],
  internal_vs_external: {
    summary: {
      internal_bookings: 8,
      internal_active_bookings: 6,
      internal_confirmed_bookings: 5,
      internal_pct: 66.7,
      internal_booked_hours: 80,
      internal_participants: 360,
      internal_collected_revenue: 10000,
      internal_projected_revenue: 12000,
      external_bookings: 4,
      external_active_bookings: 3,
      external_confirmed_bookings: 2,
      external_pct: 33.3,
      external_booked_hours: 38.5,
      external_participants: 180,
      external_collected_revenue: 5000,
      external_projected_revenue: 6000,
    },
    internal_organizations: [
      { organization: "Crop Directorate", category: "executive_office", booking_count: 5, active_count: 4, confirmed_count: 4, booked_hours: 50, total_participants: 300, collected_revenue: 8000, projected_revenue: 9000 },
    ],
    external_organizations: [
      { organization: "FAO Ethiopia", category: "external", booking_count: 4, active_count: 3, confirmed_count: 2, booked_hours: 38.5, total_participants: 180, collected_revenue: 5000, projected_revenue: 6000 },
    ],
    by_venue: [
      { venue_id: 1, venue_name: "Grand Hall", internal_bookings: 6, external_bookings: 3, internal_hours: 80, external_hours: 38.5 },
    ],
  },
  peak_periods: {
    busiest_days_of_week: [{ day: "Tue", day_index: 1, booking_days: 4, booked_hours: 32, participants: 200 }],
    busiest_dates: [{ date: "2026-12-08", bookings: 2, booked_hours: 14, participants: 150 }],
    busiest_months_scope: "Year 2026",
    busiest_months: [{ month_key: "2026-12", month: "Dec", full_month: "December 2026", bookings: 9, booked_hours: 118.5, participants: 540 }],
    busiest_time_slots: [{ hour: "09:00", label: "09:00–10:00", sessions: 6 }],
    dayparts: [{ slot: "Morning (08:30–12:00)", sessions: 7 }],
  },
  status_summary: {
    total: 12,
    grouped: { pending: 2, approved: 5, rejected: 1, cancelled: 2, completed: 2 },
    detailed: [{ status: "paid", label: "Fully Paid", count: 5, percentage: 41.7 }],
  },
  revenue: {
    summary: {
      collected_revenue: 15000,
      outstanding_revenue: 3000,
      projected_revenue: 18000,
      collection_rate_pct: 83.3,
      avg_revenue_per_booking: 2000,
    },
    timeline: [
      { key: "W1", label: "Wk 1 (1–7)", collected: 5000, outstanding: 1000, projected: 6000, bookings: 3 },
    ],
    period_comparisons: [
      { period: "daily", label: "Dec 8, 2026", start_date: "2026-12-08", end_date: "2026-12-08", collected: 3000, outstanding: 0, projected: 3000, bookings: 1 },
      { period: "weekly", label: "Week of Dec 7 – Dec 13, 2026", start_date: "2026-12-07", end_date: "2026-12-13", collected: 9000, outstanding: 1000, projected: 10000, bookings: 3 },
      { period: "monthly", label: "December 2026", start_date: "2026-12-01", end_date: "2026-12-31", collected: 15000, outstanding: 3000, projected: 18000, bookings: 9 },
      { period: "quarterly", label: "Q4 2026 (Oct–Dec)", start_date: "2026-10-01", end_date: "2026-12-31", collected: 25000, outstanding: 3000, projected: 28000, bookings: 14 },
      { period: "semi_annual", label: "H2 2026 (Jul–Dec)", start_date: "2026-07-01", end_date: "2026-12-31", collected: 40000, outstanding: 5000, projected: 45000, bookings: 22 },
      { period: "annual", label: "Annual 2026", start_date: "2026-01-01", end_date: "2026-12-31", collected: 80000, outstanding: 6000, projected: 86000, bookings: 40 },
    ],
    quarterly_breakdown: [],
    semi_annual_breakdown: [],
    by_venue: [
      {
        venue_id: 1,
        venue_name: "Grand Hall",
        venue_type: "Theatre/Auditorium",
        booking_count: 9,
        paid_bookings_count: 7,
        collected_revenue: 15000,
        outstanding_revenue: 3000,
        projected_revenue: 18000,
        revenue_share_pct: 100,
      },
    ],
    by_department: [
      { department: "Crop Directorate", booking_count: 5, collected_revenue: 12000, outstanding_revenue: 2000, projected_revenue: 14000 },
    ],
    ledger: [
      {
        booking_id: 101,
        ref_id: "MOA-BKG-101",
        event_title: "Seed Summit",
        venue_id: 1,
        venue_name: "Grand Hall",
        department: "Crop Directorate",
        organizer_name: "Abebe Bikila",
        start_date: "2026-12-08",
        end_date: "2026-12-09",
        status: "paid",
        period_share_pct: 100,
        booking_total: 6000,
        period_projected: 6000,
        period_collected: 6000,
        period_outstanding: 0,
      },
    ],
  },
};

describe("ReportsPage", () => {
  beforeEach(() => {
    global.fetch = vi.fn().mockResolvedValue({
      ok: true,
      json: async () => mockReportResponse,
    }) as any;
  });

  it("renders report metrics and supports switching period filters", async () => {
    render(<ReportsPage />);

    await waitFor(() => {
      expect(screen.getByText("42.5%")).toBeInTheDocument();
      expect(screen.getAllByText("540").length).toBeGreaterThan(0);
      expect(screen.getAllByText("Abebe Bikila").length).toBeGreaterThan(0);
      expect(screen.getByText("Seed Summit")).toBeInTheDocument();
      expect(screen.getByText("Internal vs. External Bookings")).toBeInTheDocument();
      expect(screen.getByText("FAO Ethiopia")).toBeInTheDocument();
    });

    fireEvent.click(screen.getByRole("button", { name: "Quarterly" }));

    await waitFor(() => {
      expect(global.fetch).toHaveBeenCalledWith(
        expect.stringContaining("period=quarterly"),
        expect.any(Object)
      );
    });

    // Filter by custom date range (Start Date + End Date)
    fireEvent.change(screen.getByLabelText("Start Date"), { target: { value: "2026-12-01" } });
    fireEvent.change(screen.getByLabelText("End Date"), { target: { value: "2026-12-15" } });

    await waitFor(() => {
      expect(global.fetch).toHaveBeenCalledWith(
        expect.stringMatching(/period=custom.*start_date=2026-12-01.*end_date=2026-12-15/),
        expect.any(Object)
      );
    });

    // Switch to a single-date filter via Filter Single Date
    fireEvent.change(screen.getByLabelText("Reference Date"), { target: { value: "2026-12-10" } });
    fireEvent.click(screen.getByRole("button", { name: /Filter Single Date/i }));

    await waitFor(() => {
      expect(global.fetch).toHaveBeenCalledWith(
        expect.stringMatching(/period=daily.*anchor_date=2026-12-10/),
        expect.any(Object)
      );
    });
  });

  it("displays revenue breakdowns across periods when switching to Revenue Reports", async () => {
    render(<ReportsPage />);

    await waitFor(() => {
      expect(screen.getByText("42.5%")).toBeInTheDocument();
    });

    fireEvent.click(screen.getByRole("button", { name: /Revenue Reports/i }));

    await waitFor(() => {
      expect(screen.getAllByText("Collected Revenue").length).toBeGreaterThan(0);
      expect(screen.getByText("Revenue Across All Reporting Periods")).toBeInTheDocument();
      expect(screen.getAllByText("ETB 15,000.00").length).toBeGreaterThan(0);
      expect(screen.getByText("Booking Revenue Ledger")).toBeInTheDocument();
    });

    // Click Collected Revenue KPI card to open drill-down modal
    fireEvent.click(screen.getByRole("button", { name: /Collected Revenue/i }));
    expect(screen.getByText("Collected Revenue Bookings")).toBeInTheDocument();
    fireEvent.click(screen.getByRole("button", { name: /Close detail modal/i }));
  });

  it("opens drill-down modals when clicking utilization cards and status tiles", async () => {
    render(<ReportsPage />);

    await waitFor(() => {
      expect(screen.getByText("42.5%")).toBeInTheDocument();
    });

    // Click Total Occupancy & Utilization KPI
    fireEvent.click(screen.getByRole("button", { name: /Total Occupancy & Utilization/i }));
    expect(screen.getByText("Facility Occupancy & Utilization Breakdown")).toBeInTheDocument();
    fireEvent.click(screen.getByRole("button", { name: /Close detail modal/i }));

    // Click Internal Ministry card
    fireEvent.click(screen.getByRole("button", { name: /Internal Ministry Departments & Projects/i }));
    expect(screen.getByText("Internal Ministry Department & Project Bookings")).toBeInTheDocument();
    fireEvent.click(screen.getByRole("button", { name: /Close detail modal/i }));

    // Click Availability & Downtime KPI
    fireEvent.click(screen.getByRole("button", { name: /Availability & Downtime/i }));
    expect(screen.getByText("Venue Availability & Maintenance Downtime")).toBeInTheDocument();
  });
});
