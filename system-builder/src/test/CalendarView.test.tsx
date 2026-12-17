import { describe, it, expect, vi, beforeEach } from "vitest";
import { render, screen, fireEvent } from "@testing-library/react";
import { format } from "date-fns";
import CalendarView from "@/components/CalendarView";

const todayStr = format(new Date(), "yyyy-MM-dd");

vi.mock("@/lib/app-context", () => ({
  useApp: () => ({
    role: "event_management",
    token: "test-token",
    user: { id: "1", name: "Admin", email: "admin@moa.gov.et", role: "event_management" },
    venues: [
      {
        id: "1",
        name: "Grand Hall",
        type: "Theatre/Auditorium",
        capacity: 150,
        bestFor: "",
        price: 3000,
        status: "vacant",
        included_services: [],
      },
    ],
    bookings: [
      {
        id: "202",
        userId: "1",
        venueId: "1",
        venueName: "Grand Hall",
        eventTitle: "Ministry Review Meeting",
        eventDescription: "Quarterly review",
        organizerName: "Admin",
        organizerEmail: "admin@moa.gov.et",
        organizerPhone: "0911000000",
        organizerOrganization: "Crop Directorate",
        startDate: todayStr,
        endDate: todayStr,
        startTime: "09:00",
        endTime: "12:00",
        dailySchedules: [],
        participantCount: 45,
        status: "paid",
        technicalServices: [],
        supportServices: [],
        ictAcknowledged: false,
        cateringAcknowledged: false,
        rejectionReason: "",
        venueDailyRate: 3000,
        totalPrice: 3000,
        createdAt: "2026-12-01T10:00:00Z",
        isOverride: true,
        overrideNote: "Minister's Office priority booking",
      },
    ],
    technicalServices: [],
    supportServices: [],
    cancelBooking: vi.fn(),
    setBookingOverride: vi.fn(),
    refreshData: vi.fn(),
    toEthTime: (t: string) => t || "TBD",
  }),
}));

describe("CalendarView", () => {
  beforeEach(() => {
    vi.clearAllMocks();
  });

  it("renders Monthly view with day indicators and supports Weekly and Daily views", () => {
    render(<CalendarView />);

    // Monthly view active by default with day indicators in cells
    expect(screen.getByRole("tab", { name: /Monthly/i })).toHaveAttribute("aria-selected", "true");
    expect(screen.getAllByText(/Mon/i).length).toBeGreaterThan(1);
    expect(screen.getAllByText(/Tue/i).length).toBeGreaterThan(1);
    expect(screen.getAllByText(/Wed/i).length).toBeGreaterThan(1);
    expect(screen.getByText("Ministry Review Meeting")).toBeInTheDocument();
    expect(screen.getAllByText(/Override Booking/i).length).toBeGreaterThan(0);

    // Switch to Weekly view
    fireEvent.click(screen.getByRole("tab", { name: /Weekly/i }));
    expect(screen.getByRole("tab", { name: /Weekly/i })).toHaveAttribute("aria-selected", "true");
    expect(screen.getByText("Ministry Review Meeting")).toBeInTheDocument();

    // Switch to Daily view
    fireEvent.click(screen.getByRole("tab", { name: /Daily/i }));
    expect(screen.getByRole("tab", { name: /Daily/i })).toHaveAttribute("aria-selected", "true");
    expect(screen.getByText(/Hourly Schedule/i)).toBeInTheDocument();
    expect(screen.getAllByText(/Ministry Review Meeting/i).length).toBeGreaterThan(0);
  });
});
