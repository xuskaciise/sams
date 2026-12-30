import { describe, it, expect, vi, beforeEach } from "vitest";
import { NextRequest } from "next/server";

vi.mock("@/lib/db", () => ({
  prisma: {
    session: {
      findUnique: vi.fn(),
      update: vi.fn(),
    },
  },
}));

import { prisma } from "@/lib/db";
import { isLandingHost, proxy } from "./proxy";

function makeRequest(path: string, token?: string) {
  const headers = new Headers();
  if (token) headers.set("cookie", `sams_session=${token}`);
  return new NextRequest(`http://localhost:3000${path}`, { headers });
}

describe("proxy (session + forced password change gate)", () => {
  beforeEach(() => {
    vi.clearAllMocks();
  });

  it("redirects to /login when there is no session cookie", async () => {
    const response = await proxy(makeRequest("/"));
    expect(response.headers.get("location")).toBe(
      "http://localhost:3000/login"
    );
  });

  it("allows /login through when there is no session", async () => {
    const response = await proxy(makeRequest("/login"));
    expect(response.headers.get("location")).toBeNull();
  });

  it("allows /privacy through with no session and without a DB lookup", async () => {
    const response = await proxy(makeRequest("/privacy"));
    expect(response.headers.get("location")).toBeNull();
    expect(prisma.session.findUnique).not.toHaveBeenCalled();
  });

  it("allows a public event landing page (/e/<slug>) through with no session and no DB lookup", async () => {
    const response = await proxy(makeRequest("/e/tech-week-2026"));
    expect(response.headers.get("location")).toBeNull();
    expect(prisma.session.findUnique).not.toHaveBeenCalled();
  });

  it("allows a public results link page (/r/<token>) through with no session", async () => {
    const response = await proxy(makeRequest("/r/abc123token"));
    expect(response.headers.get("location")).toBeNull();
    expect(prisma.session.findUnique).not.toHaveBeenCalled();
  });

  it("allows a public group sign-up page (/g/<token>) through with no session", async () => {
    const response = await proxy(makeRequest("/g/abc123token"));
    expect(response.headers.get("location")).toBeNull();
    expect(prisma.session.findUnique).not.toHaveBeenCalled();
  });

  it("allows a public coding-challenge page (/challenge/<token>) through with no session", async () => {
    const response = await proxy(makeRequest("/challenge/abc123token"));
    expect(response.headers.get("location")).toBeNull();
    expect(prisma.session.findUnique).not.toHaveBeenCalled();
  });

  it("allows a public coding-assignment page (/code/<token>) through with no session", async () => {
    const response = await proxy(makeRequest("/code/abc123token"));
    expect(response.headers.get("location")).toBeNull();
    expect(prisma.session.findUnique).not.toHaveBeenCalled();
  });

  it("allows the public live-quiz join page (/quiz) through with no session, but not /quizzes or the lecturer pages", async () => {
    const response = await proxy(makeRequest("/quiz"));
    expect(response.headers.get("location")).toBeNull();
    expect(prisma.session.findUnique).not.toHaveBeenCalled();
    for (const path of ["/quizzes", "/quiz/x", "/lecturer/quizzes"]) {
      const r = await proxy(makeRequest(path));
      expect(r.headers.get("location")).toContain("/login");
    }
  });

  it("does not treat look-alike paths (/event, /e, /r, /reports, /code) as public", async () => {
    for (const path of ["/event", "/events/x", "/e", "/r", "/reports", "/code", "/codes"]) {
      const response = await proxy(makeRequest(path));
      expect(response.headers.get("location")).toContain("/login");
    }
  });

  it("allows /privacy through even for a session that must change its password", async () => {
    const response = await proxy(makeRequest("/privacy", "some-token"));
    expect(response.headers.get("location")).toBeNull();
  });

  it("redirects to /change-password when mustChangePw is true and visiting another page", async () => {
    vi.mocked(prisma.session.findUnique).mockResolvedValue({
      id: "sess-1",
      expiresAt: new Date(Date.now() + 60_000),
      lastActivityAt: new Date(),
      user: { isActive: true, deletedAt: null, mustChangePw: true },
    } as never);

    const response = await proxy(makeRequest("/", "valid-token"));
    expect(response.headers.get("location")).toBe(
      "http://localhost:3000/change-password"
    );
  });

  it("allows /change-password through when mustChangePw is true", async () => {
    vi.mocked(prisma.session.findUnique).mockResolvedValue({
      id: "sess-1",
      expiresAt: new Date(Date.now() + 60_000),
      lastActivityAt: new Date(),
      user: { isActive: true, deletedAt: null, mustChangePw: true },
    } as never);

    const response = await proxy(makeRequest("/change-password", "valid-token"));
    expect(response.headers.get("location")).toBeNull();
  });

  it("redirects away from /change-password once mustChangePw is false", async () => {
    vi.mocked(prisma.session.findUnique).mockResolvedValue({
      id: "sess-1",
      expiresAt: new Date(Date.now() + 60_000),
      lastActivityAt: new Date(),
      user: { isActive: true, deletedAt: null, mustChangePw: false },
    } as never);

    const response = await proxy(makeRequest("/change-password", "valid-token"));
    expect(response.headers.get("location")).toBe("http://localhost:3000/");
  });

  it("treats an expired session as unauthenticated", async () => {
    vi.mocked(prisma.session.findUnique).mockResolvedValue({
      id: "sess-1",
      expiresAt: new Date(Date.now() - 60_000),
      lastActivityAt: new Date(),
      user: { isActive: true, deletedAt: null, mustChangePw: false },
    } as never);

    const response = await proxy(makeRequest("/", "expired-token"));
    expect(response.headers.get("location")).toBe(
      "http://localhost:3000/login"
    );
  });

  it("treats a deactivated user's session as unauthenticated", async () => {
    vi.mocked(prisma.session.findUnique).mockResolvedValue({
      id: "sess-1",
      expiresAt: new Date(Date.now() + 60_000),
      lastActivityAt: new Date(),
      user: { isActive: false, deletedAt: null, mustChangePw: false },
    } as never);

    const response = await proxy(makeRequest("/", "deactivated-token"));
    expect(response.headers.get("location")).toBe(
      "http://localhost:3000/login"
    );
  });

  it("allows a normal authenticated request through unmodified", async () => {
    vi.mocked(prisma.session.findUnique).mockResolvedValue({
      id: "sess-1",
      expiresAt: new Date(Date.now() + 60_000),
      lastActivityAt: new Date(),
      user: { isActive: true, deletedAt: null, mustChangePw: false },
    } as never);

    const response = await proxy(makeRequest("/admin/users", "valid-token"));
    expect(response.headers.get("location")).toBeNull();
  });

  it("bumps lastActivityAt on every valid authenticated request", async () => {
    vi.mocked(prisma.session.findUnique).mockResolvedValue({
      id: "sess-1",
      expiresAt: new Date(Date.now() + 60_000),
      lastActivityAt: new Date(Date.now() - 60_000),
      user: { isActive: true, deletedAt: null, mustChangePw: false },
    } as never);

    await proxy(makeRequest("/admin/users", "valid-token"));

    expect(prisma.session.update).toHaveBeenCalledWith({
      where: { id: "sess-1" },
      data: { lastActivityAt: expect.any(Date) },
    });
  });

  it("treats a session idle for more than 30 minutes as expired and redirects with reason=idle_timeout", async () => {
    vi.mocked(prisma.session.findUnique).mockResolvedValue({
      id: "sess-1",
      expiresAt: new Date(Date.now() + 60_000),
      lastActivityAt: new Date(Date.now() - 31 * 60 * 1000),
      user: { isActive: true, deletedAt: null, mustChangePw: false },
    } as never);

    const response = await proxy(makeRequest("/admin/users", "idle-token"));
    expect(response.headers.get("location")).toBe(
      "http://localhost:3000/login?reason=idle_timeout"
    );
    expect(prisma.session.update).not.toHaveBeenCalled();
  });

  it("does not idle-timeout a session active within the last 30 minutes", async () => {
    vi.mocked(prisma.session.findUnique).mockResolvedValue({
      id: "sess-1",
      expiresAt: new Date(Date.now() + 60_000),
      lastActivityAt: new Date(Date.now() - 29 * 60 * 1000),
      user: { isActive: true, deletedAt: null, mustChangePw: false },
    } as never);

    const response = await proxy(makeRequest("/admin/users", "fresh-token"));
    expect(response.headers.get("location")).toBeNull();
  });

  it("clears the stale cookie when an idle-timed-out session lands directly on /login", async () => {
    vi.mocked(prisma.session.findUnique).mockResolvedValue({
      id: "sess-1",
      expiresAt: new Date(Date.now() + 60_000),
      lastActivityAt: new Date(Date.now() - 31 * 60 * 1000),
      user: { isActive: true, deletedAt: null, mustChangePw: false },
    } as never);

    const response = await proxy(makeRequest("/login", "idle-token"));
    expect(response.headers.get("location")).toBeNull();
    expect(response.cookies.get("sams_session")?.value).toBe("");
  });
});

describe("proxy — public FECT website", () => {
  beforeEach(() => {
    vi.clearAllMocks();
  });

  function hostRequest(path: string, host: string, token?: string) {
    const headers = new Headers({ host });
    if (token) headers.set("cookie", `sams_session=${token}`);
    return new NextRequest(`http://${host}${path}`, { headers });
  }

  it.each(["/home", "/about", "/labs", "/events", "/research", "/tools"])(
    "lets %s through with no session and no DB lookup",
    async (path) => {
      const response = await proxy(makeRequest(path));
      expect(response.headers.get("location")).toBeNull();
      expect(prisma.session.findUnique).not.toHaveBeenCalled();
    }
  );

  it("shows the website at / on fect.siu.edu.so to a visitor who isn't signed in", async () => {
    const response = await proxy(hostRequest("/", "fect.siu.edu.so"));
    expect(response.headers.get("location")).toBeNull();
    expect(response.headers.get("x-middleware-rewrite")).toBe("http://fect.siu.edu.so/home");
  });

  it("still sends / to /login on other domains", async () => {
    const response = await proxy(hostRequest("/", "sams.siulabs.so"));
    expect(response.headers.get("location")).toBe("http://sams.siulabs.so/login");
  });

  it("gives a signed-in user their dashboard at / on fect.siu.edu.so", async () => {
    vi.mocked(prisma.session.findUnique).mockResolvedValue({
      id: "sess-1",
      expiresAt: new Date(Date.now() + 60_000),
      lastActivityAt: new Date(),
      user: { isActive: true, deletedAt: null, mustChangePw: false },
    } as never);
    const response = await proxy(hostRequest("/", "fect.siu.edu.so", "good-token"));
    expect(response.headers.get("location")).toBeNull();
    expect(response.headers.get("x-middleware-rewrite")).toBeNull();
  });

  it("does not open private pages on the landing domain", async () => {
    const response = await proxy(hostRequest("/admin/users", "fect.siu.edu.so"));
    expect(response.headers.get("location")).toBe("http://fect.siu.edu.so/login");
  });

  it("recognises the landing host with a port or a forwarded-host list", () => {
    expect(isLandingHost("fect.siu.edu.so:443")).toBe(true);
    expect(isLandingHost("FECT.siu.edu.so, proxy.local")).toBe(true);
    expect(isLandingHost("sams.siulabs.so")).toBe(false);
    expect(isLandingHost(null)).toBe(false);
  });
});
