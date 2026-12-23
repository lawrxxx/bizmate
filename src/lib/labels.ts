import type { AgentKind, JobStatus, SpendStatus, TxKind, TxStatus } from "./types";

/** What each agent is called on screen. */
export const AGENT_LABEL: Record<AgentKind, string> = {
  coordinator: "Coordinator",
  research_analyst: "Research analyst",
  content_strategist: "Content strategist",
  graphic_designer: "Graphic designer",
  web_developer: "Web developer",
};

export const JOB_STATUS: Record<JobStatus, { label: string; tone: "blue" | "yellow" | "green" | "red" | "grey"; next: string }> = {
  planning: { label: "Preparing proposal", tone: "grey", next: "We're writing your proposal. It usually takes a minute or two." },
  proposed: { label: "Proposal ready", tone: "yellow", next: "Read the proposal and decide if you'd like to go ahead." },
  declined: { label: "Declined", tone: "grey", next: "You turned this proposal down. Nothing was paid." },
  awaiting_payment: { label: "Waiting for payment", tone: "yellow", next: "Pay in test USDC to start the work. The escrow holds it until you accept the result." },
  in_progress: { label: "In progress", tone: "blue", next: "You can close this page and come back. The work carries on." },
  review: { label: "Ready for review", tone: "yellow", next: "Look through the files, then accept the work or ask for changes." },
  disputed: { label: "On hold", tone: "red", next: "The test USDC stays locked in the escrow until the problem you reported is decided." },
  completed: { label: "Complete", tone: "green", next: "This job is finished. Your files stay here for whenever you need them." },
  refunded: { label: "Refunded", tone: "grey", next: "The test USDC is back in your balance." },
  cancelled: { label: "Cancelled", tone: "grey", next: "This job was cancelled." },
};

export const TX_LABEL: Record<TxKind, string> = {
  top_up: "Test USDC added",
  create_job: "Job registered with the escrow",
  fund: "Payment held in escrow",
  spend: "Released for an agent to spend",
  service_payment: "x402 service paid",
  return_payment: "Service money returned to the job",
  deliver: "Work marked as delivered",
  accept: "Work accepted, payment released",
  dispute: "Escrow put on hold",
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

/** Nothing is called done until the network has confirmed it. */
export const TX_STATE: Record<TxStatus, string> = {
  queued: "Waiting to be sent", submitted: "Pending on testnet", confirmed: "Confirmed", failed: "Failed",
};

export const SPEND_STATUS: Record<SpendStatus, string> = {
  requested: "Being reviewed", denied: "Refused", needs_review: "Held for a person to review", approved: "Approved, waiting for the escrow",
  released: "Approved, payment pending", paid: "Approved and paid on testnet", returning: "Not used, going back to the job", returned: "Not used, returned to the job",
};

export const RULE_LABEL: Record<string, string> = {
  job_is_paid_for: "Job is funded and open", agent_is_working: "Request comes from the running step", agent_may_buy: "Agent may buy from this service",
  service_approved: "Service is approved", payee_matches: "Payee address matches", right_money: "Test USDC on Stellar testnet", amount_valid: "Amount is valid",
  price_in_range: "Price is within the agreed range", payment_limit: "Within the limit per payment", job_budget: "Within the job's budget", request_rate: "Not too many requests",
};
