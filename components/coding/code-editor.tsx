"use client";

import { useEffect, useRef, useState } from "react";
import Editor, { loader, type OnMount } from "@monaco-editor/react";
import { Loader2 } from "lucide-react";
import { emmetCSS, emmetHTML } from "emmet-monaco-es";
import { closingTagFor, monacoLanguageFor } from "@/lib/coding";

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
// that's what keeps it fast. Give a different path to start fresh. With `blockClipboard`, every
// way of copying or pasting is stopped: the Ctrl/Cmd+C/V/X and
// Shift/Ctrl+Insert shortcuts, the right-click menu, the browser's own
// copy/cut/paste events (caught in the CAPTURE phase on the wrapper, before
// Monaco's hidden textarea sees them), and drag-and-drop of text. Each
// blocked try calls onBlocked so the page can warn and count it.
export function CodeEditor({
  path,
  value,
  onChange,
  readOnly = false,
  blockClipboard = false,
  onBlocked,
  onCursor,
  live = false,
  highlightLine = null,
}: {
  path: string;
  value: string;
  onChange?: (value: string) => void;
  readOnly?: boolean;
  blockClipboard?: boolean;
  onBlocked?: (kind: "paste" | "copy" | "drop") => void;
  onCursor?: (line: number, column: number) => void;
  // Read-only live view (lecturer watching a student): keep the model in
  // step with `value` as it changes, without jumping the scroll position.
  live?: boolean;
  // Line to mark and scroll to (the student's cursor) — live view only.
  highlightLine?: number | null;
}) {
  const wrapperRef = useRef<HTMLDivElement>(null);
  type EditorInstance = Parameters<OnMount>[0];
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
  const onBlockedRef = useRef(onBlocked);
  const onCursorRef = useRef(onCursor);
  useEffect(() => {
    onBlockedRef.current = onBlocked;
    onCursorRef.current = onCursor;
  });

  useEffect(() => {
    const el = wrapperRef.current;
    if (!el || !blockClipboard) return;
    const stop = (kind: "paste" | "copy" | "drop") => (e: Event) => {
      e.preventDefault();
      e.stopPropagation();
      onBlockedRef.current?.(kind);
    };
    const onPaste = stop("paste");
    const onCopy = stop("copy");
    const onDrop = stop("drop");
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
  }, [blockClipboard]);

  const handleMount: OnMount = (editor, monaco) => {
    registerEmmet(monaco);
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

    if (!blockClipboard) return;

    // Last line of defence: if a paste still gets in by any route (the
    // editor's own Paste command, F1 command palette, …) remove the pasted
    // text immediately and report it.
    editor.onDidPaste((e) => {
      const model = editor.getModel();
      if (!model || e.range.isEmpty()) return;
      editor.executeEdits("block-paste", [{ range: e.range, text: "" }]);
      onBlockedRef.current?.("paste");
    });
    // No command palette (it exposes Paste and other clipboard commands).
    editor.addCommand(monaco.KeyCode.F1, () => {});

    const { KeyCode, KeyMod } = monaco;
    const block = (kind: "paste" | "copy") => () => onBlockedRef.current?.(kind);
    editor.addCommand(KeyMod.CtrlCmd | KeyCode.KeyV, block("paste"));
    editor.addCommand(KeyMod.CtrlCmd | KeyMod.Shift | KeyCode.KeyV, block("paste"));
    editor.addCommand(KeyMod.Shift | KeyCode.Insert, block("paste"));
    editor.addCommand(KeyMod.CtrlCmd | KeyCode.KeyC, block("copy"));
    editor.addCommand(KeyMod.CtrlCmd | KeyCode.KeyX, block("copy"));
    editor.addCommand(KeyMod.CtrlCmd | KeyCode.Insert, block("copy"));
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
          contextmenu: !blockClipboard,
          dragAndDrop: !blockClipboard,
          dropIntoEditor: { enabled: !blockClipboard },
          copyWithSyntaxHighlighting: false,
        }}
      />
    </div>
  );
}
