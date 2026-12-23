export type JobStatus =
  | "planning" | "proposed" | "declined" | "awaiting_payment" | "in_progress"
  | "review" | "disputed" | "completed" | "refunded" | "cancelled";
export type AgentKind =
  | "coordinator" | "research_analyst" | "content_strategist" | "graphic_designer" | "web_developer";
export type TaskStatus = "waiting" | "ready" | "running" | "done" | "failed" | "cancelled";
export type TaskKind = "plan" | "work" | "revise" | "handover";
export type TxKind =
  | "create_job" | "fund" | "spend" | "service_payment" | "return_payment"
  | "deliver" | "accept" | "dispute" | "resolve" | "refund" | "top_up"
  | "create_account" | "add_passkey" | "remove_passkey" | "announce_recovery" | "cancel_recovery" | "finish_recovery"
  | "move_balance";
export type TxStatus = "queued" | "submitted" | "confirmed" | "failed";
export type SpendStatus =
  | "requested" | "denied" | "needs_review" | "approved" | "released" | "paid" | "returning" | "returned";
export type StaffRole = "support" | "finance" | "admin";

export interface Business {
  id: string; name: string; industry: string; description: string; location: string;
  website: string; customers: string; contact_email: string; contact_phone: string;
}
export interface Job {
  id: string; number: number; business_id: string; created_by: string; title: string; request: string;
  services: string[]; status: JobStatus; price: number; spend_limit: number; payment_limit: number;
  revision: number; needs_help: boolean; funded_at: string | null; delivered_at: string | null;
  closed_at: string | null; created_at: string; updated_at: string;
  /** The account that paid. Empty until payment, and for jobs from before passkeys. */
  customer_address: string | null;
}
export interface LineItem { label: string; detail: string; amount: number }
export interface Proposal {
  id: string; job_id: string; summary: string; deliverables: string[]; assumptions: string[];
  line_items: LineItem[]; price: number; accepted_at: string | null;
}
/** The columns a customer may read. */
export interface TaskView {
  id: string; job_id: string; agent: AgentKind; kind: TaskKind; title: string; position: number;
  revision: number; status: TaskStatus; started_at: string | null; finished_at: string | null;
}
export interface Task extends TaskView {
  business_id: string; brief: string; depends_on: string[]; output: unknown; error: string | null;
  attempts: number; worker: string | null;
}
export interface Activity {
  id: number; job_id: string; agent: AgentKind | null; message: string; created_at: string;
}
export interface Deliverable {
  id: string; job_id: string; business_id: string; task_id: string; agent: AgentKind;
  kind: "website" | "document" | "image" | "archive"; title: string; file_name: string; path: string;
  mime: string; size: number; revision: number; created_at: string;
}
export interface JobFile { id: string; job_id: string; name: string; path: string; mime: string; size: number }
export interface Dispute {
  job_id: string; reason: string; refund_amount: number | null; decision_note: string | null;
  decided_at: string | null; created_at: string;
}
export interface Vendor {
  id: string; name: string; capability: "page_check"; url: string; pay_to: string; max_price: number;
  agents: AgentKind[]; active: boolean;
}
export interface PolicyCheck { rule: string; passed: boolean; detail: string }
export interface SpendRequest {
  id: string; idempotency_key: string; job_id: string; task_id: string; agent: AgentKind; vendor_id: string;
  pay_to: string; amount: number; purpose: string; status: SpendStatus; checks: PolicyCheck[];
  cfo_reason: string | null; decided_by: string | null; created_at: string;
}
export interface ChainTx {
  id: string; idempotency_key: string; kind: TxKind; job_id: string | null; business_id: string | null; user_id: string | null;
  spend_request_id: string | null; source: string; params: Record<string, string>; amount: number;
  depends_on: string | null; status: TxStatus; tx_hash: string | null; signed_xdr: string | null;
  expires_at: string | null; ledger: number | null; error: string | null; attempts: number;
  worker: string | null; created_at: string; confirmed_at: string | null;
}
export interface Passkey {
  id: string; user_id: string; credential_id: string; public_key: string; counter: number; transports: string[];
  synced: boolean; name: string; status: "pending" | "active" | "waiting" | "removed"; created_at: string; last_used_at: string | null;
}
export interface Recovery {
  id: string; user_id: string; passkey_id: string; status: "waiting" | "done" | "cancelled"; ready_at: string; created_at: string;
}
