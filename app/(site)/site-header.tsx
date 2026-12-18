"use client";

import Image from "next/image";
import Link from "next/link";
import { usePathname } from "next/navigation";
import { useEffect, useState } from "react";
import { ArrowRight, ChevronDown, Menu, X } from "lucide-react";
import { SITE_NAV } from "./site-nav";

function isActive(pathname: string, href: string) {
  return pathname === href || (href === "/home" && pathname === "/");
}

export function SiteHeader() {
  const pathname = usePathname();
  const [open, setOpen] = useState(false);
  const [scrolled, setScrolled] = useState(false);

  useEffect(() => {
    const onScroll = () => setScrolled(window.scrollY > 8);
    onScroll();
    window.addEventListener("scroll", onScroll, { passive: true });
    return () => window.removeEventListener("scroll", onScroll);
  }, []);

  // Close the mobile menu after navigating.
  useEffect(() => {
    // eslint-disable-next-line react-hooks/set-state-in-effect -- reset on route change
    setOpen(false);
  }, [pathname]);

  return (
    <header
      className={`sticky top-0 z-50 transition-all duration-300 ${
        scrolled
          ? "border-b border-slate-200/80 bg-white/85 shadow-[0_4px_24px_-12px_rgba(22,53,99,0.25)] backdrop-blur-xl"
          : "bg-white/60 backdrop-blur-md"
      }`}
    >
      <div className="mx-auto flex h-16 max-w-7xl items-center gap-4 px-4 sm:px-6 lg:px-8">
        <Link href="/home" className="flex shrink-0 items-center gap-2.5">
          <Image src="/siu_logo_mark.png" alt="SIU" width={36} height={36} className="size-9" />
          <span className="h-7 w-px bg-slate-200" />
          <Image src="/fect_logo.png" alt="FECT" width={36} height={36} className="size-9 rounded-full" />
          <span className="hidden leading-tight sm:block">
            <span className="block text-sm font-bold tracking-tight text-[#163563]">FECT Hub</span>
            <span className="block text-[11px] text-slate-500">Somali International University</span>
          </span>
        </Link>

        <nav className="ml-auto hidden items-center gap-1 lg:flex">
          {SITE_NAV.map((item) => {
            const active = isActive(pathname, item.href);
            const Icon = item.icon;
            if (!item.children) {
              return (
                <Link
                  key={item.href}
                  href={item.href}
                  className={`flex items-center gap-1.5 rounded-full px-3.5 py-2 text-sm font-medium transition-colors ${
                    active
                      ? "bg-[#eaf0f8] text-[#163563]"
                      : "text-slate-600 hover:bg-slate-100 hover:text-[#163563]"
                  }`}
                >
                  <Icon className="size-4" />
                  {item.label}
                </Link>
              );
            }
            return (
              <div key={item.href} className="group relative">
                <Link
                  href={item.href}
                  className={`flex items-center gap-1.5 rounded-full px-3.5 py-2 text-sm font-medium transition-colors ${
                    active
                      ? "bg-[#eaf0f8] text-[#163563]"
                      : "text-slate-600 hover:bg-slate-100 hover:text-[#163563]"
                  }`}
                >
                  <Icon className="size-4" />
                  {item.label}
                  <ChevronDown className="size-3.5 transition-transform group-hover:rotate-180" />
                </Link>
                <div className="invisible absolute left-1/2 top-full w-72 -translate-x-1/2 pt-2 opacity-0 transition-all duration-200 group-focus-within:visible group-focus-within:opacity-100 group-hover:visible group-hover:opacity-100">
                  <div className="rounded-2xl border border-slate-200 bg-white p-2 shadow-xl shadow-slate-900/10">
                    {item.children.map((c) => (
                      <Link
                        key={c.href}
                        href={c.href}
                        className="flex items-start gap-3 rounded-xl p-3 transition-colors hover:bg-[#f4f7fc]"
                      >
                        <span className="grid size-9 shrink-0 place-items-center rounded-lg bg-[#eaf0f8] text-[#204788]">
                          <c.icon className="size-4.5" />
                        </span>
                        <span>
                          <span className="block text-sm font-semibold text-slate-900">{c.label}</span>
                          <span className="block text-xs text-slate-500">{c.text}</span>
                        </span>
                      </Link>
                    ))}
                  </div>
                </div>
              </div>
            );
          })}
        </nav>

        <Link
          href="/login"
          className="ml-auto hidden items-center gap-1.5 rounded-full bg-[#163563] px-4 py-2 text-sm font-semibold text-white shadow-md shadow-[#163563]/25 transition-all hover:-translate-y-0.5 hover:bg-[#204788] lg:ml-2 lg:flex"
        >
          Sign in to SAMS
          <ArrowRight className="size-4" />
        </Link>

        <button
          type="button"
          onClick={() => setOpen((o) => !o)}
          aria-label={open ? "Close menu" : "Open menu"}
          aria-expanded={open}
          className="ml-auto grid size-10 place-items-center rounded-full border border-slate-200 bg-white text-slate-700 lg:hidden"
        >
          {open ? <X className="size-5" /> : <Menu className="size-5" />}
        </button>
      </div>

      {open && (
        <div className="border-t border-slate-200 bg-white px-4 pb-5 pt-2 shadow-lg lg:hidden">
          {SITE_NAV.map((item) => (
            <div key={item.href} className="py-1">
              <Link
                href={item.href}
                onClick={() => setOpen(false)}
                className={`flex items-center gap-3 rounded-xl px-3 py-2.5 text-sm font-semibold ${
                  isActive(pathname, item.href) ? "bg-[#eaf0f8] text-[#163563]" : "text-slate-800"
                }`}
              >
                <item.icon className="size-4.5 text-[#204788]" />
                {item.label}
              </Link>
              {item.children && (
                <div className="ml-10 grid grid-cols-2 gap-1.5 pb-1">
                  {item.children.map((c) => (
                    <Link
                      key={c.href}
                      href={c.href}
                      onClick={() => setOpen(false)}
                      className="flex items-center gap-2 rounded-lg px-2.5 py-2 text-[13px] text-slate-600 hover:bg-slate-50"
                    >
                      <c.icon className="size-4 text-[#2fa866]" />
                      {c.label}
                    </Link>
                  ))}
                </div>
              )}
            </div>
          ))}
          <Link
            href="/login"
            className="mt-3 flex items-center justify-center gap-2 rounded-full bg-[#163563] px-4 py-3 text-sm font-semibold text-white"
          >
            Sign in to SAMS
            <ArrowRight className="size-4" />
          </Link>
        </div>
      )}
    </header>
  );
}
