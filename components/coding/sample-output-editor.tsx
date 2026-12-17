"use client";

import { useMemo, useRef, useState } from "react";
import { Check, ChevronDown, Code2, Copy, FolderOpen, ImagePlus, Loader2, Save, Trash2, X } from "lucide-react";
import { Button } from "@/components/ui/button";
import { Dialog, DialogContent, DialogTitle } from "@/components/ui/dialog";
import { CodeEditor } from "@/components/coding/code-editor";
import { LivePreview } from "@/components/coding/live-preview";
import { FileIcon } from "@/components/coding/file-icon";
import { ImageViewer } from "@/components/coding/image-viewer";
import { toast } from "@/lib/toast";
import { addToAssets, readImageFiles } from "@/lib/read-images";
import { LANGUAGE_META, MAX_TASK_ASSETS, baseName, type CodingFile, type CodingLanguageValue } from "@/lib/coding";
import { cn } from "@/lib/utils";

// The lecturer's "example code" editor: paste or write the finished
// solution, see it run, save it. Students then see its OUTPUT above the
// picture in their Task panel. Paste is allowed here (ownClipboardOnly off).
// Files are the language's starter file names (plus any already saved).
export function SampleOutputEditor({
  open,
  onOpenChange,
  language,
  files,
  assets = [],
  onAssetsChange,
  onSave,
}: {
  open: boolean;
  onOpenChange: (open: boolean) => void;
  language: CodingLanguageValue;
  files: CodingFile[];
  // The lecturer's images (assets/…), so the example can use them.
  assets?: CodingFile[];
  // Upload / delete images in assets/ — shared with the form's "Images for
  // students", so students get them too.
  onAssetsChange?: (assets: CodingFile[]) => void;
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
            onAssetsChange={onAssetsChange}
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
  onAssetsChange,
  onCancel,
  onSave,
}: {
  language: CodingLanguageValue;
  initial: CodingFile[];
  assets: CodingFile[];
  onAssetsChange?: (assets: CodingFile[]) => void;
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
  // An image from assets/ open in the editor area (instead of code).
  const [activeImage, setActiveImage] = useState<string | null>(null);
  const [assetsOpen, setAssetsOpen] = useState(true);
  const [uploading, setUploading] = useState(false);
  const [copied, setCopied] = useState<string | null>(null);
  const uploadRef = useRef<HTMLInputElement>(null);
  const canUseImages = meta.run === "web" && !!onAssetsChange;

  async function upload(list: FileList) {
    if (!onAssetsChange) return;
    setUploading(true);
    try {
      const { images, rejected } = await readImageFiles(list);
      const { assets: next, added, capped } = addToAssets(assets, images);
      if (rejected.length) toast.error(`Not added (image types only, max 500KB each): ${rejected.join(", ")}`);
      if (capped) toast.warning(`At most ${MAX_TASK_ASSETS} images.`);
      if (added.length) {
        onAssetsChange(next);
        setActiveImage(added[0]);
        toast.success(added.length === 1 ? `Added ${added[0]} — use src="${added[0]}"` : `Added ${added.length} images to assets/`);
      }
    } finally {
      setUploading(false);
    }
  }

  function removeAsset(name: string) {
    if (!onAssetsChange || !window.confirm(`Remove ${name}? Students won't get it either.`)) return;
    onAssetsChange(assets.filter((a) => a.name !== name));
    if (activeImage === name) setActiveImage(null);
  }

  function copy(text: string, label: string) {
    void navigator.clipboard?.writeText(text).then(
      () => {
        setCopied(text);
        toast.success(`Copied ${label}`);
        setTimeout(() => setCopied((c) => (c === text ? null : c)), 1500);
      },
      () => toast.error("Couldn't copy — select the text instead."),
    );
  }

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
  const openImage = activeImage ? assets.find((a) => a.name === activeImage) : undefined;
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
      <div className="grid min-h-0 flex-1 grid-rows-2 lg:grid-cols-[13rem_minmax(0,1fr)_minmax(0,1fr)] lg:grid-rows-1">
        <aside className="hidden min-h-0 flex-col overflow-y-auto border-r border-black/40 bg-[#252526] text-[13px] lg:flex">
          <div className="px-3 py-2 text-[11px] font-semibold tracking-wide text-slate-400 uppercase">Explorer</div>
          {files.map((f) => (
            <button
              key={f.name}
              type="button"
              onClick={() => {
                setFiles(latest.current);
                setActive(f.name);
                setActiveImage(null);
              }}
              className={cn(
                "flex items-center gap-2 px-3 py-1 text-left",
                !openImage && f.name === activeFile?.name ? "bg-[#37373d] text-white" : "hover:bg-[#2a2d2e]"
              )}
            >
              <FileIcon name={f.name} /> <span className="truncate">{f.name}</span>
            </button>
          ))}
          {canUseImages && (
            <>
              <div className="group mt-1 flex items-center gap-1 px-1.5 py-1 hover:bg-[#2a2d2e]">
                <button type="button" onClick={() => setAssetsOpen((o) => !o)} className="flex flex-1 items-center gap-1 text-left">
                  <ChevronDown className={cn("size-3.5 text-slate-400 transition-transform", !assetsOpen && "-rotate-90")} />
                  <FolderOpen className="size-4 text-amber-400" />
                  <span>assets</span>
                  <span className="text-[10px] text-slate-500">{assets.length}</span>
                </button>
                <button
                  type="button"
                  title="Upload images to assets/"
                  onClick={() => uploadRef.current?.click()}
                  className="rounded p-0.5 text-slate-400 hover:bg-white/10 hover:text-white"
                >
                  {uploading ? <Loader2 className="size-3.5 animate-spin" /> : <ImagePlus className="size-3.5" />}
                </button>
              </div>
              {assetsOpen &&
                assets.map((a) => (
                  <div
                    key={a.name}
                    className={cn(
                      "group flex cursor-pointer items-center gap-2 py-1 pr-1.5 pl-7",
                      openImage?.name === a.name ? "bg-[#37373d] text-white" : "hover:bg-[#2a2d2e]"
                    )}
                    onClick={() => setActiveImage(a.name)}
                    title={a.name}
                  >
                    {/* eslint-disable-next-line @next/next/no-img-element */}
                    <img src={a.content} alt="" className="size-4 shrink-0 rounded-sm object-cover" />
                    <span className="flex-1 truncate">{baseName(a.name)}</span>
                    <button
                      type="button"
                      title="Copy path"
                      onClick={(e) => {
                        e.stopPropagation();
                        copy(a.name, a.name);
                      }}
                      className="rounded p-0.5 opacity-0 group-hover:opacity-100 hover:bg-white/10"
                    >
                      {copied === a.name ? <Check className="size-3.5 text-emerald-400" /> : <Copy className="size-3.5" />}
                    </button>
                    <button
                      type="button"
                      title="Remove"
                      onClick={(e) => {
                        e.stopPropagation();
                        removeAsset(a.name);
                      }}
                      className="rounded p-0.5 opacity-0 group-hover:opacity-100 hover:bg-white/10"
                    >
                      <Trash2 className="size-3.5" />
                    </button>
                  </div>
                ))}
              {assetsOpen && assets.length === 0 && (
                <button
                  type="button"
                  onClick={() => uploadRef.current?.click()}
                  className="mx-3 mt-1 rounded-md border border-dashed border-white/15 px-2 py-3 text-center text-[11px] text-slate-400 hover:border-sky-400/50 hover:text-sky-300"
                >
                  <ImagePlus className="mx-auto mb-1 size-5" />
                  Upload a logo or images
                </button>
              )}
              <p className="mt-auto px-3 py-3 text-[11px] leading-relaxed text-slate-500">
                Images go to <span className="font-mono text-slate-300">assets/</span> — students get them too. Use{" "}
                <span className="font-mono text-sky-300">src=&quot;assets/logo.png&quot;</span>.
              </p>
              <input
                ref={uploadRef}
                type="file"
                accept="image/png,image/jpeg,image/webp,image/gif,image/svg+xml"
                multiple
                className="hidden"
                onChange={(e) => {
                  if (e.target.files?.length) void upload(e.target.files);
                  e.target.value = "";
                }}
              />
            </>
          )}
        </aside>
        <div className="flex min-h-0 flex-col border-black/40 lg:border-r">
          <div className="flex overflow-x-auto bg-[#252526]">
            {files.map((f) => (
              <button
                key={f.name}
                type="button"
                onClick={() => {
                  setFiles(latest.current);
                  setActive(f.name);
                  setActiveImage(null);
                }}
                className={cn(
                  "flex items-center gap-1.5 border-r border-black/30 px-3 py-2 text-xs",
                  !openImage && f.name === activeFile?.name ? "bg-[#1e1e1e] text-white" : "text-slate-400 hover:text-slate-200"
                )}
              >
                <FileIcon name={f.name} /> {f.name}
              </button>
            ))}
            {openImage && (
              <span className="flex items-center gap-1.5 border-r border-black/30 bg-[#1e1e1e] px-3 py-2 text-xs text-white">
                <FileIcon name={openImage.name} /> {baseName(openImage.name)}
                <button type="button" onClick={() => setActiveImage(null)} className="rounded p-0.5 hover:bg-white/10">
                  <X className="size-3" />
                </button>
              </span>
            )}
          </div>
          <div className="relative min-h-0 flex-1">
            {openImage ? (
              <>
                <ImageViewer name={openImage.name} dataUrl={openImage.content} />
                <div className="absolute top-3 right-3 flex gap-2">
                  <Button
                    type="button"
                    size="sm"
                    variant="secondary"
                    onClick={() => copy(`<img src="${openImage.name}" alt="${baseName(openImage.name).replace(/\.[^.]+$/, "")}">`, "<img> tag")}
                  >
                    <Copy className="size-3.5" /> Copy &lt;img&gt; tag
                  </Button>
                  <Button type="button" size="sm" variant="secondary" onClick={() => copy(`url(${openImage.name})`, "CSS url()")}>
                    <Copy className="size-3.5" /> Copy CSS url()
                  </Button>
                </div>
              </>
            ) : (
              activeFile && (
                <CodeEditor
                  key={activeFile.name}
                  path={`${session}/${activeFile.name}`}
                  value={activeFile.content}
                  onChange={(v) => change(activeFile.name, v)}
                />
              )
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
