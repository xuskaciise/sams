import { prisma } from "@/lib/db";

export async function getEventsList() {
  const events = await prisma.event.findMany({
    where: { deletedAt: null },
    orderBy: { startsAt: "desc" },
    include: {
      _count: { select: { members: true, contentItems: true } },
      contentItems: { select: { status: true } },
    },
  });
  return events.map(({ contentItems, ...e }) => ({
    ...e,
    doneCount: contentItems.filter((i) => i.status === "DONE").length,
  }));
}
export type EventListRow = Awaited<ReturnType<typeof getEventsList>>[number];

export async function getEventDetail(eventId: string) {
  return prisma.event.findFirst({
    where: { id: eventId, deletedAt: null },
    include: {
      members: {
        orderBy: { createdAt: "asc" },
        include: {
          user: {
            select: {
              id: true,
              fullName: true,
              username: true,
              mustChangePw: true,
              isActive: true,
              userRoles: { select: { role: { select: { name: true } } } },
            },
          },
        },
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
}
export type EventDetail = NonNullable<Awaited<ReturnType<typeof getEventDetail>>>;
