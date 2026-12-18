import type { Metadata } from "next";
import { BrainCircuit, Briefcase, Code2, Database, LibraryBig, Network, Upload, Wifi } from "lucide-react";
import { Reveal } from "../reveal";
import { CtaBand, IconBadge, PageHero, SectionHeading } from "../site-ui";
import { Repository } from "./repository";

export const metadata: Metadata = { title: "Research Repositories" };

const areas = [
  { icon: BrainCircuit, tone: "violet" as const, name: "Data & AI", text: "Machine learning, NLP for Somali, analytics." },
  { icon: Network, tone: "blue" as const, name: "Networks & Security", text: "Campus networks, cybersecurity, wireless." },
  { icon: Wifi, tone: "cyan" as const, name: "IoT", text: "Sensors, agriculture, environment, smart campus." },
  { icon: Code2, tone: "green" as const, name: "Software", text: "Web and mobile systems for real organisations." },
  { icon: Briefcase, tone: "amber" as const, name: "Digital Business", text: "E-commerce, fintech and digital adoption." },
];

const counts = [
  { icon: LibraryBig, value: "150+", label: "Final-year theses" },
  { icon: Database, value: "20+", label: "Open datasets" },
  { icon: Code2, value: "60+", label: "Code repositories" },
];

export default function ResearchPage() {
  return (
    <>
      <PageHero
        icon={LibraryBig}
        eyebrow="Research Repositories"
        title="Every project,"
        highlight="searchable and shared."
        text="Theses, papers, datasets and source code from FECT students and staff — so the next idea starts from the last one, not from zero."
      >
        <div className="mt-8 grid max-w-2xl gap-3 sm:grid-cols-3">
          {counts.map((c) => (
            <div key={c.label} className="flex items-center gap-3 rounded-2xl border border-slate-200 bg-white/80 p-4 shadow-sm backdrop-blur">
              <c.icon className="size-5 text-[#294898]" />
              <div>
                <p className="text-xl font-bold text-[#1d3578]">{c.value}</p>
                <p className="text-xs text-slate-500">{c.label}</p>
              </div>
            </div>
          ))}
        </div>
      </PageHero>

      <section className="mx-auto grid max-w-7xl gap-10 px-4 py-14 sm:px-6 lg:grid-cols-[1fr_300px] lg:px-8">
        <Repository />

        <aside className="space-y-5 lg:sticky lg:top-24 lg:self-start">
          <Reveal>
            <div className="rounded-2xl border border-slate-200 bg-white p-5">
              <h3 className="text-sm font-semibold">Research areas</h3>
              <ul className="mt-4 space-y-4">
                {areas.map((a) => (
                  <li key={a.name} className="flex gap-3">
                    <IconBadge icon={a.icon} tone={a.tone} />
                    <div>
                      <p className="text-sm font-semibold">{a.name}</p>
                      <p className="text-xs text-slate-500">{a.text}</p>
                    </div>
                  </li>
                ))}
              </ul>
            </div>
          </Reveal>
          <Reveal delay={100}>
            <div className="rounded-2xl bg-gradient-to-br from-[#1d3578] to-[#294898] p-5 text-white">
              <Upload className="size-6 text-[#73e89c]" />
              <h3 className="mt-3 font-semibold">Submit your project</h3>
              <p className="mt-1 text-sm text-blue-100">
                Finished your thesis? Share it with your supervisor&apos;s approval so future students can build on it.
              </p>
            </div>
          </Reveal>
        </aside>
      </section>

      <section className="bg-[#f3f6fc] py-16">
        <div className="mx-auto max-w-7xl px-4 sm:px-6 lg:px-8">
          <SectionHeading
            center
            eyebrow="Open by default"
            title="Research that stays useful"
            text="Every entry lists who made it, when, and what it can be reused for — data and code included where possible."
          />
        </div>
      </section>

      <CtaBand
        title="Supervising a project?"
        text="Lecturers and students sign in to SAMS to manage coursework, assessments and results."
        primary={{ label: "Sign in to SAMS", href: "/login" }}
        secondary={{ label: "Virtual Labs", href: "/labs" }}
      />
    </>
  );
}
