import { describe, expect, it } from "vitest";
import {
  LANGUAGE_META,
  buildConsolePreview,
  buildWebPreview,
  fileNameError,
  isPastDeadline,
  monacoLanguageFor,
  sanitizeFiles,
} from "./coding";

describe("fileNameError", () => {
  it("accepts an allowed extension and rejects others", () => {
    expect(fileNameError("about.html", "HTML_CSS_JS", ["index.html"])).toBeNull();
    expect(fileNameError("main.py", "HTML_CSS_JS", [])).toMatch(/Allowed/);
    expect(fileNameError("util.h", "CPP", ["main.cpp"])).toBeNull();
  });

  it("rejects duplicates (case-insensitive), bad names and no extension", () => {
    expect(fileNameError("INDEX.html", "HTML_CSS_JS", ["index.html"])).toMatch(/already exists/);
    expect(fileNameError("../x.html", "HTML_CSS_JS", [])).not.toBeNull();
    expect(fileNameError("readme", "PYTHON", [])).not.toBeNull();
  });
});

describe("sanitizeFiles", () => {
  it("returns the files when every rule holds", () => {
    const files = [{ name: "main.cpp", content: "int main(){}" }];
    expect(sanitizeFiles(files, "CPP")).toEqual(files);
  });

  it("rejects wrong extensions, duplicates, empty lists and oversized content", () => {
    expect(sanitizeFiles([{ name: "a.js", content: "" }], "CPP")).toBeNull();
    expect(
      sanitizeFiles(
        [
          { name: "a.py", content: "" },
          { name: "A.py", content: "" },
        ],
        "PYTHON"
      )
    ).toBeNull();
    expect(sanitizeFiles([], "PYTHON")).toBeNull();
    expect(sanitizeFiles([{ name: "a.py", content: "x".repeat(100_001) }], "PYTHON")).toBeNull();
    expect(sanitizeFiles("nope", "PYTHON")).toBeNull();
  });
});

describe("buildWebPreview", () => {
  const files = [
    {
      name: "index.html",
      content:
        '<html><head><link rel="stylesheet" href="style.css"></head><body><h1>Hi</h1><script src="./script.js"></script></body></html>',
    },
    { name: "style.css", content: "h1{color:red}" },
    { name: "script.js", content: "console.log(1)" },
  ];

  it("inlines local CSS and JS files into the page", () => {
    const doc = buildWebPreview(files, "index.html");
    expect(doc).toContain('<style data-file="style.css">');
    expect(doc).toContain("h1{color:red}");
    expect(doc).toContain('<script data-file="script.js">');
    expect(doc).not.toContain('href="style.css"');
    expect(doc).toContain("__samsConsole"); // console bridge injected
  });

  it("shows a hint when there is no html file", () => {
    expect(buildWebPreview([{ name: "style.css", content: "" }], "index.html")).toContain("No .html file yet");
  });

  it("can't break out of an inline script with </script>", () => {
    const doc = buildWebPreview(
      [
        { name: "index.html", content: '<head></head><script src="a.js"></script>' },
        { name: "a.js", content: 'let s = "</script><img src=x>";' },
      ],
      "index.html"
    );
    expect(doc).toContain("<\\/script><img");
  });
});

describe("misc", () => {
  it("runs JS files with main.js last", () => {
    const doc = buildConsolePreview([
      { name: "main.js", content: "MAIN" },
      { name: "util.js", content: "UTIL" },
    ]);
    expect(doc.indexOf("UTIL")).toBeLessThan(doc.indexOf("MAIN"));
  });

  it("maps file names to Monaco languages and starter files are valid", () => {
    expect(monacoLanguageFor("x.cpp")).toBe("cpp");
    expect(monacoLanguageFor("x.html")).toBe("html");
    for (const meta of Object.values(LANGUAGE_META)) {
      for (const f of meta.starter) expect(meta.extensions).toContain(f.name.split(".").pop());
    }
  });

  it("isPastDeadline", () => {
    const now = new Date("2026-12-10T10:00:00Z");
    expect(isPastDeadline("2026-12-10T09:59:59Z", now)).toBe(true);
    expect(isPastDeadline("2026-12-10T10:00:01Z", now)).toBe(false);
  });
});
