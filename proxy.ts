import { NextResponse } from "next/server";
import type { NextRequest } from "next/server";
import { prisma } from "@/lib/db";
import {
  hashSessionToken,
  isSessionIdleExpired,
  SESSION_COOKIE_NAME,
} from "@/lib/auth";

const PUBLIC_PATHS = new Set(["/login"]);

// Fully public static pages — reachable by anyone, with or without a
// session (and even mid forced-password-change). No DB lookup needed.
const ALWAYS_PUBLIC_PATHS = new Set(["/privacy", "/flashback-2026", "/quiz"]);

// The public FECT website (app/(site)): Home, About Faculty, Virtual Labs,
// Events, Research, Tools. Static pages, no data — open to everyone.
const SITE_PATHS = new Set(["/home", "/about", "/labs", "/events", "/research", "/tools"]);

// Hosts where "/" shows the public website (/home) to visitors who are not
// signed in, instead of redirecting to /login. Signed-in users still get
// their dashboard. Override with LANDING_HOSTS="a.example,b.example".
export function isLandingHost(host: string | null): boolean {
  if (!host) return false;
  const name = host.split(",")[0].trim().toLowerCase().replace(/:\d+$/, "");
  const list = (process.env.LANDING_HOSTS ?? "fect.siu.edu.so")
    .split(",")
    .map((h) => h.trim().toLowerCase())
    .filter(Boolean);
  return list.includes(name);
}

// Public prefixes — every event's landing page (/e/<slug>) is meant to be
// shared with anyone. The page itself only renders published events and
// never exposes phone numbers, scripts or notes.
export function isAlwaysPublic(pathname: string): boolean {
  return (
    ALWAYS_PUBLIC_PATHS.has(pathname) ||
    SITE_PATHS.has(pathname) ||
    pathname.startsWith("/e/") ||
    pathname.startsWith("/r/") ||
    pathname.startsWith("/g/") ||
    pathname.startsWith("/challenge/") ||
    pathname.startsWith("/code/")
  );
}

// Redirect to /login, clearing whatever session cookie the browser sent —
// used both for "never had a valid session" and "session just expired"
// (idle timeout or otherwise), so a stale cookie never lingers past the
// redirect that invalidated it.
function redirectToLogin(request: NextRequest, reason?: string) {
  const url = new URL("/login", request.url);
  if (reason) url.searchParams.set("reason", reason);
  const response = NextResponse.redirect(url);
  response.cookies.delete(SESSION_COOKIE_NAME);
  return response;
}

export async function proxy(request: NextRequest) {
  const { pathname } = request.nextUrl;

  if (isAlwaysPublic(pathname)) {
    return NextResponse.next();
  }

  const token = request.cookies.get(SESSION_COOKIE_NAME)?.value;

  let hasValidSession = false;
  let mustChangePw = false;
  let idleTimedOut = false;

  if (token) {
    const session = await prisma.session.findUnique({
      where: { tokenHash: hashSessionToken(token) },
      include: { user: true },
    });

    if (
      session &&
      session.expiresAt > new Date() &&
      session.user.isActive &&
      !session.user.deletedAt
    ) {
      if (isSessionIdleExpired(session.lastActivityAt)) {
        // Applies uniformly to every role — admin/dean/lecturer/student
        // all pass through this same gate. Deliberately does not delete
        // the session row (same "just treat it as invalid" convention
        // the pre-existing absolute-expiresAt check already followed) —
        // it will keep evaluating as idle-expired on any future request
        // regardless, since lastActivityAt is never bumped for a session
        // no request is authenticating with anymore.
        idleTimedOut = true;
      } else {
        hasValidSession = true;
        mustChangePw = session.user.mustChangePw;
        // Sliding idle window: bump on every authenticated request. This
        // proxy is the one gate every request passes through — including
        // Server Actions, which POST to the same route — so this single
        // update covers page navigations and actions alike.
        await prisma.session.update({
          where: { id: session.id },
          data: { lastActivityAt: new Date() },
        });
      }
    }
  }

  if (!hasValidSession) {
    if (
      pathname === "/" &&
      isLandingHost(request.headers.get("x-forwarded-host") ?? request.headers.get("host"))
    ) {
      const response = NextResponse.rewrite(new URL("/home", request.url));
      if (token) response.cookies.delete(SESSION_COOKIE_NAME);
      return response;
    }
    if (PUBLIC_PATHS.has(pathname)) {
      if (idleTimedOut) {
        const response = NextResponse.next();
        response.cookies.delete(SESSION_COOKIE_NAME);
        return response;
      }
      return NextResponse.next();
    }
    return redirectToLogin(request, idleTimedOut ? "idle_timeout" : undefined);
  }

  if (PUBLIC_PATHS.has(pathname)) {
    return NextResponse.redirect(new URL("/", request.url));
  }

  if (mustChangePw && pathname !== "/change-password") {
    return NextResponse.redirect(new URL("/change-password", request.url));
  }

  if (!mustChangePw && pathname === "/change-password") {
    return NextResponse.redirect(new URL("/", request.url));
  }

  return NextResponse.next();
}

export const config = {
  matcher: [
    "/((?!_next/static|_next/image|monaco/|favicon.ico|.*\\.(?:svg|png|jpg|jpeg|gif|webp)$).*)",
  ],
};
