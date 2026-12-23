import { vi } from "vitest";

/** Stand-ins for the parts of Next.js that need a running server: one cookie jar per pretend browser. */
export class Browser { cookies = new Map<string, string>(); agent = "Mozilla/5.0 (Macintosh; Intel Mac OS X 10_15_7) Chrome/140.0 Safari/537.36"; }
const now = { browser: new Browser() };
export async function as<T>(b: Browser, fn: () => Promise<T>): Promise<T> {
  const before = now.browser;
  now.browser = b;
  try { return await fn(); } finally { now.browser = before; }
}
export const nextHeaders = {
  cookies: async () => ({
    get: (n: string) => { const value = now.browser.cookies.get(n); return value === undefined ? undefined : { name: n, value }; },
    getAll: () => [...now.browser.cookies].map(([name, value]) => ({ name, value })),
    set: (n: string, v: string, o?: { maxAge?: number }) => { if (o?.maxAge === 0 || v === "") now.browser.cookies.delete(n); else now.browser.cookies.set(n, v); },
  }),
  headers: async () => new Headers({ "user-agent": now.browser.agent, "x-forwarded-for": "203.0.113.9" }),
};
/** Work the app puts off until after it has answered. Tests run it when they choose. */
export const later: (() => Promise<void>)[] = [];
export const nextServer = { after: (fn: () => Promise<void>) => { later.push(fn); } };
export const nextNavigation = {
  redirect: (to: string) => { throw new Error(`redirect:${to}`); }, unstable_rethrow: () => {}, notFound: vi.fn(),
};
