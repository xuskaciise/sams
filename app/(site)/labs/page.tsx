import type { Metadata } from "next";
import { FlaskConical, LogIn, MousePointerClick, Rocket } from "lucide-react";
import { Reveal } from "../reveal";
import { CtaBand, IconBadge, PageHero, SectionHeading } from "../site-ui";
import { LabsGrid } from "./labs-grid";

export const metadata: Metadata = { title: "Virtual Labs" };

const steps = [
  { icon: LogIn, title: "Sign in", text: "Use your SAMS student ID — the same account you use for results and assignments." },
  { icon: MousePointerClick, title: "Pick a lab", text: "Choose a lab and an exercise. Instructions sit right next to your workspace." },
  { icon: Rocket, title: "Build & submit", text: "Your work saves as you go. Submit when you're done and your lecturer reviews it." },
];

export default function LabsPage() {
  return (
    <>
      <PageHero
        icon={FlaskConical}
        eyebrow="Virtual Labs"
        title="Hands-on practice,"
        highlight="anywhere, anytime."
        text="Twelve labs across networking, programming, cybersecurity, electronics, data and cloud — open from any laptop on campus or at home."
      />

      <section className="mx-auto max-w-7xl px-4 py-14 sm:px-6 lg:px-8">
        <LabsGrid />
      </section>

      <section className="bg-[#f4f7fc] py-20">
        <div className="mx-auto max-w-7xl px-4 sm:px-6 lg:px-8">
          <SectionHeading center eyebrow="How it works" title="From sign-in to submission in three steps" />
          <div className="relative mt-12 grid gap-6 md:grid-cols-3">
            <div className="pointer-events-none absolute left-[16%] right-[16%] top-8 hidden h-px bg-gradient-to-r from-transparent via-[#204788]/30 to-transparent md:block" />
            {steps.map((s, i) => (
              <Reveal key={s.title} delay={i * 120}>
                <div className="relative rounded-2xl border border-slate-200 bg-white p-6 text-center shadow-sm">
                  <div className="mx-auto w-fit">
                    <IconBadge icon={s.icon} size="lg" tone={i === 2 ? "green" : "blue"} />
                  </div>
                  <span className="mt-4 block text-xs font-bold text-[#2fa866]">STEP {i + 1}</span>
                  <h3 className="mt-1 text-lg font-semibold">{s.title}</h3>
                  <p className="mt-2 text-sm leading-relaxed text-slate-600">{s.text}</p>
                </div>
              </Reveal>
            ))}
          </div>
        </div>
      </section>

      <CtaBand
        title="Ready to start your first lab?"
        text="Sign in with your student ID. New to SAMS? Your login details come from your faculty office."
        primary={{ label: "Sign in to open a lab", href: "/login" }}
        secondary={{ label: "See the tools", href: "/tools" }}
      />
    </>
  );
}
