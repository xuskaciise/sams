// Menu of the public FECT website — shared by the header (mega menu), the
// mobile menu and the footer. Plain module: no "use client".
import {
  BookOpenText,
  Bot,
  BrainCircuit,
  Code2,
  Database,
  FileCode2,
  FlaskConical,
  GraduationCap,
  Award,
  Building2,
  LayoutGrid,
  LibraryBig,
  Network,
  Palette,
  PartyPopper,
  ShieldCheck,
  Store,
  Target,
  Trophy,
  UsersRound,
  Wrench,
  type LucideIcon,
} from "lucide-react";

export type SubItem = { label: string; href: string; icon: LucideIcon; text: string };
export type Feature = { eyebrow: string; title: string; text: string; href: string; cta: string };
export type NavItem = {
  label: string;
  href: string;
  icon: LucideIcon;
  /** One line under the mega-menu column title. */
  blurb?: string;
  children?: SubItem[];
  feature?: Feature;
};

export const SITE_NAV: NavItem[] = [
  {
    label: "About Faculty",
    href: "/about",
    icon: Building2,
    blurb: "Who leads the faculty, what it stands for and how to join.",
    children: [
      { label: "Leadership", href: "/about#leadership", icon: UsersRound, text: "The dean and heads of department" },
      { label: "Mission & vision", href: "/about#mission", icon: Target, text: "Why the faculty exists" },
      { label: "Core values", href: "/about#values", icon: Award, text: "Principles we work by" },
      { label: "Programmes & admission", href: "/about#programmes", icon: GraduationCap, text: "Civil Engineering and how to apply" },
    ],
    feature: {
      eyebrow: "Dean's message",
      title: "Who will build the Somalia of the next twenty years?",
      text: "A word from Eng. Abdullahi Mohamud Amir.",
      href: "/about#leadership",
      cta: "Read it",
    },
  },
  {
    label: "Virtual Labs",
    href: "/labs",
    icon: FlaskConical,
    blurb: "Hands-on practice from any laptop, day or night.",
    children: [
      { label: "Networking Lab", href: "/labs#networking", icon: Network, text: "Routing, switching & wireless" },
      { label: "Programming Lab", href: "/labs#programming", icon: Code2, text: "Web, Python & mobile apps" },
      { label: "Cybersecurity Lab", href: "/labs#cybersecurity", icon: ShieldCheck, text: "Defend, detect & secure" },
      { label: "AI Lab", href: "/labs#ai", icon: BrainCircuit, text: "Machine learning & data" },
    ],
    feature: {
      eyebrow: "Open 24/7",
      title: "Your lab bench, in the browser",
      text: "No waiting for a free computer room — sign in and start.",
      href: "/labs",
      cta: "All labs",
    },
  },
  {
    label: "Events",
    href: "/events",
    icon: PartyPopper,
    blurb: "Sports, showcases and culture that bring us together.",
    children: [
      { label: "Sports", href: "/events#sports", icon: Trophy, text: "Leagues, tournaments & fitness" },
      { label: "Expo", href: "/events#expo", icon: Store, text: "Showcases, startups & partners" },
      { label: "Culture", href: "/events#culture", icon: Palette, text: "Heritage, arts & community" },
    ],
    feature: {
      eyebrow: "7 January 2027",
      title: "THE FECT Commerce Expo",
      text: "Student startups, live stalls and business partners.",
      href: "/events#expo",
      cta: "See the expo",
    },
  },
  {
    label: "Research",
    href: "/research",
    icon: LibraryBig,
    blurb: "Every FECT project, searchable and shared.",
    children: [
      { label: "Theses", href: "/research", icon: GraduationCap, text: "Final-year projects" },
      { label: "Papers", href: "/research", icon: BookOpenText, text: "Published research" },
      { label: "Datasets", href: "/research", icon: Database, text: "Open data for teaching" },
      { label: "Source code", href: "/research", icon: FileCode2, text: "Reusable systems" },
    ],
    feature: {
      eyebrow: "Repository",
      title: "Build on the last idea",
      text: "Search theses, papers, data and code by topic.",
      href: "/research",
      cta: "Search research",
    },
  },
  {
    label: "Tools",
    href: "/tools",
    icon: Wrench,
    blurb: "Apps built for the faculty, and AI that helps you learn.",
    children: [
      { label: "Apps", href: "/tools#apps", icon: LayoutGrid, text: "SAMS, code editor, timetable" },
      { label: "AI", href: "/tools#ai", icon: Bot, text: "Assistants for study & research" },
    ],
    feature: {
      eyebrow: "One sign-in",
      title: "Everything in SAMS",
      text: "Results, timetables and coding assignments.",
      href: "/login",
      cta: "Sign in",
    },
  },
];
