import { z } from "zod";

export const groupSchema = z.object({
  name: z.string().trim().min(1, "Group name is required").max(60),
  // Most students allowed; blank = no limit.
  capacity: z.coerce.number().int().min(1, "At least 1").max(500).nullable().optional(),
  leaderStudentId: z.string().max(64).nullable().optional(),
});

export type GroupInput = z.infer<typeof groupSchema>;
