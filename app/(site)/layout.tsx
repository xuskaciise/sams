import type { Metadata } from "next";
import Image from "next/image";
import Link from "next/link";
import { Bricolage_Grotesque } from "next/font/google";
import { Mail, MapPin, Phone } from "lucide-react";
import { SiteCursor } from "./site-cursor";
import { SiteHeader } from "./site-header";
import { SITE_NAV } from "./site-nav";

// Public FECT website (Home, Virtual Labs, Events, Research, Tools).
// Every route here is listed in proxy.ts's public site paths, and on a
// landing host (fect.siu.edu.so) "/" shows /home to visitors who aren't
// signed in. Static content only — no database reads, no session needed.

const display = Bricolage_Grotesque({ subsets: ["latin"], variable: "--font-display" });

export const metadata: Metadata = {
  title: {
    default: "FECT Hub — Somali International University",
    template: "%s — FECT Hub",
  },
  description:
    "Virtual labs, events, research and tools of the Faculty of Engineering & Computer Technology, Somali International University.",
};

export default function SiteLayout({ children }: { children: React.ReactNode }) {
  return (
    <div className={`${display.variable} site-root flex min-h-screen flex-col bg-white text-slate-900 [scroll-behavior:smooth]`}>
      <SiteCursor />
      <SiteHeader />
      <main className="flex-1">{children}</main>
      <SiteFooter />
    </div>
  );
}

function SiteFooter() {
  return (
    <footer data-cursor-dark className="relative overflow-hidden bg-[#1a2f6b] text-slate-300">
      <div className="pointer-events-none absolute -left-24 -top-24 size-72 rounded-full bg-[#2fa866]/15 blur-3xl" />
      <div className="pointer-events-none absolute -right-20 bottom-0 size-80 rounded-full bg-[#4f7fd1]/20 blur-3xl" />
      <div className="relative mx-auto grid max-w-7xl gap-10 px-4 py-14 sm:px-6 md:grid-cols-[1.4fr_repeat(3,1fr)] lg:px-8">
        <div>
          <div className="flex items-center gap-3">
            <Image src="/siu_wordmark_white.png" alt="Somali International University" width={136} height={56} className="h-12 w-auto" />
            <Image src="/fect_logo.png" alt="FECT" width={44} height={44} className="size-11 rounded-full bg-white p-0.5" />
          </div>
          <p className="mt-4 max-w-sm text-sm leading-relaxed text-slate-400">
            Faculty of Engineering &amp; Computer Technology. Knowledge, skills &amp; morality — built in
            labs, proven at events, shared through research.
          </p>
        </div>

        <FooterCol title="Explore">
          {SITE_NAV.map((n) => (
            <FooterLink key={n.href} href={n.href}>
              {n.label}
            </FooterLink>
          ))}
        </FooterCol>

        <FooterCol title="Students & staff">
          <FooterLink href="/login">Sign in to SAMS</FooterLink>
          <FooterLink href="/tools#apps">Apps</FooterLink>
          <FooterLink href="/events#expo">Commerce Expo</FooterLink>
          <FooterLink href="/privacy">Privacy</FooterLink>
        </FooterCol>

        <FooterCol title="Contact">
          <li className="flex items-start gap-2 text-sm">
            <MapPin className="mt-0.5 size-4 shrink-0 text-[#73e89c]" />
            Somali International University, Mogadishu
          </li>
          <li className="flex items-center gap-2 text-sm">
            <Mail className="size-4 shrink-0 text-[#73e89c]" />
            <a href="mailto:fect@siu.edu.so" className="hover:text-[#73e89c]">fect@siu.edu.so</a>
          </li>
          <li className="flex items-center gap-2 text-sm">
            <Phone className="size-4 shrink-0 text-[#73e89c]" />
            <a href="tel:+252613999945" className="hover:text-[#73e89c]">+252 61 3999945</a>
          </li>
        </FooterCol>
      </div>
      <div className="relative border-t border-white/10">
        <div className="mx-auto flex max-w-7xl flex-col gap-2 px-4 py-5 text-xs text-slate-500 sm:flex-row sm:items-center sm:justify-between sm:px-6 lg:px-8">
          <span>© {new Date().getFullYear()} Somali International University · FECT</span>
          <span>Knowledge, Skills &amp; Morality</span>
        </div>
      </div>
    </footer>
  );
}

function FooterCol({ title, children }: { title: string; children: React.ReactNode }) {
  return (
    <div>
      <h3 className="text-xs font-semibold uppercase tracking-[0.14em] text-white">{title}</h3>
      <ul className="mt-4 space-y-2.5">{children}</ul>
    </div>
  );
}

function FooterLink({ href, children }: { href: string; children: React.ReactNode }) {
  return (
    <li>
      <Link href={href} className="text-sm text-slate-400 transition-colors hover:text-[#73e89c]">
        {children}
      </Link>
    </li>
  );
}
