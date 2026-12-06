import { describe, it, expect, vi, beforeEach } from "vitest";
import * as XLSX from "xlsx";

vi.mock("@/lib/auth", () => ({ requirePermission: vi.fn() }));
vi.mock("@/lib/audit", () => ({ audit: vi.fn() }));
vi.mock("next/cache", () => ({ revalidatePath: vi.fn() }));
vi.mock("@/lib/db", () => ({
  prisma: {
    event: { findFirst: vi.fn() },
    eventContentItem: { findMany: vi.fn(), createManyAndReturn: vi.fn() },
    eventDeliverable: { createMany: vi.fn() },
  },
}));

import { requirePermission } from "@/lib/auth";
import { prisma } from "@/lib/db";
import { confirmContentImport, exportContentCalendar, previewContentImport } from "./content-import-actions";

const event = {
  id: "ev-1",
  name: "The FECT Commerce Expo 2027",
  slug: "the-fect-commerce-expo-2027",
  startsAt: new Date("2027-01-07T06:00:00Z"),
  members: [
    { id: "m-1", phoneNumber: "252634001234", user: { username: "252634001234" } },
    { id: "m-2", phoneNumber: null, user: { username: "amoore" } },
  ],
};

function sheetFile(rows: string[][]): File {
  const wb = XLSX.utils.book_new();
  XLSX.utils.book_append_sheet(wb, XLSX.utils.aoa_to_sheet(rows), "Sheet1");
  const buf = XLSX.write(wb, { type: "array", bookType: "xlsx" }) as ArrayBuffer;
  return new File([buf], "calendar.xlsx");
}

const HEADERS = [
  "Taariikh", "Mawduuca", "Ujeeddada post-ka", "Platform / Format",
  "Fikradda muuqaalka / Storyboard", "Qoraalka shaashadda / Codka", "Caption",
  "CTA", "Hashtags", "Agabka / Xogta loo baahan yahay", "Xaalad",
];

beforeEach(() => {
  vi.clearAllMocks();
  vi.mocked(requirePermission).mockResolvedValue({ id: "admin-1" } as never);
  vi.mocked(prisma.event.findFirst).mockResolvedValue(event as never);
  vi.mocked(prisma.eventContentItem.findMany).mockResolvedValue([]);
});

describe("previewContentImport — the team's own sheet layout", () => {
  it("maps every Somali column and the '7 Dis 2026 · Isniin' date format", async () => {
    const fd = new FormData();
    fd.set("file", sheetFile([
      HEADERS,
      [
        "7 Dis 2026 · Isniin", "Ku dhawaaqista munaasabadda (Flashback video)",
        "Xusuus iyo dareen dhis", "Instagram Reel 9:16 · 30–40 ilbiriqsi",
        "Bilow (0–8 s): sawirro", "Shaashad: Waxay ku bilaabatay fikrad…",
        "Waxay ku bilaabatay fikrad. 💡", "La soco @thefectcommerceexpo2027",
        "#FECTExpo2027 #SIU", "Muuqaallo/sawirro dhab ah", "Sugaya agab",
      ],
      ["9 Dis", "Waa maxay FECT Expo?", "", "Instagram Carousel 4:5", "", "", "", "", "", "", "Qorshe"],
      ["31 Febraayo 2026", "Bad date", "", "", "", "", "", "", "", "", ""],
    ]));

    const res = await previewContentImport("ev-1", fd);

    expect(res.counts).toEqual({ ok: 2, duplicate: 0, alreadyExists: 0, error: 1 });
    expect(res.rows[0].data).toEqual({
      date: "2026-12-07",
      title: "Ku dhawaaqista munaasabadda (Flashback video)",
      purpose: "Xusuus iyo dareen dhis",
      contentType: "Reel",
      platform: "Instagram Reel 9:16 · 30–40 ilbiriqsi",
      script: "Bilow (0–8 s): sawirro",
      posterText: "Shaashad: Waxay ku bilaabatay fikrad…",
      caption: "Waxay ku bilaabatay fikrad. 💡",
      cta: "La soco @thefectcommerceexpo2027",
      hashtags: "#FECTExpo2027 #SIU",
      assetsNeeded: "Muuqaallo/sawirro dhab ah",
      notes: null,
      assigneeId: null,
      status: "AWAITING_ASSETS",
    });
    // no year given + after the January event -> previous year
    expect(res.rows[1].data?.date).toBe("2026-12-09");
    expect(res.rows[1].data?.contentType).toBe("Carousel");
    expect(res.rows[2].status).toBe("ERROR");
  });

  it("flags a day that already exists", async () => {
    vi.mocked(prisma.eventContentItem.findMany).mockResolvedValue([
      { date: new Date("2026-12-09T00:00:00Z"), title: "Waa maxay FECT Expo?" },
    ] as never);
    const fd = new FormData();
    fd.set("file", sheetFile([HEADERS, ["9 Dis 2026", "Waa maxay FECT Expo?"]]));
    const res = await previewContentImport("ev-1", fd);
    expect(res.rows[0].status).toBe("ALREADY_EXISTS");
  });
});

describe("confirmContentImport", () => {
  it("writes the new columns and drops an assignee from another event", async () => {
    const row = {
      date: "2026-12-07", title: "Teaser", purpose: "p", contentType: "Reel", platform: "IG",
      script: "s", posterText: "t", caption: "c", cta: "a", hashtags: "#h", assetsNeeded: "x",
      notes: null, assigneeId: "m-other", status: "PLANNED" as const,
    };
    vi.mocked(prisma.eventContentItem.createManyAndReturn).mockResolvedValue([
      { id: "i-1", contentType: "Reel", platform: "Instagram Reel 9:16 + Facebook", status: "PLANNED", completedAt: null, completedById: null },
    ] as never);
    const res = await confirmContentImport("ev-1", [row], "cal.xlsx");
    expect(res).toEqual({ created: 1, skipped: 0 });
    expect(prisma.eventDeliverable.createMany).toHaveBeenCalledWith({
      data: [{ itemId: "i-1", type: "REEL", quantity: 1, platforms: ["Instagram", "Facebook"], doneAt: null, doneById: null }],
    });
    const call = vi.mocked(prisma.eventContentItem.createManyAndReturn).mock.calls[0][0] as { data: Record<string, unknown>[] };
    expect(call.data[0]).toMatchObject({ caption: "c", hashtags: "#h", assetsNeeded: "x", assigneeId: null, eventId: "ev-1" });
  });
});

describe("exportContentCalendar", () => {
  it("exports in the same column layout, with Somali dates and statuses", async () => {
    vi.mocked(prisma.event.findFirst).mockResolvedValue({
      ...event,
      contentItems: [{
        date: new Date("2026-12-07T00:00:00Z"), title: "Teaser", purpose: null, platform: "IG Reel",
        script: null, posterText: null, caption: "Hi", cta: null, hashtags: null, assetsNeeded: null,
        status: "AWAITING_ASSETS", assignee: null,
      }],
    } as never);
    const { base64, fileName } = await exportContentCalendar("ev-1");
    expect(fileName).toBe("the-fect-commerce-expo-2027-content-calendar.xlsx");
    const wb = XLSX.read(Buffer.from(base64, "base64"));
    const rows = XLSX.utils.sheet_to_json<string[]>(wb.Sheets[wb.SheetNames[0]], { header: 1 });
    expect(rows[0].slice(0, 3)).toEqual(["Taariikh", "Mawduuca", "Ujeeddada post-ka"]);
    expect(rows[1][0]).toBe("7 Dis 2026 · Isniin");
    expect(rows[1][10]).toBe("Sugaya agab");
  });
});
