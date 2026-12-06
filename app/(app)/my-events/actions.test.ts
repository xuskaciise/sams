import { describe, it, expect, vi, beforeEach } from "vitest";

vi.mock("@/lib/auth", () => ({ requirePermission: vi.fn() }));
vi.mock("@/lib/audit", () => ({ audit: vi.fn() }));
vi.mock("next/cache", () => ({ revalidatePath: vi.fn() }));
vi.mock("@/lib/db", () => ({
  prisma: {
    eventContentItem: { findFirst: vi.fn(), update: vi.fn() },
    eventDeliverable: { findFirst: vi.fn() },
    $transaction: vi.fn(),
  },
}));

import { requirePermission } from "@/lib/auth";
import { prisma } from "@/lib/db";
import {
  completeContentItem,
  saveContentWriting,
  setContentItemStatus,
  toggleDeliverable,
} from "./actions";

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

describe("toggleDeliverable", () => {
  const tx = {
    eventDeliverable: { update: vi.fn(), count: vi.fn() },
    eventContentItem: { update: vi.fn() },
  };
  const deliverable = (status = "PLANNED") => ({
    id: "d-1",
    type: "POSTER",
    quantity: 1,
    item: { id: "i-1", eventId: "ev-1", status, event: { id: "ev-1", slug: "s" } },
  });

  beforeEach(() => {
    tx.eventDeliverable.update.mockReset();
    tx.eventDeliverable.count.mockReset();
    tx.eventContentItem.update.mockReset();
    vi.mocked(prisma.$transaction).mockImplementation((async (fn: (t: typeof tx) => unknown) => fn(tx)) as never);
  });

  it("only finds pieces of events the caller belongs to", async () => {
    vi.mocked(prisma.eventDeliverable.findFirst).mockResolvedValue(null);
    await expect(toggleDeliverable("d-x", { done: true })).rejects.toThrow("NOT_FOUND");
    expect(prisma.eventDeliverable.findFirst).toHaveBeenCalledWith(
      expect.objectContaining({
        where: {
          id: "d-x",
          item: { event: { deletedAt: null, members: { some: { userId: "user-7" } } } },
        },
      })
    );
  });

  it("ticking the last open piece marks the whole day DONE", async () => {
    vi.mocked(prisma.eventDeliverable.findFirst).mockResolvedValue(deliverable() as never);
    tx.eventDeliverable.count.mockResolvedValue(0);
    const res = await toggleDeliverable("d-1", { done: true });
    expect(res.dayDone).toBe(true);
    expect(tx.eventDeliverable.update).toHaveBeenCalledWith({
      where: { id: "d-1" },
      data: expect.objectContaining({ doneById: "user-7" }),
    });
    expect(tx.eventContentItem.update).toHaveBeenCalledWith({
      where: { id: "i-1" },
      data: expect.objectContaining({ status: "DONE", completedById: "user-7" }),
    });
  });

  it("ticking a piece while others remain leaves the day open", async () => {
    vi.mocked(prisma.eventDeliverable.findFirst).mockResolvedValue(deliverable() as never);
    tx.eventDeliverable.count.mockResolvedValue(2);
    const res = await toggleDeliverable("d-1", { done: true });
    expect(res.dayDone).toBe(false);
    expect(tx.eventContentItem.update).not.toHaveBeenCalled();
  });

  it("un-ticking a piece of a DONE day reopens the day", async () => {
    vi.mocked(prisma.eventDeliverable.findFirst).mockResolvedValue(deliverable("DONE") as never);
    tx.eventDeliverable.count.mockResolvedValue(1);
    await toggleDeliverable("d-1", { done: false });
    expect(tx.eventDeliverable.update).toHaveBeenCalledWith({
      where: { id: "d-1" },
      data: { doneAt: null, doneById: null, doneNote: null },
    });
    expect(tx.eventContentItem.update).toHaveBeenCalledWith({
      where: { id: "i-1" },
      data: { status: "PLANNED", completedAt: null, completedById: null },
    });
  });
});
