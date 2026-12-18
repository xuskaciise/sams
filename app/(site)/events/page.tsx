import type { Metadata } from "next";
import Image from "next/image";
import Link from "next/link";
import {
  ArrowUpRight,
  CalendarDays,
  Clock,
  Dumbbell,
  Gamepad2,
  Handshake,
  MapPin,
  Mic2,
  Music,
  Palette,
  PartyPopper,
  Presentation,
  Rocket,
  Store,
  Trophy,
  Utensils,
  Volleyball,
  type LucideIcon,
} from "lucide-react";
import { Reveal } from "../reveal";
import { CtaBand, IconBadge, PageHero } from "../site-ui";

export const metadata: Metadata = { title: "Events" };

type Ev = { icon: LucideIcon; title: string; date: string; time: string; place: string; text: string };

const SPORTS: Ev[] = [
  { icon: Trophy, title: "Inter-Faculty Football League", date: "Every Thursday", time: "4:00 PM", place: "University pitch", text: "FECT's teams take on every faculty in a season-long league. Finals in May." },
  { icon: Volleyball, title: "Basketball 3×3 Cup", date: "March", time: "3:30 PM", place: "Indoor court", text: "Fast, three-a-side games — sign up as a team of four." },
  { icon: Gamepad2, title: "FECT E-Sports Night", date: "Monthly", time: "6:00 PM", place: "Computer labs", text: "FIFA and strategy-game brackets, live on the big screen." },
  { icon: Dumbbell, title: "Fun Run & Fitness Day", date: "April", time: "7:00 AM", place: "Main campus", text: "A 5 km run for students and staff, followed by a healthy breakfast." },
];

const EXPO: Ev[] = [
  { icon: Presentation, title: "Final-Year Project Showcase", date: "June", time: "9:00 AM", place: "Main hall", text: "Graduating students demo their systems to lecturers, industry and families." },
  { icon: Rocket, title: "Startup Pitch Day", date: "February", time: "10:00 AM", place: "Auditorium", text: "Five minutes, one idea, a panel of investors and business leaders." },
  { icon: Handshake, title: "Careers & Internship Fair", date: "October", time: "9:00 AM", place: "Main hall", text: "Meet companies hiring FECT graduates and interns." },
];

const CULTURE: Ev[] = [
  { icon: Palette, title: "Somali Heritage Day", date: "1 July", time: "10:00 AM", place: "Campus square", text: "Traditional dress, crafts, food and the stories that shaped us." },
  { icon: Mic2, title: "Poetry & Debate Night", date: "Quarterly", time: "5:00 PM", place: "Auditorium", text: "Gabay, spoken word and student debates on technology and society." },
  { icon: Utensils, title: "International Food Fair", date: "November", time: "12:00 PM", place: "Campus square", text: "Dishes from every region and community on campus." },
  { icon: Music, title: "Graduation Celebration", date: "July", time: "4:00 PM", place: "Main hall", text: "Music, family and the proudest moment of the year." },
];

const SECTIONS = [
  { id: "sports", label: "Sports", icon: Trophy },
  { id: "expo", label: "Expo", icon: Store },
  { id: "culture", label: "Culture", icon: Palette },
];

export default function EventsPage() {
  return (
    <>
      <PageHero
        icon={PartyPopper}
        eyebrow="Events"
        title="Where the faculty"
        highlight="comes together."
        text="Sports that build teams, expos that launch ideas and cultural days that celebrate who we are."
      >
        <div className="mt-8 flex flex-wrap gap-3">
          {SECTIONS.map((s) => (
            <a
              key={s.id}
              href={`#${s.id}`}
              className="inline-flex items-center gap-2 rounded-full border border-slate-200 bg-white px-5 py-2.5 text-sm font-semibold text-slate-700 shadow-sm transition-all hover:-translate-y-0.5 hover:border-[#204788]/40 hover:text-[#163563]"
            >
              <s.icon className="size-4 text-[#2fa866]" />
              {s.label}
            </a>
          ))}
        </div>
      </PageHero>

      {/* Sports */}
      <EventSection
        id="sports"
        icon={Trophy}
        tone="blue"
        eyebrow="Sports"
        title="Play hard, play together"
        text="Leagues, tournaments and fitness days for every level."
        events={SPORTS}
      />

      {/* Expo */}
      <section id="expo" className="scroll-mt-24 bg-[#f4f7fc] py-20">
        <div className="mx-auto max-w-7xl px-4 sm:px-6 lg:px-8">
          <SectionTitle icon={Store} tone="green" eyebrow="Expo" title="Ideas on display" text="Showcases where students meet customers, investors and employers." />

          <Reveal className="mt-10">
            <div className="grid overflow-hidden rounded-3xl border border-slate-200 bg-white shadow-xl shadow-[#163563]/10 lg:grid-cols-2">
              <div className="relative min-h-72">
                <Image src="/images/fectify-3D.jpg" alt="THE FECT Commerce Expo" fill sizes="(min-width: 1024px) 50vw, 100vw" className="object-cover" />
                <div className="absolute left-5 top-5 rounded-2xl bg-white/95 px-4 py-3 text-center shadow-lg">
                  <span className="block text-xs font-bold text-[#2fa866]">JAN</span>
                  <span className="block text-3xl font-bold leading-none text-[#163563]">7</span>
                  <span className="block text-[11px] text-slate-500">2027</span>
                </div>
              </div>
              <div className="flex flex-col p-8 sm:p-10">
                <span className="w-fit rounded-full bg-emerald-50 px-3 py-1 text-xs font-bold text-emerald-700">Flagship event</span>
                <h3 className="mt-4 text-3xl font-bold tracking-tight">THE FECT Commerce Expo 2027</h3>
                <p className="mt-3 text-sm leading-relaxed text-slate-600">
                  Student startups run live stalls, pitch products and take real orders, while business
                  partners exhibit and scout talent. Last year: 1,500+ visitors, 60+ exhibitors and 100+ deals started.
                </p>
                <div className="mt-6 grid gap-3 text-sm text-slate-700 sm:grid-cols-2">
                  <span className="flex items-center gap-2"><CalendarDays className="size-4 text-[#204788]" />7 January 2027</span>
                  <span className="flex items-center gap-2"><Clock className="size-4 text-[#204788]" />From 9:00 AM</span>
                  <span className="flex items-center gap-2"><MapPin className="size-4 text-[#204788]" />SIU main campus</span>
                  <span className="flex items-center gap-2"><Store className="size-4 text-[#204788]" />60+ stalls</span>
                </div>
                <div className="mt-auto flex flex-wrap gap-3 pt-8">
                  <Link
                    href="/e/the-fect-commerce-expo-2027"
                    className="inline-flex items-center gap-2 rounded-full bg-[#163563] px-5 py-3 text-sm font-semibold text-white shadow-lg shadow-[#163563]/20 transition-transform hover:-translate-y-0.5"
                  >
                    Event page
                    <ArrowUpRight className="size-4" />
                  </Link>
                  <Link
                    href="/flashback-2026"
                    className="inline-flex items-center gap-2 rounded-full border border-slate-300 px-5 py-3 text-sm font-semibold text-slate-800 transition-colors hover:border-[#204788]/40"
                  >
                    Flashback 2026
                  </Link>
                </div>
              </div>
            </div>
          </Reveal>

          <div className="mt-10 grid gap-4 md:grid-cols-3">
            {[
              { src: "/images/Dhalaal.jpg", label: "Dhalaal Naturals" },
              { src: "/images/Digital-marketing.jpg", label: "Digital marketing" },
              { src: "/images/Untitled.jpg", label: "Student stalls" },
            ].map((p, i) => (
              <Reveal key={p.src} delay={i * 90}>
                <div className="group relative aspect-[4/3] overflow-hidden rounded-2xl">
                  <Image src={p.src} alt={p.label} fill sizes="(min-width: 768px) 33vw, 100vw" className="object-cover transition-transform duration-700 group-hover:scale-105" />
                  <div className="absolute inset-0 bg-gradient-to-t from-black/60 to-transparent" />
                  <span className="absolute bottom-3 left-4 text-sm font-semibold text-white">{p.label}</span>
                </div>
              </Reveal>
            ))}
          </div>

          <EventList events={EXPO} />
        </div>
      </section>

      {/* Culture */}
      <EventSection
        id="culture"
        icon={Palette}
        tone="amber"
        eyebrow="Culture"
        title="Celebrate who we are"
        text="Heritage, arts and community — the moments that make campus home."
        events={CULTURE}
      />

      <CtaBand
        title="Organising an event?"
        text="Event teams plan content, share tasks and publish their own landing page from SAMS."
        primary={{ label: "Sign in to SAMS", href: "/login" }}
        secondary={{ label: "Back to home", href: "/home" }}
      />
    </>
  );
}

function SectionTitle({
  icon,
  tone,
  eyebrow,
  title,
  text,
}: {
  icon: LucideIcon;
  tone: "blue" | "green" | "amber";
  eyebrow: string;
  title: string;
  text: string;
}) {
  return (
    <Reveal className="flex items-start gap-4">
      <IconBadge icon={icon} tone={tone} size="lg" />
      <div>
        <span className="text-xs font-semibold uppercase tracking-[0.18em] text-[#2fa866]">{eyebrow}</span>
        <h2 className="mt-1 text-3xl font-bold tracking-tight">{title}</h2>
        <p className="mt-2 text-slate-600">{text}</p>
      </div>
    </Reveal>
  );
}

function EventSection(props: {
  id: string;
  icon: LucideIcon;
  tone: "blue" | "green" | "amber";
  eyebrow: string;
  title: string;
  text: string;
  events: Ev[];
}) {
  return (
    <section id={props.id} className="mx-auto max-w-7xl scroll-mt-24 px-4 py-20 sm:px-6 lg:px-8">
      <SectionTitle {...props} />
      <EventList events={props.events} />
    </section>
  );
}

function EventList({ events }: { events: Ev[] }) {
  return (
    <div className="mt-10 grid gap-5 sm:grid-cols-2">
      {events.map((e, i) => (
        <Reveal key={e.title} delay={(i % 2) * 90}>
          <article className="group flex h-full gap-5 rounded-2xl border border-slate-200 bg-white p-6 shadow-sm transition-all hover:-translate-y-1 hover:shadow-xl hover:shadow-[#163563]/10">
            <span className="grid size-14 shrink-0 place-items-center rounded-2xl bg-gradient-to-br from-[#163563] to-[#204788] text-white shadow-lg shadow-[#163563]/20">
              <e.icon className="size-6" />
            </span>
            <div className="min-w-0">
              <h3 className="text-lg font-semibold text-slate-900">{e.title}</h3>
              <p className="mt-1.5 text-sm leading-relaxed text-slate-600">{e.text}</p>
              <div className="mt-4 flex flex-wrap gap-x-4 gap-y-1.5 text-xs font-medium text-slate-500">
                <span className="flex items-center gap-1.5"><CalendarDays className="size-3.5 text-[#2fa866]" />{e.date}</span>
                <span className="flex items-center gap-1.5"><Clock className="size-3.5 text-[#2fa866]" />{e.time}</span>
                <span className="flex items-center gap-1.5"><MapPin className="size-3.5 text-[#2fa866]" />{e.place}</span>
              </div>
            </div>
          </article>
        </Reveal>
      ))}
    </div>
  );
}
