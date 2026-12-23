import { serviceDb } from "@/server/db";
import { readPreviewToken } from "@/server/preview";
import { siteMime } from "@/server/tools/site-check";

export async function GET(_req: Request, { params }: { params: Promise<{ token: string; path: string[] }> }) {
  const { token, path } = await params;
  const folder = readPreviewToken(token);
  const name = path.join("/");
  if (!folder || !/^[a-z0-9][a-z0-9-]*\.[a-z0-9]+$/.test(name)) return new Response("This preview has expired. Refresh the job page.", { status: 404 });
  const { data } = await serviceDb().storage.from("files").download(`${folder}/${name}`);
  if (!data) return new Response("Not found", { status: 404 });
  return new Response(data, {
    headers: {
      "content-type": `${siteMime(name)}; charset=utf-8`, "x-content-type-options": "nosniff",
      "cache-control": "private, max-age=300", "access-control-allow-origin": "*", "referrer-policy": "no-referrer",
      // Customer websites never run as part of BizMate itself.
      "content-security-policy": "sandbox allow-scripts allow-popups allow-popups-to-escape-sandbox; default-src 'none'; img-src * data:; style-src * 'unsafe-inline'; script-src * 'unsafe-inline'; font-src *; connect-src 'none'; form-action 'none'; frame-ancestors 'self'",
    },
  });
}
