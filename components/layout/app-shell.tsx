"use client";

import { useState } from "react";
import Image from "next/image";
import Link from "next/link";
import { usePathname } from "next/navigation";
import {
  BookOpen,
  Building2,
  CalendarCheck2,
  ChevronDown,
  ChevronRight,
  GraduationCap,
  Menu,
  MessageCircle,
  PartyPopper,
  Settings2,
  ShieldCheck,
  Users,
  X,
  type LucideIcon,
} from "lucide-react";
import { cn } from "@/lib/utils";
import { NAV_ITEMS, type NavItem } from "@/components/layout/nav-items";
import { LogoutButton } from "@/components/layout/logout-button";

interface AppShellProps {
  user: {
    fullName: string;
    roleNames: string[];
    permissions: string[];
  };
  children: React.ReactNode;
}

// Faint circuit-trace tile for the sidebar's lower edge (white on navy).
const SIDEBAR_PATTERN =
  "data:image/svg+xml," +
  encodeURIComponent(
    `<svg xmlns='http://www.w3.org/2000/svg' width='120' height='120' fill='none' stroke='#fff' stroke-width='1.2'>` +
      `<path d='M0 30h30l15 15h30M75 45v30l15 15h30M30 0v15l15 15M0 90h22l15-15h15M52 120v-22l15-15'/>` +
      `<g fill='#fff' stroke='none'><circle cx='75' cy='45' r='2.6'/><circle cx='30' cy='15' r='2.2'/><circle cx='52' cy='75' r='2.6'/></g>` +
      `</svg>`,
  );

// Icon for a collapsible section header (sections with 2+ visible links).
const SECTION_ICONS: Record<string, LucideIcon> = {
  Teaching: BookOpen,
  "My studies": GraduationCap,
  Academics: Building2,
  Students: Users,
  "People & access": ShieldCheck,
  Operations: Settings2,
  Communication: MessageCircle,
  Exams: CalendarCheck2,
  Events: PartyPopper,
};

function initials(name: string) {
  const parts = name.trim().split(/\s+/).filter(Boolean);
  const first = parts[0]?.[0] ?? "";
  const last = parts.length > 1 ? parts[parts.length - 1][0] : "";
  return (first + last).toUpperCase() || "?";
}

function formatRole(name: string) {
  return name
    .toLowerCase()
    .split("_")
    .map((w) => w.charAt(0).toUpperCase() + w.slice(1))
    .join(" ");
}

// The nav item owning the current path: exact match, else the longest href
// that is a path prefix (so /admin/missed-exams/records highlights its own
// entry, and a detail page like /lecturer/assessments/x highlights nothing
// wrong). "/" only ever matches exactly.
function findActiveHref(pathname: string, items: { href: string }[]) {
  let best: string | null = null;
  for (const { href } of items) {
    const hit =
      pathname === href ||
      (href !== "/" && pathname.startsWith(href.endsWith("/") ? href : href + "/"));
    if (hit && (!best || href.length > best.length)) best = href;
  }
  return best;
}

export function AppShell({ user, children }: AppShellProps) {
  const [sidebarOpen, setSidebarOpen] = useState(false);
  // Sections the user explicitly opened/closed; otherwise a section is open
  // exactly when it contains the current page.
  const [sectionOverride, setSectionOverride] = useState<Record<string, boolean>>({});
  const pathname = usePathname();
  const permissionSet = new Set(user.permissions);
  const isDean = user.roleNames.includes("DEAN");
  const isLecturer = user.roleNames.includes("LECTURER");
  // Event-team-only accounts see just their events — the generic Dashboard
  // link would only redirect them to /my-events anyway. (Cosmetic: every
  // other page is still refused server-side by its own permission check.)
  const eventOnly =
    user.roleNames.length > 0 && user.roleNames.every((r) => r === "EVENT_MEMBER");
  const visibleNavItems: NavItem[] = NAV_ITEMS.filter(
    (item) =>
      !(eventOnly && item.href === "/") &&
      (!item.permissions || item.permissions.some((p) => permissionSet.has(p)))
  ).map((item) => ({
    ...item,
    // DEAN > LECTURER > default — same precedence
    // admin/notifications/send/recipients.ts's resolveSenderScope uses,
    // so a DEAN+LECTURER (or DEAN+ADMIN) multi-role session always lands
    // on the route matching how it's actually scoped server-side.
    href:
      isDean && item.deanHref
        ? item.deanHref
        : isLecturer && item.lecturerHref
          ? item.lecturerHref
          : item.href,
  }));

  // Group by section, keeping each section where it first appears.
  const sections: { title: string; items: NavItem[] }[] = [];
  for (const item of visibleNavItems) {
    const group = sections.find((s) => s.title === item.section);
    if (group) group.items.push(item);
    else sections.push({ title: item.section, items: [item] });
  }

  const activeHref = findActiveHref(pathname, visibleNavItems);
  const activeItem = visibleNavItems.find((i) => i.href === activeHref);
  const primaryRole = user.roleNames[0];

  return (
    <div className="flex min-h-screen bg-background">
      {sidebarOpen && (
        <div
          className="fixed inset-0 z-40 bg-[#0b1a33]/50 backdrop-blur-[2px] md:hidden"
          onClick={() => setSidebarOpen(false)}
        />
      )}

      <aside
        data-cursor-dark
        className={cn(
          "fixed inset-y-0 left-0 z-50 flex w-[236px] flex-col overflow-hidden bg-gradient-to-b from-[#204788] via-[#1c3f7a] to-[#132e5a] text-white shadow-2xl shadow-[#163563]/30 transition-transform duration-300 ease-out md:sticky md:top-0 md:h-screen md:translate-x-0 md:shadow-none",
          sidebarOpen ? "translate-x-0" : "-translate-x-full"
        )}
      >
        <div
          aria-hidden
          className="pointer-events-none absolute inset-x-0 bottom-0 h-64 opacity-[0.07]"
          style={{
            backgroundImage: `url("${SIDEBAR_PATTERN}")`,
            backgroundSize: "120px 120px",
            maskImage: "linear-gradient(to top, #000, transparent)",
            WebkitMaskImage: "linear-gradient(to top, #000, transparent)",
          }}
        />
        <div
          aria-hidden
          className="pointer-events-none absolute -top-20 -right-20 size-52 rounded-full bg-[#73E89C] opacity-[0.10] blur-3xl"
        />
        <div
          aria-hidden
          className="pointer-events-none absolute -bottom-24 -left-16 size-56 rounded-full bg-[#73E89C] opacity-[0.08] blur-3xl"
        />

        {/* Brand — white wordmark straight on the navy, no plate */}
        <div className="relative flex shrink-0 items-center justify-between gap-2 px-5 pt-6 pb-5">
          <Link
            href="/"
            onClick={() => setSidebarOpen(false)}
            className="group flex flex-col gap-1.5"
          >
            <Image
              src="/siu_wordmark_white.png"
              alt="Somali International University (SIU)"
              width={272}
              height={111}
              className="h-[52px] w-auto object-contain drop-shadow-[0_6px_14px_rgba(0,0,0,0.35)] transition-transform duration-300 group-hover:scale-[1.03]"
              priority
            />
            <span className="flex items-center gap-1.5 pl-1 text-[10px] font-semibold tracking-[0.24em] text-white/45 uppercase">
              <span className="size-1.5 rounded-full bg-[#73E89C] shadow-[0_0_8px_#73E89C]" />
              SAMS Portal
            </span>
          </Link>
          <button
            type="button"
            onClick={() => setSidebarOpen(false)}
            className="flex size-8 shrink-0 items-center justify-center rounded-lg text-white/70 hover:bg-white/10 hover:text-white md:hidden"
          >
            <X className="size-4" />
            <span className="sr-only">Close menu</span>
          </button>
        </div>
        <div className="relative mx-5 h-px bg-gradient-to-r from-white/20 via-white/10 to-transparent" />

        {/* Navigation — single links stay plain, groups collapse */}
        <nav className="sidebar-scroll relative flex flex-1 flex-col gap-1 overflow-y-auto px-3 py-4">
          {sections.map((section) => {
            if (section.items.length === 1) {
              return (
                <NavLink
                  key={section.title}
                  item={section.items[0]}
                  active={section.items[0].href === activeHref}
                  onNavigate={() => setSidebarOpen(false)}
                />
              );
            }
            const hasActive = section.items.some((i) => i.href === activeHref);
            const open = sectionOverride[section.title] ?? hasActive;
            const SectionIcon = SECTION_ICONS[section.title] ?? Settings2;
            return (
              <div key={section.title} className="flex flex-col">
                <button
                  type="button"
                  aria-expanded={open}
                  onClick={() =>
                    setSectionOverride((o) => ({ ...o, [section.title]: !open }))
                  }
                  className={cn(
                    "group flex items-center gap-3 rounded-lg px-3 py-2 text-[13.5px] font-medium transition-colors",
                    hasActive ? "text-white" : "text-white/70 hover:bg-white/[0.06] hover:text-white"
                  )}
                >
                  <SectionIcon
                    className={cn(
                      "size-[18px] shrink-0 transition-colors",
                      hasActive ? "text-[#73E89C]" : "text-white/50 group-hover:text-white/90"
                    )}
                  />
                  <span className="flex-1 truncate text-left">{section.title}</span>
                  <ChevronDown
                    className={cn(
                      "size-4 shrink-0 text-white/40 transition-transform duration-200",
                      open && "rotate-180"
                    )}
                  />
                </button>
                <div
                  className={cn(
                    "grid transition-[grid-template-rows] duration-200 ease-out",
                    open ? "grid-rows-[1fr]" : "grid-rows-[0fr]"
                  )}
                >
                  <div className="overflow-hidden">
                    <div className="relative mt-0.5 mb-1 ml-[21px] flex flex-col gap-0.5 border-l border-white/10 pl-2.5">
                      {section.items.map((item) => (
                        <NavLink
                          key={item.href}
                          item={item}
                          active={item.href === activeHref}
                          onNavigate={() => setSidebarOpen(false)}
                          nested
                          tabIndex={open ? undefined : -1}
                        />
                      ))}
                    </div>
                  </div>
                </div>
              </div>
            );
          })}
        </nav>

        <div className="relative shrink-0 border-t border-white/10 px-5 py-3.5">
          <p className="flex items-center gap-2 text-[11px] text-white/45">
            <span className="size-1.5 rounded-full bg-[#73E89C]" />
            Knowledge, Skills &amp; Morality
          </p>
        </div>
      </aside>

      <div className="flex min-w-0 flex-1 flex-col">
        <header className="sticky top-0 z-30 flex h-16 shrink-0 items-center justify-between gap-4 border-b border-border/80 bg-white/80 px-4 backdrop-blur-md sm:px-6">
          <div className="flex min-w-0 items-center gap-3">
            <button
              type="button"
              className="flex size-9 items-center justify-center rounded-lg text-slate-600 hover:bg-slate-100 md:hidden"
              onClick={() => setSidebarOpen(true)}
            >
              <Menu className="size-5" />
              <span className="sr-only">Open menu</span>
            </button>
            <nav
              aria-label="Breadcrumb"
              className="flex min-w-0 items-center gap-1.5 text-sm"
            >
              <span className="hidden text-slate-400 sm:inline">SAMS</span>
              {activeItem && (
                <>
                  {activeItem.section !== activeItem.label && (
                    <>
                      <ChevronRight className="hidden size-3.5 text-slate-300 sm:block" />
                      <span className="hidden text-slate-400 sm:inline">
                        {activeItem.section}
                      </span>
                    </>
                  )}
                  <ChevronRight className="hidden size-3.5 text-slate-300 sm:block" />
                  <span className="truncate font-semibold text-slate-800">
                    {activeItem.label}
                  </span>
                </>
              )}
            </nav>
          </div>

          <div className="flex shrink-0 items-center gap-2 sm:gap-3">
            <div className="flex items-center gap-3 rounded-full border border-border bg-white py-1 pr-1 pl-1 sm:pr-4">
              <span className="flex size-8 items-center justify-center rounded-full bg-gradient-to-br from-[#204788] to-[#163563] text-xs font-semibold text-white ring-2 ring-[#73E89C]/60">
                {initials(user.fullName)}
              </span>
              <div className="hidden leading-tight sm:block">
                <p className="max-w-[180px] truncate text-[13px] font-semibold text-slate-800">
                  {user.fullName}
                </p>
                {primaryRole && (
                  <p className="text-[11px] text-slate-500">
                    {user.roleNames.map(formatRole).join(" · ")}
                  </p>
                )}
              </div>
            </div>
            <LogoutButton />
          </div>
        </header>

        <main className="flex-1 p-4 sm:p-6 lg:p-8">{children}</main>
      </div>
    </div>
  );
}

function NavLink({
  item,
  active,
  onNavigate,
  nested = false,
  tabIndex,
}: {
  item: NavItem;
  active: boolean;
  onNavigate: () => void;
  nested?: boolean;
  tabIndex?: number;
}) {
  const Icon = item.icon;
  return (
    <Link
      href={item.href}
      onClick={onNavigate}
      tabIndex={tabIndex}
      aria-current={active ? "page" : undefined}
      className={cn(
        "group relative flex items-center gap-3 rounded-lg transition-all duration-150",
        nested ? "px-2.5 py-1.5 text-[13px]" : "px-3 py-2 text-[13.5px] font-medium",
        active
          ? "bg-white/[0.12] font-medium text-white shadow-[inset_0_1px_0_rgba(255,255,255,0.08)]"
          : "text-white/65 hover:bg-white/[0.06] hover:text-white"
      )}
    >
      {active && (
        <span
          aria-hidden
          className={cn(
            "absolute top-1/2 h-4 w-[3px] -translate-y-1/2 rounded-full bg-[#73E89C] shadow-[0_0_10px_#73E89C]",
            nested ? "-left-[12px]" : "-left-3"
          )}
        />
      )}
      <Icon
        className={cn(
          "shrink-0 transition-colors",
          nested ? "size-4" : "size-[18px]",
          active ? "text-[#73E89C]" : "text-white/45 group-hover:text-white/90"
        )}
      />
      <span className="truncate">{item.label}</span>
    </Link>
  );
}
