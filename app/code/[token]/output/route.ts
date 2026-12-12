import { getSampleOutputHtml } from "@/lib/coding-server";

// Public page: the lecturer's example output for a coding assignment, so
// students can open it on its own (a link / new tab). Sessionless like the
// rest of /code/[token]. Served with a CSP sandbox so the example's scripts
// run in an opaque origin — they can't reach this site's cookies or pages.
export async function GET(_req: Request, { params }: { params: Promise<{ token: string }> }) {
  const { token } = await params;
  const html = /^[A-Za-z0-9_-]{8,100}$/.test(token) ? await getSampleOutputHtml(token) : null;
  if (!html) {
    return new Response("Not found", { status: 404, headers: { "Content-Type": "text/plain; charset=utf-8" } });
  }
  return new Response(html, {
    headers: {
      "Content-Type": "text/html; charset=utf-8",
      "Content-Security-Policy": "sandbox allow-scripts allow-modals allow-popups",
      "X-Robots-Tag": "noindex",
      "Cache-Control": "no-store",
      "Referrer-Policy": "no-referrer",
    },
  });
}
