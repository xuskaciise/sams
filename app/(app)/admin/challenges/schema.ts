import { z } from "zod";
import { CODING_LANGUAGES } from "@/lib/coding";
import { MAX_CONTESTANTS_PER_CLASS, MAX_DURATION_MINUTES } from "@/lib/challenge";

// `startsLocal` is a datetime-local string read as campus wall-clock time.
export const challengeSchema = z.object({
  title: z.string().trim().min(3, "Give the challenge a name").max(120),
  courseId: z.string().max(64).nullable(),
  language: z.enum(CODING_LANGUAGES),
  instructions: z.string().trim().min(10, "Write what the contestants must build").max(20000),
  imageDataUrl: z.string(),
  // Example code (paste allowed) and images; re-validated in the action.
  sampleFiles: z.array(z.object({ name: z.string(), content: z.string() })),
  assetFiles: z.array(z.object({ name: z.string(), content: z.string() })),
  startsLocal: z.string().regex(/^\d{4}-\d{2}-\d{2}T\d{2}:\d{2}$/, "Pick the start time"),
  durationMinutes: z.coerce
    .number()
    .int("Whole minutes")
    .min(5, "At least 5 minutes")
    .max(MAX_DURATION_MINUTES, `At most ${MAX_DURATION_MINUTES} minutes`),
  maxScore: z.coerce.number().int().min(1).max(1000),
});
export type ChallengeInput = z.input<typeof challengeSchema>;

export const teamSchema = z.object({
  challengeId: z.string().min(1),
  classId: z.string().min(1),
  maxContestants: z.coerce.number().int().min(1).max(MAX_CONTESTANTS_PER_CLASS),
});

export const scoreSchema = z.object({
  contestantId: z.string().min(1),
  score: z.coerce.number().min(0).nullable(),
  note: z.string().trim().max(2000),
});
