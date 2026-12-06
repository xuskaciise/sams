"use server";

import argon2 from "argon2";
import { revalidatePath } from "next/cache";
import { prisma } from "@/lib/db";
import { requirePermission } from "@/lib/auth";
import { audit } from "@/lib/audit";
import { invalidateUserPermissions } from "@/lib/permission-cache";
import { CAMPUS_TIME_ZONE } from "@/lib/timetable-now";
import {
  EVENT_MEMBER_TEMP_PASSWORD,
  isCoordinatorTitle,
  isoDay,
  planAutoAssign,
  slugifyEventName,
  type AutoAssignPlan,
  uniqueSlug,
  usernameFromName,
  zonedLocalToUtc,
} from "@/lib/events";
import {
  contentItemSchema,
  eventSchema,
  memberSchema,
  memberTitleSchema,
  type ContentItemInput,
  type DeliverableInput,
  type EventInput,
  type MemberInput,
} from "./schema";

function revalidateEvent(eventId?: string, slug?: string) {
  revalidatePath("/admin/events");
  if (eventId) revalidatePath(`/admin/events/${eventId}`);
  revalidatePath("/my-events");
  if (eventId) revalidatePath(`/my-events/${eventId}`);
  if (slug) revalidatePath(`/e/${slug}`);
}

function blankToNull(value: string | undefined | null): string | null {
  const v = value?.trim();
  return v ? v : null;
}

function toEventData(data: EventInput) {
  const startsAt = zonedLocalToUtc(data.startsAt, CAMPUS_TIME_ZONE);
  const endsAt = data.endsAt ? zonedLocalToUtc(data.endsAt, CAMPUS_TIME_ZONE) : null;
  if (!startsAt) throw new Error("INVALID_DATE");
  return {
    name: data.name.trim(),
    tagline: blankToNull(data.tagline),
    description: blankToNull(data.description),
    venue: blankToNull(data.venue),
    startsAt,
    endsAt,
    primaryColor: data.primaryColor.toUpperCase(),
    accentColor: data.accentColor.toUpperCase(),
    isPublished: data.isPublished,
  };
}

async function findActiveEvent(eventId: string) {
  const event = await prisma.event.findFirst({
    where: { id: eventId, deletedAt: null },
  });
  if (!event) throw new Error("NOT_FOUND");
  return event;
}

// ---------------------------------------------------------------------------
// Event
// ---------------------------------------------------------------------------

export async function createEvent(input: EventInput): Promise<{ id: string }> {
  const user = await requirePermission("event.manage");
  const data = eventSchema.parse(input);

  const base = slugifyEventName(data.name);
  const taken = await prisma.event.findMany({
    where: { slug: { startsWith: base || "event" } },
    select: { slug: true },
  });
  const slug = uniqueSlug(base, new Set(taken.map((t) => t.slug)));

  const event = await prisma.event.create({
    data: {
      ...toEventData(data),
      logo: data.logo || null,
      slug,
      createdById: user.id,
    },
  });

  await audit({
    userId: user.id,
    action: "EVENT_CREATED",
    entity: "Event",
    entityId: event.id,
    newValue: { name: event.name, slug, startsAt: event.startsAt.toISOString() },
  });
  revalidateEvent(event.id, slug);
  return { id: event.id };
}

// `logo`: undefined = keep the current logo, "" = remove it, a data URL =
// replace it.
export async function updateEvent(eventId: string, input: EventInput): Promise<void> {
  const user = await requirePermission("event.manage");
  const data = eventSchema.parse(input);
  const before = await findActiveEvent(eventId);

  const after = await prisma.event.update({
    where: { id: eventId },
    data: {
      ...toEventData(data),
      ...(data.logo === undefined ? {} : { logo: data.logo || null }),
    },
  });

  await audit({
    userId: user.id,
    action: "EVENT_UPDATED",
    entity: "Event",
    entityId: eventId,
    oldValue: {
      name: before.name,
      startsAt: before.startsAt.toISOString(),
      primaryColor: before.primaryColor,
      accentColor: before.accentColor,
      isPublished: before.isPublished,
    },
    newValue: {
      name: after.name,
      startsAt: after.startsAt.toISOString(),
      primaryColor: after.primaryColor,
      accentColor: after.accentColor,
      isPublished: after.isPublished,
      logoChanged: data.logo !== undefined,
    },
  });
  revalidateEvent(eventId, after.slug);
}

// Soft delete — the landing page and member views stop showing it at once.
export async function deleteEvent(eventId: string): Promise<void> {
  const user = await requirePermission("event.manage");
  const event = await findActiveEvent(eventId);
  await prisma.event.update({
    where: { id: eventId },
    data: { deletedAt: new Date(), isPublished: false },
  });
  await audit({
    userId: user.id,
    action: "EVENT_DELETED",
    entity: "Event",
    entityId: eventId,
    oldValue: { name: event.name, slug: event.slug },
  });
  revalidateEvent(eventId, event.slug);
}

// ---------------------------------------------------------------------------
// Team
// ---------------------------------------------------------------------------

export interface AddMemberResult {
  // true = a brand-new login was created (username = phone, password "123");
  // false = an existing account with that phone number was linked, and its
  // password was left untouched.
  accountCreated: boolean;
  username: string;
}

export async function addEventMember(
  eventId: string,
  input: MemberInput
): Promise<AddMemberResult> {
  const admin = await requirePermission("event.manage");
  const data = memberSchema.parse(input);
  const event = await findActiveEvent(eventId);
  const phone = data.phoneNumber || null;

  // With a phone: the phone IS the username (an existing account with it is
  // linked). Without: a fresh username from the name, never colliding with
  // any existing login — so it always creates a new account.
  let username: string;
  if (phone) {
    username = phone;
  } else {
    const base = usernameFromName(data.fullName, new Set());
    const similar = await prisma.user.findMany({
      where: { username: { startsWith: base, mode: "insensitive" } },
      select: { username: true },
    });
    username = usernameFromName(data.fullName, new Set(similar.map((u) => u.username.toLowerCase())));
  }

  const [existingUser, memberRole] = await Promise.all([
    phone ? prisma.user.findUnique({ where: { username } }) : Promise.resolve(null),
    prisma.role.findUniqueOrThrow({ where: { name: "EVENT_MEMBER" } }),
  ]);

  if (existingUser?.deletedAt) throw new Error("ACCOUNT_DELETED");

  if (existingUser) {
    const already = await prisma.eventMember.findUnique({
      where: { eventId_userId: { eventId, userId: existingUser.id } },
    });
    if (already) throw new Error("ALREADY_MEMBER");
  }

  // Hash before the transaction — argon2id is deliberately slow.
  const passwordHash = existingUser
    ? null
    : await argon2.hash(EVENT_MEMBER_TEMP_PASSWORD, { type: argon2.argon2id });

  const userId = await prisma.$transaction(async (tx) => {
    const user =
      existingUser ??
      (await tx.user.create({
        data: {
          username,
          email: null,
          fullName: data.fullName,
          passwordHash: passwordHash!,
          mustChangePw: true,
        },
      }));
    const hasRole = await tx.userRole.findUnique({
      where: { userId_roleId: { userId: user.id, roleId: memberRole.id } },
    });
    if (!hasRole) {
      await tx.userRole.create({ data: { userId: user.id, roleId: memberRole.id } });
    }
    await tx.eventMember.create({
      data: {
        eventId,
        userId: user.id,
        title: data.title,
        phoneNumber: phone,
        isCoordinator: isCoordinatorTitle(data.title),
      },
    });
    return user.id;
  });

  invalidateUserPermissions(userId);
  await audit({
    userId: admin.id,
    action: "EVENT_MEMBER_ADDED",
    entity: "Event",
    entityId: eventId,
    newValue: {
      event: event.name,
      fullName: existingUser?.fullName ?? data.fullName,
      username,
      title: data.title,
      accountCreated: !existingUser,
    },
  });
  revalidateEvent(eventId, event.slug);
  return { accountCreated: !existingUser, username };
}

async function findMember(memberId: string) {
  const member = await prisma.eventMember.findFirst({
    where: { id: memberId, event: { deletedAt: null } },
    include: { event: true, user: { include: { userRoles: { include: { role: true } } } } },
  });
  if (!member) throw new Error("NOT_FOUND");
  return member;
}

export async function updateEventMemberTitle(
  memberId: string,
  input: { title: string }
): Promise<void> {
  const admin = await requirePermission("event.manage");
  const { title } = memberTitleSchema.parse(input);
  const member = await findMember(memberId);
  await prisma.eventMember.update({ where: { id: memberId }, data: { title } });
  await audit({
    userId: admin.id,
    action: "EVENT_MEMBER_UPDATED",
    entity: "Event",
    entityId: member.eventId,
    oldValue: { username: member.user.username, title: member.title },
    newValue: { username: member.user.username, title },
  });
  revalidateEvent(member.eventId, member.event.slug);
}

// Removes the membership (their calendar assignments become unassigned).
// The EVENT_MEMBER role is dropped once they belong to no event at all; the
// login itself is kept (it may have other roles, or be re-added later).
export async function removeEventMember(memberId: string): Promise<void> {
  const admin = await requirePermission("event.manage");
  const member = await findMember(memberId);

  await prisma.$transaction(async (tx) => {
    await tx.eventMember.delete({ where: { id: memberId } });
    const remaining = await tx.eventMember.count({ where: { userId: member.userId } });
    if (remaining === 0) {
      await tx.userRole.deleteMany({
        where: { userId: member.userId, role: { name: "EVENT_MEMBER" } },
      });
    }
  });

  invalidateUserPermissions(member.userId);
  await audit({
    userId: admin.id,
    action: "EVENT_MEMBER_REMOVED",
    entity: "Event",
    entityId: member.eventId,
    oldValue: { username: member.user.username, fullName: member.user.fullName, title: member.title },
  });
  revalidateEvent(member.eventId, member.event.slug);
}

// Back to "123" + forced change. Only for logins that are PURELY event
// members — an event admin must never be able to reset the password of a
// staff/lecturer/student account just because it was added to an event
// (that's Admin -> Users / Lecturer / Student Accounts' job).
export async function resetEventMemberPassword(memberId: string): Promise<void> {
  const admin = await requirePermission("event.manage");
  const member = await findMember(memberId);
  const roleNames = member.user.userRoles.map((ur) => ur.role.name);
  if (roleNames.some((r) => r !== "EVENT_MEMBER")) {
    throw new Error("NOT_EVENT_ONLY_ACCOUNT");
  }

  const passwordHash = await argon2.hash(EVENT_MEMBER_TEMP_PASSWORD, {
    type: argon2.argon2id,
  });
  await prisma.user.update({
    where: { id: member.userId },
    data: {
      passwordHash,
      mustChangePw: true,
      failedLogins: 0,
      lockedUntil: null,
      pendingCredential: null,
    },
  });
  await audit({
    userId: admin.id,
    action: "EVENT_MEMBER_PASSWORD_RESET",
    entity: "User",
    entityId: member.userId,
    newValue: { username: member.user.username, event: member.event.name },
  });
}

// ---------------------------------------------------------------------------
// Content calendar
// ---------------------------------------------------------------------------

// Every assignee (the day's and each deliverable's) must be on this
// event's team — checked in one query.
async function assertAssigneesInEvent(eventId: string, ids: (string | null)[]) {
  const wanted = [...new Set(ids.filter((i): i is string => !!i))];
  if (wanted.length === 0) return;
  const found = await prisma.eventMember.findMany({
    where: { id: { in: wanted }, eventId },
    select: { id: true },
  });
  if (found.length !== wanted.length) throw new Error("ASSIGNEE_NOT_IN_EVENT");
}

function deliverableData(d: DeliverableInput, index: number) {
  return {
    type: d.type,
    quantity: d.quantity,
    platforms: [...d.platforms],
    assigneeId: blankToNull(d.assigneeId),
    note: blankToNull(d.note),
    sortOrder: index,
  };
}

function toItemData(data: ContentItemInput) {
  return {
    date: new Date(`${data.date}T00:00:00.000Z`),
    title: data.title.trim(),
    contentType: blankToNull(data.contentType),
    platform: blankToNull(data.platform),
    assigneeId: blankToNull(data.assigneeId),
    status: data.status,
    notes: blankToNull(data.notes),
    purpose: blankToNull(data.purpose),
    script: blankToNull(data.script),
    posterText: blankToNull(data.posterText),
    caption: blankToNull(data.caption),
    cta: blankToNull(data.cta),
    hashtags: blankToNull(data.hashtags),
    assetsNeeded: blankToNull(data.assetsNeeded),
  };
}

function allAssignees(data: ContentItemInput) {
  return [blankToNull(data.assigneeId), ...data.deliverables.map((d) => blankToNull(d.assigneeId))];
}

// Completion bookkeeping follows the status: moving an item to DONE from
// the admin side stamps it as completed by that admin; moving it away from
// DONE clears the stamp.
function completionFor(
  status: ContentItemInput["status"],
  previous: { status: string; completedAt: Date | null; completedById: string | null } | null,
  userId: string
) {
  if (status !== "DONE") return { completedAt: null, completedById: null };
  if (previous?.status === "DONE") {
    return { completedAt: previous.completedAt, completedById: previous.completedById };
  }
  return { completedAt: new Date(), completedById: userId };
}

export async function createContentItem(
  eventId: string,
  input: ContentItemInput
): Promise<{ id: string }> {
  const user = await requirePermission("event.manage");
  const data = contentItemSchema.parse(input);
  const event = await findActiveEvent(eventId);
  const itemData = toItemData(data);
  await assertAssigneesInEvent(eventId, allAssignees(data));

  const item = await prisma.eventContentItem.create({
    data: {
      ...itemData,
      ...completionFor(data.status, null, user.id),
      eventId,
      deliverables: { create: data.deliverables.map(deliverableData) },
    },
  });
  await audit({
    userId: user.id,
    action: "EVENT_CONTENT_CREATED",
    entity: "Event",
    entityId: eventId,
    newValue: { itemId: item.id, date: data.date, title: item.title },
  });
  revalidateEvent(eventId, event.slug);
  return { id: item.id };
}

export async function updateContentItem(
  itemId: string,
  input: ContentItemInput
): Promise<void> {
  const user = await requirePermission("event.manage");
  const data = contentItemSchema.parse(input);
  const before = await prisma.eventContentItem.findFirst({
    where: { id: itemId, event: { deletedAt: null } },
    include: { event: true },
  });
  if (!before) throw new Error("NOT_FOUND");
  const itemData = toItemData(data);
  await assertAssigneesInEvent(before.eventId, allAssignees(data));

  // Replace the deliverable list: rows sent with an id (that really belong
  // to this day) are updated in place — keeping their done tick — rows
  // without one are created, and rows no longer sent are removed.
  const existing = await prisma.eventDeliverable.findMany({
    where: { itemId },
    select: { id: true },
  });
  const existingIds = new Set(existing.map((d) => d.id));
  const kept = data.deliverables.filter((d) => d.id && existingIds.has(d.id));
  const keptIds = new Set(kept.map((d) => d.id!));

  await prisma.$transaction([
    prisma.eventDeliverable.deleteMany({
      where: { itemId, id: { notIn: [...keptIds] } },
    }),
    ...data.deliverables.map((d, i) =>
      d.id && keptIds.has(d.id)
        ? prisma.eventDeliverable.update({ where: { id: d.id }, data: deliverableData(d, i) })
        : prisma.eventDeliverable.create({ data: { ...deliverableData(d, i), itemId } })
    ),
    prisma.eventContentItem.update({
      where: { id: itemId },
      data: { ...itemData, ...completionFor(data.status, before, user.id) },
    }),
  ]);
  await audit({
    userId: user.id,
    action: "EVENT_CONTENT_UPDATED",
    entity: "Event",
    entityId: before.eventId,
    oldValue: { itemId, title: before.title, status: before.status },
    newValue: { itemId, title: itemData.title, status: itemData.status },
  });
  revalidateEvent(before.eventId, before.event.slug);
}

export async function deleteContentItem(itemId: string): Promise<void> {
  const user = await requirePermission("event.manage");
  const item = await prisma.eventContentItem.findFirst({
    where: { id: itemId, event: { deletedAt: null } },
    include: { event: true },
  });
  if (!item) throw new Error("NOT_FOUND");
  await prisma.eventContentItem.delete({ where: { id: itemId } });
  await audit({
    userId: user.id,
    action: "EVENT_CONTENT_DELETED",
    entity: "Event",
    entityId: item.eventId,
    oldValue: { itemId, date: item.date.toISOString().slice(0, 10), title: item.title },
  });
  revalidateEvent(item.eventId, item.event.slug);
}

// Coordinators see the team report on their own event page.
export async function setEventMemberCoordinator(memberId: string, isCoordinator: boolean): Promise<void> {
  const admin = await requirePermission("event.manage");
  const member = await findMember(memberId);
  await prisma.eventMember.update({ where: { id: memberId }, data: { isCoordinator } });
  await audit({
    userId: admin.id,
    action: "EVENT_MEMBER_UPDATED",
    entity: "Event",
    entityId: member.eventId,
    oldValue: { username: member.user.username, isCoordinator: member.isCoordinator },
    newValue: { username: member.user.username, isCoordinator },
  });
  revalidateEvent(member.eventId, member.event.slug);
}

// ---------------------------------------------------------------------------
// Auto-assign by title
// ---------------------------------------------------------------------------

async function loadAutoAssignInput(eventId: string) {
  const event = await findActiveEvent(eventId);
  const [members, items] = await Promise.all([
    prisma.eventMember.findMany({
      where: { eventId },
      orderBy: { createdAt: "asc" },
      include: { user: { select: { fullName: true } } },
    }),
    prisma.eventContentItem.findMany({
      where: { eventId },
      include: { deliverables: true },
    }),
  ]);
  return {
    event,
    members,
    planInput: {
      members: members.map((m) => ({ id: m.id, title: m.title, isCoordinator: m.isCoordinator })),
      items: items.map((i) => ({
        id: i.id,
        date: isoDay(i.date),
        status: i.status,
        assigneeId: i.assigneeId,
        platform: i.platform,
        deliverables: i.deliverables.map((d) => ({
          id: d.id,
          type: d.type,
          quantity: d.quantity,
          platforms: d.platforms,
          assigneeId: d.assigneeId,
          done: !!d.doneAt,
          sortOrder: d.sortOrder,
        })),
      })),
    },
  };
}

export interface AutoAssignPreview {
  addedPieces: number;
  assignedPieces: number;
  assignedLeads: number;
  unassignable: number;
  perMember: { memberId: string; name: string; title: string; openPieces: number }[];
}

function summarize(plan: AutoAssignPlan, members: { id: string; title: string; user: { fullName: string } }[]): AutoAssignPreview {
  return {
    addedPieces: plan.newDeliverables.length,
    assignedPieces: plan.deliverableAssignments.length + plan.newDeliverables.filter((d) => d.assigneeId).length,
    assignedLeads: plan.leadAssignments.length,
    unassignable: plan.unassignable,
    perMember: members.map((m) => ({
      memberId: m.id,
      name: m.user.fullName,
      title: m.title,
      openPieces: plan.load[m.id] ?? 0,
    })),
  };
}

export async function previewAutoAssign(eventId: string, overwrite: boolean): Promise<AutoAssignPreview> {
  await requirePermission("event.manage");
  const { members, planInput } = await loadAutoAssignInput(eventId);
  if (members.length === 0) throw new Error("NO_TEAM");
  return summarize(planAutoAssign(planInput.items, planInput.members, { overwrite }), members);
}

export async function autoAssignEventContent(eventId: string, overwrite: boolean): Promise<AutoAssignPreview> {
  const admin = await requirePermission("event.manage");
  const { event, members, planInput } = await loadAutoAssignInput(eventId);
  if (members.length === 0) throw new Error("NO_TEAM");
  const plan = planAutoAssign(planInput.items, planInput.members, { overwrite });

  await prisma.$transaction([
    ...plan.deliverableAssignments.map((a) =>
      prisma.eventDeliverable.update({ where: { id: a.id }, data: { assigneeId: a.assigneeId } })
    ),
    ...plan.leadAssignments.map((a) =>
      prisma.eventContentItem.update({ where: { id: a.itemId }, data: { assigneeId: a.assigneeId } })
    ),
    ...(plan.newDeliverables.length
      ? [prisma.eventDeliverable.createMany({ data: plan.newDeliverables })]
      : []),
  ]);

  const result = summarize(plan, members);
  await audit({
    userId: admin.id,
    action: "EVENT_CONTENT_AUTO_ASSIGNED",
    entity: "Event",
    entityId: eventId,
    newValue: {
      event: event.name,
      overwrite,
      addedPieces: result.addedPieces,
      assignedPieces: result.assignedPieces,
      assignedLeads: result.assignedLeads,
    },
  });
  revalidateEvent(eventId, event.slug);
  return result;
}
