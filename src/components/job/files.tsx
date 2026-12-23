import { Download, Lock } from "lucide-react";
import type { Deliverable, JobStatus } from "@/lib/types";
import { isLocked } from "@/lib/unlock";
import { formatBytes } from "@/lib/utils";
import { Button } from "../ui/button";

const TYPE: Record<string, string> = { zip: "ZIP folder", docx: "Word document", svg: "SVG graphic", png: "PNG picture" };
const typeOf = (d: Deliverable) => TYPE[d.file_name.split(".").pop()!] ?? "File";

const Locked = ({ what }: { what: string }) => <span className="label flex items-center gap-1.5"><Lock aria-hidden className="size-4 shrink-0" />{what}</span>;

export function Files({ files, preview, status }: { files: Deliverable[]; preview: string | null; status: JobStatus }) {
  const all = files.find((f) => f.kind === "archive");
  const images = files.filter((f) => f.kind === "image");
  const rest = files.filter((f) => f.kind !== "archive" && f.kind !== "image");
  const locked = status === "refunded" ? "Not included, this job was refunded" : "Unlocks when you accept the work";
  return (
    <section aria-labelledby="files-title" className="sheet">
      <div className="flex flex-wrap items-center justify-between gap-3 border-b border-rule px-5 py-3">
        <h2 id="files-title" className="text-xl">Your files</h2>
        {all && (isLocked(all.kind, status) ? <Locked what={status === "refunded" ? locked : "Full download unlocks when you accept the work"} /> : <Button asChild variant="outline" size="sm"><a href={`/api/files/${all.id}`}><Download aria-hidden />Download everything ({formatBytes(all.size)})</a></Button>)}
      </div>
      {preview && (
        <div className="border-b border-rule bg-desk p-4 sm:p-5">
          <div className="mb-3 flex items-center justify-between gap-3"><h3 className="text-lg">Your website</h3><a className="link" href={preview} target="_blank" rel="noopener noreferrer">Open full size</a></div>
          <iframe src={preview} title="Preview of your website" sandbox="allow-scripts allow-popups" className="h-[34rem] w-full rounded-sheet border border-ink/60 bg-white" />
        </div>
      )}
      {images.length > 0 && (
        <ul className="grid gap-px border-b border-rule bg-hair sm:grid-cols-2 lg:grid-cols-3">
          {images.map((f) => (
            <li key={f.id} className="flex flex-col bg-paper">
              <a href={`/api/files/${f.id}`} className="group flex flex-1 flex-col" title={`Download ${f.title}`}>
                <span className="grid h-40 place-items-center bg-white p-4"><img src={`/api/files/${f.id}?view`} alt={f.title} className="max-h-32 max-w-full object-contain" /></span>
                <span className="border-t border-hair px-4 py-3"><span className="block font-semibold group-hover:underline">{f.title}</span><span className="label">{typeOf(f)}, {formatBytes(f.size)}</span></span>
              </a>
            </li>
          ))}
        </ul>
      )}
      <ul>
        {rest.map((f) => (
          <li key={f.id} className="flex items-center gap-4 border-b border-hair px-5 py-3 last:border-0">
            <span className="min-w-0 flex-1"><span className="block truncate font-semibold">{f.title}</span><span className="label">{typeOf(f)}, {formatBytes(f.size)}</span></span>
            {isLocked(f.kind, status) ? <Locked what={locked} /> : <Button asChild variant="ghost" size="link"><a href={`/api/files/${f.id}`}>Download<span className="sr-only"> {f.title}</span></a></Button>}
          </li>
        ))}
      </ul>
    </section>
  );
}
