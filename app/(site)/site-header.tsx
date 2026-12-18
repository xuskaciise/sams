"use client";

import Image from "next/image";
import Link from "next/link";
import { usePathname } from "next/navigation";
import { useCallback, useEffect, useRef, useState } from "react";
import {
  ArrowRight,
  ArrowUpRight,
  ChevronDown,
  GraduationCap,
  Menu,
  Sparkles,
  X,
} from "lucide-react";
import { SITE_NAV, type NavItem } from "./site-nav";

function isActive(pathname: string, href: string) {
  return pathname === href || (href === "/home" && pathname === "/");
}

export function SiteHeader() {
  const pathname = usePathname();
  const [mobileOpen, setMobileOpen] = useState(false);
  const [scrolled, setScrolled] = useState(false);
  const [mega, setMega] = useState<string | null>(null);
  const closeTimer = useRef<ReturnType<typeof setTimeout> | null>(null);

  useEffect(() => {
    const onScroll = () => setScrolled(window.scrollY > 24);
    onScroll();
    window.addEventListener("scroll", onScroll, { passive: true });
    return () => window.removeEventListener("scroll", onScroll);
  }, []);

  useEffect(() => {
    const onKey = (e: KeyboardEvent) => e.key === "Escape" && setMega(null);
    window.addEventListener("keydown", onKey);
    return () => window.removeEventListener("keydown", onKey);
  }, []);

  // Close menus after navigating.
  useEffect(() => {
    // eslint-disable-next-line react-hooks/set-state-in-effect -- reset on route change
    setMobileOpen(false);
    setMega(null);
  }, [pathname]);

  const openMega = useCallback((key: string) => {
    if (closeTimer.current) clearTimeout(closeTimer.current);
    setMega(key);
  }, []);
  const scheduleClose = useCallback(() => {
    if (closeTimer.current) clearTimeout(closeTimer.current);
    closeTimer.current = setTimeout(() => setMega(null), 140);
  }, []);

  const active = SITE_NAV.find((n) => n.href === mega && n.children);

  return (
    <header className="sticky top-0 z-50" onMouseLeave={scheduleClose}>
      <TopBar hidden={scrolled} />

      <div
        className={`relative transition-all duration-300 ${
          scrolled || mega
            ? "border-b border-slate-200/80 bg-white/90 shadow-[0_8px_30px_-16px_rgba(41,72,152,0.35)] backdrop-blur-xl"
            : "border-b border-transparent bg-white/70 backdrop-blur-md"
        }`}
      >
        <div className="mx-auto flex h-[68px] max-w-7xl items-center gap-4 px-4 sm:px-6 lg:px-8">
          <Link href="/home" className="flex shrink-0 items-center gap-3" aria-label="FECT home">
            <span className="grid size-12 shrink-0 place-items-center overflow-hidden rounded-full bg-white ring-1 ring-slate-200">
              <Image src="/fect_logo.png" alt="" width={64} height={64} priority className="size-full scale-[1.32] object-cover" />
            </span>
            <span className="flex flex-col justify-center border-l border-slate-200 pl-3">
              <span className="font-[family-name:var(--font-display)] text-[19px] font-bold leading-none tracking-tight text-[#1d3578]">
                FECT
              </span>
              <span className="mt-1 hidden text-[11.5px] leading-tight text-slate-500 sm:block">
                Faculty of Engineering &amp;
                <br />
                Computer Technology
              </span>
            </span>
          </Link>

          <nav className="ml-auto hidden items-center gap-0.5 lg:flex" aria-label="Main">
            {SITE_NAV.map((item) => (
              <NavTrigger
                key={item.href}
                item={item}
                active={isActive(pathname, item.href) || pathname === item.href}
                open={mega === item.href}
                onOpen={() => (item.children ? openMega(item.href) : setMega(null))}
                onLeave={scheduleClose}
              />
            ))}
          </nav>

          <Link
            href="/login"
            className="group relative ml-auto hidden items-center gap-1.5 overflow-hidden rounded-full bg-[#294898] px-5 py-2.5 text-sm font-semibold text-white shadow-lg shadow-[#1d3578]/25 transition-all hover:-translate-y-0.5 lg:ml-3 lg:flex"
          >
            <span className="absolute inset-0 -translate-x-full bg-gradient-to-r from-transparent via-white/25 to-transparent transition-transform duration-700 group-hover:translate-x-full" />
            Sign in
            <ArrowRight className="size-4 transition-transform group-hover:translate-x-0.5" />
          </Link>

          <button
            type="button"
            onClick={() => setMobileOpen((o) => !o)}
            aria-label={mobileOpen ? "Close menu" : "Open menu"}
            aria-expanded={mobileOpen}
            className="ml-auto grid size-10 place-items-center rounded-full border border-slate-200 bg-white text-slate-700 lg:hidden"
          >
            {mobileOpen ? <X className="size-5" /> : <Menu className="size-5" />}
          </button>
        </div>

        {/* Mega menu */}
        <div
          onMouseEnter={() => mega && openMega(mega)}
          className={`absolute inset-x-0 top-full hidden origin-top lg:block ${
            active ? "visible" : "invisible"
          }`}
        >
          <div
            className={`border-b border-slate-200 bg-white shadow-[0_30px_60px_-30px_rgba(41,72,152,0.35)] transition-all duration-300 ${
              active ? "translate-y-0 opacity-100" : "-translate-y-2 opacity-0"
            }`}
          >
            {active && <MegaPanel item={active} />}
          </div>
        </div>
      </div>

      {mobileOpen && <MobileMenu pathname={pathname} />}
    </header>
  );
}

function TopBar({ hidden }: { hidden: boolean }) {
  return (
    <div
      data-cursor-dark
      className={`overflow-hidden bg-[#294898] text-[12px] text-blue-50 transition-all duration-300 ${
        hidden ? "max-h-0" : "max-h-10"
      }`}
    >
      <div className="relative mx-auto flex h-9 max-w-7xl items-center gap-4 px-4 sm:px-6 lg:px-8">
        <span className="hidden items-center gap-1.5 text-blue-200/90 md:flex">
          <GraduationCap className="size-3.5 text-[#73e89c]" />
          Somali International University
        </span>
        <Link
          href="/events#expo"
          className="group mx-auto flex min-w-0 items-center gap-2 font-medium text-white md:mx-0 md:ml-auto"
        >
          <span className="rounded-full bg-[#73e89c] px-2 py-0.5 text-[10px] font-bold uppercase tracking-wide text-[#1d3578]">
            New
          </span>
          <Sparkles className="hidden size-3.5 text-[#73e89c] sm:block" />
          <span className="truncate">Commerce Expo 2027, 7 January</span>
          <ArrowRight className="size-3.5 shrink-0 transition-transform group-hover:translate-x-0.5" />
        </Link>
        <span className="hidden h-4 w-px bg-white/15 lg:block" />
        <nav className="hidden items-center gap-4 lg:flex" aria-label="Quick links">
          <Link href="/login" className="transition-colors hover:text-[#73e89c]">Student portal</Link>
          <Link href="/tools#apps" className="transition-colors hover:text-[#73e89c]">Results</Link>
          <Link href="/labs" className="transition-colors hover:text-[#73e89c]">Labs</Link>
        </nav>
      </div>
    </div>
  );
}

function NavTrigger({
  item,
  active,
  open,
  onOpen,
  onLeave,
}: {
  item: NavItem;
  active: boolean;
  open: boolean;
  onOpen: () => void;
  onLeave: () => void;
}) {
  const Icon = item.icon;
  return (
    <Link
      href={item.href}
      onMouseEnter={onOpen}
      onFocus={onOpen}
      onMouseLeave={onLeave}
      aria-expanded={item.children ? open : undefined}
      className={`relative flex items-center gap-1.5 rounded-full px-3.5 py-2 text-sm font-medium transition-colors ${
        active || open ? "text-[#1d3578]" : "text-slate-600 hover:text-[#1d3578]"
      } ${open ? "bg-[#e9eef9]" : active ? "bg-[#e9eef9]/70" : "hover:bg-slate-100"}`}
    >
      <Icon className="size-4" />
      {item.label}
      {item.children && (
        <ChevronDown className={`size-3.5 transition-transform duration-300 ${open ? "rotate-180" : ""}`} />
      )}
      {active && (
        <span className="absolute -bottom-[13px] left-1/2 h-[3px] w-6 -translate-x-1/2 rounded-full bg-gradient-to-r from-[#294898] to-[#2fa866]" />
      )}
    </Link>
  );
}

function MegaPanel({ item }: { item: NavItem }) {
  const Icon = item.icon;
  const f = item.feature;
  return (
    <div className="mx-auto grid max-w-7xl grid-cols-[230px_1fr_300px] gap-8 px-8 py-8">
      <div className="border-r border-slate-100 pr-8">
        <span className="grid size-12 place-items-center rounded-2xl bg-gradient-to-br from-[#1d3578] to-[#294898] text-white shadow-lg shadow-[#1d3578]/25">
          <Icon className="size-6" />
        </span>
        <p className="mt-4 text-lg font-bold text-slate-900">{item.label}</p>
        <p className="mt-1 text-sm leading-relaxed text-slate-500">{item.blurb}</p>
        <Link href={item.href} className="group mt-4 inline-flex items-center gap-1.5 text-sm font-semibold text-[#294898]">
          Overview
          <ArrowRight className="size-4 transition-transform group-hover:translate-x-1" />
        </Link>
      </div>

      <div className="grid content-start gap-2 sm:grid-cols-2">
        {item.children!.map((c, i) => (
          <Link
            key={c.label}
            href={c.href}
            style={{ animationDelay: `${i * 45}ms` }}
            className="site-mega-item group flex items-start gap-3.5 rounded-2xl border border-transparent p-3.5 transition-all hover:border-slate-200 hover:bg-[#f7f9fd] hover:shadow-sm"
          >
            <span className="grid size-11 shrink-0 place-items-center rounded-xl bg-[#e9eef9] text-[#294898] transition-all duration-300 group-hover:bg-[#1d3578] group-hover:text-white group-hover:shadow-lg group-hover:shadow-[#1d3578]/25">
              <c.icon className="size-5" />
            </span>
            <span className="min-w-0">
              <span className="flex items-center gap-1 text-sm font-semibold text-slate-900">
                {c.label}
                <ArrowUpRight className="size-3.5 -translate-x-1 text-[#2fa866] opacity-0 transition-all group-hover:translate-x-0 group-hover:opacity-100" />
              </span>
              <span className="mt-0.5 block text-xs leading-relaxed text-slate-500">{c.text}</span>
            </span>
          </Link>
        ))}
      </div>

      {f && (
        <Link
          href={f.href}
          className="group relative flex flex-col overflow-hidden rounded-2xl bg-gradient-to-br from-[#1d3578] via-[#22408a] to-[#294898] p-6 text-white shadow-xl shadow-[#1d3578]/20"
        >
          <div className="pointer-events-none absolute -right-10 -top-10 size-40 rounded-full bg-[#73e89c]/30 blur-2xl transition-transform duration-700 group-hover:scale-125" />
          <div className="pointer-events-none absolute inset-0 opacity-[0.08] [background-image:radial-gradient(#fff_1px,transparent_1px)] [background-size:16px_16px]" />
          <span className="relative w-fit rounded-full bg-white/15 px-2.5 py-1 text-[11px] font-semibold text-[#73e89c]">
            {f.eyebrow}
          </span>
          <p className="relative mt-4 text-lg font-bold leading-snug">{f.title}</p>
          <p className="relative mt-1.5 text-sm text-blue-100/90">{f.text}</p>
          <span className="relative mt-auto flex items-center gap-1.5 pt-5 text-sm font-semibold">
            {f.cta}
            <ArrowRight className="size-4 transition-transform group-hover:translate-x-1" />
          </span>
        </Link>
      )}
    </div>
  );
}

function MobileMenu({ pathname }: { pathname: string }) {
  return (
    <div className="max-h-[calc(100dvh-68px)] overflow-y-auto border-t border-slate-200 bg-white px-4 pb-6 pt-2 shadow-xl lg:hidden">
      {SITE_NAV.map((item) => (
        <div key={item.href} className="border-b border-slate-100 py-2 last:border-0">
          <Link
            href={item.href}
            className={`flex items-center gap-3 rounded-xl px-3 py-2.5 text-sm font-semibold ${
              isActive(pathname, item.href) ? "bg-[#e9eef9] text-[#1d3578]" : "text-slate-800"
            }`}
          >
            <item.icon className="size-4.5 text-[#294898]" />
            {item.label}
          </Link>
          {item.children && (
            <div className="grid grid-cols-2 gap-1.5 px-1 pb-1 pt-1">
              {item.children.map((c) => (
                <Link
                  key={c.label}
                  href={c.href}
                  className="flex items-center gap-2 rounded-lg bg-slate-50 px-2.5 py-2 text-[13px] text-slate-700"
                >
                  <c.icon className="size-4 shrink-0 text-[#2fa866]" />
                  <span className="truncate">{c.label}</span>
                </Link>
              ))}
            </div>
          )}
        </div>
      ))}
      <Link
        href="/login"
        className="mt-4 flex items-center justify-center gap-2 rounded-full bg-[#1d3578] px-4 py-3 text-sm font-semibold text-white"
      >
        Sign in to SAMS
        <ArrowRight className="size-4" />
      </Link>
    </div>
  );
}
