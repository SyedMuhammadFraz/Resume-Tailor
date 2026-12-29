import { NextResponse, type NextRequest } from "next/server";

/** The app has no login, so only pages served from this computer may call its API. */
export function proxy(req: NextRequest) {
  const host = req.headers.get("host") ?? "";
  const origin = req.headers.get("origin");
  const local = /^(localhost|127\.0\.0\.1|\[::1\])(:\d+)?$/.test(host);
  const sameSite = !origin || origin === `http://${host}`;
  const crossSite = req.headers.get("sec-fetch-site") === "cross-site";
  if (!local || !sameSite || crossSite) return NextResponse.json({ error: "Open the app at http://localhost:3000." }, { status: 403 });
  return NextResponse.next();
}

export const config = { matcher: "/api/:path*" };
