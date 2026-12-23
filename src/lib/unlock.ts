import type { Deliverable, JobStatus } from "./types";

/**
 * The website files and the download with everything in it unlock once the job is
 * paid out. The storage rules say the same (migration 0008).
 */
export const isLocked = (kind: Deliverable["kind"], status: JobStatus) =>
  (kind === "website" || kind === "archive") && status !== "completed";
