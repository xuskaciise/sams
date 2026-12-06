import { describe, it, expect, vi, beforeEach } from "vitest";

vi.mock("@/lib/auth", () => ({ requirePermission: vi.fn() }));
vi.mock("@/lib/audit", () => ({ audit: vi.fn() }));
vi.mock("next/cache", () => ({ revalidatePath: vi.fn() }));
vi.mock("@/lib/db", () => ({
  prisma: { eventContentItem: { findFirst: vi.fn(), update: vi.fn() } },
}));

import { requirePermission } from "@/lib/auth";
import { prisma } from "@/lib/db";
import { completeContentItem, saveContentWriting, setContentItemStatus } from "./actions";

const member = { id: "user-7" };
const item = {
  id: "i-1",
  eventId: "ev-1",
  title: "Teaser",
  status: "PLANNED",
  event: { id: "ev-1", slug: "tech-week" },
};

beforeEach(() => {
  vi.clearAllMocks();
  vi.mocked(requirePermission).mockResolvedValue(member as never);
  vi.mocked(prisma.eventContentItem.findFirst).mockResolvedValue(item as never);
});

describe("member content actions", () => {
  it("only finds items of live events the caller is a member of", async () => {
    await completeContentItem("i-1", { workType: "VIDEO", workNote: "posted" });
    expect(requirePermission).toHaveBeenCalledWith("event.content.own");
    expect(prisma.eventContentItem.findFirst).toHaveBeenCalledWith(
      expect.objectContaining({
        where: {
          id: "i-1",
          event: { deletedAt: null, members: { some: { userId: "user-7" } } },
        },
      })
    );
  });

  it("an item outside the caller's events is NOT_FOUND and nothing is written", async () => {
    vi.mocked(prisma.eventContentItem.findFirst).mockResolvedValue(null);
    await expect(saveContentWriting("i-x", { script: "a", posterText: "b" })).rejects.toThrow("NOT_FOUND");
    expect(prisma.eventContentItem.update).not.toHaveBeenCalled();
  });

  it("ticking a day marks it DONE with what was made", async () => {
    await completeContentItem("i-1", { workType: "POSTER", workNote: "  A3 poster " });
    expect(prisma.eventContentItem.update).toHaveBeenCalledWith({
      where: { id: "i-1" },
      data: expect.objectContaining({
        status: "DONE",
        workType: "POSTER",
        workNote: "A3 poster",
        completedById: "user-7",
      }),
    });
  });

  it("un-ticking clears the completion record; DONE can't be set via the status picker", async () => {
    vi.mocked(prisma.eventContentItem.findFirst).mockResolvedValue({ ...item, status: "DONE" } as never);
    await setContentItemStatus("i-1", "PLANNED");
    expect(prisma.eventContentItem.update).toHaveBeenCalledWith({
      where: { id: "i-1" },
      data: { status: "PLANNED", completedAt: null, completedById: null, workType: null, workNote: null },
    });
    await expect(setContentItemStatus("i-1", "DONE")).rejects.toThrow();
  });

  it("saves script and poster text (blank -> null)", async () => {
    await saveContentWriting("i-1", { script: "Scene 1", posterText: "   " });
    expect(prisma.eventContentItem.update).toHaveBeenCalledWith({
      where: { id: "i-1" },
      data: { script: "Scene 1", posterText: null },
    });
  });
});
