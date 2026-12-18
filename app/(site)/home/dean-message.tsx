"use client";

import Image from "next/image";
import { useState } from "react";
import { ChevronDown, GraduationCap, HardHat, Mail, Phone, Quote, type LucideIcon } from "lucide-react";
import { Reveal } from "../reveal";

// Faculty leadership: the Dean (whole faculty) and the Head of the Civil
// Engineering department, as two matching cards. The dean's message text is
// from siu.edu.so/faculty/FACULTY-OF-ENGINEERING. The HOD's message is being
// sent by the faculty; until then (null) the card shows a short line.

const DEAN_MESSAGE = [
  "Welcome to the Faculty of Engineering & Computer Technology at Somali International University. Our Faculty exists to answer a practical question: who will build the Somalia of the next twenty years? The answer is our students.",
  "In the Department of Civil Engineering, we prepare young Somalis to design durable infrastructure — the roads, bridges, water and sanitation systems that a rebuilding, urbanising nation depends on.",
  "We are proud of a teaching team that combines academic qualification with real professional experience, and of a learning environment that puts students in laboratories, on construction sites and surveying camps rather than leaving them with theory alone. Our students are encouraged to think independently, work in teams, compete, publish, and take part in the wider scientific, cultural and sporting life of the University.",
  "We work continuously with employers in both the public and private sectors to secure internships and employment opportunities for our graduates, and we welcome partnerships with any institution that shares our commitment to quality technical education.",
  "To every prospective student: if you want to build something that lasts, you are in the right place.",
];

const HOD_MESSAGE: string[] | null = null;

type Leader = {
  key: string;
  role: string;
  roleIcon: LucideIcon;
  name: string;
  title: string;
  photo: string;
  alt: string;
  message: string[] | null;
  contact?: boolean;
  /** Zoom/position so every portrait shows head and shoulders alike. */
  photoClass: string;
};

const LEADERS: Leader[] = [
  {
    key: "dean",
    role: "Dean",
    roleIcon: GraduationCap,
    name: "Eng. Abdullahi Mohamud Amir",
    title: "Dean, Faculty of Engineering & Computer Technology",
    photo: "/images/dean-fect-portrait.jpg",
    alt: "Eng. Abdullahi Mohamud Amir, Dean of the Faculty of Engineering & Computer Technology",
    message: DEAN_MESSAGE,
    contact: true,
    photoClass: "scale-[1.75] origin-[50%_26%]",
  },
  {
    key: "hod-civil",
    role: "Head of Department",
    roleIcon: HardHat,
    name: "Osman Abdi Kulane",
    title: "Head of Department, Civil Engineering",
    photo: "/images/hod-civil.jpg",
    alt: "Osman Abdi Kulane, Head of the Department of Civil Engineering",
    message: HOD_MESSAGE,
    photoClass: "scale-[1.08] origin-[50%_30%]",
  },
];

export function DeanMessage() {
  return (
    <section className="bg-white py-20 sm:py-24">
      <div className="mx-auto max-w-7xl px-4 sm:px-6 lg:px-8">
        <Reveal className="max-w-2xl">
          <p className="text-sm font-semibold text-[#2fa866]">Faculty leadership</p>
          <h2 className="mt-2 font-[family-name:var(--font-display)] text-3xl font-bold tracking-tight text-[#1d3578] sm:text-4xl">
            A word from the people who lead FECT.
          </h2>
        </Reveal>
        <div className="mt-10 grid gap-6 lg:grid-cols-2">
          {LEADERS.map((l, i) => (
            <Reveal key={l.key} delay={i * 100} className="h-full">
              <LeaderCard l={l} />
            </Reveal>
          ))}
        </div>
      </div>
    </section>
  );
}

function LeaderCard({ l }: { l: Leader }) {
  const [open, setOpen] = useState(false);
  const RoleIcon = l.roleIcon;
  const [first, ...rest] = l.message ?? [];

  return (
    <article className="relative flex h-full flex-col overflow-hidden rounded-3xl border border-[#d4dcef] bg-white p-6 shadow-[0_24px_50px_-36px_rgba(41,72,152,0.5)] sm:p-7">
      <div className="pointer-events-none absolute inset-x-0 top-0 h-1 bg-gradient-to-r from-[#294898] to-[#2fa866]" />
      <div className="flex items-center gap-5">
        <div className="relative shrink-0">
          <div className="absolute -bottom-1.5 -right-1.5 size-full rounded-2xl bg-[#294898]" />
          <div className="relative size-24 overflow-hidden rounded-2xl bg-[#e9eef9] sm:size-28">
            <Image
              src={l.photo}
              alt={l.alt}
              width={1254}
              height={1254}
              sizes="200px"
              className={`size-full object-cover ${l.photoClass}`}
            />
          </div>
        </div>
        <div className="min-w-0">
          <p className="inline-flex items-center gap-1.5 rounded-full bg-[#e9eef9] px-2.5 py-1 text-[11px] font-semibold text-[#294898]">
            <RoleIcon className="size-3.5" />
            {l.role}
          </p>
          <h3 className="mt-2 font-[family-name:var(--font-display)] text-lg font-bold leading-tight text-[#1d3578] sm:text-xl">
            {l.name}
          </h3>
          <p className="mt-0.5 text-[13px] leading-snug text-slate-500">{l.title}</p>
        </div>
      </div>

      <blockquote className="relative mt-6 flex-1 rounded-2xl bg-[#f3f6fc] p-5">
        <Quote className="absolute right-4 top-4 size-5 -scale-x-100 text-[#294898]/20" />
        {first ? (
          <div className="space-y-3 pr-6 text-[14.5px] leading-relaxed text-slate-700">
            <p>{first}</p>
            {rest.length > 0 && (
              <>
                <div
                  className={`grid transition-[grid-template-rows,opacity] duration-500 ease-out ${
                    open ? "grid-rows-[1fr] opacity-100" : "grid-rows-[0fr] opacity-0"
                  }`}
                >
                  <div className="space-y-3 overflow-hidden">
                    {rest.map((p) => (
                      <p key={p.slice(0, 24)}>{p}</p>
                    ))}
                  </div>
                </div>
                <button
                  type="button"
                  onClick={() => setOpen((o) => !o)}
                  aria-expanded={open}
                  className="inline-flex items-center gap-1 text-[13px] font-semibold text-[#294898] hover:underline"
                >
                  {open ? "Show less" : "Read the full message"}
                  <ChevronDown className={`size-4 transition-transform duration-300 ${open ? "rotate-180" : ""}`} />
                </button>
              </>
            )}
          </div>
        ) : (
          <p className="pr-6 text-sm leading-relaxed text-slate-400">
            A message from the head of department will appear here soon.
          </p>
        )}
      </blockquote>

      {l.contact && (
        <div className="mt-4 flex flex-wrap gap-2">
          <a href="mailto:fect@siu.edu.so" className="inline-flex items-center gap-1.5 rounded-full border border-[#d4dcef] px-3 py-1.5 text-[13px] font-medium text-[#1d3578] transition-colors hover:border-[#294898]/40">
            <Mail className="size-3.5 text-[#2fa866]" />
            fect@siu.edu.so
          </a>
          <a href="tel:+252613999945" className="inline-flex items-center gap-1.5 rounded-full border border-[#d4dcef] px-3 py-1.5 text-[13px] font-medium text-[#1d3578] transition-colors hover:border-[#294898]/40">
            <Phone className="size-3.5 text-[#2fa866]" />
            +252 61 3999945
          </a>
        </div>
      )}
    </article>
  );
}
