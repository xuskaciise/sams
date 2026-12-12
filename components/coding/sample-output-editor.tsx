"use client";

import { useMemo, useRef, useState } from "react";
import { Code2, FileCode2, Save, Trash2, X } from "lucide-react";
import { Button } from "@/components/ui/button";
import { Dialog, DialogContent, DialogTitle } from "@/components/ui/dialog";
import { CodeEditor } from "@/components/coding/code-editor";
import { LivePreview } from "@/components/coding/live-preview";
import { LANGUAGE_META, type CodingFile, type CodingLanguageValue } from "@/lib/coding";
import { cn } from "@/lib/utils";

// The lecturer's "example code" editor: paste or write the finished
// solution, see it run, save it. Students then see its OUTPUT above the
// picture in their Task panel. Paste is allowed here (blockClipboard off).
// Files are the language's starter file names (plus any already saved).
export function SampleOutputEditor({
  open,
  onOpenChange,
  language,
  files,
  assets = [],
  onSave,
}: {
  open: boolean;
  onOpenChange: (open: boolean) => void;
  language: CodingLanguageValue;
  files: CodingFile[];
  // The lecturer's images (assets/…), so the example can use them.
  assets?: CodingFile[];
  onSave: (files: CodingFile[]) => void;
}) {
  return (
    <Dialog open={open} onOpenChange={onOpenChange}>
      <DialogContent
        showCloseButton={false}
        className="flex h-[92dvh] max-w-[calc(100%-1rem)] flex-col gap-0 overflow-hidden bg-[#1e1e1e] p-0 text-[#cccccc] sm:max-w-[min(1400px,calc(100%-2rem))]"
      >
        {open && (
          <EditorBody
            language={language}
            initial={files}
            assets={assets}
            onCancel={() => onOpenChange(false)}
            onSave={(f) => {
              onSave(f);
              onOpenChange(false);
            }}
          />
        )}
      </DialogContent>
    </Dialog>
  );
}

let sessionCounter = 0;

function EditorBody({
  language,
  initial,
  assets,
  onCancel,
  onSave,
}: {
  language: CodingLanguageValue;
  initial: CodingFile[];
  assets: CodingFile[];
  onCancel: () => void;
  onSave: (files: CodingFile[]) => void;
}) {
  const meta = LANGUAGE_META[language];
  // Fresh model paths every time the editor opens, so Monaco never shows a
  // model left over from an earlier assessment on this page.
  const [session] = useState(() => `sample-${++sessionCounter}`);
  const [files, setFiles] = useState<CodingFile[]>(() => {
    const byName = new Map(initial.map((f) => [f.name, f]));
    const merged = meta.starter.map((s) => byName.get(s.name) ?? { name: s.name, content: initial.length ? "" : s.content });
    for (const f of initial) if (!meta.starter.some((s) => s.name === f.name)) merged.push(f);
    return merged;
  });
  const [active, setActive] = useState(files[0]?.name ?? "");
  const latest = useRef(files);
  const [previewFiles, setPreviewFiles] = useState(files);
  const timer = useRef<ReturnType<typeof setTimeout> | null>(null);

  function change(name: string, content: string) {
    const next = latest.current.map((f) => (f.name === name ? { ...f, content } : f));
    latest.current = next;
    if (timer.current) clearTimeout(timer.current);
    timer.current = setTimeout(() => {
      setFiles(latest.current);
      setPreviewFiles(latest.current);
    }, 400);
  }

  const previewWithAssets = useMemo(() => [...previewFiles, ...assets], [previewFiles, assets]);
  const activeFile = files.find((f) => f.name === active) ?? files[0];
  const mode = meta.run === "console" ? "console" : "web";

  return (
    <div className="flex h-full min-h-0 flex-col">
      <div className="flex items-center gap-3 border-b border-black/40 bg-[#323233] px-4 py-2">
        <Code2 className="size-4 text-sky-400" />
        <DialogTitle className="text-sm font-semibold text-white">Example code — students see its output</DialogTitle>
        <span className="hidden text-xs text-slate-400 sm:inline">{meta.label} · paste your finished code here</span>
        <div className="ml-auto flex items-center gap-2">
          <Button
            type="button"
            size="sm"
            variant="ghost"
            className="text-slate-300 hover:bg-white/10 hover:text-white"
            onClick={() => onSave([])}
          >
            <Trash2 className="size-3.5" /> Remove example
          </Button>
          <Button
            type="button"
            size="sm"
            variant="ghost"
            className="text-slate-300 hover:bg-white/10 hover:text-white"
            onClick={onCancel}
          >
            <X className="size-3.5" /> Cancel
          </Button>
          <Button type="button" size="sm" onClick={() => onSave(latest.current)}>
            <Save className="size-3.5" /> Save example
          </Button>
        </div>
      </div>
      <div className="grid min-h-0 flex-1 grid-rows-2 lg:grid-cols-2 lg:grid-rows-1">
        <div className="flex min-h-0 flex-col border-black/40 lg:border-r">
          <div className="flex overflow-x-auto bg-[#252526]">
            {files.map((f) => (
              <button
                key={f.name}
                type="button"
                onClick={() => {
                  setFiles(latest.current);
                  setActive(f.name);
                }}
                className={cn(
                  "flex items-center gap-1.5 border-r border-black/30 px-3 py-2 text-xs",
                  f.name === activeFile?.name ? "bg-[#1e1e1e] text-white" : "text-slate-400 hover:text-slate-200"
                )}
              >
                <FileCode2 className="size-3.5" /> {f.name}
              </button>
            ))}
          </div>
          <div className="min-h-0 flex-1">
            {activeFile && (
              <CodeEditor
                key={activeFile.name}
                path={`${session}/${activeFile.name}`}
                value={activeFile.content}
                onChange={(v) => change(activeFile.name, v)}
              />
            )}
          </div>
        </div>
        <div className="min-h-0 bg-white">
          <LivePreview files={previewWithAssets} mode={mode} />
        </div>
      </div>
    </div>
  );
}
