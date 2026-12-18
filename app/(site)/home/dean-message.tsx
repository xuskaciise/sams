"use client";

import Image from "next/image";
import { useEffect, useRef, useState } from "react";
import { BadgeCheck, GraduationCap, HardHat, Mail, Phone, Sparkle, X, type LucideIcon } from "lucide-react";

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
  const section = useRef<HTMLElement>(null);
  const stage = useRef<HTMLDivElement>(null);
  const [reading, setReading] = useState<Leader | null>(null);

  // Scroll-linked 3D: --p goes 0 -> 1 while the section scrolls past. At 0
  // the cards sit stacked and tipped back in 3D; at 1 they've spread apart
  // and stand up flat. The stage is sticky, so everything stays in view.
  useEffect(() => {
    const sec = section.current;
    const st = stage.current;
    if (!sec || !st) return;
    if (window.matchMedia("(prefers-reduced-motion: reduce)").matches) {
      st.style.setProperty("--p", "1");
      return;
    }
    let raf = 0;
    const update = () => {
      raf = 0;
      const r = sec.getBoundingClientRect();
      const travel = r.height - window.innerHeight;
      const raw = travel > 0 ? -r.top / travel : 1;
      const p = Math.min(1, Math.max(0, raw / 0.75));
      st.style.setProperty("--p", p.toFixed(3));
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

  useEffect(() => {
    if (!reading) return;
    const onKey = (e: KeyboardEvent) => e.key === "Escape" && setReading(null);
    window.addEventListener("keydown", onKey);
    return () => window.removeEventListener("keydown", onKey);
  }, [reading]);

  return (
    <section
      ref={section}
      data-cursor-dark
      className="relative bg-[radial-gradient(ellipse_at_50%_40%,#2f55b0_0%,#1d3578_48%,#142a62_100%)] text-white md:h-[200vh]"
    >
      <div className="relative overflow-hidden py-16 md:sticky md:top-[68px] md:flex md:h-[calc(100vh-68px)] md:flex-col md:justify-center md:py-6">
        <div className="pointer-events-none absolute inset-0 site-circuit-lines opacity-60" />
        <Sparkle className="pointer-events-none absolute left-[8%] top-[16%] size-8 fill-white text-white" />
        <Sparkle className="pointer-events-none absolute right-[9%] top-[62%] size-5 fill-[#73e89c] text-[#73e89c]" />
        <Sparkle className="pointer-events-none absolute bottom-[8%] left-[15%] size-4 fill-white/70 text-white/70" />

        <div className="relative mx-auto w-full max-w-4xl px-4 sm:px-6">
          <div className="text-center">
            <p className="text-sm font-semibold text-[#73e89c]">Faculty leadership</p>
            <h2 className="mt-1.5 font-[family-name:var(--font-display)] text-3xl font-bold tracking-tight sm:text-4xl">
              A word from the people who lead FECT
            </h2>
          </div>

          <div ref={stage} className="site-fan relative mt-10 md:mt-8 md:h-[480px] md:[perspective:1400px]">
            {LEADERS.map((l, i) => (
              <div key={l.key} className={`site-fan-card ${i === 0 ? "site-fan-a" : "site-fan-b"}`}>
                <LeaderCard l={l} onRead={() => setReading(l)} />
              </div>
            ))}
          </div>
        </div>
      </div>

      {reading && (
        <div
          role="dialog"
          aria-modal="true"
          aria-label={`Message from ${reading.name}`}
          onClick={() => setReading(null)}
          className="fixed inset-0 z-[60] grid place-items-center bg-[#0b1838]/70 p-4 backdrop-blur-sm"
        >
          <div
            onClick={(e) => e.stopPropagation()}
            className="relative max-h-[85dvh] w-full max-w-2xl overflow-y-auto rounded-3xl bg-white p-7 text-slate-700 shadow-2xl sm:p-9"
          >
            <button
              type="button"
              onClick={() => setReading(null)}
              aria-label="Close"
              className="absolute right-4 top-4 grid size-9 place-items-center rounded-full bg-[#f3f6fc] text-[#1d3578] hover:bg-[#e9eef9]"
            >
              <X className="size-4" />
            </button>
            <p className="text-sm font-semibold text-[#2fa866]">{reading.role}</p>
            <h3 className="mt-1 font-[family-name:var(--font-display)] text-2xl font-bold text-[#1d3578]">{reading.name}</h3>
            <p className="text-sm text-slate-500">{reading.title}</p>
            <div className="mt-5 space-y-3 text-[15.5px] leading-relaxed">
              {(reading.message ?? [reading.about ?? ""]).map((p) => (
                <p key={p.slice(0, 24)}>{p}</p>
              ))}
            </div>
          </div>
        </div>
      )}
    </section>
  );
}

function LeaderCard({ l, onRead }: { l: Leader; onRead: () => void }) {
  const RoleIcon = l.roleIcon;
  const text = l.message?.[0] ?? l.about ?? "";
  const hasMore = (l.message?.length ?? 0) > 1;

  return (
    <article className="site-fan-inner group relative grid grid-cols-[120px_1fr] overflow-visible rounded-[26px] border border-white/20 bg-gradient-to-br from-[#3359b4]/95 via-[#264a9f]/95 to-[#1d3578]/95 shadow-[0_40px_80px_-30px_rgba(5,15,45,0.85),inset_0_1px_0_rgba(255,255,255,0.18)] backdrop-blur-md sm:grid-cols-[190px_1fr]">
      {/* cut-out rises above the top edge */}
      <div className="relative">
        <div className="absolute inset-0" style={{ clipPath: "inset(-40% 0 0 0 round 0 0 0 26px)" }}>
          <Image
            src={l.cutout.src}
            alt={l.alt}
            width={l.cutout.width}
            height={l.cutout.height}
            sizes="200px"
            style={{ height: l.cutout.style.height, bottom: l.cutout.style.bottom }}
            className="absolute left-1/2 w-auto max-w-none -translate-x-1/2 drop-shadow-[0_20px_24px_rgba(5,15,45,0.55)] transition-transform duration-500 group-hover:-translate-y-1.5"
          />
        </div>
      </div>

      <div className="min-w-0 px-4 py-5 sm:px-6 sm:py-6">
        <span className="inline-flex items-center gap-1.5 rounded-full bg-white px-2.5 py-1 text-[11px] font-semibold text-[#294898]">
          <RoleIcon className="size-3.5" />
          {l.role}
        </span>
        <h3 className="mt-2 font-[family-name:var(--font-display)] text-lg font-bold leading-tight sm:text-[1.45rem]">
          {l.name}
          <BadgeCheck className="mb-0.5 ml-1.5 inline size-5 fill-white align-middle text-[#294898]" aria-label="Verified" />
        </h3>
        <p className="text-[12.5px] text-blue-100/80">{l.title}</p>
        <p className="mt-3 line-clamp-3 text-[14px] leading-relaxed text-blue-50/95">{text}</p>
        <div className="mt-3 flex flex-wrap items-center gap-2">
          {hasMore && (
            <button
              type="button"
              onClick={onRead}
              className="rounded-full bg-[#73e89c] px-3 py-1.5 text-[12.5px] font-semibold text-[#1d3578] transition-transform hover:-translate-y-0.5"
            >
              Read the full message
            </button>
          )}
          <a href={`mailto:${l.email}`} className="inline-flex items-center gap-1.5 rounded-full bg-white/10 px-3 py-1.5 text-[12.5px] font-medium text-white ring-1 ring-white/15 hover:bg-white/20">
            <Mail className="size-3.5 text-[#73e89c]" />
            {l.email}
          </a>
          <a href="tel:+252613999945" className="hidden items-center gap-1.5 rounded-full bg-white/10 px-3 py-1.5 text-[12.5px] font-medium text-white ring-1 ring-white/15 hover:bg-white/20 sm:inline-flex">
            <Phone className="size-3.5 text-[#73e89c]" />
            +252 61 3999945
          </a>
        </div>
      </div>
    </article>
  );
}
