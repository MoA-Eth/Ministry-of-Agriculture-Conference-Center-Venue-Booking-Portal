import { describe, it, expect, vi, beforeEach } from "vitest";
import { render, screen, fireEvent, waitFor } from "@testing-library/react";
import ManageBookings from "@/components/ManageBookings";

const amendBookingDatesMock = vi.fn().mockResolvedValue(undefined);
const setBookingOverrideMock = vi.fn().mockResolvedValue(undefined);

let currentRole = "event_management";
let currentBookings: any[] = [];

vi.mock("@/lib/app-context", () => ({
  API_BASE: "http://localhost:8000/api",
  useApp: () => ({
    role: currentRole,
    token: "mock-token",
    refreshData: vi.fn(),
    bookings: currentBookings,
    venues: [
      {
        id: "1",
        name: "Main Hall",
        type: "Theatre/Auditorium",
        capacity: 100,
        bestFor: "",
        price: 1000,
        status: "vacant",
        included_services: [],
      },
    ],
    technicalServices: [],
    supportServices: [],
    updateBookingStatus: vi.fn(),
    cancelBooking: vi.fn(),
    deleteBooking: vi.fn(),
    approveManagement: vi.fn(),
    amendBookingDates: amendBookingDatesMock,
    extendBooking: vi.fn(),
    setBookingOverride: setBookingOverrideMock,
    toEthTime: (t: string) => t || "TBD",
  }),
}));

const baseBooking = () => ({
  id: "101",
  userId: "1",
  venueId: "1",
  venueName: "Main Hall",
  eventTitle: "Annual MoA Summit",
  eventDescription: "Policy meeting",
  organizerName: "Abebe",
  organizerEmail: "abebe@moa.gov.et",
  organizerPhone: "0911000000",
  organizerOrganization: "MoA",
  startDate: "2026-12-10",
  endDate: "2026-12-12",
  startTime: "09:00",
  endTime: "17:00",
  dailySchedules: [
    { date: "2026-12-10", startTime: "09:00", endTime: "17:00", allDay: false },
    { date: "2026-12-11", startTime: "09:00", endTime: "17:00", allDay: false },
    { date: "2026-12-12", startTime: "09:00", endTime: "17:00", allDay: false },
  ],
  participantCount: 50,
  status: "management_approved",
  technicalServices: [],
  supportServices: [],
  ictAcknowledged: false,
  cateringAcknowledged: false,
  rejectionReason: "",
  venueDailyRate: 1000,
  totalPrice: 3000,
  createdAt: "2026-12-01T10:00:00Z",
  isOverride: false,
  overrideNote: "",
});

describe("ManageBookings", () => {
  beforeEach(() => {
    currentRole = "event_management";
    currentBookings = [baseBooking()];
    amendBookingDatesMock.mockClear();
    setBookingOverrideMock.mockClear();
  });

  it("renders without crashing and displays bookings", () => {
    render(<ManageBookings />);
    expect(screen.getByText("Manage Bookings")).toBeInTheDocument();
    expect(screen.getByText("Annual MoA Summit")).toBeInTheDocument();
  });

  it("allows extending booking dates via the Amend Dates modal", async () => {
    render(<ManageBookings />);
    fireEvent.click(screen.getByRole("button", { name: /Amend Dates/i }));

    expect(screen.getByText("Amend Booking Dates")).toBeInTheDocument();
    fireEvent.click(screen.getByRole("button", { name: "End +1 Day" }));
    fireEvent.click(screen.getByRole("button", { name: /Save Date Amendment/i }));

    await waitFor(() => {
      expect(amendBookingDatesMock).toHaveBeenCalledWith(
        "101",
        expect.objectContaining({
          newStartDate: "2026-12-10",
          newEndDate: "2026-12-13",
          dailySchedules: expect.arrayContaining([
            expect.objectContaining({ date: "2026-12-10" }),
            expect.objectContaining({ date: "2026-12-13" }),
          ]),
        })
      );
    });
  });

  it("allows reducing booking dates from both ends and trims daily schedules", async () => {
    render(<ManageBookings />);
    fireEvent.click(screen.getByRole("button", { name: /Amend Dates/i }));

    fireEvent.click(screen.getByRole("button", { name: "Start +1 Day" }));
    fireEvent.click(screen.getByRole("button", { name: "End -1 Day" }));
    fireEvent.click(screen.getByRole("button", { name: /Save Date Amendment/i }));

    await waitFor(() => {
      expect(amendBookingDatesMock).toHaveBeenCalledWith(
        "101",
        expect.objectContaining({
          newStartDate: "2026-12-11",
          newEndDate: "2026-12-11",
          dailySchedules: [
            { date: "2026-12-11", startTime: "09:00", endTime: "17:00", allDay: false },
          ],
        })
      );
    });
  });

  it("blocks saving when end time is not after start time on a single-day booking", () => {
    render(<ManageBookings />);
    fireEvent.click(screen.getByRole("button", { name: /Amend Dates/i }));

    fireEvent.change(screen.getByLabelText("Amended Start Date"), { target: { value: "2026-12-11" } });
    fireEvent.change(screen.getByLabelText("Amended End Date"), { target: { value: "2026-12-11" } });
    fireEvent.change(screen.getByLabelText("Daily Start Time"), { target: { value: "14:00" } });
    fireEvent.change(screen.getByLabelText("Daily End Time"), { target: { value: "13:00" } });
    fireEvent.click(screen.getByRole("button", { name: /Save Date Amendment/i }));

    expect(screen.getByText(/End time must be after start time/i)).toBeInTheDocument();
    expect(amendBookingDatesMock).not.toHaveBeenCalled();
  });

  it("allows Event Management Team to assign an Override Booking indicator", async () => {
    render(<ManageBookings />);
    fireEvent.click(screen.getByRole("button", { name: /Mark Override/i }));

    expect(screen.getByText("Mark as Override Booking")).toBeInTheDocument();
    fireEvent.change(
      screen.getByPlaceholderText(/Approved via Minister's Office/i),
      { target: { value: "Minister's Office directive — displaced Hall A booking" } }
    );
    fireEvent.click(screen.getByRole("button", { name: /Assign Override Booking/i }));

    await waitFor(() => {
      expect(setBookingOverrideMock).toHaveBeenCalledWith(
        "101",
        true,
        "Minister's Office directive — displaced Hall A booking"
      );
    });
  });

  it("displays the OVERRIDE BOOKING badge and restricts toggle controls to Event Management Team", () => {
    currentRole = "system_admin";
    currentBookings = [{ ...baseBooking(), isOverride: true, overrideNote: "Minister's Office override" }];

    render(<ManageBookings />);
    expect(screen.getByText("OVERRIDE BOOKING")).toBeInTheDocument();
    expect(screen.queryByRole("button", { name: /Mark Override|Override Marked/i })).not.toBeInTheDocument();
  });

  it("opens Historical Excel Bulk Import modal, previews rows, and commits import", async () => {
    const fetchMock = vi.fn().mockImplementation((_url: string, init?: RequestInit) => {
      const formData = init?.body as FormData;
      const isDryRun = formData?.get("dry_run") === "true";
      if (isDryRun) {
        return Promise.resolve({
          ok: true,
          json: async () => ({
            dry_run: true,
            valid_rows: 1,
            created_count: 0,
            errors: [],
            preview_rows: [
              {
                row_number: 2,
                starting_date: "2025-11-12",
                ending_date: "2025-11-13",
                department: "Crop Development Directorate",
                attendees: 180,
                venue_name: "Main Hall",
                time_slot: "08:30 - 17:30",
                contact_person: "+251911223344",
                name: "Abebe Bikila",
                event_title: "Annual Seed Sector Workshop",
              },
            ],
          }),
        });
      }
      return Promise.resolve({
        ok: true,
        json: async () => ({
          dry_run: false,
          valid_rows: 1,
          created_count: 1,
          errors: [],
          preview_rows: [],
        }),
      });
    });
    vi.stubGlobal("fetch", fetchMock);

    render(<ManageBookings />);
    fireEvent.click(screen.getByRole("button", { name: /Bulk Import Historical Excel/i }));

    expect(screen.getByText("Migrate Historical Booking Records")).toBeInTheDocument();
    expect(screen.getByText(/1\. Starting Date/i)).toBeInTheDocument();
    expect(screen.getByText(/9\. Event\/Activity Title/i)).toBeInTheDocument();

    const fileInput = screen.getByTestId("historical-excel-input");
    const mockFile = new File(["dummy"], "historical.xlsx", {
      type: "application/vnd.openxmlformats-officedocument.spreadsheetml.sheet",
    });
    fireEvent.change(fileInput, { target: { files: [mockFile] } });

    await waitFor(() => {
      expect(screen.getByText("Annual Seed Sector Workshop")).toBeInTheDocument();
    });

    fireEvent.click(screen.getByRole("button", { name: /Import 1 Record\(s\)/i }));

    await waitFor(() => {
      expect(fetchMock).toHaveBeenCalledTimes(2);
    });
    vi.unstubAllGlobals();
  });
});
