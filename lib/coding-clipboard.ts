// Copy/paste INSIDE the student's own editor. The copied code is kept only in
// this page's memory; the computer's clipboard gets a marker sentence instead
// of the code. So on paste: our marker = the student's own code (allowed),
// anything else = it came from outside (blocked) — even if it was copied
// after something inside the editor. A refresh, another tab or another
// student gets a different marker id, so their markers read as "stale".
const MARKER_START = "Copied inside the SAMS code editor";

export interface OwnClip {
  text: string;
  // One entry per cursor when copied with several cursors.
  parts: string[] | null;
  // Copied with nothing selected = the whole line (pastes as its own line).
  wholeLine: boolean;
}

export type PasteSource = { from: "own"; clip: OwnClip } | { from: "stale" } | { from: "outside" };

export function createOwnClipboard(id: string) {
  const marker = `${MARKER_START} (${id}) — it can only be pasted there.`;
  let clip: OwnClip | null = null;
  return {
    marker,
    store(next: OwnClip) {
      clip = next;
    },
    read(systemText: string): PasteSource {
      const text = systemText.trim();
      if (clip && text === marker) return { from: "own", clip };
      if (/^Copied inside the SAMS code editor \([a-z0-9-]+\) — it can only be pasted there\.$/.test(text)) {
        return { from: "stale" };
      }
      return { from: "outside" };
    },
  };
}
