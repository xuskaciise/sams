"use client";

import Image from "next/image";
import { useEffect, useRef, useState } from "react";
import { BadgeCheck, ChevronDown, GraduationCap, HardHat, Mail, Phone, Sparkle, type LucideIcon } from "lucide-react";
import { Reveal } from "../reveal";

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
  const stack = useRef<HTMLDivElement>(null);

  // As the next card slides up over a stuck card, the stuck one sinks back:
  // a little smaller, a little darker. Pure presentation, rAF-throttled.
  useEffect(() => {
    const root = stack.current;
    if (!root) return;
    if (window.matchMedia("(prefers-reduced-motion: reduce)").matches) return;
    let raf = 0;
    const update = () => {
      raf = 0;
      const items = Array.from(root.querySelectorAll<HTMLElement>("[data-stack-card]"));
      items.forEach((el, i) => {
        const next = items[i + 1];
        let p = 0;
        if (next) {
          const a = el.getBoundingClientRect();
          const b = next.getBoundingClientRect();
          p = Math.min(1, Math.max(0, (a.bottom - b.top) / a.height));
        }
        el.style.setProperty("--sink", String(p));
      });
    };
    const onScroll = () => {
      if (!raf) raf = requestAnimationFrame(update);
    };
    update();
    window.addEventListener("scroll", onScroll, { passive: true });
    window.addEventListener("resize", onScroll);
    return () => {
      cancelAnimationFrame(raf);
      window.removeEventListener("scroll", onScroll);
      window.removeEventListener("resize", onScroll);
    };
  }, []);

  return (
    <section className="relative overflow-x-clip bg-[radial-gradient(ellipse_at_50%_35%,#2f55b0_0%,#1d3578_45%,#142a62_100%)] py-20 text-white sm:py-28">
      <div className="pointer-events-none absolute inset-0 site-circuit-lines opacity-60" />
      <Sparkle className="pointer-events-none absolute left-[8%] top-[18%] size-8 fill-white text-white opacity-90" />
      <Sparkle className="pointer-events-none absolute right-[10%] top-[55%] size-5 fill-[#73e89c] text-[#73e89c]" />
      <Sparkle className="pointer-events-none absolute bottom-[10%] left-[14%] size-4 fill-white/70 text-white/70" />

      <div className="relative mx-auto max-w-5xl px-4 sm:px-6 lg:px-8">
        <Reveal className="text-center">
          <p className="text-sm font-semibold text-[#73e89c]">Faculty leadership</p>
          <h2 className="mt-2 font-[family-name:var(--font-display)] text-3xl font-bold tracking-tight sm:text-[2.6rem]">
            A word from the people who lead FECT
          </h2>
          <p className="mx-auto mt-3 max-w-xl text-[15px] text-blue-100/80">
            The dean of the faculty and the head of Civil Engineering.
          </p>
        </Reveal>

        <div ref={stack} className="mt-16 sm:mt-24 md:pb-[28vh]">
          {LEADERS.map((l, i) => (
            <div
              key={l.key}
              data-stack-card
              className={`md:sticky ${i < LEADERS.length - 1 ? "mb-14 md:mb-[22vh]" : ""}`}
              style={{ top: `${120 + i * 26}px` }}
            >
              <LeaderCard l={l} index={i} />
            </div>
          ))}
        </div>
      </div>
    </section>
  );
}

function LeaderCard({ l, index }: { l: Leader; index: number }) {
  const [open, setOpen] = useState(false);
  const RoleIcon = l.roleIcon;
  const [first, ...rest] = l.message ?? [];
  const tilt = index % 2 === 0 ? "-2.2deg" : "2deg";

  return (
    <article
      style={{ ["--tilt" as string]: tilt }}
      className="site-stack-card group relative grid rounded-[30px] border border-white/20 bg-gradient-to-br from-[#3359b4]/95 via-[#264a9f]/95 to-[#1d3578]/95 shadow-[0_40px_80px_-30px_rgba(5,15,45,0.8),inset_0_1px_0_rgba(255,255,255,0.18)] backdrop-blur-md md:grid-cols-[300px_1fr]"
    >
      {/* portrait: cut-out rises above the card's top edge */}
      <div className="relative h-64 md:h-auto md:min-h-[300px]">
        <div className="absolute inset-0" style={{ clipPath: "inset(-45% 0 0 0 round 0 0 30px 30px)" }}>
          <Image
            src={l.cutout.src}
            alt={l.alt}
            width={l.cutout.width}
            height={l.cutout.height}
            sizes="320px"
            style={{ height: l.cutout.style.height, bottom: l.cutout.style.bottom }}
            className="absolute left-1/2 w-auto max-w-none -translate-x-1/2 drop-shadow-[0_25px_30px_rgba(5,15,45,0.55)] transition-transform duration-500 group-hover:-translate-y-2"
          />
        </div>
        <span className="absolute left-5 top-5 inline-flex items-center gap-1.5 rounded-full bg-white px-3 py-1.5 text-xs font-semibold text-[#294898] shadow-lg">
          <RoleIcon className="size-3.5" />
          {l.role}
        </span>
      </div>

      <div className="p-6 sm:p-8 md:pl-2">
        <h3 className="font-[family-name:var(--font-display)] text-2xl font-bold leading-tight sm:text-[1.75rem]">
          {l.name}
          <BadgeCheck className="mb-1 ml-2 inline size-6 fill-white align-middle text-[#294898]" aria-label="Verified" />
        </h3>
        <p className="mt-1 text-sm text-blue-100/80">{l.title}</p>

        <div className="mt-5 space-y-3 text-[15px] leading-relaxed text-blue-50/95">
          <p>{first ?? l.about}</p>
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
                className="inline-flex items-center gap-1 text-[13px] font-semibold text-[#73e89c] hover:underline"
              >
                {open ? "Show less" : "Read the full message"}
                <ChevronDown className={`size-4 transition-transform duration-300 ${open ? "rotate-180" : ""}`} />
              </button>
            </>
          )}
        </div>

        <div className="mt-6 flex flex-wrap gap-2 border-t border-white/15 pt-5">
          <a href={`mailto:${l.email}`} className="inline-flex items-center gap-1.5 rounded-full bg-white/10 px-3 py-1.5 text-[13px] font-medium text-white ring-1 ring-white/15 transition-colors hover:bg-white/20">
            <Mail className="size-3.5 text-[#73e89c]" />
            {l.email}
          </a>
          <a href="tel:+252613999945" className="inline-flex items-center gap-1.5 rounded-full bg-white/10 px-3 py-1.5 text-[13px] font-medium text-white ring-1 ring-white/15 transition-colors hover:bg-white/20">
            <Phone className="size-3.5 text-[#73e89c]" />
            +252 61 3999945
          </a>
        </div>
      </div>
    </article>
  );
}
