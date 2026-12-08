import { cleanup, fireEvent, render, screen, waitFor } from "@testing-library/react";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { ForgotPasswordForm, ResetPasswordForm } from "@/components/password-recovery";

const fns = vi.hoisted(() => ({
  getRecoveryOptions: vi.fn(), requestPasswordReset: vi.fn(), checkResetToken: vi.fn(), resetPassword: vi.fn(),
}));
vi.mock("@/lib/password-reset.functions", () => fns);
vi.mock("@tanstack/react-router", () => ({ Link: ({ children }: { children: React.ReactNode }) => <span>{children}</span> }));

const TOKEN = "abcdefghijklmnopqrstuvwxyz0123456789";
beforeEach(() => {
  vi.resetAllMocks();
  window.history.replaceState({}, "", "/reset-password");
  fns.getRecoveryOptions.mockResolvedValue({ email: true });
  fns.requestPasswordReset.mockResolvedValue({ ok: true });
  fns.checkResetToken.mockResolvedValue({ valid: true });
  fns.resetPassword.mockResolvedValue({ ok: true });
});
afterEach(cleanup);

describe("Password recovery", () => {
  it("requests an email link for the entered address", async () => {
    render(<ForgotPasswordForm initialEmail="person@example.com" onBack={() => {}} />);
    fireEvent.click(await screen.findByRole("button", { name: "Send reset link" }));
    await waitFor(() => expect(fns.requestPasswordReset).toHaveBeenCalledWith({ data: { email: "person@example.com" } }));
    expect(await screen.findByRole("status")).toHaveTextContent("If an account exists");
  });
  it("tells the user to ask an admin when email is not set up", async () => {
    fns.getRecoveryOptions.mockResolvedValue({ email: false });
    render(<ForgotPasswordForm initialEmail="" onBack={() => {}} />);
    expect(await screen.findByText(/Ask an administrator/)).toHaveAttribute("role", "status");
    expect(screen.queryByRole("button", { name: "Send reset link" })).toBeNull();
  });
  it("refuses the page without a reset token", async () => {
    render(<ResetPasswordForm />);
    expect(await screen.findByRole("alert")).toHaveTextContent("invalid or has expired");
    expect(fns.checkResetToken).not.toHaveBeenCalled();
    expect(fns.resetPassword).not.toHaveBeenCalled();
  });
  it("rejects an expired or used token", async () => {
    window.location.hash = `token=${TOKEN}`;
    fns.checkResetToken.mockResolvedValue({ valid: false });
    render(<ResetPasswordForm />);
    expect(await screen.findByRole("alert")).toHaveTextContent("invalid or has expired");
    expect(fns.resetPassword).not.toHaveBeenCalled();
  });
  it("requires matching passwords, then resets with the token and hides it from the URL", async () => {
    window.location.hash = `token=${TOKEN}`;
    render(<ResetPasswordForm />);
    fireEvent.change(await screen.findByLabelText("New password"), { target: { value: "test-new-password" } });
    expect(window.location.hash).toBe("");
    fireEvent.change(screen.getByLabelText("Confirm new password"), { target: { value: "different-password" } });
    fireEvent.click(screen.getByRole("button", { name: "Reset password" }));
    expect(await screen.findByRole("alert")).toHaveTextContent("Passwords do not match");
    expect(fns.resetPassword).not.toHaveBeenCalled();
    fireEvent.change(screen.getByLabelText("Confirm new password"), { target: { value: "test-new-password" } });
    fireEvent.click(screen.getByRole("button", { name: "Reset password" }));
    expect(await screen.findByRole("status")).toHaveTextContent("Your password has been reset");
    expect(fns.resetPassword).toHaveBeenCalledWith({ data: { token: TOKEN, password: "test-new-password" } });
  });
  it("keeps the form available if the reset fails", async () => {
    window.location.hash = `token=${TOKEN}`;
    fns.resetPassword.mockRejectedValue(new Error("This reset link is invalid or has expired. Request a new link."));
    render(<ResetPasswordForm />);
    fireEvent.change(await screen.findByLabelText("New password"), { target: { value: "test-new-password" } });
    fireEvent.change(screen.getByLabelText("Confirm new password"), { target: { value: "test-new-password" } });
    fireEvent.click(screen.getByRole("button", { name: "Reset password" }));
    expect(await screen.findByRole("alert")).toHaveTextContent("invalid or has expired");
    expect(screen.getByRole("button", { name: "Reset password" })).toBeInTheDocument();
  });
});
