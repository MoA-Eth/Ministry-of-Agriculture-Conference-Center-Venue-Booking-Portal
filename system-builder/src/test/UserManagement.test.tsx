import { describe, it, expect, vi, beforeEach } from "vitest";
import { render, screen, fireEvent, waitFor } from "@testing-library/react";
import UserManagement from "@/components/UserManagement";

vi.mock("@/lib/app-context", () => ({
  API_BASE: "http://localhost:8000/api",
  useApp: () => ({
    token: "mock-admin-token",
    user: { id: "1", name: "Sys Admin", email: "sys@moa.gov.et", role: "system_admin" },
  }),
}));

describe("UserManagement", () => {
  beforeEach(() => {
    vi.restoreAllMocks();
  });

  it("creates a new user with trimmed name and lowercase email, and renders API field errors", async () => {
    const fetchMock = vi.fn().mockImplementation((_url: string, init?: RequestInit) => {
      if (!init?.method || init.method === "GET") {
        return Promise.resolve({
          ok: true,
          headers: new Headers({ "content-type": "application/json" }),
          json: async () => [
            { id: "1", name: "Sys Admin", email: "sys@moa.gov.et", role: "system_admin", created_at: "2026-12-01T08:00:00Z" },
          ],
        });
      }
      if (init.method === "POST") {
        const body = JSON.parse(String(init.body || "{}"));
        if (body.email === "dup@moa.gov.et") {
          return Promise.resolve({
            ok: false,
            status: 400,
            headers: new Headers({ "content-type": "application/json" }),
            json: async () => ({ email: ["A user with this email already exists."] }),
          });
        }
        return Promise.resolve({
          ok: true,
          status: 201,
          headers: new Headers({ "content-type": "application/json" }),
          json: async () => ({ id: "2", ...body }),
        });
      }
      return Promise.resolve({ ok: true, headers: new Headers({ "content-type": "application/json" }), json: async () => ({}) });
    });
    vi.stubGlobal("fetch", fetchMock);

    render(<UserManagement />);

    await waitFor(() => {
      expect(screen.getByText("Sys Admin")).toBeInTheDocument();
    });

    fireEvent.change(screen.getByPlaceholderText("Abebe Kebede"), { target: { value: "  Hanna Tesfaye  " } });
    fireEvent.change(screen.getByPlaceholderText("user@moa.gov.et"), { target: { value: "Hanna.T@MoA.gov.et" } });
    fireEvent.change(screen.getByPlaceholderText("Min. 8 characters"), { target: { value: "SecurePass123" } });
    fireEvent.click(screen.getByRole("button", { name: /Create User Account/i }));

    await waitFor(() => {
      expect(fetchMock).toHaveBeenCalledWith(
        "http://localhost:8000/api/users/",
        expect.objectContaining({
          method: "POST",
          body: JSON.stringify({
            name: "Hanna Tesfaye",
            email: "hanna.t@moa.gov.et",
            role: "organizer",
            password: "SecurePass123",
          }),
        })
      );
    });

    // Submit duplicate email and confirm inline alert shows the exact backend error
    fireEvent.change(screen.getByPlaceholderText("Abebe Kebede"), { target: { value: "Dup User" } });
    fireEvent.change(screen.getByPlaceholderText("user@moa.gov.et"), { target: { value: "dup@moa.gov.et" } });
    fireEvent.change(screen.getByPlaceholderText("Min. 8 characters"), { target: { value: "SecurePass123" } });
    fireEvent.click(screen.getByRole("button", { name: /Create User Account/i }));

    await waitFor(() => {
      expect(screen.getByRole("alert")).toHaveTextContent("Email: A user with this email already exists.");
    });
  });
});
