import { getCurrentUser } from "@/lib/auth";
import { getMyCoursesOverview } from "./my-courses-queries";
import { MyCoursesClient } from "./my-courses-client";

export default async function LecturerDashboardPage() {
  const user = await getCurrentUser();
  const courses = await getMyCoursesOverview(user!.id);
  const firstName = user!.fullName.split(" ")[0];
  return <MyCoursesClient courses={courses} firstName={firstName} />;
}
