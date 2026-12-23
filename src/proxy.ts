import { createServerClient } from "@supabase/ssr";
import { NextResponse, type NextRequest } from "next/server";
import { SESSION_COOKIE } from "./server/session-cookie";

/** Keeps sessions fresh and sends signed-out visitors to the sign-in page. Pages check again themselves. */
export async function proxy(req: NextRequest) {
  let res = NextResponse.next({ request: req });
  const url = process.env.NEXT_PUBLIC_SUPABASE_URL, key = process.env.NEXT_PUBLIC_SUPABASE_ANON_KEY;
  // A copy with no database has nothing behind these pages. The sign-in page says so.
  if (!url || !key) return NextResponse.redirect(new URL("/login", req.url));
  const db = createServerClient(url, key, {
    cookieOptions: SESSION_COOKIE,
    cookies: {
      getAll: () => req.cookies.getAll(),
      setAll: (all) => {
        for (const { name, value } of all) req.cookies.set(name, value);
        res = NextResponse.next({ request: req });
        for (const { name, value, options } of all) res.cookies.set(name, value, options);
      },
    },
  });
  const had = req.cookies.getAll().some((c) => c.name.includes("-auth-token"));
  const { data } = await db.auth.getUser();
  const live = data.user ? (await db.rpc("check_session")).data === true : false;
  if (!live) {
    // Links on the page are fetched ahead of time. Only a real visit clears the
    // old session, so that visit can still explain what happened.
    const visit = req.headers.get("sec-fetch-dest") !== "empty";
    if (data.user && visit) await db.auth.signOut({ scope: "local" });
    const to = req.nextUrl.clone();
    to.pathname = "/login";
    to.search = had ? "?problem=expired" : "";
    const away = NextResponse.redirect(to);
    if (visit) for (const c of res.cookies.getAll()) away.cookies.set(c); // clears the old session
    return away;
  }
  return res;
}
export const config = { matcher: ["/app/:path*", "/admin/:path*", "/onboarding", "/reset"] };
