// Pure, DB-free helpers for the Events module — safe to import from both
// Server Actions and client components.

export const EVENT_CONTENT_STATUSES = [
  "PLANNED",
  "AWAITING_ASSETS",
  "AWAITING_CONFIRMATION",
  "DONE",
] as const;
export type EventContentStatusValue = (typeof EVENT_CONTENT_STATUSES)[number];

// Somali labels first (the team works in Somali), English in brackets.
export const EVENT_STATUS_LABEL: Record<EventContentStatusValue, string> = {
  PLANNED: "Qorshe",
  AWAITING_ASSETS: "Sugaya agab",
  AWAITING_CONFIRMATION: "Sugaya xaqiijin",
  DONE: "La dhammeeyay",
};

export const EVENT_WORK_TYPES = [
  "VIDEO",
  "POSTER",
  "REEL",
  "CAROUSEL",
  "PHOTO",
  "POST",
  "STORY",
  "LIVE",
  "OTHER",
] as const;
export type EventWorkTypeValue = (typeof EVENT_WORK_TYPES)[number];

export const EVENT_WORK_TYPE_LABEL: Record<EventWorkTypeValue, string> = {
  VIDEO: "Video",
  POSTER: "Poster",
  REEL: "Reel",
  CAROUSEL: "Carousel",
  PHOTO: "Sawir (Photo)",
  POST: "Post",
  STORY: "Story",
  LIVE: "Live",
  OTHER: "Kale (Other)",
};

// Every new team member's first-login password. Deliberately trivial — it
// only ever works once: mustChangePw forces a real password on first
// sign-in (see app/change-password).
export const EVENT_MEMBER_TEMP_PASSWORD = "123";

export const HEX_COLOR_PATTERN = /^#[0-9a-fA-F]{6}$/;

// Logos are stored inline as a data: URL. ~600KB of image keeps the
// base64 payload comfortably under the Server Action body limit.
export const MAX_LOGO_BYTES = 600 * 1024;
const LOGO_DATA_URL_PATTERN =
  /^data:image\/(png|jpeg|jpg|webp|svg\+xml|gif);base64,[A-Za-z0-9+/=]+$/;

export function isValidLogoDataUrl(value: string): boolean {
  if (!LOGO_DATA_URL_PATTERN.test(value)) return false;
  const base64 = value.slice(value.indexOf(",") + 1);
  const bytes = Math.floor((base64.length * 3) / 4);
  return bytes <= MAX_LOGO_BYTES;
}

// "SIU Tech Week 2026!" -> "siu-tech-week-2026"
export function slugifyEventName(name: string): string {
  return name
    .normalize("NFKD")
    .replace(/[̀-ͯ]/g, "")
    .toLowerCase()
    .replace(/[^a-z0-9]+/g, "-")
    .replace(/^-+|-+$/g, "")
    .slice(0, 60)
    .replace(/-+$/g, "");
}

// Picks `base`, or `base-2`, `base-3`, … — whichever isn't taken.
export function uniqueSlug(base: string, taken: Set<string>): string {
  const root = base || "event";
  if (!taken.has(root)) return root;
  for (let i = 2; ; i++) {
    const candidate = `${root}-${i}`;
    if (!taken.has(candidate)) return candidate;
  }
}

const MONTHS: Record<string, number> = {
  jan: 1, feb: 2, mar: 3, apr: 4, may: 5, jun: 6,
  jul: 7, aug: 8, sep: 9, oct: 10, nov: 11, dec: 12,
  // Somali month abbreviations as typed in content calendars ("7 Dis").
  janaayo: 1, febraayo: 2, maarso: 3, abriil: 4, maajo: 5, juun: 6,
  luulyo: 7, agoosto: 8, sebtembar: 9, oktoobar: 10, nofembar: 11, disembar: 12,
  okt: 10, nof: 11, dis: 12,
};

function isoDate(y: number, m: number, d: number): string | null {
  if (m < 1 || m > 12 || d < 1 || d > 31) return null;
  const date = new Date(Date.UTC(y, m - 1, d));
  if (date.getUTCMonth() !== m - 1 || date.getUTCDate() !== d) return null;
  return `${y}-${String(m).padStart(2, "0")}-${String(d).padStart(2, "0")}`;
}

// Turns a spreadsheet date cell into "YYYY-MM-DD", or null if unreadable.
// Accepts: 2026-12-07 · 12/7/26 or 12/7/2026 (Excel's US display format) ·
// "7 Dis" / "7 Dec 2026" / "Dec 7" (year defaults to `defaultYear`).
export function parseCalendarDate(raw: string, defaultYear: number): string | null {
  // "7 Dis 2026 · Isniin" — drop the weekday after the separator.
  const value = raw.split(/[·|]/)[0].trim().replace(/,$/, "");
  if (!value) return null;

  let m = value.match(/^(\d{4})-(\d{1,2})-(\d{1,2})$/);
  if (m) return isoDate(+m[1], +m[2], +m[3]);

  m = value.match(/^(\d{1,2})\/(\d{1,2})\/(\d{2}|\d{4})$/);
  if (m) {
    const year = m[3].length === 2 ? 2000 + +m[3] : +m[3];
    return isoDate(year, +m[1], +m[2]);
  }

  const words = value.toLowerCase().replace(/[.,]/g, " ").split(/\s+/).filter(Boolean);
  let day: number | null = null;
  let month: number | null = null;
  let year: number | null = null;
  for (const w of words) {
    if (/^\d{4}$/.test(w)) year = +w;
    else if (/^\d{1,2}$/.test(w)) day = +w;
    else {
      const keys = Object.keys(MONTHS);
      const key =
        keys.find((k) => k === w) ??
        keys.find((k) => w.length >= 3 && k.startsWith(w));
      if (key) month = MONTHS[key];
      else return null;
    }
  }
  if (day === null || month === null) return null;
  return isoDate(year ?? defaultYear, month, day);
}

// Percent of calendar items DONE (0 when there are none).
export function contentProgress(items: { status: string }[]): number {
  if (items.length === 0) return 0;
  const done = items.filter((i) => i.status === "DONE").length;
  return Math.round((done / items.length) * 100);
}

// Black or white text for a given background hex (WCAG relative luminance).
export function readableTextOn(hex: string): "#000000" | "#ffffff" {
  if (!HEX_COLOR_PATTERN.test(hex)) return "#ffffff";
  const channel = (i: number) => {
    const c = parseInt(hex.slice(i, i + 2), 16) / 255;
    return c <= 0.03928 ? c / 12.92 : ((c + 0.055) / 1.055) ** 2.4;
  };
  const lum = 0.2126 * channel(1) + 0.7152 * channel(3) + 0.0722 * channel(5);
  return lum > 0.4 ? "#000000" : "#ffffff";
}

// Minutes the given IANA zone is ahead of UTC at `at`.
function zoneOffsetMinutes(timeZone: string, at: Date): number {
  const parts = new Intl.DateTimeFormat("en-US", {
    timeZone,
    hourCycle: "h23",
    year: "numeric",
    month: "2-digit",
    day: "2-digit",
    hour: "2-digit",
    minute: "2-digit",
    second: "2-digit",
  }).formatToParts(at);
  const get = (t: string) => Number(parts.find((p) => p.type === t)?.value);
  const asUtc = Date.UTC(get("year"), get("month") - 1, get("day"), get("hour"), get("minute"), get("second"));
  return Math.round((asUtc - at.getTime()) / 60000);
}

// "2026-12-07T09:30" typed in a datetime-local input, read as wall-clock
// time in `timeZone` (the campus zone) -> the real UTC instant.
export function zonedLocalToUtc(local: string, timeZone: string): Date | null {
  const m = local.match(/^(\d{4})-(\d{2})-(\d{2})T(\d{2}):(\d{2})$/);
  if (!m) return null;
  const naive = Date.UTC(+m[1], +m[2] - 1, +m[3], +m[4], +m[5]);
  const offset = zoneOffsetMinutes(timeZone, new Date(naive));
  return new Date(naive - offset * 60000);
}

// The inverse, for pre-filling a datetime-local input.
export function utcToZonedLocal(date: Date, timeZone: string): string {
  const offset = zoneOffsetMinutes(timeZone, date);
  return new Date(date.getTime() + offset * 60000).toISOString().slice(0, 16);
}

// A spreadsheet status cell -> enum. Accepts the enum value, the Somali
// label, or a few English words; blank = PLANNED; anything else = null.
export function parseStatusCell(raw: string): EventContentStatusValue | null {
  const v = raw.trim().toLowerCase();
  if (!v) return "PLANNED";
  for (const s of EVENT_CONTENT_STATUSES) {
    if (v === s.toLowerCase() || v === EVENT_STATUS_LABEL[s].toLowerCase()) return s;
  }
  if (["planned", "plan"].includes(v)) return "PLANNED";
  if (v.includes("agab") || v.includes("asset")) return "AWAITING_ASSETS";
  if (v.includes("xaqiij") || v.includes("confirm")) return "AWAITING_CONFIRMATION";
  if (["done", "complete", "completed", "dhammaaday", "la dhammeeyay"].includes(v)) return "DONE";
  return null;
}

const SO_DAYS = ["Axad", "Isniin", "Talaado", "Arbaco", "Khamiis", "Jimco", "Sabti"];
const SO_MONTHS = ["Jan", "Feb", "Mar", "Abr", "May", "Jun", "Lul", "Ago", "Seb", "Okt", "Nof", "Dis"];

// A calendar day (stored as UTC midnight) -> "Axad, 7 Dis".
export function formatSomaliDay(date: Date | string): string {
  const d = typeof date === "string" ? new Date(`${date.slice(0, 10)}T00:00:00Z`) : date;
  return `${SO_DAYS[d.getUTCDay()]}, ${d.getUTCDate()} ${SO_MONTHS[d.getUTCMonth()]}`;
}

export function isoDay(date: Date): string {
  return date.toISOString().slice(0, 10);
}


// "Instagram Reel 9:16 · 30–40 ilbiriqsi" -> "Reel". Used to fill the short
// content-type chip from the sheet's "Platform / Format" column.
export function contentTypeFromFormat(format: string): string | null {
  const v = format.toLowerCase();
  const order: [string, string][] = [
    ["carousel", "Carousel"],
    ["reel", "Reel"],
    ["poster", "Poster"],
    ["stories", "Story"],
    ["story", "Story"],
    ["live", "Live"],
    ["video", "Video"],
    ["post", "Post"],
  ];
  for (const [needle, label] of order) if (v.includes(needle)) return label;
  return null;
}

// The team's sheet columns, in order — used by the Excel template, the
// import header matching and the export, so all three always agree.
export const CALENDAR_SHEET_COLUMNS = [
  { key: "date", header: "Taariikh" },
  { key: "title", header: "Mawduuca" },
  { key: "purpose", header: "Ujeeddada post-ka" },
  { key: "platform", header: "Platform / Format" },
  { key: "script", header: "Fikradda muuqaalka / Storyboard" },
  { key: "posterText", header: "Qoraalka shaashadda / Codka" },
  { key: "caption", header: "Caption" },
  { key: "cta", header: "CTA" },
  { key: "hashtags", header: "Hashtags" },
  { key: "assetsNeeded", header: "Agabka / Xogta loo baahan yahay" },
  { key: "status", header: "Xaalad" },
  { key: "assignee", header: "Mas'uul (phone / username)" },
] as const;


export const EVENT_PLATFORMS = [
  "Instagram",
  "Facebook",
  "TikTok",
  "YouTube",
  "X",
  "LinkedIn",
  "WhatsApp",
  "Telegram",
  "Website",
] as const;

// Platforms mentioned in free text ("Instagram Reel 9:16 + Facebook").
export function platformsFromText(text: string): string[] {
  const v = text.toLowerCase();
  return EVENT_PLATFORMS.filter((p) =>
    p === "X" ? /(^|[^a-z])(x|twitter)([^a-z]|$)/.test(v) : v.includes(p.toLowerCase())
  );
}

// "Reel" (from contentTypeFromFormat) -> the deliverable enum value.
export function workTypeFromLabel(label: string | null): EventWorkTypeValue | null {
  if (!label) return null;
  const v = label.toUpperCase();
  return (EVENT_WORK_TYPES as readonly string[]).includes(v) ? (v as EventWorkTypeValue) : null;
}

// "2× Video · 1× Poster" for a day's deliverables.
export function deliverablesSummary(list: { type: EventWorkTypeValue; quantity: number }[]): string {
  return list.map((d) => `${d.quantity}× ${EVENT_WORK_TYPE_LABEL[d.type].split(" (")[0]}`).join(" · ");
}

const NAME_TITLES = new Set(["eng", "dr", "prof", "mr", "mrs", "ms", "sh", "sheikh", "ust", "ustaad"]);

// "Eng. Casanyo" -> "casanyo", "Axsan Boy" -> "axsan". Used as the login of
// a team member added without a phone number; `taken` makes it unique
// ("amir" -> "amir2").
export function usernameFromName(fullName: string, taken: Set<string>): string {
  const words = fullName
    .normalize("NFKD")
    .replace(/[̀-ͯ]/g, "")
    .toLowerCase()
    .split(/[^a-z0-9]+/)
    .filter(Boolean);
  const base = words.find((w) => !NAME_TITLES.has(w)) ?? words[0] ?? "member";
  if (!taken.has(base)) return base;
  for (let i = 2; ; i++) if (!taken.has(`${base}${i}`)) return `${base}${i}`;
}

// ---------------------------------------------------------------------------
// Auto-assign by title
// ---------------------------------------------------------------------------

export type MemberSkill = "VIDEO" | "DESIGN" | "TIKTOK" | "COORDINATOR";

// What a team member can make, read from their free-text title
// ("Video Editor & Graphic Designer" -> VIDEO + DESIGN).
export function skillsFromTitle(title: string): Set<MemberSkill> {
  const t = title.toLowerCase();
  const skills = new Set<MemberSkill>();
  if (/video|edit|muuqaal|videograph|camera|film/.test(t)) skills.add("VIDEO");
  if (/graphic|design|poster|naqshad/.test(t)) skills.add("DESIGN");
  if (/tiktok|reel|social|creative|content creator/.test(t)) skills.add("TIKTOK");
  if (isCoordinatorTitle(t)) skills.add("COORDINATOR");
  return skills;
}

// "Media Coordinator", "Program Cordinator" (common spelling), "Co-ordinator".
export function isCoordinatorTitle(title: string): boolean {
  return /co-?o?rdinat/i.test(title);
}

// Every calendar day is expected to produce at least these.
export const REQUIRED_DAILY_WORK: EventWorkTypeValue[] = ["VIDEO", "POSTER"];

export interface AutoAssignMember {
  id: string;
  title: string;
  isCoordinator: boolean;
}

export interface AutoAssignItem {
  id: string;
  date: string; // YYYY-MM-DD, for ordering
  status: EventContentStatusValue;
  assigneeId: string | null;
  platform: string | null;
  deliverables: {
    id: string;
    type: EventWorkTypeValue;
    quantity: number;
    platforms: string[];
    assigneeId: string | null;
    done: boolean;
    sortOrder: number;
  }[];
}

export interface AutoAssignPlan {
  newDeliverables: {
    itemId: string;
    type: EventWorkTypeValue;
    quantity: number;
    platforms: string[];
    assigneeId: string | null;
    sortOrder: number;
  }[];
  deliverableAssignments: { id: string; assigneeId: string }[];
  leadAssignments: { itemId: string; assigneeId: string }[];
  // memberId -> open pieces (by quantity) after the plan, for the preview.
  load: Record<string, number>;
  unassignable: number;
}

function candidatesFor(
  type: EventWorkTypeValue,
  platforms: string[],
  members: (AutoAssignMember & { skills: Set<MemberSkill> })[]
) {
  const has = (s: MemberSkill) => members.filter((m) => m.skills.has(s));
  const makers = members.filter((m) => !m.isCoordinator);
  let pool: typeof members;
  switch (type) {
    case "VIDEO":
      pool = [...has("VIDEO"), ...(platforms.includes("TikTok") ? has("TIKTOK") : [])];
      break;
    case "POSTER":
    case "CAROUSEL":
    case "PHOTO":
    case "POST":
      pool = has("DESIGN");
      break;
    case "REEL":
    case "STORY":
    case "LIVE":
      pool = [...has("TIKTOK"), ...has("VIDEO")];
      break;
    default:
      pool = makers;
  }
  pool = [...new Map(pool.map((m) => [m.id, m])).values()];
  if (pool.length === 0) pool = makers.length ? makers : members;
  return pool;
}

// Fills gaps on every not-yet-DONE day: adds a missing Video / Poster
// piece, gives every unowned piece to the least-busy member whose title
// fits the work, and gives an unled day to the least-busy coordinator.
// `overwrite` re-plans every open (not ticked) piece and day lead too;
// finished work is never touched.
export function planAutoAssign(
  items: AutoAssignItem[],
  members: AutoAssignMember[],
  { overwrite = false }: { overwrite?: boolean } = {}
): AutoAssignPlan {
  const team = members.map((m) => ({ ...m, skills: skillsFromTitle(m.title) }));
  const memberIds = new Set(members.map((m) => m.id));
  const load: Record<string, number> = Object.fromEntries(members.map((m) => [m.id, 0]));
  const leadLoad: Record<string, number> = Object.fromEntries(members.map((m) => [m.id, 0]));
  const plan: AutoAssignPlan = {
    newDeliverables: [],
    deliverableAssignments: [],
    leadAssignments: [],
    load,
    unassignable: 0,
  };
  const open = items
    .filter((i) => i.status !== "DONE")
    .sort((a, b) => a.date.localeCompare(b.date));

  // Existing work that stays counts toward each person's load first.
  for (const item of open) {
    if (!overwrite && item.assigneeId && memberIds.has(item.assigneeId)) leadLoad[item.assigneeId]++;
    for (const d of item.deliverables) {
      if (d.done || !d.assigneeId || !memberIds.has(d.assigneeId)) continue;
      if (!overwrite) load[d.assigneeId] += d.quantity;
    }
  }

  const pick = (pool: typeof team, counts: Record<string, number>) =>
    pool.reduce<(typeof team)[number] | null>(
      (best, m) => (!best || counts[m.id] < counts[best.id] ? m : best),
      null
    );

  const coordinators = team.filter((m) => m.isCoordinator);
  for (const item of open) {
    if (coordinators.length && (overwrite || !item.assigneeId || !memberIds.has(item.assigneeId))) {
      const lead = pick(coordinators, leadLoad)!;
      leadLoad[lead.id]++;
      if (lead.id !== item.assigneeId) plan.leadAssignments.push({ itemId: item.id, assigneeId: lead.id });
    }

    const basePlatforms = [...new Set(item.deliverables.flatMap((d) => d.platforms))];
    const platforms = basePlatforms.length ? basePlatforms : platformsFromText(item.platform ?? "");
    let sortOrder = Math.max(-1, ...item.deliverables.map((d) => d.sortOrder)) + 1;

    // Pieces needing an owner today: open unowned ones, plus a Video /
    // Poster if the day has none. The scarcest skill picks first, so the
    // only designer gets the poster before a video lands on them too.
    const tasks: {
      existing?: AutoAssignItem["deliverables"][number];
      type: EventWorkTypeValue;
      quantity: number;
      platforms: string[];
      sortOrder: number;
      pool: typeof team;
    }[] = [];
    for (const d of item.deliverables) {
      if (d.done) continue;
      if (!overwrite && d.assigneeId && memberIds.has(d.assigneeId)) continue;
      tasks.push({ existing: d, type: d.type, quantity: d.quantity, platforms: d.platforms, sortOrder: d.sortOrder, pool: candidatesFor(d.type, d.platforms, team) });
    }
    for (const type of REQUIRED_DAILY_WORK) {
      if (item.deliverables.some((d) => d.type === type)) continue;
      tasks.push({ type, quantity: 1, platforms, sortOrder: sortOrder++, pool: candidatesFor(type, platforms, team) });
    }
    const added: AutoAssignPlan["newDeliverables"] = [];
    for (const task of [...tasks].sort((a, b) => a.pool.length - b.pool.length)) {
      const who = pick(task.pool, load);
      if (who) load[who.id] += task.quantity;
      else plan.unassignable++;
      if (task.existing) {
        if (who && who.id !== task.existing.assigneeId)
          plan.deliverableAssignments.push({ id: task.existing.id, assigneeId: who.id });
      } else {
        added.push({
          itemId: item.id,
          type: task.type,
          quantity: task.quantity,
          platforms: task.platforms,
          assigneeId: who?.id ?? null,
          sortOrder: task.sortOrder,
        });
      }
    }
    plan.newDeliverables.push(...added.sort((a, b) => a.sortOrder - b.sortOrder));
  }
  return plan;
}

// ---------------------------------------------------------------------------
// Team report (coordinators + admin)
// ---------------------------------------------------------------------------

export interface ReportItem {
  id: string;
  date: string; // YYYY-MM-DD
  title: string;
  status: EventContentStatusValue;
  assigneeId: string | null;
  deliverables: { type: EventWorkTypeValue; quantity: number; assigneeId: string | null; done: boolean }[];
}

export interface ReportMemberRow {
  memberId: string;
  name: string;
  title: string;
  isCoordinator: boolean;
  pieces: number;
  piecesDone: number;
  overdue: number;
  dueToday: number;
  leadDays: number;
  leadDaysDone: number;
}

export function buildEventReport(
  items: ReportItem[],
  members: { id: string; name: string; title: string; isCoordinator: boolean }[],
  today: string
) {
  const rows: ReportMemberRow[] = members.map((m) => ({
    memberId: m.id,
    name: m.name,
    title: m.title,
    isCoordinator: m.isCoordinator,
    pieces: 0,
    piecesDone: 0,
    overdue: 0,
    dueToday: 0,
    leadDays: 0,
    leadDaysDone: 0,
  }));
  const byId = new Map(rows.map((r) => [r.memberId, r]));
  let pieces = 0;
  let piecesDone = 0;
  let unassignedPieces = 0;
  const overdueDays: ReportItem[] = [];
  const todayItems: ReportItem[] = [];

  for (const item of items) {
    const lead = item.assigneeId ? byId.get(item.assigneeId) : undefined;
    if (lead) {
      lead.leadDays++;
      if (item.status === "DONE") lead.leadDaysDone++;
    }
    if (item.status !== "DONE" && item.date < today) overdueDays.push(item);
    if (item.date === today) todayItems.push(item);
    for (const d of item.deliverables) {
      pieces += d.quantity;
      if (d.done) piecesDone += d.quantity;
      const row = d.assigneeId ? byId.get(d.assigneeId) : undefined;
      if (!row) {
        if (!d.done) unassignedPieces += d.quantity;
        continue;
      }
      row.pieces += d.quantity;
      if (d.done) row.piecesDone += d.quantity;
      else if (item.date < today) row.overdue += d.quantity;
      else if (item.date === today) row.dueToday += d.quantity;
    }
  }

  return {
    days: items.length,
    daysDone: items.filter((i) => i.status === "DONE").length,
    pieces,
    piecesDone,
    unassignedPieces,
    overdueDays,
    todayItems,
    members: rows,
  };
}
export type EventReport = ReturnType<typeof buildEventReport>;
