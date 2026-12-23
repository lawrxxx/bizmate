import "server-only";
import { randomUUID } from "node:crypto";
import { maybe, must, serviceDb } from "./db";
import { UserError } from "./jobs";

export const MAX_FILES = 3;
export const MAX_FILE_BYTES = 1_300_000; // three of these fit in one request on Vercel

/** Goes by what is in the file, not by its name or what the browser claims. */
export function sniff(b: Uint8Array): { mime: string; ext: string } | null {
  const at = (i: number, ...x: number[]) => x.every((v, k) => b[i + k] === v);
  if (at(0, 0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a)) return { mime: "image/png", ext: "png" };
  if (at(0, 0xff, 0xd8, 0xff)) return { mime: "image/jpeg", ext: "jpg" };
  if (at(0, 0x52, 0x49, 0x46, 0x46) && at(8, 0x57, 0x45, 0x42, 0x50)) return { mime: "image/webp", ext: "webp" };
  if (at(0, 0x25, 0x50, 0x44, 0x46, 0x2d)) return { mime: "application/pdf", ext: "pdf" };
  return null;
}

export async function checkUploads(files: File[]) {
  const real = files.filter((f) => f.size > 0);
  if (real.length > MAX_FILES) throw new UserError(`You can attach up to ${MAX_FILES} files.`);
  return Promise.all(real.map(async (f) => {
    if (f.size > MAX_FILE_BYTES) throw new UserError(`"${f.name}" is too big. Files can be up to 1.3 MB.`);
    const body = Buffer.from(await f.arrayBuffer());
    const type = sniff(body);
    if (!type) throw new UserError(`"${f.name}" isn't a type we can take. Use PNG, JPG, WebP or PDF.`);
    return { name: f.name.replace(/[^\w .()-]/g, "_").slice(0, 120), body, ...type };
  }));
}

export async function storeUploads(jobId: string, businessId: string, files: Awaited<ReturnType<typeof checkUploads>>) {
  const db = serviceDb();
  for (const f of files) {
    const path = `${businessId}/${jobId}/uploads/${randomUUID()}.${f.ext}`;
    await must(db.storage.from("files").upload(path, f.body, { contentType: f.mime }));
    await maybe(db.from("job_files").insert({ job_id: jobId, business_id: businessId, name: f.name, path, mime: f.mime, size: f.body.length }));
  }
}
