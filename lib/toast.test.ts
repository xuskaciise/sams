import { describe, it, expect, vi, beforeEach } from "vitest";

vi.mock("sonner", () => {
  const fn = Object.assign(vi.fn(), {
    success: vi.fn(),
    error: vi.fn(),
    warning: vi.fn(),
    info: vi.fn(),
    loading: vi.fn(),
    promise: vi.fn(),
    dismiss: vi.fn(),
    message: vi.fn(),
  });
  return { toast: fn };
});

import { toast as sonner } from "sonner";
import { toast } from "./toast";

beforeEach(() => vi.clearAllMocks());

describe("toast", () => {
  it("gives a success a heading and keeps the text as the description", () => {
    toast.success("The event was saved.");
    expect(sonner.success).toHaveBeenCalledWith(
      "Saved",
      expect.objectContaining({ description: "The event was saved.", duration: 4000 })
    );
  });

  it("shows removals with the deleted look", () => {
    toast.success("Room A101 was deleted.");
    expect(sonner.success).toHaveBeenCalledWith(
      "Deleted",
      expect.objectContaining({ description: "Room A101 was deleted.", className: "sams-toast-deleted" })
    );
  });

  it("names the error and keeps it on screen longer", () => {
    toast.error("Invalid username or password.");
    expect(sonner.error).toHaveBeenCalledWith(
      "Sign-in failed",
      expect.objectContaining({ description: "Invalid username or password.", duration: 6500 })
    );
    toast.error("Credit hours must be a positive number.");
    expect(sonner.error).toHaveBeenCalledWith(
      "Check your input",
      expect.objectContaining({ description: "Credit hours must be a positive number." })
    );
  });

  it("uses a short message or an explicit description as-is", () => {
    toast.success("Copied.");
    expect(sonner.success).toHaveBeenCalledWith("Copied.", expect.objectContaining({ description: undefined }));
    toast.warning("Careful", { description: "Details" });
    expect(sonner.warning).toHaveBeenCalledWith("Careful", expect.objectContaining({ description: "Details" }));
  });
});
