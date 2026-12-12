// Pure helpers for CODING assessments — shared by the lecturer form, the
// public student editor (/code/[token]), the review dialog and the server
// actions. No prisma import, so client components can use it.

export const CODING_LANGUAGES = ["HTML_CSS", "HTML_CSS_JS", "JAVASCRIPT", "PYTHON", "CPP", "C", "JAVA"] as const;
export type CodingLanguageValue = (typeof CODING_LANGUAGES)[number];

// A type alias (not an interface) so it's assignable to Prisma's JSON input.
export type CodingFile = {
  name: string;
  content: string;
};

interface LanguageMeta {
  label: string;
  // Extensions a student may create a file with (lower-case, no dot).
  extensions: string[];
  // "web" = live browser preview; "console" = JS run in a sandbox with a
  // console panel; "none" = edit only (no in-browser compiler for it).
  run: "web" | "console" | "none";
  starter: CodingFile[];
}

export const LANGUAGE_META: Record<CodingLanguageValue, LanguageMeta> = {
  HTML_CSS: {
    label: "HTML & CSS",
    extensions: ["html", "css"],
    run: "web",
    starter: [
      {
        name: "index.html",
        content:
          '<!DOCTYPE html>\n<html lang="en">\n<head>\n  <meta charset="UTF-8">\n  <title>My page</title>\n  <link rel="stylesheet" href="style.css">\n</head>\n<body>\n  <h1>Hello!</h1>\n</body>\n</html>\n',
      },
      { name: "style.css", content: "body {\n  font-family: sans-serif;\n}\n" },
    ],
  },
  HTML_CSS_JS: {
    label: "HTML, CSS & JavaScript",
    extensions: ["html", "css", "js"],
    run: "web",
    starter: [
      {
        name: "index.html",
        content:
          '<!DOCTYPE html>\n<html lang="en">\n<head>\n  <meta charset="UTF-8">\n  <title>My page</title>\n  <link rel="stylesheet" href="style.css">\n</head>\n<body>\n  <h1>Hello!</h1>\n\n  <script src="script.js"></script>\n</body>\n</html>\n',
      },
      { name: "style.css", content: "body {\n  font-family: sans-serif;\n}\n" },
      { name: "script.js", content: "" },
    ],
  },
  JAVASCRIPT: {
    label: "JavaScript",
    extensions: ["js"],
    run: "console",
    starter: [{ name: "main.js", content: 'console.log("Hello!");\n' }],
  },
  PYTHON: {
    label: "Python",
    extensions: ["py", "txt"],
    run: "none",
    starter: [{ name: "main.py", content: 'print("Hello!")\n' }],
  },
  CPP: {
    label: "C++",
    extensions: ["cpp", "h", "hpp", "txt"],
    run: "none",
    starter: [
      {
        name: "main.cpp",
        content: '#include <iostream>\nusing namespace std;\n\nint main() {\n    cout << "Hello!" << endl;\n    return 0;\n}\n',
      },
    ],
  },
  C: {
    label: "C",
    extensions: ["c", "h", "txt"],
    run: "none",
    starter: [{ name: "main.c", content: '#include <stdio.h>\n\nint main(void) {\n    printf("Hello!\\n");\n    return 0;\n}\n' }],
  },
  JAVA: {
    label: "Java",
    extensions: ["java", "txt"],
    run: "none",
    starter: [
      {
        name: "Main.java",
        content: 'public class Main {\n    public static void main(String[] args) {\n        System.out.println("Hello!");\n    }\n}\n',
      },
    ],
  },
};

// Monaco language id for a file name.
export function monacoLanguageFor(name: string): string {
  const ext = name.split(".").pop()?.toLowerCase() ?? "";
  const map: Record<string, string> = {
    html: "html",
    css: "css",
    js: "javascript",
    py: "python",
    cpp: "cpp",
    hpp: "cpp",
    h: "cpp",
    c: "c",
    java: "java",
    txt: "plaintext",
  };
  return map[ext] ?? "plaintext";
}

// Paste tries allowed before the student's editor is locked (the 4th
// try locks it; the lecturer can unlock, which resets the count).
export const PASTE_LOCK_LIMIT = 4;

// Most computers a lecturer can allow one student to use for a task.
export const MAX_DEVICES_LIMIT = 5;

// Short "Chrome · Windows" label for a computer's browser.
export function browserLabel(ua: string | null | undefined): string {
  if (!ua) return "Unknown browser";
  const browser = /Edg\//.test(ua)
    ? "Edge"
    : /OPR\//.test(ua)
      ? "Opera"
      : /Firefox\//.test(ua)
        ? "Firefox"
        : /Chrome\//.test(ua)
          ? "Chrome"
          : /Safari\//.test(ua)
            ? "Safari"
            : "Browser";
  const os = /Windows/.test(ua)
    ? "Windows"
    : /Android/.test(ua)
      ? "Android"
      : /iPhone|iPad/.test(ua)
        ? "iOS"
        : /Mac OS X/.test(ua)
          ? "Mac"
          : /CrOS/.test(ua)
            ? "ChromeOS"
            : /Linux/.test(ua)
              ? "Linux"
              : "";
  return os ? `${browser} · ${os}` : browser;
}

export const MAX_FILES = 20;
export const MAX_FILE_CHARS = 100_000;
export const MAX_TOTAL_CHARS = 300_000;
const FILE_NAME_PATTERN = /^[A-Za-z0-9_-][A-Za-z0-9_.-]{0,59}$/;

// Validates a single new file name for this language; returns an error
// message or null.
export function fileNameError(name: string, language: CodingLanguageValue, existing: string[]): string | null {
  const trimmed = name.trim();
  if (!FILE_NAME_PATTERN.test(trimmed) || !trimmed.includes(".")) {
    return "Use a name like page.html — letters, numbers, - _ . only.";
  }
  const ext = trimmed.split(".").pop()!.toLowerCase();
  const allowed = LANGUAGE_META[language].extensions;
  if (!allowed.includes(ext)) return `Allowed file types: ${allowed.map((e) => "." + e).join(", ")}`;
  if (existing.some((n) => n.toLowerCase() === trimmed.toLowerCase())) return "A file with that name already exists.";
  if (existing.length >= MAX_FILES) return `At most ${MAX_FILES} files.`;
  return null;
}

// Server-side check of a whole submitted file set. Returns the cleaned list
// or null when it breaks a rule (never trust the client's own checks).
export function sanitizeFiles(input: unknown, language: CodingLanguageValue): CodingFile[] | null {
  if (!Array.isArray(input) || input.length === 0 || input.length > MAX_FILES) return null;
  const seen = new Set<string>();
  const out: CodingFile[] = [];
  let total = 0;
  for (const raw of input) {
    if (!raw || typeof raw !== "object") return null;
    const { name, content } = raw as Record<string, unknown>;
    if (typeof name !== "string" || typeof content !== "string") return null;
    if (!FILE_NAME_PATTERN.test(name) || !name.includes(".")) return null;
    const ext = name.split(".").pop()!.toLowerCase();
    if (!LANGUAGE_META[language].extensions.includes(ext)) return null;
    if (seen.has(name.toLowerCase())) return null;
    if (content.length > MAX_FILE_CHARS) return null;
    total += content.length;
    if (total > MAX_TOTAL_CHARS) return null;
    seen.add(name.toLowerCase());
    out.push({ name, content });
  }
  return out;
}

export function readFiles(value: unknown): CodingFile[] {
  if (!Array.isArray(value)) return [];
  return value.filter(
    (f): f is CodingFile => !!f && typeof f.name === "string" && typeof f.content === "string"
  );
}

// Escapes a string for use inside a RegExp.
function escapeRe(s: string): string {
  return s.replace(/[.*+?^${}()|[\]\\]/g, "\\$&");
}

// Captures console.* and runtime errors inside the preview iframe and
// posts them to the parent page for the console panel.
const CONSOLE_BRIDGE = `<script>(function(){
  function send(level,args){try{parent.postMessage({__samsConsole:true,level:level,text:Array.from(args).map(function(a){
    if(a instanceof Error)return a.message;
    if(typeof a==='object'){try{return JSON.stringify(a)}catch(e){return String(a)}}
    return String(a)}).join(' ')},'*')}catch(e){}}
  ['log','info','warn','error'].forEach(function(l){var o=console[l];console[l]=function(){send(l,arguments);o.apply(console,arguments)}});
  window.addEventListener('error',function(e){send('error',[e.message+(e.lineno?' (line '+e.lineno+')':'')])});
  window.addEventListener('unhandledrejection',function(e){send('error',['Unhandled promise: '+(e.reason&&e.reason.message||e.reason)])});
  document.addEventListener('click',function(e){var a=e.target&&e.target.closest&&e.target.closest('a[href]');
    if(a){var h=a.getAttribute('href');if(h&&!/^#/.test(h)){e.preventDefault();parent.postMessage({__samsNavigate:true,href:h},'*')}}},true);
})();</script>`;

// Builds the iframe srcdoc for the "live server" preview: the chosen HTML
// page with every local <link rel=stylesheet href=x.css> and
// <script src=x.js> replaced by the file's content (there is no real
// server, so relative URLs couldn't load otherwise).
export function buildWebPreview(files: CodingFile[], page: string): string {
  const html = files.find((f) => f.name === page) ?? files.find((f) => f.name.endsWith(".html"));
  if (!html) return `<!doctype html><body style="font-family:sans-serif;color:#64748b;padding:24px">No .html file yet — create index.html to see a preview.</body>`;
  let doc = html.content;
  for (const f of files) {
    const name = escapeRe(f.name);
    if (f.name.endsWith(".css")) {
      const re = new RegExp(`<link[^>]*href=["']\\.?/?${name}["'][^>]*>`, "gi");
      doc = doc.replace(re, () => `<style data-file="${f.name}">\n${f.content}\n</style>`);
    } else if (f.name.endsWith(".js")) {
      const re = new RegExp(`<script([^>]*)src=["']\\.?/?${name}["']([^>]*)>\\s*</script>`, "gi");
      doc = doc.replace(re, () => `<script data-file="${f.name}">\n${f.content.replace(/<\/script/gi, "<\\/script")}\n</script>`);
    }
  }
  if (/<head[^>]*>/i.test(doc)) return doc.replace(/<head[^>]*>/i, (m) => m + CONSOLE_BRIDGE);
  return CONSOLE_BRIDGE + doc;
}

// For JAVASCRIPT tasks: run every .js file (main.js last) in a blank page,
// output goes to the console panel.
export function buildConsolePreview(files: CodingFile[]): string {
  const js = files
    .filter((f) => f.name.endsWith(".js"))
    .sort((a, b) => (a.name === "main.js" ? 1 : b.name === "main.js" ? -1 : a.name.localeCompare(b.name)));
  const scripts = js
    .map((f) => `<script data-file="${f.name}">\n${f.content.replace(/<\/script/gi, "<\\/script")}\n</script>`)
    .join("\n");
  return `<!doctype html><html><head>${CONSOLE_BRIDGE}</head><body style="font-family:sans-serif;color:#64748b;padding:16px">Program output is in the console below.${scripts}</body></html>`;
}

// A complete page for the lecturer's example output, opened on its own
// (a link / its own tab, not inside the live preview): no parent-window
// bridge, local CSS/JS inlined like the preview, and for console tasks
// the console output is printed on the page itself.
export function buildStandaloneOutput(files: CodingFile[], language: CodingLanguageValue): string {
  if (LANGUAGE_META[language].run === "console") {
    const js = files
      .filter((f) => f.name.endsWith(".js"))
      .sort((a, b) => (a.name === "main.js" ? 1 : b.name === "main.js" ? -1 : a.name.localeCompare(b.name)));
    const scripts = js
      .map((f) => `<script>\n${f.content.replace(/<\/script/gi, "<\\/script")}\n</script>`)
      .join("\n");
    return `<!doctype html><html><head><meta charset="utf-8"><title>Expected output</title>
<style>body{margin:0;background:#1e1e1e;color:#d4d4d4;font:14px/1.5 Menlo,Consolas,monospace}h1{font:600 13px sans-serif;color:#9ca3af;margin:0;padding:12px 16px;border-bottom:1px solid #333}pre{margin:0;padding:12px 16px;white-space:pre-wrap}.error{color:#f87171}.warn{color:#fbbf24}</style>
<script>(function(){function out(cls,args){var el=document.getElementById('out');if(!el)return;var line=document.createElement('div');if(cls)line.className=cls;
line.textContent=Array.from(args).map(function(a){if(a instanceof Error)return a.message;if(typeof a==='object'){try{return JSON.stringify(a)}catch(e){return String(a)}}return String(a)}).join(' ');el.appendChild(line)}
['log','info','warn','error'].forEach(function(l){var o=console[l];console[l]=function(){out(l==='log'||l==='info'?'':l,arguments);o.apply(console,arguments)}});
window.addEventListener('error',function(e){out('error',[e.message])});})();</script>
</head><body><h1>Console output</h1><pre id="out"></pre>${scripts}</body></html>`;
  }
  const html = files.find((f) => f.name === "index.html") ?? files.find((f) => f.name.endsWith(".html"));
  if (!html) return "<!doctype html><body>No example page.</body>";
  let doc = html.content;
  for (const f of files) {
    const name = escapeRe(f.name);
    if (f.name.endsWith(".css")) {
      const re = new RegExp(`<link[^>]*href=["']\\.?/?${name}["'][^>]*>`, "gi");
      doc = doc.replace(re, () => `<style>\n${f.content}\n</style>`);
    } else if (f.name.endsWith(".js")) {
      const re = new RegExp(`<script([^>]*)src=["']\\.?/?${name}["']([^>]*)>\\s*</script>`, "gi");
      doc = doc.replace(re, () => `<script>\n${f.content.replace(/<\/script/gi, "<\\/script")}\n</script>`);
    }
  }
  return doc;
}

export function isPastDeadline(deadline: Date | string, now: Date = new Date()): boolean {
  return new Date(deadline).getTime() <= now.getTime();
}

// Tags that never get a closing tag.
const VOID_TAGS = new Set([
  "area", "base", "br", "col", "embed", "hr", "img", "input", "link", "meta", "source", "track", "wbr", "!doctype",
]);

// Auto-close for HTML: given the line text up to the cursor (just after a
// typed ">") and the text after it, returns the closing tag to insert, e.g.
// `<div class="a">` -> "</div>". null for void/self-closing/closing tags or
// when the closing tag is already right there.
export function closingTagFor(before: string, after: string): string | null {
  const m = before.match(/<([a-zA-Z][\w-]*)(?:\s[^<>]*)?>$/);
  if (!m) return null;
  if (/\/>$/.test(before)) return null;
  const tag = m[1];
  if (VOID_TAGS.has(tag.toLowerCase())) return null;
  // Inside an unfinished attribute quote? e.g. <a title="x>  — don't close.
  const attrs = m[0];
  if ((attrs.match(/"/g)?.length ?? 0) % 2 === 1 || (attrs.match(/'/g)?.length ?? 0) % 2 === 1) return null;
  const closing = `</${tag}>`;
  if (after.trimStart().toLowerCase().startsWith(closing.toLowerCase())) return null;
  return closing;
}

// A clicked link in the live preview: another page of the project, an
// outside website to open in a new tab, or nothing (in-page anchors etc.).
export function resolvePreviewLink(
  href: string,
  htmlPages: string[]
): { kind: "page"; page: string } | { kind: "external"; url: string } | null {
  const h = href.trim();
  if (!h || h.startsWith("#") || /^(javascript|data|mailto|tel):/i.test(h)) return null;
  if (/^https?:\/\//i.test(h)) return { kind: "external", url: h };
  if (h.startsWith("//")) return { kind: "external", url: "https:" + h };
  const local = h.replace(/^\.?\//, "").split(/[?#]/)[0];
  const page = htmlPages.find((p) => p.toLowerCase() === local.toLowerCase());
  if (page) return { kind: "page", page };
  // "google.com", "www.siu.edu.so/x" — looks like a website, not a file here.
  if (/^(www\.)?[a-z0-9-]+(\.[a-z0-9-]+)*\.[a-z]{2,}(\/.*)?$/i.test(h) && !/\.(html?|css|js)$/i.test(local)) {
    return { kind: "external", url: "https://" + h };
  }
  return null;
}

// Student IDs at most two single-character slips away from `input` (wrong,
// missing, extra or swapped digits), closest first.
export function similarIds(input: string, ids: string[], limit = 3): string[] {
  const a = input.trim().toLowerCase();
  if (a.length < 3) return [];
  const distance = (b: string) => {
    let prev = Array.from({ length: b.length + 1 }, (_, i) => i);
    for (let i = 1; i <= a.length; i++) {
      const row = [i];
      for (let j = 1; j <= b.length; j++) {
        row[j] = Math.min(prev[j] + 1, row[j - 1] + 1, prev[j - 1] + (a[i - 1] === b[j - 1] ? 0 : 1));
      }
      prev = row;
    }
    return prev[b.length];
  };
  return ids
    .map((id) => ({ id, d: distance(id.trim().toLowerCase()) }))
    .filter((x) => x.d > 0 && x.d <= 2)
    .sort((x, y) => x.d - y.d || x.id.localeCompare(y.id))
    .slice(0, limit)
    .map((x) => x.id);
}
