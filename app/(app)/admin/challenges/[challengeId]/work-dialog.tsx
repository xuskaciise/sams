"use client";

import { useCallback, useEffect, useState } from "react";
import { ChevronLeft, ChevronRight, FileCode2, Loader2, Save, X } from "lucide-react";
import { toast } from "@/lib/toast";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { CodeEditor } from "@/components/coding/code-editor";
import { LivePreview } from "@/components/coding/live-preview";
import { ImageViewer } from "@/components/coding/image-viewer";
import { getActionErrorMessage } from "@/lib/action-error";
import { LANGUAGE_META, isFolderEntry, isImageFile, type CodingFile, type CodingLanguageValue } from "@/lib/coding";
import { cn } from "@/lib/utils";
import { getContestantWork, scoreChallengeContestant, type MonitorRow } from "../actions";

// Full-screen view of one contestant's code + its output, with the score
// box. Prev / Next walk the contestants in the order given; while the
// challenge is live the code refreshes every few seconds.
export function WorkDialog({
  rows,
  index,
  className,
  maxScore,
  onIndex,
  onClose,
  onScored,
}: {
  rows: MonitorRow[];
  index: number;
  className: (teamId: string) => string;
  maxScore: number;
  onIndex: (i: number) => void;
  onClose: () => void;
  onScored: () => void;
}) {
  const row = rows[index];
  const [work, setWork] = useState<{ files: CodingFile[]; language: CodingLanguageValue; phase: string } | null>(null);
  const [active, setActive] = useState("");
  const [score, setScore] = useState(row.score === null ? "" : String(row.score));
  const [note, setNote] = useState(row.judgeNote ?? "");
  const [saving, setSaving] = useState(false);

  const load = useCallback(async () => {
    try {
      const w = await getContestantWork(row.id);
      setWork(w);
      setActive((a) => (a && w.files.some((f) => f.name === a) ? a : (w.files.find((f) => !isFolderEntry(f.name))?.name ?? "")));
    } catch (e) {
      toast.error(getActionErrorMessage(e, "Could not open the work."));
    }
  }, [row.id]);

  useEffect(() => {
    // eslint-disable-next-line react-hooks/set-state-in-effect -- fetch on open / on switching contestant
    void load();
  }, [load]);

  useEffect(() => {
    if (work?.phase !== "LIVE" || row.status === "SUBMITTED") return;
    const t = setInterval(() => {
      if (!document.hidden) void load();
    }, 3000);
    return () => clearInterval(t);
  }, [work?.phase, row.status, load]);

  async function save(next?: number) {
    const value = score.trim() === "" ? null : Number(score);
    if (value !== null && (!Number.isFinite(value) || value < 0 || value > maxScore)) {
      toast.error(`Give a score from 0 to ${maxScore}.`);
      return;
    }
    setSaving(true);
    try {
      await scoreChallengeContestant({ contestantId: row.id, score: value, note });
      toast.success(value === null ? "Score cleared." : `${row.fullName}: ${value} / ${maxScore}`);
      onScored();
      if (next !== undefined) onIndex(next);
    } catch (e) {
      toast.error(getActionErrorMessage(e, "Could not save the score."));
    } finally {
      setSaving(false);
    }
  }

  useEffect(() => {
    const onKey = (e: KeyboardEvent) => e.key === "Escape" && onClose();
    window.addEventListener("keydown", onKey);
    return () => window.removeEventListener("keydown", onKey);
  }, [onClose]);

  const files = work?.files.filter((f) => !isFolderEntry(f.name)) ?? [];
  const file = files.find((f) => f.name === active);
  const run = work ? LANGUAGE_META[work.language].run : "none";

  return (
    <div className="fixed inset-0 z-50 flex flex-col bg-[#1e1e1e] text-slate-100">
      <header className="flex flex-wrap items-center gap-3 border-b border-white/10 bg-[#181818] px-4 py-2.5">
        <div className="min-w-0 flex-1">
          <p className="truncate font-semibold">{row.fullName}</p>
          <p className="truncate text-xs text-slate-400">
            {row.studentNo} · {className(row.teamId)} ·{" "}
            {row.status === "SUBMITTED" ? "Submitted" : row.status === "LOCKED" ? "Locked" : row.status === "CODING" ? "Coding now" : "Not started"}
            {row.violations > 0 && ` · ${row.violations} warning${row.violations === 1 ? "" : "s"} (${row.lastViolation})`}
          </p>
        </div>
        <span className="text-xs text-slate-400">
          {index + 1} of {rows.length}
        </span>
        <Button size="icon-sm" variant="ghost" className="text-slate-200 hover:bg-white/10" onClick={onClose} aria-label="Close">
          <X />
        </Button>
      </header>

      <div className="flex min-h-0 flex-1 flex-col lg:flex-row">
        <aside className="flex shrink-0 gap-1 overflow-x-auto border-b border-white/10 bg-[#181818] p-2 lg:w-52 lg:flex-col lg:border-r lg:border-b-0">
          {!work ? (
            <Loader2 className="m-3 size-4 animate-spin text-slate-400" />
          ) : files.length === 0 ? (
            <p className="p-2 text-xs text-slate-400">No code yet.</p>
          ) : (
            files.map((f) => (
              <button
                key={f.name}
                onClick={() => setActive(f.name)}
                className={cn(
                  "flex items-center gap-2 rounded-md px-2 py-1.5 text-left text-xs whitespace-nowrap",
                  f.name === active ? "bg-white/10 text-white" : "text-slate-400 hover:bg-white/5"
                )}
              >
                <FileCode2 className="size-3.5 shrink-0" /> {f.name}
              </button>
            ))
          )}
        </aside>
        <div className="min-h-[40dvh] min-w-0 flex-1">
          {file &&
            (isImageFile(file.name) ? (
              <ImageViewer name={file.name} dataUrl={file.content} />
            ) : (
              <CodeEditor path={`judge/${row.id}/${file.name}`} value={file.content} readOnly live />
            ))}
        </div>
        {work && run !== "none" && (
          <div className="min-h-[40dvh] border-t border-white/10 bg-white lg:w-[42%] lg:border-t-0 lg:border-l">
            <LivePreview files={work.files} mode={run} live />
          </div>
        )}
      </div>

      <footer className="flex flex-wrap items-center gap-3 border-t border-white/10 bg-[#181818] px-4 py-3">
        <Button
          variant="outline"
          size="sm"
          className="border-white/20 bg-transparent text-slate-100 hover:bg-white/10"
          disabled={index === 0 || saving}
          onClick={() => onIndex(index - 1)}
        >
          <ChevronLeft /> Previous
        </Button>
        <div className="flex items-center gap-2">
          <Input
            aria-label="Score"
            inputMode="decimal"
            value={score}
            onChange={(e) => setScore(e.target.value)}
            onKeyDown={(e) => e.key === "Enter" && save(index < rows.length - 1 ? index + 1 : undefined)}
            className="h-10 w-24 border-white/20 bg-white text-center text-lg font-bold text-slate-900"
            placeholder="—"
          />
          <span className="text-sm text-slate-400">/ {maxScore}</span>
        </div>
        {row.autoScore !== null && (
          <p
            className="text-xs leading-tight text-indigo-300"
            title="Leave the score empty and save to go back to the automatic score."
          >
            Automatic: <b>{row.autoScore}</b>
            {row.autoParts && (
              <span className="block text-slate-400">
                {row.look ? `page look ${Math.round(row.look.percent)}% · ` : "page look not checked yet · "}
                code {row.codePercent ?? "—"}% (structure {Math.round(row.autoParts.structure * 100)}% · content{" "}
                {Math.round(row.autoParts.content * 100)}% · style {Math.round(row.autoParts.style * 100)}% · details{" "}
                {Math.round(row.autoParts.details * 100)}%)
              </span>
            )}
          </p>
        )}
        <Input
          aria-label="Note"
          value={note}
          onChange={(e) => setNote(e.target.value)}
          placeholder="Note (optional) — what was good or missing"
          className="h-10 min-w-40 flex-1 border-white/20 bg-white/5 text-slate-100 placeholder:text-slate-500"
        />
        <Button onClick={() => save()} disabled={saving} className="bg-emerald-600 hover:bg-emerald-700">
          {saving ? <Loader2 className="animate-spin" /> : <Save />} Save
        </Button>
        <Button
          variant="outline"
          size="sm"
          className="border-white/20 bg-transparent text-slate-100 hover:bg-white/10"
          disabled={index >= rows.length - 1 || saving}
          onClick={() => save(index + 1)}
        >
          Save &amp; next <ChevronRight />
        </Button>
      </footer>
    </div>
  );
}
