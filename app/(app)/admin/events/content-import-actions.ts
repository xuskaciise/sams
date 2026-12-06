"use server";

import { revalidatePath } from "next/cache";
import { z } from "zod";
import { prisma } from "@/lib/db";
import { requirePermission } from "@/lib/auth";
import { audit } from "@/lib/audit";
import { parseSpreadsheet, assertFileSize, assertRowCount } from "@/lib/import/parse";
import { buildTemplateBase64 } from "@/lib/import/template";
import { buildPreview, type RowValidation } from "@/lib/import/preview";
import type { ImportPreviewResult } from "@/lib/import/types";
import {
  EVENT_CONTENT_STATUSES,
  parseCalendarDate,
  parseStatusCell,
  type EventContentStatusValue,
} from "@/lib/events";

export interface ContentImportRow {
  date: string; // YYYY-MM-DD
  title: string;
  contentType: string | null;
  platform: string | null;
  assigneeId: string | null;
  status: EventContentStatusValue;
  notes: string | null;
  script: string | null;
  posterText: string | null;
}

const TEMPLATE_COLUMNS = [
  { header: "date", example1: "2026-12-07", example2: "8 Dis" },
  {
    header: "title",
    example1: "Video: hordhaca event-ka (teaser)",
    example2: "Poster: ku dhawaaqida martida",
  },
  { header: "content_type", example1: "Video", example2: "Poster" },
  { header: "platform", example1: "TikTok, Facebook", example2: "Instagram" },
  { header: "assignee_phone", example1: "252634001234", example2: "" },
  { header: "status", example1: "Qorshe", example2: "Sugaya agab" },
  { header: "notes", example1: "30 ilbiriqsi", example2: "" },
  { header: "script", example1: "", example2: "" },
  { header: "poster_text", example1: "", example2: "" },
];

function cell(cells: Record<string, string>, ...keys: string[]): string {
  for (const k of keys) {
    const v = cells[k];
    if (v !== undefined && v.trim() !== "") return v.trim();
  }
  return "";
}

async function resolveEvent(eventId: string) {
  const event = await prisma.event.findFirst({
    where: { id: z.string().min(1).parse(eventId), deletedAt: null },
    include: { members: true },
  });
  if (!event) throw new Error("NOT_FOUND");
  return event;
}

export async function downloadContentImportTemplate() {
  await requirePermission("event.manage");
  return {
    base64: buildTemplateBase64(TEMPLATE_COLUMNS, "Content Calendar"),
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

  const defaultYear = event.startsAt.getUTCFullYear();
  const memberByPhone = new Map(
    event.members.map((m) => [m.phoneNumber.replace(/\D/g, ""), m])
  );

  const validations: RowValidation<ContentImportRow>[] = [];
  for (const row of rows) {
    const c = row.cells;
    const rawDate = cell(c, "date", "taariikh", "maalin");
    const title = cell(c, "title", "content", "mawduuc", "description");
    const contentType = cell(c, "content_type", "type", "nooca");
    const platform = cell(c, "platform", "platforms");
    const assigneePhone = cell(c, "assignee_phone", "assignee", "phone");
    const rawStatus = cell(c, "status", "xaalad");
    const notes = cell(c, "notes", "note", "faallo");
    const script = cell(c, "script");
    const posterText = cell(c, "poster_text", "poster");

    const display = {
      date: rawDate,
      title,
      content_type: contentType,
      assignee_phone: assigneePhone,
      status: rawStatus,
    };

    if (Object.values(c).every((v) => !v?.trim())) continue; // blank line

    const date = parseCalendarDate(rawDate, defaultYear);
    const status = parseStatusCell(rawStatus);
    let error: string | null = null;
    let assigneeId: string | null = null;
    if (!date) error = `Unreadable date "${rawDate}" — use YYYY-MM-DD or e.g. "7 Dis"`;
    else if (title.length < 2) error = "Title is required";
    else if (title.length > 300) error = "Title is longer than 300 characters";
    else if (!status) error = `Unknown status "${rawStatus}"`;
    else if (assigneePhone) {
      const member = memberByPhone.get(assigneePhone.replace(/\D/g, ""));
      if (!member) error = `No team member with phone ${assigneePhone} — add them to the team first`;
      else assigneeId = member.id;
    }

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
            contentType: contentType || null,
            platform: platform || null,
            assigneeId,
            status: status!,
            notes: notes || null,
            script: script || null,
            posterText: posterText || null,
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

const confirmRowSchema = z.object({
  date: z.string().regex(/^\d{4}-\d{2}-\d{2}$/),
  title: z.string().trim().min(2).max(300),
  contentType: z.string().max(80).nullable(),
  platform: z.string().max(120).nullable(),
  assigneeId: z.string().nullable(),
  status: z.enum(EVENT_CONTENT_STATUSES),
  notes: z.string().max(2000).nullable(),
  script: z.string().max(20000).nullable(),
  posterText: z.string().max(10000).nullable(),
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
      eventId: event.id,
      date: new Date(`${r.date}T00:00:00.000Z`),
      title: r.title,
      contentType: r.contentType,
      platform: r.platform,
      assigneeId: r.assigneeId && memberIds.has(r.assigneeId) ? r.assigneeId : null,
      status: r.status,
      notes: r.notes,
      script: r.script,
      posterText: r.posterText,
      completedAt: r.status === "DONE" ? new Date() : null,
      completedById: r.status === "DONE" ? user.id : null,
    });
  }

  if (toCreate.length > 0) {
    await prisma.eventContentItem.createMany({ data: toCreate });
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
