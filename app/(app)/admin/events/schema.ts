import { z } from "zod";
import { PHONE_NUMBER_PATTERN } from "@/lib/whatsapp-notify";
import {
  EVENT_CONTENT_STATUSES,
  EVENT_PLATFORMS,
  EVENT_WORK_TYPES,
  HEX_COLOR_PATTERN,
  isValidLogoDataUrl,
} from "@/lib/events";

const optionalText = (max: number) =>
  z.string().trim().max(max).optional().or(z.literal(""));

const localDateTime = z
  .string()
  .regex(/^\d{4}-\d{2}-\d{2}T\d{2}:\d{2}$/, "Pick a date and time");

export const eventSchema = z
  .object({
    name: z.string().trim().min(2, "Event name is required").max(120),
    tagline: optionalText(160),
    description: optionalText(4000),
    venue: optionalText(160),
    startsAt: localDateTime,
    endsAt: localDateTime.optional().or(z.literal("")),
    primaryColor: z.string().regex(HEX_COLOR_PATTERN, "Use a hex color like #204788"),
    accentColor: z.string().regex(HEX_COLOR_PATTERN, "Use a hex color like #73E89C"),
    logo: z
      .string()
      .refine((v) => v === "" || isValidLogoDataUrl(v), "Logo must be a PNG/JPG/WEBP/SVG image under 600KB")
      .optional(),
    isPublished: z.boolean(),
  })
  .refine((d) => !d.endsAt || d.endsAt >= d.startsAt, {
    message: "The end must be after the start",
    path: ["endsAt"],
  });
export type EventInput = z.infer<typeof eventSchema>;

export const memberSchema = z.object({
  fullName: z.string().trim().min(2, "Name is required").max(120),
  // Optional — without one the person logs in with a username made from
  // their name.
  phoneNumber: z
    .string()
    .trim()
    .transform((v) => v.replace(/[\s-]/g, ""))
    .pipe(
      z
        .string()
        .regex(PHONE_NUMBER_PATTERN, "Enter a valid phone number (e.g. 2526XXXXXXXX)")
        .or(z.literal(""))
    ),
  title: z.string().trim().min(2, "Title is required").max(80),
});
export type MemberInput = z.input<typeof memberSchema>;

export const memberTitleSchema = z.object({
  title: z.string().trim().min(2, "Title is required").max(80),
});

export const deliverableSchema = z.object({
  // Present for a row that already exists (keeps its done tick).
  id: z.string().optional(),
  type: z.enum(EVENT_WORK_TYPES),
  quantity: z.number().int().min(1, "At least 1").max(50),
  platforms: z.array(z.enum(EVENT_PLATFORMS)).max(EVENT_PLATFORMS.length),
  assigneeId: z.string().optional().or(z.literal("")),
  note: optionalText(300),
});
export type DeliverableInput = z.infer<typeof deliverableSchema>;

export const contentItemSchema = z.object({
  date: z.string().regex(/^\d{4}-\d{2}-\d{2}$/, "Pick a date"),
  title: z.string().trim().min(2, "What should be made this day?").max(300),
  contentType: optionalText(80),
  platform: optionalText(300),
  assigneeId: z.string().optional().or(z.literal("")),
  status: z.enum(EVENT_CONTENT_STATUSES),
  notes: optionalText(2000),
  purpose: optionalText(1000),
  script: optionalText(20000),
  posterText: optionalText(10000),
  caption: optionalText(5000),
  cta: optionalText(500),
  hashtags: optionalText(500),
  assetsNeeded: optionalText(2000),
  deliverables: z.array(deliverableSchema).max(20),
});
export type ContentItemInput = z.infer<typeof contentItemSchema>;
