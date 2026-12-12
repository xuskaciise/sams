"use client";

import { useState } from "react";
import { ImageIcon } from "lucide-react";

// Shown in the editor area when an image file is open (like VS Code's
// image preview): the picture on a checkerboard, its size, and the path to
// use in code.
export function ImageViewer({ name, dataUrl, note }: { name: string; dataUrl: string; note?: string }) {
  const [dims, setDims] = useState<{ w: number; h: number } | null>(null);
  const kb = Math.round((dataUrl.length - dataUrl.indexOf(",") - 1) * 0.75 / 1024);
  return (
    <div className="flex h-full flex-col bg-[#1e1e1e]">
      <div className="flex min-h-0 flex-1 items-center justify-center overflow-auto bg-[repeating-conic-gradient(#2a2a2a_0%_25%,#1f1f1f_0%_50%)] bg-[length:20px_20px] p-6">
        {dataUrl ? (
          // eslint-disable-next-line @next/next/no-img-element
          <img
            src={dataUrl}
            alt={name}
            onLoad={(e) => setDims({ w: e.currentTarget.naturalWidth, h: e.currentTarget.naturalHeight })}
            className="max-h-full max-w-full object-contain shadow-2xl"
          />
        ) : (
          <ImageIcon className="size-12 text-slate-600" />
        )}
      </div>
      <div className="flex flex-wrap items-center gap-x-4 gap-y-1 border-t border-black/40 bg-[#252526] px-4 py-2 text-xs text-slate-400">
        <span className="font-mono text-slate-200">{name}</span>
        {dims && (
          <span>
            {dims.w} × {dims.h}px
          </span>
        )}
        <span>{kb} KB</span>
        <span className="ml-auto">
          Use it in code: <code className="rounded bg-black/30 px-1.5 py-0.5 text-sky-300">{name}</code>
        </span>
        {note && <span className="w-full text-amber-300/80">{note}</span>}
      </div>
    </div>
  );
}
