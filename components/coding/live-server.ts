import type { CodingFile, CodingLanguageValue } from "@/lib/coding";

// "Open live server": the editor tab publishes its current files on its own
// window; the live tab (opened with window.open) reads them from
// window.opener. Nothing goes through the server, so it updates while the
// student types, and it always shows the editor tab that opened it.
export interface LiveServerSource {
  files: CodingFile[];
  language: CodingLanguageValue;
}

declare global {
  interface Window {
    __samsLiveServer?: LiveServerSource;
    // How long the live tab was on screen since the student left the editor.
    __samsLiveMs?: number;
  }
}

export function readLiveServerSource(): LiveServerSource | null {
  try {
    return (window.opener as Window | null)?.__samsLiveServer ?? null;
  } catch {
    return null; // the editor tab went to another website
  }
}

// Looking at your own live tab isn't "leaving the editor".
export function countLiveTabTime(ms: number) {
  try {
    const editor = window.opener as Window | null;
    if (editor && !document.hidden && document.hasFocus()) editor.__samsLiveMs = (editor.__samsLiveMs ?? 0) + ms;
  } catch {
    // the editor tab went to another website
  }
}
