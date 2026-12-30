import { ROOM_CONFLICT_PREFIX } from "@/lib/timetable-conflicts";

export const REOPEN_DEADLINE_MESSAGE =
  "The deadline has passed. Edit the assignment and set a later deadline first, then open this work again.";

export function getActionErrorMessage(
  error: unknown,
  fallback: string
): string {
  if (error instanceof Error) {
    if (error.message === "UNAUTHENTICATED") {
      return "Your session has expired. Please log in again.";
    }
    if (error.message === "FORBIDDEN") {
      return "You don't have permission to do this.";
    }
    if (error.message === "FILE_TOO_LARGE") {
      return "That file is too large (max 5MB).";
    }
    if (error.message === "TOO_MANY_ROWS") {
      return "That file has too many rows (max 2000).";
    }
    if (error.message === "UNREADABLE_FILE") {
      return "Could not read that file. Please upload a valid .xlsx or .csv file.";
    }
    if (error.message === "NO_FILE") {
      return "Please choose a file to upload.";
    }
    if (error.message === "QUIZ_RUNNING") {
      return "This quiz is being played right now. End the game first, then edit it.";
    }
    if (error.message === "QUIZ_NOT_FINISHED") {
      return "End the game first, then add its marks to students' results.";
    }
    if (error.message === "NO_ASSESSMENT_TYPE") {
      return "No assessment type exists yet. Ask an admin to add one (for example \"Quiz\").";
    }
    if (error.message === "NO_QUESTIONS") {
      return "Add at least one question before you start the quiz.";
    }
    if (error.message === "TOO_MANY_QUESTIONS") {
      return "A quiz can have at most 100 questions.";
    }
    if (error.message === "NO_PIN_AVAILABLE") {
      return "Could not make a game PIN. Please try again.";
    }
    if (error.message === "MAX_BELOW_EXISTING_MARK") {
      return "Max marks can't be lower than a mark a student already has.";
    }
    if (error.message === "INVALID_IMAGE") {
      return "The picture must be a PNG, JPG, WEBP, GIF or SVG under 600KB.";
    }
    if (error.message === "INVALID_ASSETS") {
      return "Images must be PNG, JPG, WEBP, GIF or SVG, under 500KB each (at most 15, 2.5MB in total), for HTML languages only.";
    }
    if (error.message === "INVALID_SAMPLE") {
      return "The example code isn't valid for this language (file names, types or size).";
    }
    if (error.message === "INVALID_DEADLINE") {
      return "Pick a valid deadline.";
    }
    if (error.message === "DEADLINE_IN_PAST") {
      return "The deadline must be in the future.";
    }
    if (error.message === "NOT_LOCKED") {
      return "This student's work isn't locked.";
    }
    if (error.message === "NOT_SUBMITTED") {
      return "This student hasn't submitted — their work is already open.";
    }
    if (error.message === "REOPEN_DEADLINE_PASSED") {
      return REOPEN_DEADLINE_MESSAGE;
    }
    if (error.message === "NOT_STARTED") {
      return "This student hasn't opened the assignment yet.";
    }
    if (error.message === "INVALID_MAX_DEVICES") {
      return "Choose between 1 and 5 computers.";
    }
    if (error.message === "KIND_LOCKED") {
      return "A Normal assessment can't be turned into a Coding one (or back) after it's created.";
    }
    if (error.message === "LANGUAGE_LOCKED") {
      return "Students have already started — the language can't be changed now.";
    }
    if (error.message === "MODE_LOCKED") {
      return "Individual/Group can't be changed after results are published.";
    }
    if (error.message === "NOT_EDITABLE") {
      return "This assessment is closed and can no longer be changed.";
    }
    if (error.message === "CLOSED_SEMESTER") {
      return "This semester is closed. No further changes are allowed.";
    }
    if (error.message === "SAME_LECTURER") {
      return "That lecturer already teaches this assignment.";
    }
    if (error.message.startsWith("ROOM_CONFLICT::")) {
      // The manual timetable clients strip this prefix themselves to open
      // the open-rooms picker; this is the plain-text fallback for anyone
      // who just surfaces the message.
      return error.message.slice("ROOM_CONFLICT::".length);
    }
    if (error.message === "PERIOD_CLOSED") {
      return "This special exam period is closed — no new registrations can be made.";
    }
    if (error.message === "RECENTLY_SENT") {
      return "Timetable notifications for this were already queued moments ago. Review the warning and click “Resend anyway” if you really want to send again.";
    }
    if (error.message === "NOT_PUBLISHED") {
      return "This assessment must be published first.";
    }
    if (error.message === "ALREADY_HAS_RESULT") {
      return "This student already has a result for this assessment — use Correct instead.";
    }
    if (error.message === "ENROLLMENT_NOT_FOUND") {
      return "This student isn't actively enrolled in this course anymore.";
    }
    if (error.message === "ALREADY_PUBLISHED") {
      return "This result has already been published.";
    }
    // Events module
    const eventMessages: Record<string, string> = {
      ALREADY_MEMBER: "This person is already on this event's team.",
      NO_TEAM: "Add team members first — there is nobody to assign work to.",
      ACCOUNT_DELETED: "An account with this phone number was deleted — use a different number.",
      NOT_EVENT_ONLY_ACCOUNT:
        "This account is also used for other parts of SAMS — reset its password from Users instead.",
      ASSIGNEE_NOT_IN_EVENT: "The assigned person isn't on this event's team.",
      NOT_EVENT_MEMBER: "You're not on this event's team.",
    };
    if (eventMessages[error.message]) return eventMessages[error.message];
    // Coding challenges
    const challengeMessages: Record<string, string> = {
      CLASS_ALREADY_IN: "This class is already in the challenge.",
      TEAM_FULL: "This class already has all its contestants. Raise its number first.",
      STUDENT_NOT_IN_CLASS: "This student isn't an active student of this class.",
      ALREADY_CONTESTANT: "This student is already a contestant in this challenge.",
      CONTESTANT_STARTED: "They have already started coding, so they can't be removed.",
      BELOW_CONTESTANTS: "This class already has more contestants than that. Remove some first.",
      SCORE_ABOVE_MAX: "That score is higher than the challenge's highest score.",
      START_LOCKED: "Contestants have already started — the start time can't change now.",
      ENDS_IN_PAST: "The end time has already passed. Pick a later start or a longer time.",
      COURSE_NOT_FOUND: "That subject (course) no longer exists.",
      ALREADY_SUBMITTED: "They have already submitted their work.",
      LEADER_STARTED: "The current leader has already started — the leader can't change now.",
      NO_SAMPLE: "Add the example code (expected design) to the challenge first, then score automatically.",
    };
    if (challengeMessages[error.message]) return challengeMessages[error.message];
  }
  return fallback;
}

// Like getActionErrorMessage, but for the drag-and-drop Timetable Builder's
// schedule/move/update failures: the timetable actions throw genuine,
// user-facing SENTENCES for a room/lecturer/class conflict
// (findTimetableConflicts) or an invalid teaching day (assertValidDay).
// The plain fallback ("Could not schedule this session.") hides those, so
// a real conflict — very common when placing a session cross-period, since
// a class's default room is usually already booked by another class at
// that time — looks like a mysterious rejection of the cross-period
// override itself. Show the actual sentence; keep the generic fallback
// only for opaque internal CODES (e.g. ASSIGNMENT_NOT_FOUND).
export function getSchedulingErrorMessage(error: unknown, fallback: string): string {
  if (!(error instanceof Error)) return fallback;
  const SENTINEL = "__UNRECOGNIZED_e7c1__";
  const known = getActionErrorMessage(error, SENTINEL);
  if (known !== SENTINEL) return known; // a recognized code -> its friendly text
  const message = error.message.startsWith(ROOM_CONFLICT_PREFIX)
    ? error.message.slice(ROOM_CONFLICT_PREFIX.length)
    : error.message;
  // Prose (has whitespace, isn't a bare SCREAMING_SNAKE_CASE token) is
  // safe and useful to show verbatim; anything else stays generic.
  const looksLikeCode = /^[A-Z0-9_]+$/.test(message.trim());
  return message.trim().length > 0 && /\s/.test(message) && !looksLikeCode ? message : fallback;
}
