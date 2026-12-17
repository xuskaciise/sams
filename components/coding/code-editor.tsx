"use client";

import { useEffect, useRef, useState } from "react";
import Editor, { loader, type OnMount } from "@monaco-editor/react";
import { Loader2 } from "lucide-react";
import { emmetCSS, emmetHTML } from "emmet-monaco-es";
import { closingTagFor, monacoLanguageFor } from "@/lib/coding";
import { createOwnClipboard, type OwnClip } from "@/lib/coding-clipboard";
import { createPaceTracker, isOutsideBurst, squash } from "@/lib/coding-integrity";

// Monaco is served from our own server (public/monaco, copied there by
// scripts/copy-monaco.mjs) — far faster than the public CDN on campus.
loader.config({ paths: { vs: "/monaco/vs" } });

// Emmet like VS Code: "div*3.box", "ul>li*5", "lorem", "lorem12" + Tab/Enter.
// Registered once per page (Monaco is a single global instance).
let emmetRegistered = false;
function registerEmmet(monaco: Parameters<OnMount>[1]) {
  if (emmetRegistered) return;
  emmetRegistered = true;
  emmetHTML(monaco, ["html"]);
  emmetCSS(monaco, ["css"]);
}

// One per page load, shared by every file the student opens.
const ownClipboard = createOwnClipboard(Math.random().toString(36).slice(2, 10) || "x");

type EditorInstance = Parameters<OnMount>[0];
type ContentChange = Parameters<Parameters<EditorInstance["onDidChangeModelContent"]>[0]>[0];

// Edits the editor itself makes for the student: accepting a suggestion and
// Emmet / snippets.
function isEditorHelp(e: ContentChange): boolean {
  // In the event, but not in Monaco's public types.
  const reasons = (e as { detailedReasons?: { metadata?: { source?: string } }[] }).detailedReasons ?? [];
  return reasons.length > 0 && reasons.every((r) => r.metadata?.source === "suggest" || r.metadata?.source === "snippet");
}

// What Ctrl+C would copy: the selection(s), or the whole line(s) when
// nothing is selected — same as VS Code.
function selectedCode(editor: EditorInstance): OwnClip | null {
  const model = editor.getModel();
  const selections = editor.getSelections();
  if (!model || !selections?.length) return null;
  const filled = selections.filter((sel) => !sel.isEmpty());
  if (filled.length === 0) {
    const lines = [...new Set(selections.map((sel) => sel.startLineNumber))].sort((a, b) => a - b);
    return { text: lines.map((n) => model.getLineContent(n) + model.getEOL()).join(""), parts: null, wholeLine: true };
  }
  const parts = filled
    .sort((a, b) => a.startLineNumber - b.startLineNumber || a.startColumn - b.startColumn)
    .map((sel) => model.getValueInRange(sel));
  return { text: parts.join(model.getEOL()), parts: parts.length > 1 ? parts : null, wholeLine: false };
}

// The editor's own small boxes (Find / Replace / Rename), when the event
// came from one of them rather than from the code.
function widgetInput(e: Event, editor: EditorInstance): HTMLInputElement | HTMLTextAreaElement | null {
  const t = e.target;
  if (editor.hasTextFocus()) return null;
  return t instanceof HTMLInputElement || t instanceof HTMLTextAreaElement ? t : null;
}

let preload: Promise<unknown> | null = null;
// Starts downloading the editor early (e.g. while the student types their
// ID) so it opens instantly.
export function preloadMonaco() {
  if (typeof window === "undefined") return;
  preload ??= loader.init().catch(() => {
    preload = null;
  });
}

// Monaco (the VS Code editor) for one file. UNCONTROLLED on purpose:
// `path` names the Monaco model and `value` only seeds it the first time
// that path is opened, so typing never round-trips through React state —
// that's what keeps it fast. Give a different path to start fresh. With
// `ownClipboardOnly` (the student's editor) copy, cut and paste work between
// the student's own files, but code from anywhere else — another tab, a
// website, another program, text dragged in — is stopped (caught in the
// CAPTURE phase on the wrapper, before Monaco sees it) and reported through
// onBlocked so the page can warn and count it. See lib/coding-clipboard.ts.
// Code that gets in WITHOUT a paste event (a phone keyboard's clipboard, an
// auto-typing tool, a script) is recognised by its pace and taken out again —
// see lib/coding-integrity.ts.
export function CodeEditor({
  path,
  value,
  onChange,
  readOnly = false,
  ownClipboardOnly = false,
  onBlocked,
  onAssisted,
  onCursor,
  live = false,
  highlightLine = null,
}: {
  path: string;
  value: string;
  onChange?: (value: string) => void;
  readOnly?: boolean;
  ownClipboardOnly?: boolean;
  onBlocked?: (kind: "paste" | "drop" | "stale") => void;
  // Characters that came from the editor's own help (suggestions, Emmet,
  // undo, the student's own copied code) rather than from typing.
  onAssisted?: (chars: number) => void;
  onCursor?: (line: number, column: number) => void;
  // Read-only live view (lecturer watching a student): keep the model in
  // step with `value` as it changes, without jumping the scroll position.
  live?: boolean;
  // Line to mark and scroll to (the student's cursor) — live view only.
  highlightLine?: number | null;
}) {
  const wrapperRef = useRef<HTMLDivElement>(null);
  type MonacoInstance = Parameters<OnMount>[1];
  const [mounted, setMounted] = useState<{ editor: EditorInstance; monaco: MonacoInstance } | null>(null);
  const decorations = useRef<ReturnType<EditorInstance["createDecorationsCollection"]> | null>(null);

  useEffect(() => {
    if (!live || !mounted) return;
    const model = mounted.editor.getModel();
    if (!model || model.getValue() === value) return;
    const view = mounted.editor.saveViewState();
    model.setValue(value);
    if (view) mounted.editor.restoreViewState(view);
  }, [live, mounted, value, path]);

  useEffect(() => {
    if (!live || !mounted) return;
    const { editor, monaco } = mounted;
    decorations.current ??= editor.createDecorationsCollection();
    const lines = editor.getModel()?.getLineCount() ?? 0;
    if (!highlightLine || highlightLine > lines) {
      decorations.current.clear();
      return;
    }
    decorations.current.set([
      {
        range: new monaco.Range(highlightLine, 1, highlightLine, 1),
        options: { isWholeLine: true, className: "sams-live-line", linesDecorationsClassName: "sams-live-gutter" },
      },
    ]);
    editor.revealLineInCenterIfOutsideViewport(highlightLine);
  }, [live, mounted, highlightLine, value, path]);
  const editorRef = useRef<EditorInstance | null>(null);
  const pastingOwn = useRef(false);
  const onBlockedRef = useRef(onBlocked);
  const onCursorRef = useRef(onCursor);
  const onAssistedRef = useRef(onAssisted);
  useEffect(() => {
    onAssistedRef.current = onAssisted;
    onBlockedRef.current = onBlocked;
    onCursorRef.current = onCursor;
  });

  useEffect(() => {
    const el = wrapperRef.current;
    if (!el || !ownClipboardOnly) return;
    const halt = (e: Event) => {
      e.preventDefault();
      e.stopPropagation();
    };
    const onCopy = (e: ClipboardEvent) => {
      halt(e);
      const editor = editorRef.current;
      if (!editor) return;
      const box = widgetInput(e, editor);
      const boxText = box?.value.slice(box.selectionStart ?? 0, box.selectionEnd ?? 0);
      const clip = box ? (boxText ? { text: boxText, parts: null, wholeLine: false } : null) : selectedCode(editor);
      if (!clip) return;
      ownClipboard.store(clip);
      e.clipboardData?.setData("text/plain", ownClipboard.marker);
      if (e.type !== "cut") return;
      if (box) document.execCommand("delete");
      else editor.trigger("keyboard", "cut", null);
    };
    const onPaste = (e: ClipboardEvent) => {
      halt(e);
      const editor = editorRef.current;
      const source = ownClipboard.read(e.clipboardData?.getData("text/plain") ?? "");
      if (source.from !== "own") {
        onBlockedRef.current?.(source.from === "stale" ? "stale" : "paste");
        return;
      }
      if (!editor) return;
      const { clip } = source;
      if (widgetInput(e, editor)) {
        document.execCommand("insertText", false, clip.text);
        return;
      }
      pastingOwn.current = true;
      try {
        editor.trigger("keyboard", "paste", {
          text: clip.text,
          pasteOnNewLine: clip.wholeLine,
          multicursorText: clip.parts,
          mode: null,
        });
      } finally {
        pastingOwn.current = false;
      }
    };
    const onDrop = (e: Event) => {
      halt(e);
      onBlockedRef.current?.("drop");
    };
    const onDragOver = (e: Event) => e.preventDefault();
    // Text inserted by paste/drop at the browser-input level (covers
    // middle-click paste on Linux, and browsers' own Edit > Paste).
    const onBeforeInput = (e: Event) => {
      const t = (e as InputEvent).inputType ?? "";
      if (t.startsWith("insertFromPaste") || t === "insertFromDrop" || t === "insertFromYank") {
        e.preventDefault();
        e.stopPropagation();
        onBlockedRef.current?.(t === "insertFromDrop" ? "drop" : "paste");
      }
    };
    el.addEventListener("beforeinput", onBeforeInput, true);
    el.addEventListener("paste", onPaste, true);
    el.addEventListener("copy", onCopy, true);
    el.addEventListener("cut", onCopy, true);
    el.addEventListener("drop", onDrop, true);
    el.addEventListener("dragover", onDragOver, true);
    el.addEventListener("contextmenu", onDragOver, true);
    return () => {
      el.removeEventListener("beforeinput", onBeforeInput, true);
      el.removeEventListener("paste", onPaste, true);
      el.removeEventListener("copy", onCopy, true);
      el.removeEventListener("cut", onCopy, true);
      el.removeEventListener("drop", onDrop, true);
      el.removeEventListener("dragover", onDragOver, true);
      el.removeEventListener("contextmenu", onDragOver, true);
    };
  }, [ownClipboardOnly]);

  const handleMount: OnMount = (editor, monaco) => {
    registerEmmet(monaco);
    editorRef.current = editor;
    setMounted({ editor, monaco });
    editor.onDidChangeCursorPosition((e) => onCursorRef.current?.(e.position.lineNumber, e.position.column));

    // Auto-close HTML tags like VS Code: typing ">" after "<p" adds "</p>"
    // and leaves the cursor between the two.
    editor.onDidChangeModelContent((e) => {
      if (readOnly || e.isUndoing || e.isRedoing || e.isFlush) return;
      const model = editor.getModel();
      if (!model || model.getLanguageId() !== "html") return;
      const change = e.changes[e.changes.length - 1];
      if (!change || change.text !== ">") return;
      const pos = editor.getPosition();
      if (!pos) return;
      const line = model.getLineContent(pos.lineNumber);
      const closing = closingTagFor(line.slice(0, pos.column - 1), line.slice(pos.column - 1));
      if (!closing) return;
      const range = new monaco.Range(pos.lineNumber, pos.column, pos.lineNumber, pos.column);
      editor.executeEdits("auto-close-tag", [{ range, text: closing }], [new monaco.Selection(pos.lineNumber, pos.column, pos.lineNumber, pos.column)]);
    });

    if (!ownClipboardOnly) return;

    // Last line of defence, for code that gets in by any other route. `good`
    // is the file as the student really wrote it; anything that appears too
    // fast to be typed puts it back.
    let good = editor.getModel()?.getValue() ?? "";
    let runStart = good; // the file when the current run of keys began
    let restoring = false;
    let burst = "";
    let tooFast = false;
    let check: ReturnType<typeof setTimeout> | null = null;
    const pace = createPaceTracker();

    const restore = (value: string) => {
      const model = editor.getModel();
      const view = editor.saveViewState();
      editor.trigger("guard", "hideSuggestWidget", null);
      restoring = true;
      // setValue also clears the undo history, so Ctrl+Z can't bring it back.
      model?.setValue(value);
      restoring = false;
      if (view) editor.restoreViewState(view);
      good = runStart = value;
      pace.reset();
      onBlockedRef.current?.("paste");
    };
    const settle = () => {
      if (check) clearTimeout(check);
      check = null;
      const now = editor.getModel()?.getValue() ?? "";
      const text = burst;
      const typedByTool = tooFast;
      burst = "";
      tooFast = false;
      if (isOutsideBurst(text, good, now)) restore(good);
      else if (typedByTool) restore(runStart);
      else good = now;
    };
    editor.onDidChangeModel(() => {
      if (check) clearTimeout(check);
      check = null;
      burst = "";
      tooFast = false;
      good = runStart = editor.getModel()?.getValue() ?? "";
      pace.reset();
    });
    editor.onDidChangeModelContent((e) => {
      if (restoring) return;
      // The same text at several cursors, or Replace all, counts once.
      const text = [...new Set(e.changes.map((c) => c.text))].join("");
      if (pastingOwn.current || e.isUndoing || e.isRedoing || isEditorHelp(e)) {
        onAssistedRef.current?.(squash(text).length);
        if (!check) good = editor.getModel()?.getValue() ?? "";
        return;
      }
      burst += text;
      if (e.changes.length === 1 && text) {
        const key = pace.key(text, performance.now());
        if (key.newRun) runStart = good;
        tooFast ||= key.tooFast;
      }
      // Judge it a moment later: text poured in arrives as many tiny edits in
      // the same instant.
      check ??= setTimeout(settle, 80);
    });
    // The editor's own Paste command (no clipboard event to catch).
    editor.onDidPaste((e) => {
      if (pastingOwn.current || e.range.isEmpty()) return;
      if (check) clearTimeout(check);
      check = null;
      burst = "";
      restore(good);
    });
    // No command palette (it exposes Paste and other clipboard commands).
    editor.addCommand(monaco.KeyCode.F1, () => {});
  };

  return (
    <div ref={wrapperRef} className="h-full w-full">
      <Editor
        path={path}
        language={monacoLanguageFor(path)}
        defaultValue={value}
        theme="vs-dark"
        onChange={(v) => onChange?.(v ?? "")}
        onMount={handleMount}
        loading={
          <div className="flex items-center gap-2 text-sm text-slate-400">
            <Loader2 className="size-4 animate-spin" /> Loading editor…
          </div>
        }
        options={{
          readOnly,
          domReadOnly: readOnly,
          fontSize: 14,
          fontFamily: "'JetBrains Mono', 'Fira Code', Menlo, Consolas, monospace",
          fontLigatures: true,
          minimap: { enabled: true, renderCharacters: false, maxColumn: 80 },
          quickSuggestionsDelay: 0,
          smoothScrolling: false,
          cursorBlinking: "blink",
          cursorSmoothCaretAnimation: "off",
          bracketPairColorization: { enabled: true },
          guides: { bracketPairs: true, indentation: true },
          automaticLayout: true,
          scrollBeyondLastLine: false,
          tabSize: 2,
          wordWrap: "on",
          padding: { top: 12 },
          renderLineHighlight: "all",
          contextmenu: !ownClipboardOnly,
          dragAndDrop: !ownClipboardOnly,
          dropIntoEditor: { enabled: !ownClipboardOnly },
          copyWithSyntaxHighlighting: false,
        }}
      />
    </div>
  );
}
