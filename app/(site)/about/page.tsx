import type { Metadata } from "next";
import { Building2 } from "lucide-react";
import { PageHero } from "../site-ui";
import { AboutFaculty } from "./about-faculty";
import { Leadership } from "./leadership";

export const metadata: Metadata = { title: "About the Faculty" };

// The faculty's own page: leadership (dean + head of Civil Engineering) and
// everything about the faculty — mission, vision, values, goals, the
// programme and how to apply. Text from siu.edu.so/faculty/FACULTY-OF-ENGINEERING.
export default function AboutPage() {
  return (
    <>
      <PageHero
        icon={Building2}
        eyebrow="About the faculty"
        title="Faculty of Engineering &"
        highlight="Computer Technology."
        text="Somali International University's faculty for engineers and technologists — who leads it, what it stands for, and how to join."
      />
      <Leadership />
      <AboutFaculty />
    </>
  );
}
