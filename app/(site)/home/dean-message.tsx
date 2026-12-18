"use client";

import Image from "next/image";
import { useState } from "react";
import { ChevronDown, HardHat, Mail, MapPin, Phone, Quote } from "lucide-react";
import { Reveal } from "../reveal";

// Dean's message — text from siu.edu.so/faculty/FACULTY-OF-ENGINEERING.
const OPENING =
  "Our Faculty exists to answer a practical question: who will build the Somalia of the next twenty years? The answer is our students.";

const MORE = [
  "In the Department of Civil Engineering, we prepare young Somalis to design durable infrastructure — the roads, bridges, water and sanitation systems that a rebuilding, urbanising nation depends on.",
  "We are proud of a teaching team that combines academic qualification with real professional experience, and of a learning environment that puts students in laboratories, on construction sites and surveying camps rather than leaving them with theory alone. Our students are encouraged to think independently, work in teams, compete, publish, and take part in the wider scientific, cultural and sporting life of the University.",
  "We work continuously with employers in both the public and private sectors to secure internships and employment opportunities for our graduates, and we welcome partnerships with any institution that shares our commitment to quality technical education.",
];

// Civil Engineering head's message — the faculty is sending it; until then
// the card shows a short "will appear here soon" line.
const HOD_MESSAGE: string | null = null;

export function DeanMessage() {
  const [open, setOpen] = useState(false);

  return (
    <section className="relative overflow-hidden bg-white py-20 sm:py-24">
      <div className="mx-auto grid max-w-7xl items-center gap-12 px-4 sm:px-6 lg:grid-cols-[420px_1fr] lg:gap-20 lg:px-8">
        <Reveal>
          <figure className="relative mx-auto w-full max-w-[420px]">
            {/* offset brand block behind the portrait */}
            <div className="absolute -bottom-3 -right-3 h-[88%] w-[88%] sm:-bottom-5 sm:-right-5 rounded-[28px] bg-[#294898]" />
            <div className="absolute -left-2 -top-2 size-20 rounded-2xl sm:-left-4 sm:-top-4 sm:size-24 border-2 border-[#73e89c]" />
            <div className="relative overflow-hidden rounded-[28px] bg-[#e9eef9] shadow-[0_30px_60px_-30px_rgba(41,72,152,0.55)]">
              <Image
                src="/images/dean-fect-portrait.jpg"
                alt="Eng. Abdullahi Mohamud Amir, Dean of the Faculty of Engineering & Computer Technology"
                width={1254}
                height={1254}
                sizes="(min-width: 1024px) 420px, 90vw"
                className="aspect-[4/4.5] w-full object-cover object-[50%_15%]"
              />
              {/* soft brand tint at the bottom so the portrait sits on the blue block */}
              <div className="pointer-events-none absolute inset-x-0 bottom-0 h-1/3 bg-gradient-to-t from-[#1d3578]/35 to-transparent" />
            </div>
          </figure>
        </Reveal>

        <div>
          <Reveal>
            <p className="text-sm font-semibold text-[#2fa866]">A message from the Dean</p>
          </Reveal>
          <Reveal delay={80}>
            <blockquote className="relative mt-4">
              <Quote className="absolute -left-8 -top-5 hidden size-12 -scale-x-100 text-[#294898]/10 sm:block" />
              <p className="relative font-[family-name:var(--font-display)] text-2xl font-semibold leading-snug tracking-tight text-[#1d3578] sm:text-[2rem]">
                {OPENING}
              </p>
            </blockquote>
          </Reveal>

          <Reveal delay={160}>
            <div className="mt-6 max-w-2xl space-y-4 text-[16px] leading-relaxed text-slate-600">
              <p>Welcome to the Faculty of Engineering &amp; Computer Technology at Somali International University.</p>
              <p>{MORE[0]}</p>
              <div
                className={`grid transition-[grid-template-rows,opacity] duration-500 ease-out ${
                  open ? "grid-rows-[1fr] opacity-100" : "grid-rows-[0fr] opacity-0"
                }`}
              >
                <div className="space-y-4 overflow-hidden">
                  {MORE.slice(1).map((p) => (
                    <p key={p.slice(0, 20)}>{p}</p>
                  ))}
                  <p className="font-medium text-[#1d3578]">
                    To every prospective student: if you want to build something that lasts, you are in the right
                    place.
                  </p>
                </div>
              </div>
              <button
                type="button"
                onClick={() => setOpen((o) => !o)}
                aria-expanded={open}
                className="inline-flex items-center gap-1.5 text-sm font-semibold text-[#294898] hover:underline"
              >
                {open ? "Show less" : "Read the full message"}
                <ChevronDown className={`size-4 transition-transform duration-300 ${open ? "rotate-180" : ""}`} />
              </button>
            </div>
          </Reveal>

          <Reveal delay={240}>
            <div className="mt-8 flex flex-col gap-4 border-t border-[#d4dcef] pt-6 sm:flex-row sm:items-center sm:justify-between">
              <div>
                <p className="font-[family-name:var(--font-display)] text-lg font-bold text-[#1d3578]">
                  Eng. Abdullahi Mohamud Amir
                </p>
                <p className="text-sm text-slate-500">Dean, Faculty of Engineering &amp; Computer Technology</p>
              </div>
              <div className="flex flex-wrap gap-2">
                <a href="mailto:fect@siu.edu.so" className="inline-flex items-center gap-2 rounded-full border border-[#d4dcef] bg-white px-4 py-2 text-sm font-medium text-[#1d3578] transition-colors hover:border-[#294898]/40">
                  <Mail className="size-4 text-[#2fa866]" />
                  fect@siu.edu.so
                </a>
                <a href="tel:+252613999945" className="inline-flex items-center gap-2 rounded-full border border-[#d4dcef] bg-white px-4 py-2 text-sm font-medium text-[#1d3578] transition-colors hover:border-[#294898]/40">
                  <Phone className="size-4 text-[#2fa866]" />
                  +252 61 3999945
                </a>
                <span className="inline-flex items-center gap-2 rounded-full bg-[#e9eef9] px-4 py-2 text-sm font-medium text-[#1d3578]">
                  <MapPin className="size-4 text-[#294898]" />
                  Mogadishu
                </span>
              </div>
            </div>
          </Reveal>
        </div>
      </div>

      {/* Head of Department, Civil Engineering — under the dean, same section. */}
      <div className="mx-auto mt-16 max-w-7xl px-4 sm:px-6 lg:px-8">
        <Reveal>
          <div className="grid items-center gap-6 rounded-3xl border border-[#d4dcef] bg-[#f3f6fc] p-5 sm:grid-cols-[auto_1fr] sm:p-6 lg:grid-cols-[auto_minmax(0,280px)_1fr] lg:gap-8">
            <Image
              src="/images/hod-civil.jpg"
              alt="Osman Abdi Kulane, Head of the Department of Civil Engineering"
              width={1254}
              height={1254}
              sizes="112px"
              className="mx-auto size-28 rounded-2xl object-cover object-[50%_20%] shadow-[0_12px_24px_-14px_rgba(41,72,152,0.6)] sm:mx-0"
            />
            <div className="text-center sm:text-left">
              <p className="inline-flex items-center gap-1.5 text-xs font-semibold text-[#2fa866]">
                <HardHat className="size-3.5" />
                Head of Department
              </p>
              <p className="mt-1 font-[family-name:var(--font-display)] text-xl font-bold text-[#1d3578]">
                Osman Abdi Kulane
              </p>
              <p className="text-sm text-slate-500">Department of Civil Engineering</p>
            </div>
            <blockquote className="relative rounded-2xl bg-white p-5 sm:col-span-2 lg:col-span-1">
              <Quote className="absolute right-4 top-4 size-5 -scale-x-100 text-[#294898]/15" />
              {HOD_MESSAGE ? (
                <p className="pr-6 text-[15px] leading-relaxed text-slate-700">{HOD_MESSAGE}</p>
              ) : (
                <p className="pr-6 text-sm leading-relaxed text-slate-400">
                  A message from the head of department will appear here soon.
                </p>
              )}
            </blockquote>
          </div>
        </Reveal>
      </div>
    </section>
  );
}
