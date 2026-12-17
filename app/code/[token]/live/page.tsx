import type { Metadata } from "next";
import { LiveServerClient } from "./live-server-client";

export const metadata: Metadata = {
  title: "Live server",
  robots: { index: false, follow: false },
};

// The student's own output in a full browser tab. Holds no data itself —
// the files come from the editor tab that opened it.
export default function LiveServerPage() {
  return <LiveServerClient />;
}
