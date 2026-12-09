// Pure helpers for Finance (group contributions). A member's standing in a
// collection is DERIVED from their payments — never stored — so deleting or
// adding a payment can never leave a stale "paid" flag behind.

export type FinanceStanding = "PAID" | "PARTIAL" | "UNPAID" | "OVERDUE";

export interface StandingInput {
  due: number; // what each member owes for the collection
  paid: number; // sum of that member's payments
  dueDate: Date | null;
  now?: Date;
}

// Money is Decimal(10,2) in the DB; do the arithmetic in whole cents so
// 0.1 + 0.2 style float drift can never turn a fully paid member into
// "partial".
export function toCents(amount: number): number {
  return Math.round(amount * 100);
}

export function remainingAmount(due: number, paid: number): number {
  return Math.max(0, (toCents(due) - toCents(paid)) / 100);
}

export function memberStanding({
  due,
  paid,
  dueDate,
  now = new Date(),
}: StandingInput): FinanceStanding {
  const dueC = toCents(due);
  const paidC = toCents(paid);
  if (paidC >= dueC) return "PAID";
  // Overdue = not fully paid and the due day has fully passed (end of day).
  if (dueDate) {
    const endOfDue = new Date(dueDate);
    endOfDue.setHours(23, 59, 59, 999);
    if (now.getTime() > endOfDue.getTime()) return "OVERDUE";
  }
  return paidC > 0 ? "PARTIAL" : "UNPAID";
}

export function formatMoney(amount: number): string {
  return `$${amount.toFixed(2)}`;
}

export const PAYMENT_METHOD_LABELS = {
  CASH: "Cash",
  EVC_PLUS: "EVC Plus",
  ZAAD: "Zaad",
  EDAHAB: "eDahab",
  BANK: "Bank",
  OTHER: "Other",
} as const;
