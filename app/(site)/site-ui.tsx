import Link from "next/link";
import type { LucideIcon } from "lucide-react";
import { ArrowRight } from "lucide-react";
import { Reveal } from "./reveal";

export const NAVY = "#1d3578";
export const BRAND = "#294898";
export const GREEN = "#2fa866";

// Top banner for the inner pages (Labs, Events, Research, Tools).
export function PageHero({
  icon: Icon,
  eyebrow,
  title,
  highlight,
  text,
  children,
}: {
  icon: LucideIcon;
  eyebrow: string;
  title: string;
  highlight: string;
  text: string;
  children?: React.ReactNode;
}) {
  return (
    <section className="relative overflow-hidden border-b border-slate-200/70 bg-gradient-to-b from-[#f3f6fc] to-white">
      <div className="site-grid-bg pointer-events-none absolute inset-0" />
      <div className="site-blob pointer-events-none absolute -right-24 -top-24 size-96 rounded-full bg-[#73e89c]/20 blur-3xl" />
      <div className="site-blob pointer-events-none absolute -left-32 top-24 size-80 rounded-full bg-[#4f7fd1]/15 blur-3xl" />
      <div className="relative mx-auto max-w-7xl px-4 pb-14 pt-14 sm:px-6 sm:pt-20 lg:px-8">
        <Reveal>
          <span className="inline-flex items-center gap-2 rounded-full border border-[#294898]/15 bg-white/80 px-3 py-1.5 text-xs font-semibold text-[#294898] shadow-sm">
            <Icon className="size-3.5" />
            {eyebrow}
          </span>
        </Reveal>
        <Reveal delay={80}>
          <h1 className="mt-5 max-w-3xl text-4xl font-bold tracking-tight text-slate-900 sm:text-5xl">
            {title} <span className="site-gradient-text">{highlight}</span>
          </h1>
        </Reveal>
        <Reveal delay={160}>
          <p className="mt-4 max-w-2xl text-base leading-relaxed text-slate-600 sm:text-lg">{text}</p>
        </Reveal>
        {children && <Reveal delay={240}>{children}</Reveal>}
      </div>
    </section>
  );
}

export function SectionHeading({
  eyebrow,
  title,
  text,
  center = false,
}: {
  eyebrow: string;
  title: string;
  text?: string;
  center?: boolean;
}) {
  return (
    <Reveal className={center ? "mx-auto max-w-2xl text-center" : "max-w-2xl"}>
      <span className="text-xs font-semibold uppercase tracking-[0.18em] text-[#2fa866]">{eyebrow}</span>
      <h2 className="mt-2 text-3xl font-bold tracking-tight text-slate-900 sm:text-4xl">{title}</h2>
      {text && <p className="mt-3 text-base leading-relaxed text-slate-600">{text}</p>}
    </Reveal>
  );
}

export function IconBadge({
  icon: Icon,
  tone = "blue",
  size = "md",
}: {
  icon: LucideIcon;
  tone?: "blue" | "green" | "amber" | "violet" | "rose" | "cyan";
  size?: "md" | "lg";
}) {
  const tones = {
    blue: "bg-[#e9eef9] text-[#294898] ring-[#294898]/10",
    green: "bg-emerald-50 text-emerald-600 ring-emerald-600/10",
    amber: "bg-amber-50 text-amber-600 ring-amber-600/10",
    violet: "bg-violet-50 text-violet-600 ring-violet-600/10",
    rose: "bg-rose-50 text-rose-600 ring-rose-600/10",
    cyan: "bg-cyan-50 text-cyan-600 ring-cyan-600/10",
  } as const;
  const sizes = size === "lg" ? "size-12 rounded-2xl [&>svg]:size-6" : "size-10 rounded-xl [&>svg]:size-5";
  return (
    <span className={`grid shrink-0 place-items-center ring-1 ${tones[tone]} ${sizes}`}>
      <Icon />
    </span>
  );
}

export function CtaBand({
  title,
  text,
  primary,
  secondary,
}: {
  title: string;
  text: string;
  primary: { label: string; href: string };
  secondary?: { label: string; href: string };
}) {
  return (
    <section className="mx-auto max-w-7xl px-4 py-16 sm:px-6 lg:px-8">
      <Reveal>
        <div data-cursor-dark className="relative overflow-hidden rounded-3xl bg-gradient-to-br from-[#1d3578] via-[#22408a] to-[#294898] px-6 py-12 text-white shadow-2xl shadow-[#1d3578]/25 sm:px-12">
          <div className="site-blob pointer-events-none absolute -right-16 -top-16 size-72 rounded-full bg-[#73e89c]/25 blur-3xl" />
          <div className="pointer-events-none absolute inset-0 opacity-[0.07] [background-image:radial-gradient(#fff_1px,transparent_1px)] [background-size:18px_18px]" />
          <div className="relative flex flex-col items-start justify-between gap-6 md:flex-row md:items-center">
            <div className="max-w-xl">
              <h2 className="text-2xl font-bold tracking-tight sm:text-3xl">{title}</h2>
              <p className="mt-2 text-sm leading-relaxed text-blue-100/90 sm:text-base">{text}</p>
            </div>
            <div className="flex flex-wrap gap-3">
              <Link
                href={primary.href}
                className="inline-flex items-center gap-2 rounded-full bg-[#73e89c] px-5 py-3 text-sm font-semibold text-[#1d3578] shadow-lg shadow-black/10 transition-transform hover:-translate-y-0.5"
              >
                {primary.label}
                <ArrowRight className="size-4" />
              </Link>
              {secondary && (
                <Link
                  href={secondary.href}
                  className="inline-flex items-center gap-2 rounded-full border border-white/25 bg-white/10 px-5 py-3 text-sm font-semibold text-white backdrop-blur transition-colors hover:bg-white/20"
                >
                  {secondary.label}
                </Link>
              )}
            </div>
          </div>
        </div>
      </Reveal>
    </section>
  );
}
