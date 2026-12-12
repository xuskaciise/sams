import { describe, it, expect, vi, beforeEach } from "vitest";

vi.mock("@/lib/db", () => ({ prisma: { codingTask: { findUnique: vi.fn() } } }));

import { prisma } from "@/lib/db";
import { GET } from "./route";

function task(overrides: Record<string, unknown> = {}) {
  return {
    id: "task-1",
    language: "HTML_CSS_JS",
    sampleFiles: [
      { name: "index.html", content: '<link rel="stylesheet" href="style.css"><h1>Done</h1>' },
      { name: "style.css", content: "h1{color:red}" },
    ],
    assessment: { kind: "CODING", status: "PUBLISHED", deletedAt: null },
    ...overrides,
  };
}

const call = (token: string) => GET(new Request("http://x"), { params: Promise.resolve({ token }) });

describe("GET /code/[token]/output (lecturer's example output)", () => {
  beforeEach(() => vi.resetAllMocks());

  it("serves the example page with CSS inlined, in a CSP sandbox", async () => {
    vi.mocked(prisma.codingTask.findUnique).mockResolvedValue(task() as never);
    const res = await call("tok12345");
    expect(res.status).toBe(200);
    expect(res.headers.get("content-security-policy")).toContain("sandbox");
    const html = await res.text();
    expect(html).toContain("<h1>Done</h1>");
    expect(html).toContain("h1{color:red}");
    expect(html).not.toContain("__samsConsole");
  });

  it("404s with no example, a closed/deleted task, a language that can't run, or a bad token", async () => {
    vi.mocked(prisma.codingTask.findUnique).mockResolvedValue(task({ sampleFiles: null }) as never);
    expect((await call("tok12345")).status).toBe(404);
    vi.mocked(prisma.codingTask.findUnique).mockResolvedValue(
      task({ assessment: { kind: "CODING", status: "CLOSED", deletedAt: null } }) as never
    );
    expect((await call("tok12345")).status).toBe(404);
    vi.mocked(prisma.codingTask.findUnique).mockResolvedValue(task({ language: "PYTHON" }) as never);
    expect((await call("tok12345")).status).toBe(404);
    expect((await call("../etc")).status).toBe(404);
  });

  it("prints console output on the page for JavaScript tasks", async () => {
    vi.mocked(prisma.codingTask.findUnique).mockResolvedValue(
      task({ language: "JAVASCRIPT", sampleFiles: [{ name: "main.js", content: 'console.log("hi")' }] }) as never
    );
    const html = await (await call("tok12345")).text();
    expect(html).toContain('id="out"');
    expect(html).toContain('console.log("hi")');
  });
});
