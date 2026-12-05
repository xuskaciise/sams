"use client";

import { Suspense, useEffect, useState } from "react";
import { useSearchParams } from "next/navigation";
import { useForm } from "react-hook-form";
import { zodResolver } from "@hookform/resolvers/zod";
import { z } from "zod";
import { toast } from "sonner";
import {
  ArrowRight,
  Eye,
  EyeOff,
  KeyRound,
  Loader2,
  LockKeyhole,
  ShieldCheck,
  UserRound,
} from "lucide-react";
import { Input } from "@/components/ui/input";
import {
  Form,
  FormControl,
  FormField,
  FormItem,
  FormLabel,
  FormMessage,
} from "@/components/ui/form";
import { login } from "./actions";

const IDLE_TIMEOUT_MESSAGE =
  "Your session expired due to inactivity — please log in again.";

// 160×160 tile of circuit-board traces with solder pads, in brand navy.
const CIRCUIT_PATTERN =
  "data:image/svg+xml," +
  encodeURIComponent(
    `<svg xmlns='http://www.w3.org/2000/svg' width='160' height='160' fill='none' stroke='#204788' stroke-width='1.5'>` +
      `<path d='M0 40h40l20 20h40M100 60v40l20 20h40M40 0v20l20 20M120 0v30h40M0 120h30l20-20h20M70 160v-30l20-20M140 160v-20h20'/>` +
      `<g fill='#204788' stroke='none'><circle cx='100' cy='60' r='3.5'/><circle cx='40' cy='20' r='3'/><circle cx='120' cy='30' r='3'/><circle cx='70' cy='100' r='3.5'/><circle cx='90' cy='110' r='3'/><circle cx='140' cy='140' r='3'/></g>` +
      `<g fill='none'><circle cx='20' cy='80' r='4'/><circle cx='150' cy='80' r='4'/></g>` +
      `</svg>`,
  );

// Floating-label field: the input carries placeholder=" " so the label can
// sit inside it while empty (peer-placeholder-shown) and lift on focus/fill.
const INPUT_CLASS =
  "peer h-[58px] rounded-xl border-slate-200 bg-white pt-5 pb-1.5 pl-12 text-[15px] font-medium text-slate-900 shadow-[inset_0_1px_2px_rgba(15,23,42,0.04)] transition-[border-color,box-shadow] placeholder:text-transparent hover:border-slate-300 focus-visible:border-[#204788] focus-visible:ring-4 focus-visible:ring-[#204788]/10 md:text-[15px]";

const LABEL_CLASS =
  "pointer-events-none absolute top-2.5 left-12 translate-y-0 text-[11px] font-semibold tracking-wide text-slate-500 transition-all duration-200 peer-placeholder-shown:top-1/2 peer-placeholder-shown:-translate-y-1/2 peer-placeholder-shown:text-[15px] peer-placeholder-shown:font-normal peer-placeholder-shown:tracking-normal peer-placeholder-shown:text-slate-400 peer-focus:top-2.5 peer-focus:translate-y-0 peer-focus:text-[11px] peer-focus:font-semibold peer-focus:tracking-wide peer-focus:text-[#204788]";

const ICON_CLASS =
  "pointer-events-none absolute top-1/2 left-4 size-[19px] -translate-y-1/2 text-slate-400 transition-colors group-focus-within:text-[#204788]";

// Staggered entrance; tw-animate-css supplies the keyframes.
function rise(delayMs: number) {
  return {
    className:
      "animate-in fade-in slide-in-from-bottom-3 duration-700 ease-out motion-reduce:animate-none",
    style: { animationDelay: `${delayMs}ms`, animationFillMode: "both" },
  } as const;
}

// Signal pulses that travel along a few circuit traces at the page edges.
const TRACES = [
  { d: "M-20 180 H180 L240 240 H420", dur: "7s", begin: "0s" },
  { d: "M1460 140 H1240 L1180 200 H1040", dur: "8s", begin: "1.5s" },
  { d: "M-20 720 H140 L200 660 H360 L400 620", dur: "9s", begin: "3s" },
  { d: "M1460 760 H1300 L1240 700 H1080", dur: "7.5s", begin: "0.8s" },
  { d: "M300 920 V820 L340 780 H480", dur: "6.5s", begin: "2.2s" },
  { d: "M1160 -20 V80 L1120 120 H980", dur: "8.5s", begin: "4s" },
];

function SignalTraces() {
  return (
    <svg
      aria-hidden
      className="pointer-events-none absolute inset-0 size-full motion-reduce:hidden"
      viewBox="0 0 1440 900"
      preserveAspectRatio="xMidYMid slice"
    >
      <defs>
        <radialGradient id="pulse">
          <stop offset="0%" stopColor="#73E89C" stopOpacity="1" />
          <stop offset="100%" stopColor="#73E89C" stopOpacity="0" />
        </radialGradient>
      </defs>
      {TRACES.map((t, i) => (
        <g key={i}>
          <path
            id={`trace-${i}`}
            d={t.d}
            fill="none"
            stroke="#204788"
            strokeOpacity="0.09"
            strokeWidth="1.5"
          />
          <circle r="10" fill="url(#pulse)" opacity="0.55">
            <animateMotion
              dur={t.dur}
              begin={t.begin}
              repeatCount="indefinite"
              rotate="auto"
            >
              <mpath href={`#trace-${i}`} />
            </animateMotion>
          </circle>
          <circle r="2.2" fill="#2FA866" opacity="0.7">
            <animateMotion dur={t.dur} begin={t.begin} repeatCount="indefinite">
              <mpath href={`#trace-${i}`} />
            </animateMotion>
          </circle>
        </g>
      ))}
    </svg>
  );
}

const loginSchema = z.object({
  identifier: z.string().min(1, "Username or email is required"),
  password: z.string().min(1, "Password is required"),
});

type LoginValues = z.infer<typeof loginSchema>;

// Full document navigation, not router.push/refresh — this browser tab may
// have a stale client Router Cache entry from a previous user's session
// (see logout-button.tsx for the same reasoning). Kept as a module-level
// function, not inlined in the handler, since window.location.href is a
// side effect the React Compiler's lint rule otherwise flags as mutating
// a component-external value.
function hardNavigate(url: string) {
  window.location.href = url;
}

// Reads the ?reason=idle_timeout param proxy.ts's redirect attaches when it
// bounces an idle-timed-out session here. A separate component (rather than
// calling useSearchParams directly in LoginPage) so only this small piece
// needs the Suspense boundary useSearchParams requires in an otherwise fully
// client-rendered page.
function SessionExpiryNotice() {
  const searchParams = useSearchParams();
  const reason = searchParams.get("reason");

  useEffect(() => {
    if (reason === "idle_timeout") {
      toast.error(IDLE_TIMEOUT_MESSAGE);
    }
  }, [reason]);

  if (reason !== "idle_timeout") return null;

  return (
    <p className="rounded-md border border-amber-200 bg-amber-50 px-3 py-2 text-sm text-amber-800">
      {IDLE_TIMEOUT_MESSAGE}
    </p>
  );
}

export default function LoginPage() {
  const [showPassword, setShowPassword] = useState(false);
  const form = useForm<LoginValues>({
    resolver: zodResolver(loginSchema),
    defaultValues: { identifier: "", password: "" },
  });

  async function onSubmit(values: LoginValues) {
    const formData = new FormData();
    formData.set("identifier", values.identifier);
    formData.set("password", values.password);

    const result = await login(undefined, formData);

    if (result.success) {
      toast.success("Signed in successfully.");
      hardNavigate(result.mustChangePassword ? "/change-password" : "/");
    } else {
      toast.error(result.error);
    }
  }

  const isSubmitting = form.formState.isSubmitting;

  return (
    <div className="relative flex min-h-svh flex-1 items-center justify-center overflow-hidden bg-[#F4F7FB] px-5 py-10">
      {/* Static circuit texture, very low opacity, faded toward the center */}
      <div
        aria-hidden
        className="pointer-events-none absolute inset-0 opacity-[0.06]"
        style={{
          backgroundImage: `url("${CIRCUIT_PATTERN}")`,
          backgroundSize: "160px 160px",
          maskImage:
            "radial-gradient(ellipse 70% 60% at 50% 50%, transparent 20%, #000 80%)",
          WebkitMaskImage:
            "radial-gradient(ellipse 70% 60% at 50% 50%, transparent 20%, #000 80%)",
        }}
      />
      <SignalTraces />
      <div
        aria-hidden
        className="pointer-events-none absolute -top-48 left-1/2 size-[620px] -translate-x-1/2 rounded-full bg-[#204788] opacity-[0.07] blur-3xl"
      />
      <div
        aria-hidden
        className="pointer-events-none absolute -right-40 -bottom-40 size-[460px] rounded-full bg-[#73E89C] opacity-[0.14] blur-3xl"
      />

      <main className="relative w-full max-w-[440px]">
        <header
          {...rise(0)}
          className={`${rise(0).className} mb-9 flex items-center justify-center gap-5`}
        >
          {/* eslint-disable-next-line @next/next/no-img-element */}
          <img
            src="/siu_logo_mark.png"
            alt="Somali International University logo"
            className="size-24 shrink-0 object-contain drop-shadow-[0_6px_14px_rgba(32,71,136,0.18)] transition-transform duration-500 hover:scale-105 sm:size-28"
          />
          <div className="h-16 w-px bg-gradient-to-b from-transparent via-[#204788]/30 to-transparent" />
          <div className="text-left">
            <h1 className="text-[22px] leading-[1.1] font-bold tracking-tight text-[#204788] sm:text-[26px]">
              Somali International
              <br />
              University
            </h1>
            <p className="mt-2 flex items-center gap-2 text-[11px] font-semibold tracking-[0.24em] text-slate-500 uppercase">
              <span className="h-[2px] w-5 rounded-full bg-[#73E89C]" />
              SAMS Portal
            </p>
          </div>
        </header>

        <section
          {...rise(120)}
          className={`${rise(120).className} overflow-hidden rounded-[22px] border border-slate-200/80 bg-white shadow-[0_1px_0_rgba(255,255,255,0.8)_inset,0_2px_4px_rgba(32,71,136,0.04),0_24px_48px_-20px_rgba(32,71,136,0.22)]`}
        >
          <div className="px-7 pt-8 pb-7 sm:px-9">
            <div className="mb-7 flex items-start justify-between gap-4">
              <div>
                <h2 className="text-[26px] font-semibold tracking-tight text-slate-900">
                  Sign in
                </h2>
                <p className="mt-1 text-sm text-slate-500">
                  Student Assessment Management System
                </p>
              </div>
              <span className="mt-1 flex size-10 shrink-0 items-center justify-center rounded-xl bg-[#204788]/[0.06] text-[#204788]">
                <LockKeyhole className="size-5" />
              </span>
            </div>

            <div className="flex flex-col gap-5">
              <Suspense fallback={null}>
                <SessionExpiryNotice />
              </Suspense>
              <Form {...form}>
                <form
                  onSubmit={form.handleSubmit(onSubmit)}
                  className="flex flex-col gap-4"
                  noValidate
                >
                  <FormField
                    control={form.control}
                    name="identifier"
                    render={({ field }) => (
                      <FormItem className="gap-1.5">
                        <div className="group relative">
                          <UserRound className={ICON_CLASS} />
                          <FormControl>
                            <Input
                              autoComplete="username"
                              placeholder=" "
                              className={INPUT_CLASS}
                              {...field}
                            />
                          </FormControl>
                          <FormLabel className={LABEL_CLASS}>
                            Username or email
                          </FormLabel>
                        </div>
                        <FormMessage className="pl-1 text-xs" />
                      </FormItem>
                    )}
                  />
                  <FormField
                    control={form.control}
                    name="password"
                    render={({ field }) => (
                      <FormItem className="gap-1.5">
                        <div className="group relative">
                          <KeyRound className={ICON_CLASS} />
                          <FormControl>
                            <Input
                              type={showPassword ? "text" : "password"}
                              autoComplete="current-password"
                              placeholder=" "
                              className={`${INPUT_CLASS} pr-12`}
                              {...field}
                            />
                          </FormControl>
                          <FormLabel className={LABEL_CLASS}>
                            Password
                          </FormLabel>
                          <button
                            type="button"
                            onClick={() => setShowPassword((v) => !v)}
                            aria-label={
                              showPassword ? "Hide password" : "Show password"
                            }
                            className="absolute top-1/2 right-2.5 flex size-9 -translate-y-1/2 items-center justify-center rounded-lg text-slate-400 transition-colors hover:bg-slate-100 hover:text-[#204788] focus-visible:ring-2 focus-visible:ring-[#204788]/30 focus-visible:outline-none"
                          >
                            {showPassword ? (
                              <EyeOff className="size-[18px]" />
                            ) : (
                              <Eye className="size-[18px]" />
                            )}
                          </button>
                        </div>
                        <FormMessage className="pl-1 text-xs" />
                      </FormItem>
                    )}
                  />

                  <button
                    type="submit"
                    disabled={isSubmitting}
                    className="group relative mt-3 flex h-[56px] w-full items-center justify-between overflow-hidden rounded-xl bg-[#204788] pr-2 pl-6 text-[15px] font-semibold text-white shadow-[0_10px_24px_-10px_rgba(32,71,136,0.7)] transition-all duration-200 hover:bg-[#1A3B72] hover:shadow-[0_14px_30px_-10px_rgba(32,71,136,0.8)] focus-visible:ring-4 focus-visible:ring-[#73E89C]/50 focus-visible:outline-none active:scale-[0.99] disabled:pointer-events-none disabled:opacity-85"
                  >
                    <span
                      aria-hidden
                      className="absolute inset-y-0 -left-1/2 w-1/3 -skew-x-12 bg-white/10 transition-all duration-700 group-hover:left-[120%]"
                    />
                    <span className="relative">
                      {isSubmitting ? "Signing in…" : "Sign in"}
                    </span>
                    <span className="relative flex size-10 items-center justify-center rounded-lg bg-[#73E89C] text-[#163563] transition-all duration-300 group-hover:w-14">
                      {isSubmitting ? (
                        <Loader2 className="size-[18px] animate-spin" />
                      ) : (
                        <ArrowRight className="size-[18px] transition-transform duration-300 group-hover:translate-x-0.5" />
                      )}
                    </span>
                  </button>
                </form>
              </Form>
            </div>
          </div>

          <div className="flex items-center gap-2.5 border-t border-slate-100 bg-slate-50/70 px-7 py-3.5 text-xs text-slate-500 sm:px-9">
            <ShieldCheck className="size-4 shrink-0 text-[#2FA866]" />
            For your security, sessions end after 30 minutes of inactivity.
          </div>
        </section>

        <p
          {...rise(240)}
          className={`${rise(240).className} mt-6 text-center text-xs tracking-wide text-slate-400`}
        >
          Knowledge, Skills &amp; Morality
        </p>
      </main>
    </div>
  );
}
