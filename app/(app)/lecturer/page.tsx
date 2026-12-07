import { getCurrentUser } from "@/lib/auth";
import { getMyCoursesOverview, getMyResultLinks } from "./my-courses-queries";
import { MyCoursesClient } from "./my-courses-client";

export default async function LecturerDashboardPage() {
  const user = await getCurrentUser();
  const [courses, links] = await Promise.all([
    getMyCoursesOverview(user!.id),
    getMyResultLinks(user!.id),
  ]);
  const firstName = user!.fullName.split(" ")[0];
  return <MyCoursesClient courses={courses} links={links} firstName={firstName} />;
}
