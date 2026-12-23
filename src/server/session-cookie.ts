/** No script on the page ever needs the session, so none can read it. */
export const SESSION_COOKIE = {
  httpOnly: true, sameSite: "lax" as const, path: "/", secure: process.env.APP_URL?.startsWith("https:") ?? process.env.NODE_ENV === "production",
};
