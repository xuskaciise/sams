"use client";

import { useEffect, useRef } from "react";
import Editor, { type OnMount } from "@monaco-editor/react";
import { Loader2 } from "lucide-react";
import { monacoLanguageFor } from "@/lib/coding";

// Monaco (the VS Code editor) for one file. With `blockClipboard`, every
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
}: {
  path: string;
  value: string;
  onChange?: (value: string) => void;
  readOnly?: boolean;
  blockClipboard?: boolean;
  onBlocked?: (kind: "paste" | "copy" | "drop") => void;
  onCursor?: (line: number, column: number) => void;
}) {
  const wrapperRef = useRef<HTMLDivElement>(null);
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
    el.addEventListener("paste", onPaste, true);
    el.addEventListener("copy", onCopy, true);
    el.addEventListener("cut", onCopy, true);
    el.addEventListener("drop", onDrop, true);
    el.addEventListener("dragover", onDragOver, true);
    el.addEventListener("contextmenu", onDragOver, true);
    return () => {
      el.removeEventListener("paste", onPaste, true);
      el.removeEventListener("copy", onCopy, true);
      el.removeEventListener("cut", onCopy, true);
      el.removeEventListener("drop", onDrop, true);
      el.removeEventListener("dragover", onDragOver, true);
      el.removeEventListener("contextmenu", onDragOver, true);
    };
  }, [blockClipboard]);

  const handleMount: OnMount = (editor, monaco) => {
    editor.onDidChangeCursorPosition((e) => onCursorRef.current?.(e.position.lineNumber, e.position.column));
    if (!blockClipboard) return;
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
        value={value}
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
          minimap: { enabled: true, scale: 1 },
          smoothScrolling: true,
          cursorBlinking: "smooth",
          cursorSmoothCaretAnimation: "on",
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
