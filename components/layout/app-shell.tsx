"use client";

import { useState } from "react";
import Image from "next/image";
import Link from "next/link";
import { usePathname } from "next/navigation";
import { ChevronRight, Menu, X } from "lucide-react";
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
  const pathname = usePathname();
  const permissionSet = new Set(user.permissions);
  const isDean = user.roleNames.includes("DEAN");
  const isLecturer = user.roleNames.includes("LECTURER");
  const visibleNavItems: NavItem[] = NAV_ITEMS.filter(
    (item) =>
      !item.permissions ||
      item.permissions.some((p) => permissionSet.has(p))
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
        className={cn(
          "fixed inset-y-0 left-0 z-50 flex w-[272px] flex-col overflow-hidden bg-gradient-to-b from-[#204788] to-[#163563] text-white shadow-2xl shadow-[#163563]/30 transition-transform duration-300 ease-out md:sticky md:top-0 md:h-screen md:translate-x-0 md:shadow-none",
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
          className="pointer-events-none absolute -bottom-24 -left-16 size-64 rounded-full bg-[#73E89C] opacity-[0.10] blur-3xl"
        />

        {/* Brand — the wordmark is navy-on-white, so it sits on a white plate */}
        <div className="relative flex shrink-0 items-center gap-2 px-4 pt-5 pb-4">
          <Link
            href="/"
            onClick={() => setSidebarOpen(false)}
            className="flex flex-1 items-center justify-center rounded-2xl bg-white px-4 py-3 shadow-[0_10px_24px_-12px_rgba(0,0,0,0.45)] ring-1 ring-white/40 transition-transform duration-200 hover:scale-[1.02]"
          >
            <Image
              src="/siu_wordmark.png"
              alt="Somali International University (SIU)"
              width={272}
              height={111}
              className="h-12 w-auto object-contain"
              priority
            />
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
        <p className="relative px-5 pb-4 text-center text-[10.5px] font-semibold tracking-[0.22em] text-white/50 uppercase">
          SAMS Portal
        </p>
        <div className="relative mx-5 h-px bg-gradient-to-r from-white/15 via-white/10 to-transparent" />

        {/* Navigation */}
        <nav className="sidebar-scroll relative flex flex-1 flex-col gap-5 overflow-y-auto px-3 py-5">
          {sections.map((section) => (
            <div key={section.title} className="flex flex-col gap-0.5">
              <p className="mb-1.5 px-3 text-[10.5px] font-semibold tracking-[0.16em] text-white/40 uppercase">
                {section.title}
              </p>
              {section.items.map((item) => {
                const active = item.href === activeHref;
                const Icon = item.icon;
                return (
                  <Link
                    key={item.href}
                    href={item.href}
                    onClick={() => setSidebarOpen(false)}
                    aria-current={active ? "page" : undefined}
                    className={cn(
                      "group relative flex items-center gap-3 rounded-lg px-3 py-2 text-[13.5px] font-medium transition-all duration-150",
                      active
                        ? "bg-white/[0.12] text-white shadow-[inset_0_1px_0_rgba(255,255,255,0.08)]"
                        : "text-white/70 hover:bg-white/[0.06] hover:text-white"
                    )}
                  >
                    <span
                      aria-hidden
                      className={cn(
                        "absolute top-1/2 -left-3 h-5 w-[3px] -translate-y-1/2 rounded-r-full bg-[#73E89C] shadow-[0_0_10px_#73E89C] transition-opacity",
                        active ? "opacity-100" : "opacity-0"
                      )}
                    />
                    <Icon
                      className={cn(
                        "size-[18px] shrink-0 transition-colors",
                        active
                          ? "text-[#73E89C]"
                          : "text-white/50 group-hover:text-white/90"
                      )}
                    />
                    <span className="truncate">{item.label}</span>
                  </Link>
                );
              })}
            </div>
          ))}
        </nav>

        <div className="relative shrink-0 border-t border-white/10 px-5 py-4">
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
