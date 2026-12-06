import { describe, it, expect, vi, beforeEach } from "vitest";

vi.mock("@/lib/auth", () => ({ requirePermission: vi.fn() }));
vi.mock("@/lib/audit", () => ({ audit: vi.fn() }));
vi.mock("next/cache", () => ({ revalidatePath: vi.fn() }));
vi.mock("@/lib/permission-cache", () => ({ invalidateUserPermissions: vi.fn() }));
vi.mock("argon2", () => ({
  default: { hash: vi.fn(async (pw: string) => `hash(${pw})`), argon2id: 2 },
}));

const tx = {
  user: { create: vi.fn() },
  userRole: { findUnique: vi.fn(), create: vi.fn(), deleteMany: vi.fn() },
  eventMember: { create: vi.fn(), delete: vi.fn(), count: vi.fn() },
};

vi.mock("@/lib/db", () => ({
  prisma: {
    event: { findFirst: vi.fn(), findMany: vi.fn(), create: vi.fn(), update: vi.fn() },
    user: { findUnique: vi.fn(), findMany: vi.fn(), update: vi.fn() },
    role: { findUniqueOrThrow: vi.fn() },
    eventMember: { findUnique: vi.fn(), findFirst: vi.fn(), findMany: vi.fn() },
    eventContentItem: { create: vi.fn(), findFirst: vi.fn(), findMany: vi.fn(), update: vi.fn() },
    eventDeliverable: {
      findMany: vi.fn(),
      deleteMany: vi.fn(),
      update: vi.fn(),
      create: vi.fn(),
      createMany: vi.fn(),
    },
    $transaction: vi.fn(),
  },
}));

import argon2 from "argon2";
import { requirePermission } from "@/lib/auth";
import { audit } from "@/lib/audit";
import { prisma } from "@/lib/db";
import { invalidateUserPermissions } from "@/lib/permission-cache";
import {
  addEventMember,
  autoAssignEventContent,
  createContentItem,
  createEvent,
  updateContentItem,
  resetEventMemberPassword,
} from "./actions";

const admin = { id: "admin-1" };
const event = { id: "ev-1", name: "Tech Week", slug: "tech-week" };

beforeEach(() => {
  vi.clearAllMocks();
  vi.mocked(requirePermission).mockResolvedValue(admin as never);
  vi.mocked(prisma.event.findFirst).mockResolvedValue(event as never);
  vi.mocked(prisma.role.findUniqueOrThrow).mockResolvedValue({ id: "role-em" } as never);
  vi.mocked(prisma.$transaction).mockImplementation((async (arg: unknown) =>
    typeof arg === "function" ? (arg as (t: typeof tx) => unknown)(tx) : Promise.all(arg as unknown[])) as never);
});

describe("createEvent", () => {
  const input = {
    name: "Tech Week 2026",
    tagline: "",
    description: "",
    venue: "Hall A",
    startsAt: "2026-12-07T09:00",
    endsAt: "",
    primaryColor: "#204788",
    accentColor: "#73e89c",
    logo: "",
    isPublished: true,
  };

  it("requires event.manage", async () => {
    vi.mocked(requirePermission).mockRejectedValue(new Error("FORBIDDEN"));
    await expect(createEvent(input)).rejects.toThrow("FORBIDDEN");
    expect(requirePermission).toHaveBeenCalledWith("event.manage");
    expect(prisma.event.create).not.toHaveBeenCalled();
  });

  it("derives a unique slug, stores campus time as UTC, and audits", async () => {
    vi.mocked(prisma.event.findMany).mockResolvedValue([{ slug: "tech-week-2026" }] as never);
    vi.mocked(prisma.event.create).mockResolvedValue({
      id: "ev-9",
      name: "Tech Week 2026",
      startsAt: new Date("2026-12-07T06:00:00Z"),
    } as never);
    await createEvent(input);
    const data = vi.mocked(prisma.event.create).mock.calls[0][0].data;
    expect(data.slug).toBe("tech-week-2026-2");
    expect((data.startsAt as Date).toISOString()).toBe("2026-12-07T06:00:00.000Z");
    expect(data.accentColor).toBe("#73E89C");
    expect(data.logo).toBeNull();
    expect(audit).toHaveBeenCalledWith(expect.objectContaining({ action: "EVENT_CREATED" }));
  });

  it("rejects a non-image logo", async () => {
    await expect(
      createEvent({ ...input, logo: "data:text/html;base64,PGgxPg==" })
    ).rejects.toThrow();
  });
});

describe("addEventMember", () => {
  const input = { fullName: "Hodan Ahmed", phoneNumber: "252 634-001234", title: "Videographer" };

  it("creates a new login with username = phone and password 123, forced to change", async () => {
    vi.mocked(prisma.user.findUnique).mockResolvedValue(null);
    tx.user.create.mockResolvedValue({ id: "u-new" });
    tx.userRole.findUnique.mockResolvedValue(null);

    const res = await addEventMember("ev-1", input);

    expect(res).toEqual({ accountCreated: true, username: "252634001234" });
    expect(argon2.hash).toHaveBeenCalledWith("123", expect.anything());
    expect(tx.user.create).toHaveBeenCalledWith({
      data: expect.objectContaining({
        username: "252634001234",
        email: null,
        fullName: "Hodan Ahmed",
        passwordHash: "hash(123)",
        mustChangePw: true,
      }),
    });
    expect(tx.userRole.create).toHaveBeenCalledWith({ data: { userId: "u-new", roleId: "role-em" } });
    expect(tx.eventMember.create).toHaveBeenCalledWith({
      data: { eventId: "ev-1", userId: "u-new", title: "Videographer", phoneNumber: "252634001234", isCoordinator: false },
    });
    expect(invalidateUserPermissions).toHaveBeenCalledWith("u-new");
  });

  it("links an existing account without touching its password", async () => {
    vi.mocked(prisma.user.findUnique).mockResolvedValue({ id: "u-old", fullName: "Hodan", deletedAt: null } as never);
    vi.mocked(prisma.eventMember.findUnique).mockResolvedValue(null);
    tx.userRole.findUnique.mockResolvedValue({ id: "ur-1" });

    const res = await addEventMember("ev-1", input);

    expect(res.accountCreated).toBe(false);
    expect(argon2.hash).not.toHaveBeenCalled();
    expect(tx.user.create).not.toHaveBeenCalled();
    expect(tx.userRole.create).not.toHaveBeenCalled();
    expect(tx.eventMember.create).toHaveBeenCalled();
  });

  it("without a phone: creates a NEW account with a name-based username (never links)", async () => {
    vi.mocked(prisma.user.findMany).mockResolvedValue([{ username: "amoore" }] as never);
    tx.user.create.mockResolvedValue({ id: "u-am" });
    tx.userRole.findUnique.mockResolvedValue(null);

    const res = await addEventMember("ev-1", { fullName: "Eng Amoore", phoneNumber: "", title: "Video Editor" });

    expect(res).toEqual({ accountCreated: true, username: "amoore2" });
    expect(prisma.user.findUnique).not.toHaveBeenCalled();
    expect(tx.user.create).toHaveBeenCalledWith({
      data: expect.objectContaining({ username: "amoore2", passwordHash: "hash(123)", mustChangePw: true }),
    });
    expect(tx.eventMember.create).toHaveBeenCalledWith({
      data: { eventId: "ev-1", userId: "u-am", title: "Video Editor", phoneNumber: null, isCoordinator: false },
    });
  });

  it("rejects someone already on the team", async () => {
    vi.mocked(prisma.user.findUnique).mockResolvedValue({ id: "u-old", deletedAt: null } as never);
    vi.mocked(prisma.eventMember.findUnique).mockResolvedValue({ id: "m-1" } as never);
    await expect(addEventMember("ev-1", input)).rejects.toThrow("ALREADY_MEMBER");
    expect(prisma.$transaction).not.toHaveBeenCalled();
  });

  it("validates the phone number", async () => {
    await expect(addEventMember("ev-1", { ...input, phoneNumber: "abc" })).rejects.toThrow();
  });

  it("404s on a deleted/unknown event", async () => {
    vi.mocked(prisma.event.findFirst).mockResolvedValue(null);
    await expect(addEventMember("nope", input)).rejects.toThrow("NOT_FOUND");
  });
});

describe("resetEventMemberPassword", () => {
  const member = (roles: string[]) => ({
    id: "m-1",
    userId: "u-1",
    eventId: "ev-1",
    phoneNumber: "252634001234",
    event,
    user: { username: "252634001234", userRoles: roles.map((name) => ({ role: { name } })) },
  });

  it("resets an event-only account back to 123 + forced change", async () => {
    vi.mocked(prisma.eventMember.findFirst).mockResolvedValue(member(["EVENT_MEMBER"]) as never);
    await resetEventMemberPassword("m-1");
    expect(prisma.user.update).toHaveBeenCalledWith({
      where: { id: "u-1" },
      data: expect.objectContaining({ passwordHash: "hash(123)", mustChangePw: true }),
    });
  });

  it("refuses to reset an account that also has other roles (e.g. a lecturer)", async () => {
    vi.mocked(prisma.eventMember.findFirst).mockResolvedValue(
      member(["EVENT_MEMBER", "LECTURER"]) as never
    );
    await expect(resetEventMemberPassword("m-1")).rejects.toThrow("NOT_EVENT_ONLY_ACCOUNT");
    expect(prisma.user.update).not.toHaveBeenCalled();
  });
});

describe("createContentItem", () => {
  const item = {
    date: "2026-12-07",
    title: "Teaser video",
    contentType: "Video",
    platform: "",
    assigneeId: "m-other",
    status: "PLANNED" as const,
    notes: "",
    purpose: "",
    script: "",
    posterText: "",
    caption: "",
    cta: "",
    hashtags: "",
    assetsNeeded: "",
    deliverables: [] as {
      id?: string;
      type: "VIDEO" | "POSTER";
      quantity: number;
      platforms: ("Instagram" | "TikTok")[];
      assigneeId: string;
      note: string;
    }[],
  };

  it("rejects an assignee from a different event", async () => {
    vi.mocked(prisma.eventMember.findMany).mockResolvedValue([]);
    await expect(createContentItem("ev-1", item)).rejects.toThrow("ASSIGNEE_NOT_IN_EVENT");
    expect(prisma.eventContentItem.create).not.toHaveBeenCalled();
  });

  it("stores the day as a UTC date and stamps completion only for DONE", async () => {
    vi.mocked(prisma.eventMember.findMany).mockResolvedValue([{ id: "m-other" }] as never);
    vi.mocked(prisma.eventContentItem.create).mockResolvedValue({ id: "i-1", title: "Teaser video" } as never);
    await createContentItem("ev-1", { ...item, status: "DONE" });
    const data = vi.mocked(prisma.eventContentItem.create).mock.calls[0][0].data;
    expect((data.date as Date).toISOString()).toBe("2026-12-07T00:00:00.000Z");
    expect(data.completedById).toBe("admin-1");
    expect(data.platform).toBeNull();
  });

  it("creates several pieces, each with its own owner and platforms", async () => {
    vi.mocked(prisma.eventMember.findMany).mockResolvedValue([{ id: "m-1" }, { id: "m-2" }] as never);
    vi.mocked(prisma.eventContentItem.create).mockResolvedValue({ id: "i-1", title: "Teaser video" } as never);
    await createContentItem("ev-1", {
      ...item,
      assigneeId: "",
      deliverables: [
        { type: "VIDEO", quantity: 2, platforms: ["TikTok"], assigneeId: "m-1", note: "" },
        { type: "POSTER", quantity: 1, platforms: ["Instagram"], assigneeId: "m-2", note: "A3" },
      ],
    });
    expect(prisma.eventMember.findMany).toHaveBeenCalledWith(
      expect.objectContaining({ where: { id: { in: ["m-1", "m-2"] }, eventId: "ev-1" } })
    );
    const data = vi.mocked(prisma.eventContentItem.create).mock.calls[0][0].data as {
      deliverables: { create: unknown[] };
    };
    expect(data.deliverables.create).toEqual([
      { type: "VIDEO", quantity: 2, platforms: ["TikTok"], assigneeId: "m-1", note: null, sortOrder: 0 },
      { type: "POSTER", quantity: 1, platforms: ["Instagram"], assigneeId: "m-2", note: "A3", sortOrder: 1 },
    ]);
  });

  it("rejects a piece owned by someone outside the event", async () => {
    // the DB lookup is scoped to this event, so an outsider's id finds nothing
    vi.mocked(prisma.eventMember.findMany).mockResolvedValue([]);
    await expect(
      createContentItem("ev-1", {
        ...item,
        assigneeId: "",
        deliverables: [{ type: "VIDEO", quantity: 1, platforms: [], assigneeId: "m-outsider", note: "" }],
      })
    ).rejects.toThrow("ASSIGNEE_NOT_IN_EVENT");
    expect(prisma.eventContentItem.create).not.toHaveBeenCalled();
  });
});

describe("updateContentItem deliverables", () => {
  it("updates kept rows in place (keeping their tick), creates new ones, removes the rest", async () => {
    vi.mocked(prisma.eventContentItem.findFirst).mockResolvedValue({
      id: "i-1", eventId: "ev-1", title: "Day", status: "PLANNED", completedAt: null, completedById: null,
      event: { slug: "s" },
    } as never);
    vi.mocked(prisma.eventMember.findMany).mockResolvedValue([]);
    vi.mocked(prisma.eventDeliverable.findMany).mockResolvedValue([{ id: "d-keep" }, { id: "d-gone" }] as never);
    await updateContentItem("i-1", {
      date: "2026-12-07", title: "Day", contentType: "", platform: "", assigneeId: "",
      status: "PLANNED", notes: "", purpose: "", script: "", posterText: "", caption: "",
      cta: "", hashtags: "", assetsNeeded: "",
      deliverables: [
        { id: "d-keep", type: "VIDEO", quantity: 3, platforms: [], assigneeId: "", note: "" },
        { id: "d-from-another-day", type: "POSTER", quantity: 1, platforms: [], assigneeId: "", note: "" },
      ],
    });
    expect(prisma.eventDeliverable.deleteMany).toHaveBeenCalledWith({
      where: { itemId: "i-1", id: { notIn: ["d-keep"] } },
    });
    expect(prisma.eventDeliverable.update).toHaveBeenCalledWith(
      expect.objectContaining({ where: { id: "d-keep" }, data: expect.objectContaining({ quantity: 3 }) })
    );
    // an id that isn't this day's is treated as a new row, never updated
    expect(prisma.eventDeliverable.create).toHaveBeenCalledWith({
      data: expect.objectContaining({ itemId: "i-1", type: "POSTER" }),
    });
    expect(prisma.eventDeliverable.update).toHaveBeenCalledTimes(1);
  });
});

describe("autoAssignEventContent", () => {
  const members = [
    { id: "m-amoore", title: "Video Editor & Graphic Designer", isCoordinator: false, createdAt: new Date(), user: { fullName: "Eng Amoore" } },
    { id: "m-axsan", title: "Video Editor", isCoordinator: false, createdAt: new Date(), user: { fullName: "Axsan Boy" } },
    { id: "m-amir", title: "Media Coordinator", isCoordinator: true, createdAt: new Date(), user: { fullName: "Eng Amir" } },
  ];

  it("requires event.manage", async () => {
    vi.mocked(requirePermission).mockRejectedValue(new Error("FORBIDDEN"));
    await expect(autoAssignEventContent("ev-1", false)).rejects.toThrow("FORBIDDEN");
    expect(requirePermission).toHaveBeenCalledWith("event.manage");
  });

  it("refuses an event with no team", async () => {
    vi.mocked(prisma.eventMember.findMany).mockResolvedValue([] as never);
    vi.mocked(prisma.eventContentItem.findMany).mockResolvedValue([] as never);
    await expect(autoAssignEventContent("ev-1", false)).rejects.toThrow("NO_TEAM");
  });

  it("adds Video + Poster per open day, assigns by title, and audits", async () => {
    vi.mocked(prisma.eventMember.findMany).mockResolvedValue(members as never);
    vi.mocked(prisma.eventContentItem.findMany).mockResolvedValue([
      {
        id: "d1",
        date: new Date("2027-01-01T00:00:00Z"),
        status: "PLANNED",
        assigneeId: null,
        platform: "TikTok",
        deliverables: [],
      },
    ] as never);
    const r = await autoAssignEventContent("ev-1", false);
    expect(prisma.eventMember.findMany).toHaveBeenCalledWith(expect.objectContaining({ where: { eventId: "ev-1" } }));
    const created = vi.mocked(prisma.eventDeliverable.createMany).mock.calls[0][0] as { data: { type: string; assigneeId: string }[] };
    expect(created.data.map((d) => [d.type, d.assigneeId])).toEqual([
      ["VIDEO", "m-axsan"],
      ["POSTER", "m-amoore"],
    ]);
    expect(prisma.eventContentItem.update).toHaveBeenCalledWith({ where: { id: "d1" }, data: { assigneeId: "m-amir" } });
    expect(r).toMatchObject({ addedPieces: 2, assignedPieces: 2, assignedLeads: 1 });
    expect(audit).toHaveBeenCalledWith(expect.objectContaining({ action: "EVENT_CONTENT_AUTO_ASSIGNED", entityId: "ev-1" }));
  });
});
