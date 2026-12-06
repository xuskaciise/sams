import { prisma } from "@/lib/db";

// Only events the user is a member of — the membership filter IS the
// ownership check (same idiom as every other "own" query in this app).
export async function getMyEvents(userId: string) {
  const memberships = await prisma.eventMember.findMany({
    where: { userId, event: { deletedAt: null } },
    orderBy: { event: { startsAt: "desc" } },
    include: {
      event: {
        include: {
          _count: { select: { members: true } },
          contentItems: {
            select: {
              status: true,
              assigneeId: true,
              deliverables: { select: { assigneeId: true } },
            },
          },
        },
      },
    },
  });
  return memberships.map((m) => {
    const { contentItems, ...event } = m.event;
    const mine = contentItems.filter(
      (i) => i.assigneeId === m.id || i.deliverables.some((d) => d.assigneeId === m.id)
    );
    return {
      memberId: m.id,
      title: m.title,
      event,
      total: contentItems.length,
      done: contentItems.filter((i) => i.status === "DONE").length,
      mineTotal: mine.length,
      mineDone: mine.filter((i) => i.status === "DONE").length,
    };
  });
}
export type MyEventRow = Awaited<ReturnType<typeof getMyEvents>>[number];

export async function getMyEventDetail(userId: string, eventId: string) {
  const membership = await prisma.eventMember.findFirst({
    where: { userId, eventId, event: { deletedAt: null } },
  });
  if (!membership) return null;
  const event = await prisma.event.findUniqueOrThrow({
    where: { id: eventId },
    include: {
      members: {
        orderBy: { createdAt: "asc" },
        include: { user: { select: { fullName: true } } },
      },
      contentItems: {
        orderBy: [{ date: "asc" }, { createdAt: "asc" }],
        include: {
          assignee: { include: { user: { select: { fullName: true } } } },
          completedBy: { select: { fullName: true } },
          deliverables: {
            orderBy: { sortOrder: "asc" },
            include: {
              assignee: { include: { user: { select: { fullName: true } } } },
              doneBy: { select: { fullName: true } },
            },
          },
        },
      },
    },
  });
  return { membership, event };
}
export type MyEventDetail = NonNullable<Awaited<ReturnType<typeof getMyEventDetail>>>;
