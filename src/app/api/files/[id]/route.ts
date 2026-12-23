import type { Deliverable, JobStatus } from "@/lib/types";
import { isLocked } from "@/lib/unlock";
import { getStaffRole, getUser } from "@/server/auth";
import { maybe, must, serviceDb, userDb } from "@/server/db";

/** Hands out a one-minute download link, after checking who is asking. */
export async function GET(req: Request, { params }: { params: Promise<{ id: string }> }) {
  const { id } = await params;
  if (!/^[0-9a-f-]{36}$/.test(id)) return new Response("Not found", { status: 404 });
  if (!(await getUser())) return Response.redirect(new URL("/login", req.url));
  // Row-level security answers for customers. Staff get a second look.
  let file = (await maybe((await userDb()).from("deliverables").select("job_id,kind,path,file_name").eq("id", id).maybeSingle())) as Deliverable | null;
  if (!file && (await getStaffRole())) {
    file = (await maybe(serviceDb().from("deliverables").select("job_id,kind,path,file_name").eq("id", id).maybeSingle())) as Deliverable | null;
  }
  if (!file) return new Response("Not found", { status: 404 });
  const { status } = (await must(serviceDb().from("jobs").select("status").eq("id", file.job_id).single())) as { status: JobStatus };
  if (isLocked(file.kind, status) && !(await getStaffRole())) return new Response("This download unlocks when you accept the work.", { status: 403 });
  const inline = new URL(req.url).searchParams.has("view");
  const { signedUrl } = await must(serviceDb().storage.from("files")
    .createSignedUrl(file.path, 60, inline ? undefined : { download: file.file_name }));
  return new Response(null, { status: 302, headers: { location: signedUrl, "cache-control": "private, no-store" } });
}
