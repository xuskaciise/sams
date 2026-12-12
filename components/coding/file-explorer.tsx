"use client";

import { useMemo, useRef, useState } from "react";
import {
  ChevronDown,
  ChevronRight,
  FilePlus2,
  Folder,
  FolderOpen,
  FolderPlus,
  ImagePlus,
  Lock,
  Trash2,
} from "lucide-react";
import { FileIcon } from "@/components/coding/file-icon";
import {
  LANGUAGE_META,
  allowedExtensions,
  baseName,
  buildFileTree,
  fileNameError,
  folderNameError,
  type CodingFile,
  type CodingLanguageValue,
  type FileTreeFolder,
} from "@/lib/coding";
import { cn } from "@/lib/utils";

type Creating = { kind: "file" | "folder"; parent: string } | null;

// VS Code-like Explorer: a folder tree with collapsible folders, and per
// folder: new file, new folder, upload image (web languages), delete.
// Files whose name is in `protectedNames` (the lecturer's assets) show a
// lock and can't be deleted; neither can a folder that contains one.
export function FileExplorer({
  files,
  language,
  active,
  locked,
  protectedNames,
  onOpen,
  onCreateFile,
  onCreateFolder,
  onUpload,
  onDeleteFile,
  onDeleteFolder,
}: {
  files: CodingFile[];
  language: CodingLanguageValue;
  active: string;
  locked: boolean;
  protectedNames: Set<string>;
  onOpen: (name: string) => void;
  onCreateFile: (path: string) => void;
  onCreateFolder: (path: string) => void;
  onUpload: (parent: string, list: FileList) => void;
  onDeleteFile: (name: string) => void;
  onDeleteFolder: (path: string) => void;
}) {
  const tree = useMemo(() => buildFileTree(files), [files]);
  const canUpload = LANGUAGE_META[language].run === "web";
  const [collapsed, setCollapsed] = useState<Set<string>>(new Set());
  const [creating, setCreating] = useState<Creating>(null);
  const [draft, setDraft] = useState("");
  const [error, setError] = useState<string | null>(null);
  const uploadRef = useRef<HTMLInputElement>(null);
  const uploadParent = useRef("");

  const names = files.map((f) => f.name);
  const isProtected = (name: string) => protectedNames.has(name.toLowerCase());
  const folderHasProtected = (path: string) =>
    files.some((f) => f.name.startsWith(path + "/") && isProtected(f.name));

  function startCreate(kind: "file" | "folder", parent: string) {
    setCreating({ kind, parent });
    setDraft("");
    setError(null);
    if (parent) setCollapsed((c) => { const n = new Set(c); n.delete(parent); return n; });
  }

  function commit() {
    if (!creating) return;
    const name = draft.trim().replace(/^\/+|\/+$/g, "");
    if (!name) return setCreating(null);
    const path = creating.parent ? `${creating.parent}/${name}` : name;
    const err =
      creating.kind === "file" ? fileNameError(path, language, names) : folderNameError(path, names);
    if (err) return setError(err);
    if (creating.kind === "file") onCreateFile(path);
    else onCreateFolder(path);
    setCreating(null);
  }

  function pickUpload(parent: string) {
    uploadParent.current = parent;
    uploadRef.current?.click();
  }

  function toggle(path: string) {
    setCollapsed((c) => {
      const n = new Set(c);
      if (n.has(path)) n.delete(path);
      else n.add(path);
      return n;
    });
  }

  const actionBtn = "rounded p-0.5 text-slate-400 hover:bg-white/10 hover:text-white";

  function folderActions(path: string) {
    if (locked) return null;
    return (
      <span className="ml-auto flex items-center gap-0.5 opacity-0 group-hover:opacity-100">
        <button type="button" title="New file" className={actionBtn} onClick={(e) => { e.stopPropagation(); startCreate("file", path); }}>
          <FilePlus2 className="size-3.5" />
        </button>
        <button type="button" title="New folder" className={actionBtn} onClick={(e) => { e.stopPropagation(); startCreate("folder", path); }}>
          <FolderPlus className="size-3.5" />
        </button>
        {canUpload && (
          <button type="button" title="Upload image" className={actionBtn} onClick={(e) => { e.stopPropagation(); pickUpload(path); }}>
            <ImagePlus className="size-3.5" />
          </button>
        )}
        {path && !folderHasProtected(path) && (
          <button type="button" title={`Delete ${baseName(path)}`} className={actionBtn} onClick={(e) => { e.stopPropagation(); onDeleteFolder(path); }}>
            <Trash2 className="size-3.5" />
          </button>
        )}
      </span>
    );
  }

  function creatingRow(parent: string, depth: number) {
    if (!creating || creating.parent !== parent) return null;
    return (
      <div className="py-0.5 pr-2" style={{ paddingLeft: 12 + depth * 12 }}>
        <div className="flex items-center gap-1.5">
          {creating.kind === "folder" ? (
            <Folder className="size-4 shrink-0 text-amber-400" />
          ) : (
            <FileIcon name={draft || "x.txt"} />
          )}
          <input
            autoFocus
            value={draft}
            onChange={(e) => {
              setDraft(e.target.value);
              setError(null);
            }}
            onKeyDown={(e) => {
              if (e.key === "Enter") commit();
              if (e.key === "Escape") setCreating(null);
            }}
            onBlur={() => !draft && setCreating(null)}
            placeholder={creating.kind === "folder" ? "folder name" : `name.${allowedExtensions(language)[0]}`}
            className="w-full rounded border border-sky-500 bg-[#3c3c3c] px-2 py-0.5 font-mono text-xs text-white outline-none"
          />
        </div>
        {error && <p className="mt-1 text-[11px] text-red-400">{error}</p>}
      </div>
    );
  }

  function renderFolder(node: FileTreeFolder, depth: number): React.ReactNode {
    const open = !collapsed.has(node.path);
    return (
      <>
        {node.path && (
          <div
            className="group flex cursor-pointer items-center gap-1 py-1 pr-2 hover:bg-[#2a2d2e]"
            style={{ paddingLeft: 4 + (depth - 1) * 12 }}
            onClick={() => toggle(node.path)}
            title={node.path}
          >
            {open ? <ChevronDown className="size-3.5 shrink-0 text-slate-400" /> : <ChevronRight className="size-3.5 shrink-0 text-slate-400" />}
            {open ? <FolderOpen className="size-4 shrink-0 text-amber-400" /> : <Folder className="size-4 shrink-0 text-amber-400" />}
            <span className="truncate">{node.name}</span>
            {folderActions(node.path)}
          </div>
        )}
        {open && (
          <>
            {creatingRow(node.path, depth)}
            {node.folders.map((f) => (
              <div key={f.path}>{renderFolder(f, depth + 1)}</div>
            ))}
            {node.files.map((f) => (
              <div
                key={f.name}
                title={f.name}
                className={cn(
                  "group flex cursor-pointer items-center gap-2 py-1 pr-2",
                  f.name === active ? "bg-[#37373d] text-white" : "hover:bg-[#2a2d2e]"
                )}
                style={{ paddingLeft: 22 + (depth - 1) * 12 + (node.path ? 0 : -4) }}
                onClick={() => onOpen(f.name)}
              >
                <FileIcon name={f.name} />
                <span className="flex-1 truncate">{baseName(f.name)}</span>
                {isProtected(f.name) ? (
                  <span title="Provided by your lecturer (read-only)">
                    <Lock className="size-3 text-slate-500" />
                  </span>
                ) : (
                  !locked && (
                    <button
                      type="button"
                      title={`Delete ${baseName(f.name)}`}
                      onClick={(e) => {
                        e.stopPropagation();
                        onDeleteFile(f.name);
                      }}
                      className="rounded p-0.5 opacity-0 group-hover:opacity-100 hover:bg-white/10"
                    >
                      <Trash2 className="size-3.5" />
                    </button>
                  )
                )}
              </div>
            ))}
          </>
        )}
      </>
    );
  }

  return (
    <div className="flex-1 overflow-auto py-1 text-[13px]">
      <div className="group flex items-center px-3 py-1 text-[11px] font-semibold text-slate-400 uppercase">
        <span>Files</span>
        {!locked && (
          <span className="ml-auto flex items-center gap-0.5">
            <button type="button" title="New file" className={actionBtn} onClick={() => startCreate("file", "")}>
              <FilePlus2 className="size-4" />
            </button>
            <button type="button" title="New folder" className={actionBtn} onClick={() => startCreate("folder", "")}>
              <FolderPlus className="size-4" />
            </button>
            {canUpload && (
              <button type="button" title="Upload image" className={actionBtn} onClick={() => pickUpload("")}>
                <ImagePlus className="size-4" />
              </button>
            )}
          </span>
        )}
      </div>
      {renderFolder(tree, 1)}
      <input
        ref={uploadRef}
        type="file"
        accept="image/png,image/jpeg,image/webp,image/gif,image/svg+xml"
        multiple
        className="hidden"
        onChange={(e) => {
          if (e.target.files?.length) onUpload(uploadParent.current, e.target.files);
          e.target.value = "";
        }}
      />
      <p className="px-3 pt-3 text-[11px] text-slate-500">
        Allowed: {allowedExtensions(language).map((e) => "." + e).join(" ")}
        {canUpload && " · images up to 500KB"}
      </p>
    </div>
  );
}
