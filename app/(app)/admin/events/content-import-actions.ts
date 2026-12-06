"use server";

import { revalidatePath } from "next/cache";
import * as XLSX from "xlsx";
import { z } from "zod";
import { prisma } from "@/lib/db";
import { requirePermission } from "@/lib/auth";
import { audit } from "@/lib/audit";
import { parseSpreadsheet, assertFileSize, assertRowCount } from "@/lib/import/parse";
import { buildPreview, type RowValidation } from "@/lib/import/preview";
import type { ImportPreviewResult } from "@/lib/import/types";
import {
  CALENDAR_SHEET_COLUMNS,
  EVENT_CONTENT_STATUSES,
  EVENT_STATUS_LABEL,
  contentTypeFromFormat,
  formatSomaliDay,
  isoDay,
  parseCalendarDate,
  parseStatusCell,
  platformsFromText,
  workTypeFromLabel,
  slugifyEventName,
  type EventContentStatusValue,
} from "@/lib/events";

export interface ContentImportRow {
  date: string; // YYYY-MM-DD
  title: string;
  purpose: string | null;
  contentType: string | null;
  platform: string | null;
  script: string | null;
  posterText: string | null;
  caption: string | null;
  cta: string | null;
  hashtags: string | null;
  assetsNeeded: string | null;
  notes: string | null;
  assigneeId: string | null;
  status: EventContentStatusValue;
}

// Header keywords per field — matched against the lowercased header, so
// the team's own Somali sheet ("Taariikh", "Mawduuca", "Fikradda
// muuqaalka / Storyboard", …) imports as-is, and so do plain English
// headers. First matching field wins, checked in this order.
const FIELD_HEADERS: [keyof ContentImportRow | "assigneePhone", string[]][] = [
  ["date", ["taariikh", "date", "maalin"]],
  ["purpose", ["ujeeddada", "ujeedada", "purpose", "objective"]],
  ["script", ["storyboard", "fikradda muuqaalka", "script"]],
  ["posterText", ["qoraalka shaashadda", "shaashad", "codka", "on-screen", "poster_text", "poster text"]],
  ["platform", ["platform", "format"]],
  ["caption", ["caption"]],
  ["cta", ["cta", "call to action"]],
  ["hashtags", ["hashtag"]],
  ["assetsNeeded", ["agabka", "xogta loo baahan", "assets"]],
  ["status", ["xaalad", "status"]],
  ["assigneePhone", ["mas'uul", "masuul", "assignee", "phone"]],
  ["contentType", ["content_type", "nooca", "type"]],
  ["notes", ["notes", "note", "faallo"]],
  ["title", ["mawduuca", "mawduuc", "title", "topic"]],
];

function mapHeaders(headers: string[]): Map<string, string> {
  const result = new Map<string, string>(); // field -> header
  for (const header of headers) {
    const h = header.toLowerCase().trim();
    for (const [field, keywords] of FIELD_HEADERS) {
      if (result.has(field)) continue;
      if (keywords.some((k) => h === k || h.includes(k))) {
        result.set(field, header);
        break;
      }
    }
  }
  return result;
}

async function resolveEvent(eventId: string) {
  const event = await prisma.event.findFirst({
    where: { id: z.string().min(1).parse(eventId), deletedAt: null },
    include: { members: { include: { user: { select: { username: true } } } } },
  });
  if (!event) throw new Error("NOT_FOUND");
  return event;
}

function workbookBase64(rows: (string | null)[][], sheetName: string): string {
  const sheet = XLSX.utils.aoa_to_sheet(rows);
  sheet["!cols"] = CALENDAR_SHEET_COLUMNS.map((c) => ({
    wch: ["script", "posterText", "caption"].includes(c.key) ? 48 : c.key === "date" ? 18 : 26,
  }));
  const wb = XLSX.utils.book_new();
  XLSX.utils.book_append_sheet(wb, sheet, sheetName);
  return Buffer.from(XLSX.write(wb, { type: "buffer", bookType: "xlsx" })).toString("base64");
}

export async function downloadContentImportTemplate() {
  await requirePermission("event.manage");
  const headers = CALENDAR_SHEET_COLUMNS.map((c) => c.header);
  const example = [
    "7 Dis 2026 · Isniin",
    "Ku dhawaaqista munaasabadda",
    "Xusuus iyo dareen dhis",
    "Instagram Reel 9:16 · 30–40 ilbiriqsi",
    "Bilow (0–8 s): …",
    "Shaashad: …",
    "Waxay ku bilaabatay fikrad. 💡",
    "La soco @account",
    "#Expo2027 #SIU",
    "Muuqaallo/sawirro dhab ah",
    "Qorshe",
    "",
  ];
  return {
    base64: workbookBase64([headers, example], "Content Calendar"),
    fileName: "content-calendar-template.xlsx",
  };
}

const keyFor = (date: string, title: string) => `${date}|${title.trim().toLowerCase()}`;

export async function previewContentImport(
  eventId: string,
  formData: FormData
): Promise<ImportPreviewResult<ContentImportRow>> {
  await requirePermission("event.manage");
  const event = await resolveEvent(eventId);

  const file = formData.get("file");
  if (!(file instanceof File)) throw new Error("NO_FILE");
  assertFileSize(file.size);
  const { rows } = parseSpreadsheet(await file.arrayBuffer());
  assertRowCount(rows.length);

  const headers = rows.length ? Object.keys(rows[0].cells) : [];
  const columns = mapHeaders(headers);
  const get = (cells: Record<string, string>, field: string) => {
    const header = columns.get(field);
    return header ? (cells[header] ?? "").trim() : "";
  };

  const defaultYear = event.startsAt.getUTCFullYear();
  // The "Mas'uul" column may hold a member's phone OR their login username.
  const memberByLogin = new Map<string, (typeof event.members)[number]>();
  for (const m of event.members) {
    if (m.phoneNumber) memberByLogin.set(m.phoneNumber.replace(/\D/g, ""), m);
    memberByLogin.set(m.user.username.toLowerCase(), m);
  }

  const validations: RowValidation<ContentImportRow>[] = [];
  for (const row of rows) {
    const c = row.cells;
    if (Object.values(c).every((v) => !v?.trim())) continue; // blank line

    const rawDate = get(c, "date");
    const title = get(c, "title");
    const platform = get(c, "platform");
    const rawStatus = get(c, "status");
    const assigneePhone = get(c, "assigneePhone");

    const short = (v: string) => (v.length > 48 ? `${v.slice(0, 47)}…` : v);
    const display = {
      date: rawDate,
      title: short(title),
      platform: short(platform),
      status: rawStatus,
    };

    // Year comes from the event; a December date for a January event
    // belongs to the year before ("7 Dis" for a 7 Jan 2027 expo = 2026).
    let date = parseCalendarDate(rawDate, defaultYear);
    if (date && !/\d{4}/.test(rawDate) && date > isoDay(event.startsAt)) {
      date = parseCalendarDate(rawDate, defaultYear - 1);
    }
    const status = parseStatusCell(rawStatus);
    let error: string | null = null;
    let assigneeId: string | null = null;
    if (!date) error = `Unreadable date "${rawDate}" — use e.g. 2026-12-07 or "7 Dis 2026"`;
    else if (title.length < 2) error = "Mawduuca (title) is required";
    else if (title.length > 300) error = "Title is longer than 300 characters";
    else if (!status) error = `Unknown status "${rawStatus}"`;
    else if (assigneePhone) {
      const key = /\d/.test(assigneePhone) ? assigneePhone.replace(/\D/g, "") : assigneePhone.toLowerCase();
      const member = memberByLogin.get(key);
      if (!member) error = `No team member with phone/username ${assigneePhone} — add them to the team first`;
      else assigneeId = member.id;
    }

    const orNull = (v: string) => v || null;
    validations.push({
      rowNumber: row.rowNumber,
      display,
      key: error ? null : keyFor(date!, title),
      error,
      data: error
        ? null
        : {
            date: date!,
            title,
            purpose: orNull(get(c, "purpose")),
            contentType: orNull(get(c, "contentType")) ?? contentTypeFromFormat(platform),
            platform: orNull(platform),
            script: orNull(get(c, "script")),
            posterText: orNull(get(c, "posterText")),
            caption: orNull(get(c, "caption")),
            cta: orNull(get(c, "cta")),
            hashtags: orNull(get(c, "hashtags")),
            assetsNeeded: orNull(get(c, "assetsNeeded")),
            notes: orNull(get(c, "notes")),
            assigneeId,
            status: status!,
          },
    });
  }

  const existing = await prisma.eventContentItem.findMany({
    where: { eventId: event.id },
    select: { date: true, title: true },
  });
  const existingKeys = new Set(
    existing.map((e) => keyFor(e.date.toISOString().slice(0, 10), e.title))
  );
  return buildPreview(validations, existingKeys);
}

const text = (max: number) => z.string().max(max).nullable();
const confirmRowSchema = z.object({
  date: z.string().regex(/^\d{4}-\d{2}-\d{2}$/),
  title: z.string().trim().min(2).max(300),
  purpose: text(1000),
  contentType: text(80),
  platform: text(300),
  script: text(20000),
  posterText: text(10000),
  caption: text(5000),
  cta: text(500),
  hashtags: text(500),
  assetsNeeded: text(2000),
  notes: text(2000),
  assigneeId: z.string().nullable(),
  status: z.enum(EVENT_CONTENT_STATUSES),
});

export async function confirmContentImport(
  eventId: string,
  rows: ContentImportRow[],
  fileName: string
): Promise<{ created: number; skipped: number }> {
  const user = await requirePermission("event.manage");
  const event = await resolveEvent(eventId);
  const parsed = z.array(confirmRowSchema).max(2000).parse(rows);

  // Re-check against the DB right before writing (never trust the preview),
  // and never accept an assignee from outside this event.
  const memberIds = new Set(event.members.map((m) => m.id));
  const existing = await prisma.eventContentItem.findMany({
    where: { eventId: event.id },
    select: { date: true, title: true },
  });
  const seen = new Set(existing.map((e) => keyFor(e.date.toISOString().slice(0, 10), e.title)));
  const toCreate = [];
  for (const r of parsed) {
    const key = keyFor(r.date, r.title);
    if (seen.has(key)) continue;
    seen.add(key);
    toCreate.push({
      ...r,
      eventId: event.id,
      date: new Date(`${r.date}T00:00:00.000Z`),
      assigneeId: r.assigneeId && memberIds.has(r.assigneeId) ? r.assigneeId : null,
      completedAt: r.status === "DONE" ? new Date() : null,
      completedById: r.status === "DONE" ? user.id : null,
    });
  }

  if (toCreate.length > 0) {
    // Each imported day starts with one deliverable derived from its
    // "Platform / Format" text (e.g. "Instagram Reel 9:16" -> 1× Reel on
    // Instagram); more pieces and owners are added in the day's editor.
    const created = await prisma.eventContentItem.createManyAndReturn({
      data: toCreate,
      select: { id: true, contentType: true, platform: true, status: true, completedAt: true, completedById: true },
    });
    const deliverables = created.flatMap((c) => {
      const type = workTypeFromLabel(c.contentType);
      if (!type) return [];
      return [
        {
          itemId: c.id,
          type,
          quantity: 1,
          platforms: platformsFromText(c.platform ?? ""),
          doneAt: c.status === "DONE" ? c.completedAt : null,
          doneById: c.status === "DONE" ? c.completedById : null,
        },
      ];
    });
    if (deliverables.length > 0) {
      await prisma.eventDeliverable.createMany({ data: deliverables });
    }
  }
  await audit({
    userId: user.id,
    action: "BULK_IMPORT",
    entity: "EventContentItem",
    entityId: event.id,
    newValue: {
      entityType: "EventContentItem",
      event: event.name,
      fileName,
      requested: parsed.length,
      created: toCreate.length,
      skipped: parsed.length - toCreate.length,
    },
  });
  revalidatePath(`/admin/events/${event.id}`);
  revalidatePath(`/my-events/${event.id}`);
  revalidatePath(`/e/${event.slug}`);
  return { created: toCreate.length, skipped: parsed.length - toCreate.length };
}

// The whole calendar back out as Excel, in the same column layout as the
// team's sheet (so it can be edited and shared like before).
export async function exportContentCalendar(
  eventId: string
): Promise<{ base64: string; fileName: string }> {
  await requirePermission("event.manage");
  const event = await prisma.event.findFirst({
    where: { id: z.string().min(1).parse(eventId), deletedAt: null },
    include: {
      contentItems: {
        orderBy: [{ date: "asc" }, { createdAt: "asc" }],
        include: { assignee: { include: { user: { select: { username: true } } } } },
      },
    },
  });
  if (!event) throw new Error("NOT_FOUND");

  const rows: (string | null)[][] = [CALENDAR_SHEET_COLUMNS.map((c) => c.header)];
  for (const i of event.contentItems) {
    const d = i.date;
    const [weekday, rest] = formatSomaliDay(d).split(", ");
    const value: Record<string, string | null> = {
      date: `${rest} ${d.getUTCFullYear()} · ${weekday}`,
      title: i.title,
      purpose: i.purpose,
      platform: i.platform,
      script: i.script,
      posterText: i.posterText,
      caption: i.caption,
      cta: i.cta,
      hashtags: i.hashtags,
      assetsNeeded: i.assetsNeeded,
      status: EVENT_STATUS_LABEL[i.status],
      assignee: i.assignee ? (i.assignee.phoneNumber ?? i.assignee.user.username) : null,
    };
    rows.push(CALENDAR_SHEET_COLUMNS.map((c) => value[c.key] ?? ""));
  }
  return {
    base64: workbookBase64(rows, "Content Calendar"),
    fileName: `${slugifyEventName(event.name) || "event"}-content-calendar.xlsx`,
  };
}
