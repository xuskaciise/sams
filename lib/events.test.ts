import { describe, it, expect } from "vitest";
import {
  contentProgress,
  contentTypeFromFormat,
  usernameFromName,
  deliverablesSummary,
  platformsFromText,
  workTypeFromLabel,
  formatSomaliDay,
  isValidLogoDataUrl,
  parseCalendarDate,
  parseStatusCell,
  readableTextOn,
  slugifyEventName,
  uniqueSlug,
  utcToZonedLocal,
  zonedLocalToUtc,
  MAX_LOGO_BYTES,
  buildEventReport,
  isCoordinatorTitle,
  planAutoAssign,
  skillsFromTitle,
  type AutoAssignItem,
} from "./events";

describe("slugs", () => {
  it("slugifies names", () => {
    expect(slugifyEventName("SIU Tech Week 2026!")).toBe("siu-tech-week-2026");
    expect(slugifyEventName("  Café  Événement ")).toBe("cafe-evenement");
    expect(slugifyEventName("!!!")).toBe("");
  });
  it("picks the first free slug", () => {
    expect(uniqueSlug("expo", new Set())).toBe("expo");
    expect(uniqueSlug("expo", new Set(["expo", "expo-2"]))).toBe("expo-3");
    expect(uniqueSlug("", new Set())).toBe("event");
  });
});

describe("parseCalendarDate", () => {
  it("reads ISO, Excel US display, and day+month words (Somali and English)", () => {
    expect(parseCalendarDate("2026-12-07", 2026)).toBe("2026-12-07");
    expect(parseCalendarDate("12/7/26", 2026)).toBe("2026-12-07");
    expect(parseCalendarDate("12/7/2026", 2026)).toBe("2026-12-07");
    expect(parseCalendarDate("7 Dis", 2026)).toBe("2026-12-07");
    expect(parseCalendarDate("7 Disembar 2027", 2026)).toBe("2027-12-07");
    expect(parseCalendarDate("Dec 8", 2026)).toBe("2026-12-08");
    expect(parseCalendarDate("8 Jan", 2027)).toBe("2027-01-08");
    // the team's sheet format: "7 Dis 2026 · Isniin"
    expect(parseCalendarDate("7 Dis 2026 · Isniin", 2027)).toBe("2026-12-07");
    expect(parseCalendarDate("2 Jan 2027 · Sabti", 2027)).toBe("2027-01-02");
  });
  it("rejects garbage and impossible days", () => {
    expect(parseCalendarDate("", 2026)).toBeNull();
    expect(parseCalendarDate("tomorrow", 2026)).toBeNull();
    expect(parseCalendarDate("2026-02-30", 2026)).toBeNull();
    expect(parseCalendarDate("32 Dis", 2026)).toBeNull();
  });
});

describe("parseStatusCell", () => {
  it("maps Somali labels, enum values and English words", () => {
    expect(parseStatusCell("")).toBe("PLANNED");
    expect(parseStatusCell("Qorshe")).toBe("PLANNED");
    expect(parseStatusCell("Sugaya agab")).toBe("AWAITING_ASSETS");
    expect(parseStatusCell("sugaya xaqiijin")).toBe("AWAITING_CONFIRMATION");
    expect(parseStatusCell("DONE")).toBe("DONE");
    expect(parseStatusCell("awaiting confirmation")).toBe("AWAITING_CONFIRMATION");
    expect(parseStatusCell("maybe")).toBeNull();
  });
});

describe("logo validation", () => {
  it("accepts small images only", () => {
    expect(isValidLogoDataUrl("data:image/png;base64,iVBORw0KGgo=")).toBe(true);
    expect(isValidLogoDataUrl("data:text/html;base64,PGgxPg==")).toBe(false);
    expect(isValidLogoDataUrl("https://example.com/logo.png")).toBe(false);
    const big = "data:image/png;base64," + "A".repeat(Math.ceil((MAX_LOGO_BYTES + 10) * 4 / 3));
    expect(isValidLogoDataUrl(big)).toBe(false);
  });
});

describe("campus time zone conversion", () => {
  it("round-trips a wall-clock time in Africa/Mogadishu (UTC+3)", () => {
    const utc = zonedLocalToUtc("2026-12-07T09:30", "Africa/Mogadishu");
    expect(utc?.toISOString()).toBe("2026-12-07T06:30:00.000Z");
    expect(utcToZonedLocal(utc!, "Africa/Mogadishu")).toBe("2026-12-07T09:30");
    expect(zonedLocalToUtc("not-a-date", "UTC")).toBeNull();
  });
});

describe("display helpers", () => {
  it("formats Somali day labels", () => {
    expect(formatSomaliDay("2026-12-07")).toBe("Isniin, 7 Dis");
  });
  it("computes DONE progress", () => {
    expect(contentProgress([])).toBe(0);
    expect(contentProgress([{ status: "DONE" }, { status: "PLANNED" }, { status: "DONE" }])).toBe(67);
  });
  it("picks readable text colors", () => {
    expect(readableTextOn("#204788")).toBe("#ffffff");
    expect(readableTextOn("#73E89C")).toBe("#000000");
  });
});

describe("contentTypeFromFormat", () => {
  it("derives the short type from the Platform / Format column", () => {
    expect(contentTypeFromFormat("Instagram Reel 9:16 · 30–40 ilbiriqsi + dib ugu wadaag Story")).toBe("Reel");
    expect(contentTypeFromFormat("Instagram Carousel 4:5 · 5 slide")).toBe("Carousel");
    expect(contentTypeFromFormat("Instagram Poster 4:5 + Story countdown")).toBe("Poster");
    expect(contentTypeFromFormat("Instagram Stories (1–2 saacadood kasta) + muuqaal toos ah (Live)")).toBe("Story");
    expect(contentTypeFromFormat("Newsletter")).toBeNull();
  });
});

describe("deliverable helpers", () => {
  it("finds platforms in free text", () => {
    expect(platformsFromText("Instagram Reel 9:16 · TikTok, Facebook")).toEqual(["Instagram", "Facebook", "TikTok"]);
    expect(platformsFromText("Post on X and LinkedIn")).toEqual(["X", "LinkedIn"]);
    expect(platformsFromText("Instagram Stories (Live)")).toEqual(["Instagram"]);
  });
  it("maps a content-type label to a work type", () => {
    expect(workTypeFromLabel("Reel")).toBe("REEL");
    expect(workTypeFromLabel("Carousel")).toBe("CAROUSEL");
    expect(workTypeFromLabel(null)).toBeNull();
    expect(workTypeFromLabel("Podcast")).toBeNull();
  });
  it("summarises a day's pieces", () => {
    expect(deliverablesSummary([{ type: "VIDEO", quantity: 2 }, { type: "POSTER", quantity: 1 }])).toBe("2× Video · 1× Poster");
  });
});

describe("usernameFromName", () => {
  it("uses the first real name word, skipping titles like Eng.", () => {
    expect(usernameFromName("Eng Amoore", new Set())).toBe("amoore");
    expect(usernameFromName("Eng.Casanyo", new Set())).toBe("casanyo");
    expect(usernameFromName("Axsan Boy", new Set())).toBe("axsan");
    expect(usernameFromName("Abdifitah", new Set())).toBe("abdifitah");
  });
  it("never reuses a taken login", () => {
    expect(usernameFromName("Eng Amir", new Set(["amir"]))).toBe("amir2");
    expect(usernameFromName("Eng Amir", new Set(["amir", "amir2"]))).toBe("amir3");
  });
});

describe("skillsFromTitle / isCoordinatorTitle", () => {
  it("reads skills from free-text titles", () => {
    expect([...skillsFromTitle("Video Editor & Graphic Designer")].sort()).toEqual(["DESIGN", "VIDEO"]);
    expect([...skillsFromTitle("TikTok Creative")]).toEqual(["TIKTOK"]);
    expect([...skillsFromTitle("Media Cordinator")]).toEqual(["COORDINATOR"]);
  });
  it("accepts both coordinator spellings", () => {
    expect(isCoordinatorTitle("Program Coordinator")).toBe(true);
    expect(isCoordinatorTitle("Media Cordinator")).toBe(true);
    expect(isCoordinatorTitle("Video Editor")).toBe(false);
  });
});

describe("planAutoAssign", () => {
  const members = [
    { id: "amoore", title: "Video Editor & Graphic Designer", isCoordinator: false },
    { id: "axsan", title: "Video Editor", isCoordinator: false },
    { id: "abdifitah", title: "TikTok Creative", isCoordinator: false },
    { id: "amir", title: "Media Coordinator", isCoordinator: true },
    { id: "casanyo", title: "Program Coordinator", isCoordinator: true },
  ];
  const day = (id: string, date: string, extra: Partial<AutoAssignItem> = {}): AutoAssignItem => ({
    id,
    date,
    status: "PLANNED",
    assigneeId: null,
    platform: "Instagram + Facebook",
    deliverables: [],
    ...extra,
  });

  it("adds a Video and a Poster to every open day, by title", () => {
    const plan = planAutoAssign([day("d1", "2027-01-01"), day("d2", "2027-01-02")], members);
    expect(plan.newDeliverables).toHaveLength(4);
    const posters = plan.newDeliverables.filter((d) => d.type === "POSTER");
    expect(posters.every((d) => d.assigneeId === "amoore")).toBe(true);
    const videos = plan.newDeliverables.filter((d) => d.type === "VIDEO");
    // Amoore is busy with posters, so videos lean to the other editor.
    expect(videos.every((d) => d.assigneeId === "axsan" || d.assigneeId === "amoore")).toBe(true);
    expect(videos.some((d) => d.assigneeId === "axsan")).toBe(true);
    expect(plan.newDeliverables[0].platforms).toEqual(["Instagram", "Facebook"]);
    // Coordinators never get production work…
    expect(plan.newDeliverables.some((d) => d.assigneeId === "amir" || d.assigneeId === "casanyo")).toBe(false);
    // …but lead the days, shared between them.
    expect(new Set(plan.leadAssignments.map((l) => l.assigneeId))).toEqual(new Set(["amir", "casanyo"]));
  });

  it("gives TikTok videos and reels to the TikTok creative too", () => {
    const plan = planAutoAssign(
      [
        day("d1", "2027-01-01", {
          deliverables: [
            { id: "r1", type: "REEL", quantity: 1, platforms: ["TikTok"], assigneeId: null, done: false, sortOrder: 0 },
          ],
        }),
      ],
      members
    );
    expect(plan.deliverableAssignments).toEqual([{ id: "r1", assigneeId: "abdifitah" }]);
  });

  it("leaves DONE days, ticked pieces and existing owners alone", () => {
    const plan = planAutoAssign(
      [
        day("done", "2027-01-01", { status: "DONE" }),
        day("d2", "2027-01-02", {
          assigneeId: "amir",
          deliverables: [
            { id: "v", type: "VIDEO", quantity: 1, platforms: [], assigneeId: "amoore", done: false, sortOrder: 0 },
            { id: "p", type: "POSTER", quantity: 1, platforms: [], assigneeId: null, done: true, sortOrder: 1 },
          ],
        }),
      ],
      members
    );
    expect(plan.newDeliverables).toEqual([]);
    expect(plan.deliverableAssignments).toEqual([]);
    expect(plan.leadAssignments).toEqual([]);
  });

  it("overwrite re-plans open pieces but never ticked ones", () => {
    const plan = planAutoAssign(
      [
        day("d1", "2027-01-01", {
          deliverables: [
            { id: "p1", type: "POSTER", quantity: 1, platforms: [], assigneeId: "axsan", done: false, sortOrder: 0 },
            { id: "p2", type: "POSTER", quantity: 1, platforms: [], assigneeId: "axsan", done: true, sortOrder: 1 },
            { id: "v1", type: "VIDEO", quantity: 1, platforms: [], assigneeId: "axsan", done: false, sortOrder: 2 },
          ],
        }),
      ],
      members,
      { overwrite: true }
    );
    expect(plan.deliverableAssignments).toContainEqual({ id: "p1", assigneeId: "amoore" });
    expect(plan.deliverableAssignments.find((a) => a.id === "p2")).toBeUndefined();
  });

  it("falls back to any maker when nobody's title fits", () => {
    const plan = planAutoAssign([day("d1", "2027-01-01")], [
      { id: "x", title: "Photographer", isCoordinator: false },
    ]);
    expect(plan.newDeliverables.map((d) => d.assigneeId)).toEqual(["x", "x"]);
    expect(plan.leadAssignments).toEqual([]);
  });
});

describe("buildEventReport", () => {
  it("counts per member, today and overdue", () => {
    const r = buildEventReport(
      [
        {
          id: "a",
          date: "2027-01-01",
          title: "Late",
          status: "PLANNED",
          assigneeId: "amir",
          deliverables: [
            { type: "VIDEO", quantity: 2, assigneeId: "axsan", done: false },
            { type: "POSTER", quantity: 1, assigneeId: "amoore", done: true },
          ],
        },
        {
          id: "b",
          date: "2027-01-03",
          title: "Today",
          status: "DONE",
          assigneeId: "amir",
          deliverables: [{ type: "VIDEO", quantity: 1, assigneeId: null, done: false }],
        },
      ],
      [
        { id: "axsan", name: "Axsan", title: "Video Editor", isCoordinator: false },
        { id: "amoore", name: "Amoore", title: "Designer", isCoordinator: false },
        { id: "amir", name: "Amir", title: "Media Coordinator", isCoordinator: true },
      ],
      "2027-01-03"
    );
    expect(r.pieces).toBe(4);
    expect(r.piecesDone).toBe(1);
    expect(r.unassignedPieces).toBe(1);
    expect(r.overdueDays.map((i) => i.id)).toEqual(["a"]);
    expect(r.todayItems.map((i) => i.id)).toEqual(["b"]);
    const axsan = r.members.find((m) => m.memberId === "axsan")!;
    expect(axsan).toMatchObject({ pieces: 2, piecesDone: 0, overdue: 2 });
    expect(r.members.find((m) => m.memberId === "amir")).toMatchObject({ leadDays: 2, leadDaysDone: 1 });
  });
});
