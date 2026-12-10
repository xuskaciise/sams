import { FileCode2 } from "lucide-react";
import { cn } from "@/lib/utils";

export function FileIcon({ name }: { name: string }) {
  const ext = name.split(".").pop()?.toLowerCase();
  const color: Record<string, string> = {
    html: "text-orange-400",
    css: "text-sky-400",
    js: "text-yellow-300",
    py: "text-blue-300",
    cpp: "text-indigo-300",
    hpp: "text-indigo-300",
    h: "text-violet-300",
    c: "text-blue-400",
    java: "text-red-400",
  };
  return <FileCode2 className={cn("size-4 shrink-0", color[ext ?? ""] ?? "text-slate-400")} />;
}
