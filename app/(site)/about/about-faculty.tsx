import {
  ArrowUpRight,
  Award,
  BookOpen,
  CalendarRange,
  CheckCircle2,
  Clock,
  Compass,
  Eye,
  FileText,
  HardHat,
  HeartHandshake,
  Languages,
  Layers,
  Lightbulb,
  Mail,
  Phone,
  Scale,
  ShieldCheck,
  Target,
  Users,
  type LucideIcon,
} from "lucide-react";
import { Reveal } from "../reveal";

// Faculty information — text from siu.edu.so/faculty/FACULTY-OF-ENGINEERING.

const VALUES: { icon: LucideIcon; name: string; text: string }[] = [
  { icon: Award, name: "Excellence", text: "A continuous pursuit of academic and professional distinction." },
  { icon: ShieldCheck, name: "Integrity", text: "Honesty and accountability in personal and institutional conduct." },
  { icon: Scale, name: "Ethics", text: "Upholding professional standards and respecting intellectual property." },
  { icon: Users, name: "Teamwork", text: "Collaboration across departments, disciplines and partners." },
  { icon: Lightbulb, name: "Innovation", text: "Creativity and initiative in teaching, research and practice." },
  { icon: Compass, name: "Leadership", text: "Developing the individual strengths of students and staff alike." },
  { icon: HeartHandshake, name: "Social responsibility", text: "Serving the community and contributing to national development." },
];

const GOALS = [
  "Equip students with a rigorous scientific, technical and practical foundation in their chosen engineering discipline.",
  "Graduate professionals who meet the requirements of the local, regional and international labour market.",
  "Supply national institutions and the private sector with qualified specialists able to analyse and solve discipline-specific problems independently.",
  "Advance applied research that responds to Somalia's priorities in infrastructure development.",
  "Provide technical consultancy, training and community services that support public and private institutions.",
  "Foster innovation and entrepreneurship so that graduates create employment, not only seek it.",
  "Instil professional ethics, integrity and social responsibility in every programme of study.",
];

const PROGRAMME_FACTS: { icon: LucideIcon; value: string; label: string }[] = [
  { icon: Clock, value: "5", label: "years" },
  { icon: CalendarRange, value: "10", label: "semesters" },
  { icon: Layers, value: "213", label: "credit hours" },
  { icon: BookOpen, value: "64", label: "courses" },
  { icon: Languages, value: "English", label: "language" },
];

const ENTRY = [
  "A Somali Secondary School Certificate or a recognised equivalent, with a minimum average set by the University each year.",
  "A satisfactory background in mathematics and physics.",
  "A completed application form with all certified supporting documents, submitted to Admission and Registration.",
  "Successful completion of the placement examination and interview, where applicable.",
];

const DOCUMENTS = [
  "Original and certified copy of the secondary school certificate and transcript",
  "Copy of national identity document or passport",
  "Recent passport-size photographs",
  "Completed application form and the application fee",
  "Transfer students: official transcript and course descriptions",
];

export function AboutFaculty() {
  return (
    <section id="overview" className="scroll-mt-24 bg-[#f3f6fc] py-20 sm:py-24">
      <div className="mx-auto max-w-7xl px-4 sm:px-6 lg:px-8">
        <Reveal className="max-w-3xl">
          <p className="text-sm font-semibold text-[#2fa866]">About the faculty</p>
          <h2 className="mt-2 font-[family-name:var(--font-display)] text-3xl font-bold tracking-tight text-[#1d3578] sm:text-[2.6rem] sm:leading-[1.1]">
            Educating the engineers Somalia&apos;s reconstruction depends on.
          </h2>
          <p className="mt-5 text-[16px] leading-relaxed text-slate-600">
            Teaching is delivered by qualified academic staff and experienced industry practitioners, supported by
            modern laboratories and project-based coursework. Every programme combines a strong scientific
            foundation with hands-on practice, professional ethics and a compulsory industry internship — so
            graduates are ready to contribute from their first week at work.
          </p>
        </Reveal>

        {/* Mission & vision */}
        <div id="mission" className="mt-12 grid scroll-mt-28 gap-5 lg:grid-cols-[1.15fr_1fr]">
          <Reveal>
            <article className="relative h-full overflow-hidden rounded-3xl bg-[#294898] p-8 text-white sm:p-10">
              <div className="pointer-events-none absolute -right-16 -top-16 size-56 rounded-full border-[28px] border-white/5" />
              <Target className="size-8 text-[#73e89c]" />
              <h3 className="mt-5 font-[family-name:var(--font-display)] text-2xl font-bold">Mission</h3>
              <p className="mt-3 max-w-xl text-[16px] leading-relaxed text-blue-50/90">
                To prepare competent, ethical and innovative engineering specialists by providing quality academic
                programmes, a well-equipped learning environment, and applied research and consultancy that address
                real national needs — delivered in line with recognised standards of academic quality and
                professional conduct.
              </p>
            </article>
          </Reveal>
          <Reveal delay={100}>
            <article className="h-full rounded-3xl border-2 border-[#294898]/15 bg-white p-8 sm:p-10">
              <Eye className="size-8 text-[#294898]" />
              <h3 className="mt-5 font-[family-name:var(--font-display)] text-2xl font-bold text-[#1d3578]">Vision</h3>
              <p className="mt-3 text-[16px] leading-relaxed text-slate-600">
                To be a leading faculty of engineering in Somalia, recognised for the quality of its graduates, the
                relevance of its research, and its contribution to national development.
              </p>
            </article>
          </Reveal>
        </div>

        {/* Core values */}
        <div id="values" className="mt-16 grid scroll-mt-28 gap-4 sm:grid-cols-2 lg:grid-cols-4">
          <Reveal>
            <div className="flex h-full flex-col justify-end rounded-2xl bg-[#1d3578] p-6 text-white">
              <h3 className="font-[family-name:var(--font-display)] text-2xl font-bold">Core values</h3>
              <p className="mt-2 text-sm leading-relaxed text-blue-100/85">
                The principles that guide teaching, research and service in the faculty.
              </p>
            </div>
          </Reveal>
          {VALUES.map((v, i) => (
            <Reveal key={v.name} delay={((i + 1) % 4) * 70}>
              <div className="group h-full rounded-2xl border border-[#d4dcef] bg-white p-5 transition-colors hover:border-[#294898]/40">
                <span className="grid size-11 place-items-center rounded-xl bg-[#e9eef9] text-[#294898] transition-colors group-hover:bg-[#294898] group-hover:text-white">
                  <v.icon className="size-5" />
                </span>
                <p className="mt-4 font-semibold text-[#1d3578]">{v.name}</p>
                <p className="mt-1 text-sm leading-relaxed text-slate-600">{v.text}</p>
              </div>
            </Reveal>
          ))}
        </div>

        {/* Goals */}
        <div id="goals" className="mt-16 grid scroll-mt-28 gap-10 lg:grid-cols-[320px_1fr]">
          <Reveal>
            <h3 className="font-[family-name:var(--font-display)] text-2xl font-bold text-[#1d3578]">Our goals</h3>
            <p className="mt-2 text-sm leading-relaxed text-slate-500">
              The strategic priorities that direct the faculty&apos;s work in the years ahead.
            </p>
          </Reveal>
          <ol className="grid gap-x-8 sm:grid-cols-2">
            {GOALS.map((g, i) => (
              <Reveal key={g.slice(0, 24)} delay={(i % 2) * 70}>
                <li className="flex gap-4 border-t border-[#d4dcef] py-4">
                  <span className="font-[family-name:var(--font-display)] text-xl font-bold text-[#294898]/35">
                    {i + 1}
                  </span>
                  <span className="text-[15px] leading-relaxed text-slate-700">{g}</span>
                </li>
              </Reveal>
            ))}
          </ol>
        </div>

        {/* Programme + admission */}
        <div id="programmes" className="mt-16 grid scroll-mt-28 items-start gap-5 lg:grid-cols-[1.1fr_1fr]">
          <Reveal>
            <article className="overflow-hidden rounded-3xl border border-[#d4dcef] bg-white">
              <div className="flex items-center gap-4 border-b border-[#d4dcef] bg-[#e9eef9] px-7 py-5">
                <span className="grid size-12 place-items-center rounded-xl bg-[#294898] text-white">
                  <HardHat className="size-6" />
                </span>
                <div>
                  <p className="text-xs font-medium text-slate-500">Department of Civil Engineering</p>
                  <h3 className="font-[family-name:var(--font-display)] text-xl font-bold text-[#1d3578]">
                    Bachelor of Civil Engineering
                  </h3>
                </div>
              </div>
              <div className="p-7">
                <p className="text-[15px] leading-relaxed text-slate-600">
                  Prepares engineers who can plan, analyse, design, construct, operate and maintain the buildings,
                  roads, bridges, water and sanitation systems and other infrastructure that Somalia&apos;s
                  reconstruction and urbanisation depend on.
                </p>
                <dl className="mt-6 grid grid-cols-2 gap-3 sm:grid-cols-5">
                  {PROGRAMME_FACTS.map((f) => (
                    <div key={f.label} className="rounded-xl bg-[#f3f6fc] px-3 py-3">
                      <f.icon className="size-4 text-[#2fa866]" />
                      <dt className="mt-2 font-[family-name:var(--font-display)] text-lg font-bold text-[#1d3578]">{f.value}</dt>
                      <dd className="text-xs text-slate-500">{f.label}</dd>
                    </div>
                  ))}
                </dl>
                <a
                  href="https://siu.edu.so/faculty/FACULTY-OF-ENGINEERING/programmes/bachelor-of-science-in-civil-engineering"
                  target="_blank"
                  rel="noopener noreferrer"
                  className="mt-6 inline-flex items-center gap-1.5 rounded-xl bg-[#294898] px-5 py-3 text-sm font-semibold text-white shadow-[0_3px_0_0_#1d3578] transition-transform hover:-translate-y-0.5"
                >
                  Programme details on siu.edu.so
                  <ArrowUpRight className="size-4" />
                </a>
              </div>
            </article>
          </Reveal>

          <Reveal delay={100}>
            <article className="h-full rounded-3xl border border-[#d4dcef] bg-white p-7">
              <h3 className="font-[family-name:var(--font-display)] text-xl font-bold text-[#1d3578]">How to apply</h3>
              <p className="mt-4 text-sm font-semibold text-slate-800">Entry criteria</p>
              <ul className="mt-2 space-y-2">
                {ENTRY.map((e) => (
                  <li key={e.slice(0, 20)} className="flex gap-2.5 text-sm leading-relaxed text-slate-600">
                    <CheckCircle2 className="mt-0.5 size-4 shrink-0 text-[#2fa866]" />
                    {e}
                  </li>
                ))}
              </ul>
              <p className="mt-5 text-sm font-semibold text-slate-800">Documents to bring</p>
              <ul className="mt-2 space-y-2">
                {DOCUMENTS.map((d) => (
                  <li key={d.slice(0, 20)} className="flex gap-2.5 text-sm leading-relaxed text-slate-600">
                    <FileText className="mt-0.5 size-4 shrink-0 text-[#294898]" />
                    {d}
                  </li>
                ))}
              </ul>
              <div className="mt-6 flex flex-wrap gap-2 border-t border-[#d4dcef] pt-5">
                <a href="mailto:fect@siu.edu.so" className="inline-flex items-center gap-2 rounded-full bg-[#e9eef9] px-4 py-2 text-sm font-medium text-[#1d3578]">
                  <Mail className="size-4 text-[#294898]" />
                  fect@siu.edu.so
                </a>
                <a href="tel:+252613999945" className="inline-flex items-center gap-2 rounded-full bg-[#e9eef9] px-4 py-2 text-sm font-medium text-[#1d3578]">
                  <Phone className="size-4 text-[#294898]" />
                  +252 61 3999945
                </a>
              </div>
            </article>
          </Reveal>
        </div>
      </div>
    </section>
  );
}
