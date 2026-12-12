import { z } from "zod";
import { CODING_LANGUAGES } from "@/lib/coding";

// Every field is always present (react-hook-form + zodResolver need one
// stable shape); the coding ones are only required when kind = CODING.
// `deadline` is a datetime-local string read as campus wall-clock time.
export const assessmentSchema = z
  .object({
    title: z.string().trim().min(1, "Title is required"),
    assessmentTypeId: z.string().min(1, "Type is required"),
    maximumMarks: z
      .number()
      .positive("Must be greater than 0")
      .max(999.99, "Must be 999.99 or less"),
    mode: z.enum(["INDIVIDUAL", "GROUP"]),
    examPhase: z.enum(["MIDTERM", "FINAL"]),
    kind: z.enum(["NORMAL", "CODING"]),
    instructionTitle: z.string().trim().max(200),
    instructions: z.string().trim().max(20000),
    imageDataUrl: z.string(),
    // Optional example code whose output students see; [] = none.
    sampleFiles: z.array(z.object({ name: z.string(), content: z.string() })),
    // Images students get in a read-only "assets" folder; [] = none.
    assetFiles: z.array(z.object({ name: z.string(), content: z.string() })),
    language: z.enum(CODING_LANGUAGES),
    deadline: z.string(),
    requirePhone: z.boolean(),
  })
  .superRefine((v, ctx) => {
    if (v.kind !== "CODING") return;
    if (!v.instructionTitle) ctx.addIssue({ code: "custom", path: ["instructionTitle"], message: "Instruction title is required" });
    if (!v.instructions) ctx.addIssue({ code: "custom", path: ["instructions"], message: "Describe what students must build" });
    if (!/^\d{4}-\d{2}-\d{2}T\d{2}:\d{2}$/.test(v.deadline))
      ctx.addIssue({ code: "custom", path: ["deadline"], message: "Pick a deadline" });
    if (v.mode !== "INDIVIDUAL") ctx.addIssue({ code: "custom", path: ["mode"], message: "Coding assignments are individual" });
  });

export type AssessmentInput = z.infer<typeof assessmentSchema>;
