import { Check, Minus, TriangleAlert } from "lucide-react";
import { AGENT_LABEL } from "@/lib/labels";
import type { TaskView } from "@/lib/types";
import { cn } from "@/lib/utils";

const WORD: Record<TaskView["status"], string> = {
  waiting: "Up next", ready: "Starting", running: "Working on it", done: "Done", failed: "Needs our attention", cancelled: "Stopped",
};
function took(t: TaskView) {
  if (!t.started_at || !t.finished_at) return null;
  const s = Math.max(1, Math.round((Date.parse(t.finished_at) - Date.parse(t.started_at)) / 1000));
  return s < 90 ? `${s} sec` : `${Math.round(s / 60)} min`;
}

export function Steps({ tasks }: { tasks: TaskView[] }) {
  return (
    <ol>
      {tasks.map((t, i) => (
        <li key={t.id} className="flex items-center gap-4 border-b border-hair px-5 py-3.5 last:border-0">
          <span aria-hidden className={cn("num grid size-8 shrink-0 place-items-center rounded-full border text-sm font-bold",
            t.status === "done" && "border-green bg-green text-white", t.status === "running" && "border-pen text-pen", t.status === "failed" && "border-red bg-red text-white",
            ["waiting", "ready", "cancelled"].includes(t.status) && "border-rule text-pencil")}>
            {t.status === "done" ? <Check className="size-4" /> : t.status === "failed" ? <TriangleAlert className="size-4" /> : t.status === "cancelled" ? <Minus className="size-4" /> : i + 1}
          </span>
          <span className="min-w-0 flex-1"><span className={cn("block font-semibold", ["waiting", "cancelled"].includes(t.status) && "text-pencil")}>{t.title}</span><span className="label">{AGENT_LABEL[t.agent]}</span></span>
          <span className={cn("text-right text-[0.9375rem]", t.status === "running" ? "font-semibold text-pen" : t.status === "failed" ? "font-semibold text-red" : "text-pencil")}>
            {t.status === "running" && <span aria-hidden className="working mr-2 inline-block size-2 rounded-full bg-pen" />}{WORD[t.status]}
            {t.status === "done" && took(t) && <span className="num block text-sm">{took(t)}</span>}
          </span>
        </li>
      ))}
    </ol>
  );
}
