"use server";

import { revalidatePath } from "next/cache";
import { z } from "zod";
import { prisma } from "@/lib/db";
import { requirePermission } from "@/lib/auth";
import { audit } from "@/lib/audit";
import { EVENT_CONTENT_STATUSES, EVENT_WORK_TYPES } from "@/lib/events";

// The item must belong to a live event the caller is a member of — the
// lookup itself is the check, so another event's item is simply NOT_FOUND.
async function findMyItem(userId: string, itemId: string) {
  const item = await prisma.eventContentItem.findFirst({
    where: {
      id: z.string().min(1).parse(itemId),
      event: { deletedAt: null, members: { some: { userId } } },
    },
    include: { event: { select: { id: true, slug: true } } },
  });
  if (!item) throw new Error("NOT_FOUND");
  return item;
}

function revalidate(eventId: string, slug: string) {
  revalidatePath(`/my-events/${eventId}`);
  revalidatePath("/my-events");
  revalidatePath(`/admin/events/${eventId}`);
  revalidatePath(`/e/${slug}`);
}

const completeSchema = z.object({
  workType: z.enum(EVENT_WORK_TYPES),
  workNote: z.string().trim().max(1000).optional().or(z.literal("")),
});

// "Tick the day": what was made (video, poster, …) + a short note.
export async function completeContentItem(
  itemId: string,
  input: z.input<typeof completeSchema>
): Promise<void> {
  const user = await requirePermission("event.content.own");
  const data = completeSchema.parse(input);
  const item = await findMyItem(user.id, itemId);
  await prisma.eventContentItem.update({
    where: { id: item.id },
    data: {
      status: "DONE",
      workType: data.workType,
      workNote: data.workNote?.trim() || null,
      completedAt: new Date(),
      completedById: user.id,
    },
  });
  await audit({
    userId: user.id,
    action: "EVENT_CONTENT_COMPLETED",
    entity: "Event",
    entityId: item.eventId,
    newValue: { itemId: item.id, title: item.title, workType: data.workType },
  });
  revalidate(item.event.id, item.event.slug);
}

const statusSchema = z.enum(EVENT_CONTENT_STATUSES).exclude(["DONE"]);

// Any non-DONE status; moving a DONE item here un-ticks it.
export async function setContentItemStatus(itemId: string, status: string): Promise<void> {
  const user = await requirePermission("event.content.own");
  const next = statusSchema.parse(status);
  const item = await findMyItem(user.id, itemId);
  await prisma.eventContentItem.update({
    where: { id: item.id },
    data: {
      status: next,
      ...(item.status === "DONE"
        ? { completedAt: null, completedById: null, workType: null, workNote: null }
        : {}),
    },
  });
  await audit({
    userId: user.id,
    action: "EVENT_CONTENT_STATUS_CHANGED",
    entity: "Event",
    entityId: item.eventId,
    oldValue: { itemId: item.id, status: item.status },
    newValue: { itemId: item.id, status: next },
  });
  revalidate(item.event.id, item.event.slug);
}

const writingSchema = z.object({
  script: z.string().max(20000),
  posterText: z.string().max(10000),
  caption: z.string().max(5000).optional(),
  cta: z.string().max(500).optional(),
  hashtags: z.string().max(500).optional(),
});

export async function saveContentWriting(
  itemId: string,
  input: z.input<typeof writingSchema>
): Promise<void> {
  const user = await requirePermission("event.content.own");
  const data = writingSchema.parse(input);
  const item = await findMyItem(user.id, itemId);
  await prisma.eventContentItem.update({
    where: { id: item.id },
    data: {
      script: data.script.trim() || null,
      posterText: data.posterText.trim() || null,
      // Optional so an older client that only sends script/poster never
      // wipes the other columns.
      ...(data.caption !== undefined ? { caption: data.caption.trim() || null } : {}),
      ...(data.cta !== undefined ? { cta: data.cta.trim() || null } : {}),
      ...(data.hashtags !== undefined ? { hashtags: data.hashtags.trim() || null } : {}),
    },
  });
  await audit({
    userId: user.id,
    action: "EVENT_CONTENT_WRITING_SAVED",
    entity: "Event",
    entityId: item.eventId,
    newValue: {
      itemId: item.id,
      scriptChars: data.script.trim().length,
      posterChars: data.posterText.trim().length,
    },
  });
  revalidate(item.event.id, item.event.slug);
}
