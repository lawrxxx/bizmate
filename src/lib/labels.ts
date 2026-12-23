import type { AgentKind, JobStatus, TxKind } from "./types";

/** Customer-facing names. Customers see people's roles, never system terms. */
export const AGENT_LABEL: Record<AgentKind, string> = {
  coordinator: "Project lead",
  research_analyst: "Research",
  content_strategist: "Writing",
  graphic_designer: "Design",
  web_developer: "Web build",
};

export const JOB_STATUS: Record<JobStatus, { label: string; tone: "blue" | "yellow" | "green" | "red" | "grey"; next: string }> = {
  planning: { label: "Preparing proposal", tone: "grey", next: "We're writing your proposal. It usually takes a minute or two." },
  proposed: { label: "Proposal ready", tone: "yellow", next: "Read the proposal and decide if you'd like to go ahead." },
  declined: { label: "Declined", tone: "grey", next: "You turned this proposal down. Nothing was charged." },
  awaiting_payment: { label: "Waiting for payment", tone: "yellow", next: "Pay to start the work. We hold the money until you accept the result." },
  in_progress: { label: "In progress", tone: "blue", next: "You can close this page and come back. The work carries on." },
  review: { label: "Ready for review", tone: "yellow", next: "Look through the files, then accept the work or ask for changes." },
  disputed: { label: "On hold", tone: "red", next: "Your money stays on hold while we look into the problem you reported." },
  completed: { label: "Complete", tone: "green", next: "This job is finished. Your files stay here for whenever you need them." },
  refunded: { label: "Refunded", tone: "grey", next: "Your money is back in your balance." },
  cancelled: { label: "Cancelled", tone: "grey", next: "This job was cancelled." },
};

export const TX_LABEL: Record<TxKind, string> = {
  top_up: "Test money added",
  create_job: "Job registered",
  fund: "Payment held for job",
  spend: "Set aside for an outside service",
  service_payment: "Outside service paid",
  return_payment: "Outside service money returned",
  deliver: "Work marked as delivered",
  accept: "Work accepted, payment released",
  dispute: "Money put on hold",
  resolve: "Decision paid out",
  refund: "Refund",
  create_account: "Account opened",
  add_passkey: "Passkey added",
  remove_passkey: "Passkey removed",
  announce_recovery: "Account recovery started",
  cancel_recovery: "Account recovery stopped",
  finish_recovery: "Account recovered",
  move_balance: "Earlier balance moved",
};
