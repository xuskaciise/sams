// Menu of the public FECT website — shared by the header and the footer.
import {
  Bot,
  FlaskConical,
  Home,
  LayoutGrid,
  LibraryBig,
  Palette,
  PartyPopper,
  Store,
  Trophy,
  Wrench,
  type LucideIcon,
} from "lucide-react";

export type SubItem = { label: string; href: string; icon: LucideIcon; text: string };
export type NavItem = {
  label: string;
  href: string;
  icon: LucideIcon;
  children?: SubItem[];
};

export const SITE_NAV: NavItem[] = [
  { label: "Home", href: "/home", icon: Home },
  { label: "Virtual Labs", href: "/labs", icon: FlaskConical },
  {
    label: "Events",
    href: "/events",
    icon: PartyPopper,
    children: [
      { label: "Sports", href: "/events#sports", icon: Trophy, text: "Leagues, tournaments & fitness" },
      { label: "Expo", href: "/events#expo", icon: Store, text: "Showcases, startups & partners" },
      { label: "Culture", href: "/events#culture", icon: Palette, text: "Heritage, arts & community" },
    ],
  },
  { label: "Research", href: "/research", icon: LibraryBig },
  {
    label: "Tools",
    href: "/tools",
    icon: Wrench,
    children: [
      { label: "Apps", href: "/tools#apps", icon: LayoutGrid, text: "Platforms built for FECT" },
      { label: "AI", href: "/tools#ai", icon: Bot, text: "Assistants for study & research" },
    ],
  },
];
