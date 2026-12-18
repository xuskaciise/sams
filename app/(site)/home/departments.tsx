import Image from "next/image";
import { Cpu, HardHat, Quote, UserRound, type LucideIcon } from "lucide-react";
import { Reveal } from "../reveal";

// The faculty's two departments and their heads. Until a head's `message`
// is supplied (the faculty is sending them) its slot shows a short
// "will appear here soon" line. `photo`/`name` null = not announced yet.
type Department = {
  key: string;
  icon: LucideIcon;
  name: string;
  text: string;
  head: { name: string | null; photo: string | null; message: string | null };
};

const DEPARTMENTS: Department[] = [
  {
    key: "computing",
    icon: Cpu,
    name: "Department of Computing",
    text: "Software, networks, cybersecurity and data — the skills behind Somalia's growing digital economy.",
    head: { name: null, photo: null, message: null },
  },
  {
    key: "civil",
    icon: HardHat,
    name: "Department of Civil Engineering",
    text: "Roads, bridges, water and sanitation — designing the infrastructure a rebuilding nation depends on.",
    head: { name: "Osman Abdi Kulane", photo: "/images/hod-civil.jpg", message: null },
  },
];

export function Departments() {
  return (
    <section id="departments" className="scroll-mt-24 border-t border-[#d4dcef] bg-white py-20 sm:py-24">
      <div className="mx-auto max-w-7xl px-4 sm:px-6 lg:px-8">
        <Reveal className="max-w-2xl">
          <p className="text-sm font-semibold text-[#2fa866]">Our departments</p>
          <h2 className="mt-2 font-[family-name:var(--font-display)] text-3xl font-bold tracking-tight text-[#1d3578] sm:text-[2.6rem] sm:leading-[1.1]">
            Two departments, one faculty.
          </h2>
          <p className="mt-4 text-[16px] leading-relaxed text-slate-600">
            The faculty is made up of Computing and Civil Engineering, each led by its own head of department.
          </p>
        </Reveal>

        <div className="mt-12 grid gap-6 lg:grid-cols-2">
          {DEPARTMENTS.map((d, i) => (
            <Reveal key={d.key} delay={i * 100}>
              <DepartmentCard d={d} />
            </Reveal>
          ))}
        </div>
      </div>
    </section>
  );
}

function DepartmentCard({ d }: { d: Department }) {
  const Icon = d.icon;
  const { head } = d;
  return (
    <article className="flex h-full flex-col overflow-hidden rounded-3xl border border-[#d4dcef] bg-white shadow-[0_24px_50px_-34px_rgba(41,72,152,0.45)]">
      <header className="flex items-start gap-4 bg-[#294898] px-7 py-6 text-white">
        <span className="grid size-12 shrink-0 place-items-center rounded-xl bg-white/12 ring-1 ring-white/20">
          <Icon className="size-6 text-[#73e89c]" />
        </span>
        <div>
          <h3 className="font-[family-name:var(--font-display)] text-xl font-bold leading-tight">{d.name}</h3>
          <p className="mt-1.5 text-sm leading-relaxed text-blue-50/85">{d.text}</p>
        </div>
      </header>

      <div className="flex flex-1 flex-col gap-6 p-7 sm:flex-row sm:items-start">
        <div className="relative mx-auto w-40 shrink-0 sm:mx-0 sm:w-44">
          <div className="absolute -bottom-2 -right-2 h-full w-full rounded-2xl bg-[#e9eef9]" />
          {head.photo ? (
            <Image
              src={head.photo}
              alt={head.name ?? "Head of department"}
              width={1254}
              height={1254}
              sizes="176px"
              className="relative aspect-[4/5] w-full rounded-2xl object-cover object-[50%_20%]"
            />
          ) : (
            <div className="relative grid aspect-[4/5] w-full place-items-center rounded-2xl border-2 border-dashed border-[#c7d2ec] bg-[#f3f6fc]">
              <UserRound className="size-14 text-[#294898]/25" />
            </div>
          )}
        </div>

        <div className="flex min-w-0 flex-1 flex-col text-center sm:text-left">
          <p className="text-xs font-semibold text-[#2fa866]">Head of Department</p>
          <p className="mt-1 font-[family-name:var(--font-display)] text-xl font-bold text-[#1d3578]">
            {head.name ?? "To be announced"}
          </p>
          <p className="text-sm text-slate-500">{d.name.replace("Department of ", "")}</p>

          <blockquote className="relative mt-5 flex-1 rounded-2xl bg-[#f3f6fc] p-5 text-left">
            <Quote className="absolute right-4 top-4 size-6 -scale-x-100 text-[#294898]/15" />
            {head.message ? (
              <p className="text-[15px] leading-relaxed text-slate-700">{head.message}</p>
            ) : (
              <p className="pr-8 text-sm leading-relaxed text-slate-400">
                A message from the head of department will appear here soon.
              </p>
            )}
          </blockquote>
        </div>
      </div>
    </article>
  );
}
