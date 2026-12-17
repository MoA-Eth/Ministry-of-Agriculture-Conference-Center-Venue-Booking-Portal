import { describe, expect, it, vi, beforeEach } from "vitest";
import { fireEvent, render, screen } from "@testing-library/react";
import NewBookingForm from "@/components/NewBookingForm";

const mockAddBooking = vi.fn().mockResolvedValue({ id: "101" });

const mockTechnicalServices = [
  { id: "ts13", name: "LED screen, wireless microphones, and related accessories", price: 0 },
  { id: "ts14", name: "Video conferencing facilities", price: 0 },
  { id: "ts15", name: "Chairperson unit microphones (moderator functionality required)", price: 0 },
  { id: "ts16", name: "Video and audio recording", price: 0 },
  { id: "ts17", name: "Electronic voting facilities", price: 0 },
  { id: "ts18", name: "Smart screen connectivity", price: 0 },
  { id: "ts19", name: "Wireless microphones", price: 0 },
];

const mockVenues = [
  {
    id: "v1",
    name: "Abol Hall",
    type: "Cinema",
    capacity: 850,
    bestFor: "Large conferences",
    price: 5000,
    status: "vacant",
    included_services: ["ts13", "ts14", "ts15", "ts16", "ts17"],
  },
  {
    id: "v2",
    name: "Adey Hall",
    type: "Theatre/Auditorium",
    capacity: 90,
    bestFor: "Mid-size trainings",
    price: 2500,
    status: "vacant",
    included_services: ["ts13", "ts14", "ts16"],
  },
  {
    id: "v3",
    name: "Adey Hall A",
    type: "Theatre/Auditorium",
    capacity: 50,
    bestFor: "Breakout sessions",
    price: 1500,
    status: "vacant",
    included_services: ["ts18", "ts19", "ts16"],
  },
];

vi.mock("@/lib/app-context", () => ({
  API_BASE: "http://localhost:8000/api",
  useApp: () => ({
    bookings: [],
    venues: mockVenues,
    addBooking: mockAddBooking,
    user: {
      name: "Abebe Organizer",
      email: "abebe@moa.gov.et",
      phone: "+251 911223344",
      role: "event_management",
    },
    technicalServices: mockTechnicalServices,
    supportServices: [],
    token: "mock-token",
    toEthTime: (t: string) => t,
  }),
}));

vi.mock("@/components/DepartmentSelect", () => ({
  default: ({ value, onChange }: { value: string; onChange: (val: string) => void }) => (
    <input
      aria-label="Department or Organization"
      value={value}
      onChange={(e) => onChange(e.target.value)}
    />
  ),
}));

vi.mock("@/components/ui/ethiopian-calendar", () => ({
  EthiopianCalendar: ({ onSelect }: { onSelect: (range: { from: Date; to: Date }) => void }) => (
    <button
      type="button"
      onClick={() =>
        onSelect({
          from: new Date("2026-12-28T00:00:00"),
          to: new Date("2026-12-28T00:00:00"),
        })
      }
    >
      Select Mock Date
    </button>
  ),
  GregorianCalendar: () => <div />,
}));

describe("NewBookingForm venue-specific technical requirements", () => {
  beforeEach(() => {
    mockAddBooking.mockClear();
  });

  it("shows venue technical capabilities on venue selection and allows selecting support items", () => {
    render(<NewBookingForm onComplete={vi.fn()} hideHero />);

    // Step 1: Fill organizer & event details
    fireEvent.change(screen.getByLabelText("Department or Organization"), {
      target: { value: "Crop Development Directorate" },
    });
    fireEvent.change(screen.getByPlaceholderText("Annual Review Meeting 2026"), {
      target: { value: "National Seed Forum" },
    });
    fireEvent.click(screen.getByRole("button", { name: /continue to venue/i }));

    // Step 2: Select Abol Hall (Auditorium profile)
    const venueSelect = screen.getByRole("combobox");
    fireEvent.change(venueSelect, { target: { value: "v1" } });

    expect(screen.getByText(/available technical facilities — abol hall/i)).toBeInTheDocument();
    expect(screen.getByText(/chairperson unit microphones \(moderator functionality required\)/i)).toBeInTheDocument();
    expect(screen.getByText(/electronic voting facilities/i)).toBeInTheDocument();
    expect(screen.queryByText(/smart screen connectivity/i)).not.toBeInTheDocument();

    // Switch to Adey Hall A (Syndicate profile) and verify capabilities update
    fireEvent.change(venueSelect, { target: { value: "v3" } });
    expect(screen.getByText(/available technical facilities — adey hall a/i)).toBeInTheDocument();
    expect(screen.getByText(/smart screen connectivity/i)).toBeInTheDocument();
    expect(screen.getByText(/wireless microphones/i)).toBeInTheDocument();
    expect(screen.getByText(/video and audio recording/i)).toBeInTheDocument();
    expect(screen.queryByText(/electronic voting facilities/i)).not.toBeInTheDocument();

    // Complete Step 2 fields & advance to Step 3
    fireEvent.change(screen.getByPlaceholderText("Number of attendees"), { target: { value: "35" } });
    fireEvent.click(screen.getByRole("button", { name: /select mock date/i }));
    fireEvent.click(screen.getByRole("button", { name: /continue to services/i }));

    // Step 3: Select Syndicate Room technical capabilities (previously locked, now selectable)
    const smartScreenBtn = screen.getByRole("button", { name: /smart screen connectivity/i });
    const recordingBtn = screen.getByRole("button", { name: /video and audio recording/i });
    fireEvent.click(smartScreenBtn);
    fireEvent.click(recordingBtn);

    expect(smartScreenBtn).toHaveTextContent(/required/i);
    expect(recordingBtn).toHaveTextContent(/required/i);

    // Attach a Word document (.docx) as the official request letter and proceed to Final Review
    const fileInput = document.getElementById("contract-upload") as HTMLInputElement;
    expect(fileInput).toHaveAttribute("accept", expect.stringContaining(".docx"));
    const wordFile = new File(["word-bytes"], "official-mandate.docx", {
      type: "application/vnd.openxmlformats-officedocument.wordprocessingml.document",
    });
    fireEvent.change(fileInput, { target: { files: [wordFile] } });

    expect(screen.getByText("official-mandate.docx")).toBeInTheDocument();
    expect(screen.getByText(/WORD \(\.DOCX\)/i)).toBeInTheDocument();

    fireEvent.click(screen.getByRole("button", { name: /FINAL REVIEW/i }));
    expect(screen.getByText("OFFICIAL RECAP")).toBeInTheDocument();
  });
});
