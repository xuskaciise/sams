"use client";

import Image from "next/image";
import { useState } from "react";
import { ChevronDown, GraduationCap, HardHat, Mail, Phone, Quote, type LucideIcon } from "lucide-react";
import { Reveal } from "../reveal";
import { Tilt } from "../tilt";

// Faculty leadership: the Dean (whole faculty) and the Head of the Civil
// Engineering department, as two matching cards. The dean's message text is
// from siu.edu.so/faculty/FACULTY-OF-ENGINEERING. The HOD's message is being
// sent by the faculty; until then (null) the card shows `about` instead.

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
  /** Shown in the message box while there's no message yet. */
  about?: string;
  email: string;
  /** Background word behind the cut-out portrait. */
  word: string;
  /** Size/position of the cut-out inside the stage so heads come out alike. */
  cutout: { src: string; width: number; height: number; style: React.CSSProperties };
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
    email: "fect@siu.edu.so",
    word: "DEAN",
    cutout: { src: "/images/dean-cutout.webp", width: 1078, height: 1083, style: { height: "128%", bottom: "-28%" } },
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
    about:
      "Leads the Department of Civil Engineering and its five-year Bachelor of Civil Engineering — the labs, site visits and surveying camps, and the internships that connect students with construction firms, consulting engineers and government ministries.",
    email: "civil@siu.edu.so",
    word: "CIVIL",
    cutout: { src: "/images/hod-civil-cutout.webp", width: 948, height: 1228, style: { height: "104%", bottom: "-4%" } },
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
    <article className="flex h-full flex-col">
      {/* 3D portrait stage: stacked plates, a big word, and the cut-out
          portrait breaking out above the top of the frame. */}
      <Tilt className="rounded-[28px]" max={7}>
        <div className="relative aspect-[5/4.3] [transform-style:preserve-3d]">
          {/* stacked plates behind the frame */}
          <div className="absolute inset-x-6 bottom-6 top-[10%] rounded-[28px] bg-[#73e89c]/35 [transform:translateZ(-40px)_rotate(-3deg)]" />
          <div className="absolute inset-x-3 bottom-3 top-[13%] rounded-[28px] bg-[#9fb3e3]/60 [transform:translateZ(-20px)_rotate(2deg)]" />
          {/* frame */}
          <div className="absolute inset-x-0 bottom-0 top-[16%] overflow-hidden rounded-[28px] bg-gradient-to-br from-[#294898] via-[#22408a] to-[#1a2f6b] shadow-[0_40px_70px_-35px_rgba(29,53,120,0.8)]">
            <div className="site-circuit-lines absolute inset-0" />
            <div className="absolute -right-16 -top-16 size-64 rounded-full bg-[#73e89c]/25 blur-3xl" />
            <span className="absolute -right-2 top-3 select-none font-[family-name:var(--font-display)] text-[5.5rem] font-extrabold leading-none tracking-tight text-white/[0.06] sm:text-[7rem]">
              {l.word}
            </span>
          </div>
          {/* cut-out portrait: clipped only at the bottom so the head rises above the frame */}
          <div
            className="absolute inset-0 [transform:translateZ(35px)]"
            style={{ clipPath: "inset(-40% 0 0 0 round 0 0 28px 28px)" }}
          >
            <Image
              src={l.cutout.src}
              alt={l.alt}
              width={l.cutout.width}
              height={l.cutout.height}
              sizes="(min-width: 1024px) 520px, 90vw"
              style={l.cutout.style}
              className="absolute left-1/2 w-auto max-w-none -translate-x-1/2 drop-shadow-[0_25px_30px_rgba(15,30,70,0.45)]"
            />
            <div className="absolute inset-x-0 bottom-0 h-[38%] rounded-b-[28px] bg-gradient-to-t from-[#1a2f6b] via-[#1a2f6b]/70 to-transparent" />
          </div>
          {/* role chip and name, nearest layers */}
          <span className="absolute left-5 top-[19%] inline-flex items-center gap-1.5 rounded-full bg-white px-3 py-1.5 text-xs font-semibold text-[#294898] shadow-lg [transform:translateZ(70px)]">
            <RoleIcon className="size-3.5" />
            {l.role}
          </span>
          <div className="absolute inset-x-5 bottom-5 [transform:translateZ(60px)]">
            <h3 className="font-[family-name:var(--font-display)] text-2xl font-bold leading-tight text-white drop-shadow-[0_2px_8px_rgba(0,0,0,0.35)] sm:text-[1.7rem]">
              {l.name}
            </h3>
            <p className="mt-1 text-sm text-blue-50/90">{l.title}</p>
          </div>
        </div>
      </Tilt>

      {/* message */}
      <blockquote className="relative mt-5 flex-1 rounded-3xl border border-[#d4dcef] bg-white p-6">
        <Quote className="absolute right-5 top-5 size-6 -scale-x-100 text-[#294898]/15" />
        {first ? (
          <div className="space-y-3 pr-6 text-[15px] leading-relaxed text-slate-700">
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
          <p className="pr-6 text-[15px] leading-relaxed text-slate-700">{l.about}</p>
        )}
        {(
          <div className="mt-5 flex flex-wrap gap-2 border-t border-[#e3e9f5] pt-4">
            <a href={`mailto:${l.email}`} className="inline-flex items-center gap-1.5 rounded-full bg-[#f3f6fc] px-3 py-1.5 text-[13px] font-medium text-[#1d3578] transition-colors hover:bg-[#e9eef9]">
              <Mail className="size-3.5 text-[#2fa866]" />
              {l.email}
            </a>
            <a href="tel:+252613999945" className="inline-flex items-center gap-1.5 rounded-full bg-[#f3f6fc] px-3 py-1.5 text-[13px] font-medium text-[#1d3578] transition-colors hover:bg-[#e9eef9]">
              <Phone className="size-3.5 text-[#2fa866]" />
              +252 61 3999945
            </a>
          </div>
        )}
      </blockquote>
    </article>
  );
}
