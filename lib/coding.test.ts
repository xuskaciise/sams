import { describe, expect, it } from "vitest";
import {
  LANGUAGE_META,
  buildConsolePreview,
  buildStandaloneOutput,
  buildFileTree,
  isPhoneUserAgent,
  folderNameError,
  inlineImageRefs,
  mergeSavedFiles,
  safeUploadName,
  sanitizeAssets,
  withAssets,
  buildWebPreview,
  fileNameError,
  isPastDeadline,
  monacoLanguageFor,
  sanitizeFiles,
  browserLabel,
  closingTagFor,
  resolvePreviewLink,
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

describe("closingTagFor (auto-close HTML tags)", () => {
  it("closes a normal tag, with or without attributes", () => {
    expect(closingTagFor("  <p>", "")).toBe("</p>");
    expect(closingTagFor('<div class="box" id="a">', "")).toBe("</div>");
    expect(closingTagFor("<my-card>", "")).toBe("</my-card>");
  });

  it("does nothing for void, self-closing, closing tags, comments and doctype", () => {
    for (const before of ["<br>", '<img src="a.png">', "<input/>", "<div/>", "</p>", "<!DOCTYPE html>", "<!-- hi -->"]) {
      expect(closingTagFor(before, "")).toBeNull();
    }
  });

  it("doesn't double up when the closing tag is already there", () => {
    expect(closingTagFor("<p>", "</p>")).toBeNull();
    expect(closingTagFor("<p>", "  </P> rest")).toBeNull();
  });

  it("doesn't fire inside an unfinished attribute quote or for a > in text", () => {
    expect(closingTagFor('<a title="x>', "")).toBeNull();
    expect(closingTagFor("if a > b", "")).toBeNull();
  });
});

describe("resolvePreviewLink (preview behaves like a browser)", () => {
  const pages = ["index.html", "about.html"];
  it("opens project pages inside the preview", () => {
    expect(resolvePreviewLink("about.html", pages)).toEqual({ kind: "page", page: "about.html" });
    expect(resolvePreviewLink("./About.html#top", pages)).toEqual({ kind: "page", page: "about.html" });
  });

  it("opens websites in a new tab, adding https:// when missing", () => {
    expect(resolvePreviewLink("google.com", pages)).toEqual({ kind: "external", url: "https://google.com" });
    expect(resolvePreviewLink("www.siu.edu.so/news", pages)).toEqual({ kind: "external", url: "https://www.siu.edu.so/news" });
    expect(resolvePreviewLink("http://example.org", pages)).toEqual({ kind: "external", url: "http://example.org" });
  });

  it("ignores anchors, javascript: links and missing project files", () => {
    expect(resolvePreviewLink("#section", pages)).toBeNull();
    expect(resolvePreviewLink("javascript:alert(1)", pages)).toBeNull();
    expect(resolvePreviewLink("contact.html", pages)).toBeNull();
  });
});

describe("browserLabel", () => {
  it("names common browsers and systems", () => {
    expect(browserLabel("Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 Chrome/131.0 Safari/537.36")).toBe("Chrome · Windows");
    expect(browserLabel("Mozilla/5.0 (Windows NT 10.0) AppleWebKit/537.36 Chrome/131.0 Safari/537.36 Edg/131.0")).toBe("Edge · Windows");
    expect(browserLabel("Mozilla/5.0 (X11; Linux x86_64; rv:133.0) Gecko/20100101 Firefox/133.0")).toBe("Firefox · Linux");
    expect(browserLabel(null)).toBe("Unknown browser");
  });
});

describe("buildStandaloneOutput (example output in its own tab)", () => {
  it("inlines local CSS/JS and has no parent-window bridge", () => {
    const html = buildStandaloneOutput(
      [
        { name: "index.html", content: '<link rel="stylesheet" href="style.css"><script src="script.js"></script><p>x</p>' },
        { name: "style.css", content: "p{color:red}" },
        { name: "script.js", content: "var a = '</script>';" },
      ],
      "HTML_CSS_JS"
    );
    expect(html).toContain("<style>\np{color:red}\n</style>");
    expect(html).toContain("<\\/script>");
    expect(html).not.toContain("__samsConsole");
  });
});

const PNG = "data:image/png;base64,iVBORw0KGgo=";

describe("folders and images", () => {
  it("accepts paths in folders, empty folders and images for web languages", () => {
    const files = sanitizeFiles(
      [
        { name: "index.html", content: "<p>x</p>" },
        { name: "css/main.css", content: "p{}" },
        { name: "assets/", content: "" },
        { name: "img/logo.png", content: PNG },
      ],
      "HTML_CSS"
    );
    expect(files?.map((f) => f.name)).toEqual(["index.html", "css/main.css", "assets/", "img/logo.png"]);
  });

  it("rejects images for non-web languages, bad image data, too-deep folders and only-folders", () => {
    expect(sanitizeFiles([{ name: "main.py", content: "" }, { name: "a.png", content: PNG }], "PYTHON")).toBeNull();
    expect(sanitizeFiles([{ name: "index.html", content: "" }, { name: "a.png", content: "hello" }], "HTML_CSS")).toBeNull();
    expect(sanitizeFiles([{ name: "a/b/c/d/x.css", content: "" }], "HTML_CSS")).toBeNull();
    expect(sanitizeFiles([{ name: "assets/", content: "" }], "HTML_CSS")).toBeNull();
    expect(sanitizeFiles([{ name: "../x.html", content: "" }], "HTML_CSS")).toBeNull();
  });

  it("validates new file and folder names", () => {
    expect(fileNameError("css/site.css", "HTML_CSS", ["index.html"])).toBeNull();
    expect(fileNameError("logo.png", "HTML_CSS", [])).toBeNull();
    expect(fileNameError("logo.png", "PYTHON", [])).not.toBeNull();
    expect(folderNameError("assets", ["assets/logo.png"])).not.toBeNull();
    expect(folderNameError("images", ["assets/logo.png"])).toBeNull();
    expect(folderNameError("a b", [])).not.toBeNull();
  });

  it("builds a sorted tree with folders first", () => {
    const tree = buildFileTree([
      { name: "index.html", content: "" },
      { name: "assets/b.png", content: PNG },
      { name: "assets/icons/a.svg", content: PNG },
      { name: "empty/", content: "" },
    ]);
    expect(tree.folders.map((f) => f.path)).toEqual(["assets", "empty"]);
    expect(tree.folders[0].folders[0].path).toBe("assets/icons");
    expect(tree.folders[0].files.map((f) => f.name)).toEqual(["assets/b.png"]);
    expect(tree.files.map((f) => f.name)).toEqual(["index.html"]);
  });

  it("inlines image references in HTML and CSS (incl. ./ and ../)", () => {
    const files = [{ name: "assets/logo.png", content: PNG }];
    expect(inlineImageRefs('<img src="assets/logo.png">', files)).toBe(`<img src="${PNG}">`);
    expect(inlineImageRefs("a{background:url(../assets/logo.png)}", files)).toBe(`a{background:url(${PNG})}`);
    expect(inlineImageRefs("<img src='./assets/logo.png'>", files)).toBe(`<img src='${PNG}'>`);
    expect(inlineImageRefs('<img src="other/assets/logo.png">', files)).toBe('<img src="other/assets/logo.png">');
    expect(
      buildWebPreview([{ name: "index.html", content: '<img src="assets/logo.png">' }, ...files], "index.html")
    ).toContain(PNG);
  });

  it("save merge: re-fills stored images, drops unknown empty images and the lecturer's assets", () => {
    const merged = mergeSavedFiles(
      [
        { name: "index.html", content: "x" },
        { name: "me.png", content: "" },
        { name: "ghost.png", content: "" },
        { name: "new.png", content: PNG },
        { name: "assets/logo.png", content: "" },
      ],
      [{ name: "me.png", content: PNG }],
      ["assets/logo.png"]
    );
    expect(merged).toEqual([
      { name: "index.html", content: "x" },
      { name: "me.png", content: PNG },
      { name: "new.png", content: PNG },
    ]);
    expect(withAssets(merged, [{ name: "assets/logo.png", content: PNG }]).map((f) => f.name)).toContain("assets/logo.png");
  });

  it("lecturer assets must be images under assets/", () => {
    expect(sanitizeAssets([{ name: "assets/a.png", content: PNG }])).toHaveLength(1);
    expect(sanitizeAssets([{ name: "a.png", content: PNG }])).toBeNull();
    expect(sanitizeAssets([{ name: "assets/a.html", content: PNG }])).toBeNull();
    expect(sanitizeAssets([{ name: "assets/a.png", content: "nope" }])).toBeNull();
  });

  it("makes safe upload names", () => {
    expect(safeUploadName("My Logo (1).PNG")).toBe("my-logo-1.png");
    expect(safeUploadName("photo.JPEG")).toBe("photo.jpg");
  });
});

describe("isPhoneUserAgent", () => {
  it("flags phones and tablets, not computers", () => {
    expect(isPhoneUserAgent("Mozilla/5.0 (Linux; Android 14; SM-A145F) Chrome/120 Mobile Safari/537.36")).toBe(true);
    expect(isPhoneUserAgent("Mozilla/5.0 (iPhone; CPU iPhone OS 17_0 like Mac OS X)")).toBe(true);
    expect(isPhoneUserAgent("Mozilla/5.0 (iPad; CPU OS 17_0 like Mac OS X)")).toBe(true);
    expect(isPhoneUserAgent("Mozilla/5.0 (Windows NT 10.0; Win64; x64) Chrome/120 Safari/537.36")).toBe(false);
    expect(isPhoneUserAgent("Mozilla/5.0 (Macintosh; Intel Mac OS X 10_15_7) Safari/605")).toBe(false);
    expect(isPhoneUserAgent(null)).toBe(false);
  });
});
