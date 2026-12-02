import { z } from "zod";

// Register a Re-course: a student (looked up by student_no, resolved to
// an id server-side) re-takes one planned course of `classId` in an
// academic year. `description` = why the course became a re-course.
export const recourseCreateSchema = z.object({
  studentId: z.string().min(1, "Student is required"),
  academicYearId: z.string().min(1, "Academic year is required"),
  classId: z.string().min(1, "Class is required"),
  courseId: z.string().min(1, "Course is required"),
  description: z.string().trim().min(1, "Description is required").max(1000),
});
export type RecourseCreateInput = z.infer<typeof recourseCreateSchema>;

// Student + academic year never change on edit (they're the record's
// identity); the class, course and reason can.
export const recourseUpdateSchema = z.object({
  id: z.string().min(1),
  classId: z.string().min(1, "Class is required"),
  courseId: z.string().min(1, "Course is required"),
  description: z.string().trim().min(1, "Description is required").max(1000),
});
export type RecourseUpdateInput = z.infer<typeof recourseUpdateSchema>;
