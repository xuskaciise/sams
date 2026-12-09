import { getActionErrorMessage } from "@/lib/action-error";

const ERROR_MESSAGES: Record<string, string> = {
  CLASS_NOT_TAUGHT: "You can only create groups in classes you teach.",
  LEADER_NOT_IN_CLASS: "The group leader must be an active student of that class.",
  GROUP_NAME_TAKEN: "A group with that name already exists in this class.",
  GROUP_NOT_FOUND: "That group doesn't exist or isn't yours.",
  GROUP_HAS_PAYMENTS: "This group has recorded payments, so it can't be deleted.",
  CANNOT_REMOVE_LEADER: "The group leader can't be removed. Change the leader first.",
  MEMBER_HAS_PAYMENTS: "This student has payments recorded, so they can't be removed.",
  COLLECTION_NOT_FOUND: "That collection no longer exists.",
  COLLECTION_CLOSED: "This collection is closed. Reopen it to change payments.",
  NOT_A_MEMBER: "That student isn't a member of this group.",
  OVERPAYMENT: "That amount is more than the student still owes.",
  PAYMENT_NOT_FOUND: "That payment no longer exists.",
};

export function financeErrorMessage(error: unknown): string {
  const code = error instanceof Error ? error.message : "";
  return (
    ERROR_MESSAGES[code] ??
    getActionErrorMessage(error, "Something went wrong. Please try again.")
  );
}
