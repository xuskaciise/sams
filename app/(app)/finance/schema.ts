import { z } from "zod";

const money = z
  .number({ error: "Enter an amount" })
  .positive("Amount must be greater than 0")
  .max(100000, "Amount is too large");

export const financeGroupCreateSchema = z.object({
  name: z.string().trim().min(1, "Group name is required").max(80),
  classId: z.string().min(1, "Class is required"),
  leaderStudentId: z.string().min(1, "Group leader is required"),
});
export type FinanceGroupCreateInput = z.infer<typeof financeGroupCreateSchema>;

export const financeGroupUpdateSchema = z.object({
  id: z.string().min(1),
  name: z.string().trim().min(1, "Group name is required").max(80),
  leaderStudentId: z.string().min(1, "Group leader is required"),
});
export type FinanceGroupUpdateInput = z.infer<typeof financeGroupUpdateSchema>;

export const financeCollectionSchema = z.object({
  groupId: z.string().min(1),
  title: z.string().trim().min(1, "Title is required").max(120),
  purpose: z.string().trim().max(500).optional(),
  amount: money,
  // yyyy-mm-dd, optional
  dueDate: z.string().optional(),
});
export type FinanceCollectionInput = z.infer<typeof financeCollectionSchema>;

export const financePaymentSchema = z.object({
  collectionId: z.string().min(1),
  studentId: z.string().min(1),
  amount: money,
  method: z.enum(["CASH", "EVC_PLUS", "ZAAD", "EDAHAB", "BANK", "OTHER"]),
  reference: z.string().trim().max(80).optional(),
  note: z.string().trim().max(300).optional(),
  // yyyy-mm-dd; defaults to today server-side
  paidAt: z.string().optional(),
});
export type FinancePaymentInput = z.infer<typeof financePaymentSchema>;
